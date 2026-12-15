import { Actor, type ActorConfiguration } from '@cloudflare/actors';
import { buildArcaneDiceAgentCard, type DndTableSnapshot } from '../src/a2a/dndSchema';
import {
  getEdgeCachedSnapshot,
  handleEdgeA2ARequest,
  handleEdgeEquolProxy,
  setEdgeCachedSnapshot,
  type EdgeAiBinding,
} from './ikolEdge';
import { handleMcpRequest } from './mcp';
import { ArcaneMcpSessionDO } from './mcpSession';
import {
  generateCoturnIceServer,
  mintLiveKitAccessToken,
  parseCsvUrls,
} from '../src/table/rtcAuth';
import type {
  PartyMemberSummary,
  PartySummary,
  TableParticipant,
  TableRoomState,
  TableWsClientMessage,
  TableWsServerMessage,
} from '../src/table/types';
import {
  ALLOWED_IMAGE_MIMES,
  ALLOWED_MODEL_MIMES,
  clampNum,
  createDefaultRoomState,
  DEFAULT_PLAYER_PERMISSIONS,
  formatPartyCode,
  generateUnambiguousPartyCode,
  isGlbBinaryMagic,
  MAX_IMAGE_ASSET_BYTES,
  MAX_MODEL_ASSET_BYTES,
  normalizePartyCode,
  normalizeRoomState,
  resolveEffectivePermissions,
  sanitizeCombatState,
  sanitizeChatMessage,
  sanitizeCombatFx,
  sanitizeDmToken,
  sanitizeDrawing,
  sanitizeFogShape,
  sanitizeHandout,
  sanitizeMapPatch,
  sanitizeMapProp,
  sanitizePartyTitle,
  sanitizePeerId,
  sanitizePin,
  sanitizePlayerPermissions,
  sanitizePlayerPermissionsMap,
  sanitizeRoomId,
  sanitizeSharedRoll,
  sanitizeSoundscapeState,
  sanitizeSpellTemplate,
  sanitizeToken,
  sanitizeVoiceChannel,
  sanitizeWallSegment,
  sanitizeWebRtcSignal,
  sha256HexSync,
} from '../src/table/validation';

export interface Env {
  ASSETS: Fetcher;
  ARCANE_TABLE_ROOM: DurableObjectNamespace<ArcaneTableRoomDO>;
  ARCANE_ASSET_STORE: DurableObjectNamespace<ArcaneAssetDO>;
  ARCANE_PARTY_DIR: DurableObjectNamespace<ArcanePartyDirectoryDO>;
  ARCANE_ASSETS?: R2Bucket;
  TURN_KEY_ID?: string;
  TURN_KEY_API_TOKEN?: string;
  COTURN_URLS?: string;
  COTURN_AUTH_SECRET?: string;
  LIVEKIT_URL?: string;
  LIVEKIT_API_KEY?: string;
  LIVEKIT_API_SECRET?: string;
  GEMINI_API_KEY?: string;
  AI?: EdgeAiBinding;
  IKOL_AI?: Fetcher;
  IKOL_AI_SHARED_SECRET?: string;
  ARCANE_AI_SHARED_SECRET?: string;
  MCP_SHARED_SECRET?: string;
  MCP_ENVIRONMENT?: string;
  ARCANE_MCP_SESSION: DurableObjectNamespace<ArcaneMcpSessionDO>;
}

export { ArcaneMcpSessionDO } from './mcpSession';

const MAX_TOKENS_PER_ROOM = 250;
const MAX_PROPS_PER_ROOM = 200;
const MAX_PINS_PER_ROOM = 250;
const MAX_DRAWINGS_PER_ROOM = 400;
const MAX_WALLS_PER_ROOM = 600;
const MAX_FOG_SHAPES_PER_ROOM = 500;
const MAX_TEMPLATES_PER_ROOM = 40;
const MAX_CHAT_MESSAGES = 120;
const MAX_HANDOUTS_PER_ROOM = 60;
const MAX_RECOVERY_EVENTS = 120;

interface RecoveryEventEntry {
  seq: number;
  targetPeerId?: string;
  excludePeerId?: string;
  payload: TableWsServerMessage;
}

type AttachedPeerSocketData = TableParticipant & {
  connectionId?: string;
};

const ASSET_MIGRATIONS = [
  {
    idMonotonicInc: 1,
    description: 'Create table_assets content-addressed SQLite store',
    sql: `
      CREATE TABLE IF NOT EXISTS table_assets (
        id TEXT PRIMARY KEY,
        mime TEXT NOT NULL,
        bytes BLOB NOT NULL,
        created_at INTEGER NOT NULL
      );
    `,
  },
];

const ROOM_MIGRATIONS = [
  {
    idMonotonicInc: 1,
    description: 'Create room_kv persistent tabletop state store',
    sql: `
      CREATE TABLE IF NOT EXISTS room_kv (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `,
  },
];

const PARTY_DIR_MIGRATIONS = [
  {
    idMonotonicInc: 1,
    description: 'Create DM party invite registry and roster tables',
    sql: `
      CREATE TABLE IF NOT EXISTS parties (
        code TEXT PRIMARY KEY,
        room_id TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        host_peer_id TEXT NOT NULL,
        host_name TEXT NOT NULL,
        dm_token_hash TEXT NOT NULL,
        locked INTEGER NOT NULL DEFAULT 0,
        max_players INTEGER NOT NULL DEFAULT 12,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS party_members (
        code TEXT NOT NULL,
        peer_id TEXT NOT NULL,
        name TEXT NOT NULL,
        role TEXT NOT NULL,
        kicked INTEGER NOT NULL DEFAULT 0,
        joined_at INTEGER NOT NULL,
        PRIMARY KEY (code, peer_id)
      );
    `,
  },
];

interface RoomPartyAuthState {
  code: string;
  dmTokenHash: string;
  kickedPeers: string[];
  memberPeerIds: string[];
  party: PartySummary;
}

function jsonResponse(body: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, A2A-Version, X-A2A-Extensions',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=(), payment=(), usb=()',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', buffer);
  const bytes = new Uint8Array(hash);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Legacy Durable Object export retained for zero-downtime migration from earlier
 * `arcane-dice` deployments that hold persisted `ArcaneRoom` objects (prevents error 10064).
 */
export class ArcaneRoom extends Actor<Env> {
  protected async onRequest(): Promise<Response> {
    return jsonResponse({
      ok: true,
      legacy: true,
      actor: 'ArcaneRoom',
      message: 'Legacy ArcaneRoom DO preserved; active sessions route to ArcaneTableRoomDO.',
    });
  }
}

/**
 * Cloudflare Actor storing content-addressed battlemap & token images in embedded SQLite
 * with schema migrations whenever an R2 bucket is not bound.
 */
export class ArcaneAssetDO extends Actor<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.storage.migrations = ASSET_MIGRATIONS;
    ctx.blockConcurrencyWhile(async () => {
      await this.storage.runMigrations();
    });
  }

  protected async onInit() {
    await this.storage.runMigrations();
  }

  protected async onRequest(request: Request): Promise<Response> {
    await this.storage.runMigrations();
    const url = new URL(request.url);
    const id = url.pathname.replace(/^\/+/, '');

    if (request.method === 'POST' && id === 'upload') {
      const contentType = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      const isImage = ALLOWED_IMAGE_MIMES.has(contentType);
      const isModel = ALLOWED_MODEL_MIMES.has(contentType);
      if (!isImage && !isModel) {
        return jsonResponse({ error: 'Unsupported asset MIME type' }, 415);
      }

      const buf = await request.arrayBuffer();
      const maxBytes = isModel ? MAX_MODEL_ASSET_BYTES : MAX_IMAGE_ASSET_BYTES;
      if (buf.byteLength === 0 || buf.byteLength > maxBytes) {
        return jsonResponse({ error: isModel ? '3D model exceeds 5 MB size cap' : 'Asset exceeds 6 MB size cap' }, 413);
      }

      if (isModel && !isGlbBinaryMagic(buf)) {
        return jsonResponse({ error: 'Uploaded file is not a valid binary .glb model' }, 415);
      }

      const storedMime = isModel ? 'model/gltf-binary' : contentType;
      const assetId = await sha256Hex(buf);
      this.ctx.storage.sql.exec(
        `INSERT OR IGNORE INTO table_assets (id, mime, bytes, created_at) VALUES (?, ?, ?, ?)`,
        assetId,
        storedMime,
        new Uint8Array(buf),
        Date.now()
      );

      return jsonResponse({
        assetId,
        url: `/api/table/assets/${assetId}`,
        bytes: buf.byteLength,
        mime: storedMime,
        storage: 'actors-sqlite',
      });
    }

    if (request.method === 'GET' && /^[a-f0-9]{16,64}$/.test(id)) {
      const cursor = this.ctx.storage.sql.exec(
        `SELECT mime, bytes FROM table_assets WHERE id = ? LIMIT 1`,
        id
      );
      const row = cursor.toArray()[0] as { mime: string; bytes: Uint8Array | ArrayBuffer } | undefined;
      if (!row) {
        return new Response('Asset not found', { status: 404 });
      }
      return new Response(row.bytes, {
        status: 200,
        headers: {
          'Content-Type': row.mime,
          'Cache-Control': 'public, max-age=31536000, immutable',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    return new Response('Method Not Allowed', { status: 405 });
  }
}

interface CfPartyRow extends Record<string, SqlStorageValue> {
  code: string;
  room_id: string;
  title: string;
  host_peer_id: string;
  host_name: string;
  dm_token_hash: string;
  locked: number;
  max_players: number;
  created_at: number;
  updated_at: number;
}

interface CfPartyMemberRow extends Record<string, SqlStorageValue> {
  code: string;
  peer_id: string;
  name: string;
  role: string;
  kicked: number;
  joined_at: number;
}

/**
 * Cloudflare Actor managing the global DM Party Code directory in embedded SQLite.
 * Coordinates invite resolution, DM host secret verification, code rotation, locking, and kicks.
 */
export class ArcanePartyDirectoryDO extends Actor<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.storage.migrations = PARTY_DIR_MIGRATIONS;
    ctx.blockConcurrencyWhile(async () => {
      await this.storage.runMigrations();
    });
  }

  protected async onInit() {
    await this.storage.runMigrations();
  }

  private getPartyByCode(code: string): CfPartyRow | undefined {
    const rows = this.sql<CfPartyRow>`SELECT * FROM parties WHERE code = ${code} LIMIT 1`;
    return rows[0];
  }

  private getPartyByRoomId(roomId: string): CfPartyRow | undefined {
    const rows = this.sql<CfPartyRow>`SELECT * FROM parties WHERE room_id = ${roomId} LIMIT 1`;
    return rows[0];
  }

  private buildSummary(row: CfPartyRow): {
    party: PartySummary;
    kickedPeers: string[];
    memberPeerIds: string[];
  } {
    const allMembers = this.sql<CfPartyMemberRow>`
      SELECT code, peer_id, name, role, kicked, joined_at
      FROM party_members
      WHERE code = ${row.code}
      ORDER BY joined_at ASC
    `;
    const active: PartyMemberSummary[] = [];
    const kickedPeers: string[] = [];
    const memberPeerIds: string[] = [];

    for (const m of allMembers) {
      if (Number(m.kicked) === 1) {
        kickedPeers.push(m.peer_id);
      } else {
        memberPeerIds.push(m.peer_id);
        active.push({
          peerId: m.peer_id,
          name: m.name,
          role: m.role === 'gm' ? 'gm' : 'player',
          joinedAt: Number(m.joined_at),
        });
      }
    }

    const party: PartySummary = {
      code: row.code,
      formattedCode: formatPartyCode(row.code),
      roomId: row.room_id,
      title: row.title,
      hostPeerId: row.host_peer_id,
      hostName: row.host_name,
      locked: Number(row.locked) === 1,
      maxPlayers: Number(row.max_players),
      memberCount: active.length,
      members: active,
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
    };
    return { party, kickedPeers, memberPeerIds };
  }

  private async syncRoomActor(row: CfPartyRow, kickedPeerId?: string) {
    try {
      const { party, kickedPeers, memberPeerIds } = this.buildSummary(row);
      const payload: RoomPartyAuthState & { kickedPeerId?: string } = {
        code: row.code,
        dmTokenHash: row.dm_token_hash,
        kickedPeers,
        memberPeerIds,
        party,
        kickedPeerId,
      };
      const stub = this.env.ARCANE_TABLE_ROOM.get(this.env.ARCANE_TABLE_ROOM.idFromName(row.room_id));
      await stub.setName(row.room_id);
      await stub.fetch(
        new Request(`https://table-room.internal/party-sync?room=${encodeURIComponent(row.room_id)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
      );
    } catch {
      // Non-fatal if room actor sync fails transiently
    }
  }

  protected async onRequest(request: Request): Promise<Response> {
    await this.storage.runMigrations();
    const url = new URL(request.url);
    const route = url.pathname.replace(/^\/+/, '');

    if (request.method === 'POST' && route === 'create') {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      const hostPeerId = sanitizePeerId(body.hostPeerId);
      if (!hostPeerId) {
        return jsonResponse({ error: 'Missing valid hostPeerId' }, 400);
      }
      const hostName = String(body.hostName || 'Dungeon Master').trim().slice(0, 40) || 'Dungeon Master';
      const title = sanitizePartyTitle(body.title);
      const maxPlayers = clampNum(body.maxPlayers, 2, 40, 12);
      const requestedRoomId = body.roomId ? sanitizeRoomId(body.roomId) : '';

      const randomBytes = new Uint8Array(24);
      crypto.getRandomValues(randomBytes);
      const dmToken = `dm_${Array.from(randomBytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
      const dmTokenHash = sha256HexSync(dmToken);
      const now = Date.now();

      let code = '';
      for (let i = 0; i < 12; i++) {
        const candidate = generateUnambiguousPartyCode(6);
        if (!this.getPartyByCode(candidate)) {
          code = candidate;
          break;
        }
      }
      if (!code) {
        return jsonResponse({ error: 'Could not allocate unique DM party code' }, 500);
      }

      let roomId = requestedRoomId || `party-${code.toLowerCase()}`;
      if (this.getPartyByRoomId(roomId)) {
        roomId = `party-${code.toLowerCase()}`;
      }

      this.sql`
        INSERT INTO parties (code, room_id, title, host_peer_id, host_name, dm_token_hash, locked, max_players, created_at, updated_at)
        VALUES (${code}, ${roomId}, ${title}, ${hostPeerId}, ${hostName}, ${dmTokenHash}, 0, ${maxPlayers}, ${now}, ${now})
      `;
      this.sql`
        INSERT OR REPLACE INTO party_members (code, peer_id, name, role, kicked, joined_at)
        VALUES (${code}, ${hostPeerId}, ${hostName}, ${'gm'}, 0, ${now})
      `;

      const row = this.getPartyByCode(code)!;
      const { party } = this.buildSummary(row);
      await this.syncRoomActor(row);
      return jsonResponse({
        ok: true,
        code,
        formattedCode: party.formattedCode,
        roomId,
        dmToken,
        role: 'gm',
        party,
      });
    }

    if (request.method === 'GET' && route.startsWith('by-room/')) {
      const roomId = sanitizeRoomId(route.slice('by-room/'.length));
      const row = this.getPartyByRoomId(roomId);
      if (!row) return jsonResponse({ ok: true, party: null }, 200);
      return jsonResponse({ ok: true, party: this.buildSummary(row).party });
    }

    if (request.method === 'GET' && route.startsWith('resolve/')) {
      const code = normalizePartyCode(route.slice('resolve/'.length));
      if (!code) return jsonResponse({ ok: false, error: 'Invalid DM party code format' }, 400);
      const row = this.getPartyByCode(code);
      if (!row) return jsonResponse({ ok: false, error: 'No active party found for this DM code' }, 404);
      return jsonResponse({ ok: true, party: this.buildSummary(row).party });
    }

    if (request.method === 'POST' && route === 'join') {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      const code = normalizePartyCode(body.code);
      const peerId = sanitizePeerId(body.peerId);
      const name = String(body.name || 'Adventurer').trim().slice(0, 40) || 'Adventurer';
      const dmToken = sanitizeDmToken(body.dmToken);

      if (!code) return jsonResponse({ ok: false, error: 'Enter a valid 6-character DM party code.' }, 400);
      if (!peerId) return jsonResponse({ ok: false, error: 'Missing valid player peerId.' }, 400);

      const row = this.getPartyByCode(code);
      if (!row) return jsonResponse({ ok: false, error: 'Party code not found or has expired.' }, 404);

      const isDm = Boolean(dmToken && sha256HexSync(dmToken) === row.dm_token_hash);
      const memberRows = this.sql<CfPartyMemberRow>`
        SELECT * FROM party_members WHERE code = ${code} AND peer_id = ${peerId} LIMIT 1
      `;
      const existing = memberRows[0];

      if (!isDm && existing && Number(existing.kicked) === 1) {
        return jsonResponse({ ok: false, code: 'KICKED', error: 'You were removed from this party by the DM.' }, 403);
      }

      if (!isDm && Number(row.locked) === 1 && !existing) {
        return jsonResponse({ ok: false, code: 'LOCKED', error: 'This party is currently locked by the DM.' }, 423);
      }

      const activeCountRows = this.sql<{ cnt: number }>`
        SELECT COUNT(*) as cnt FROM party_members WHERE code = ${code} AND kicked = 0
      `;
      const activeCount = Number(activeCountRows[0]?.cnt || 0);
      if (!isDm && !existing && activeCount >= Number(row.max_players)) {
        return jsonResponse({ ok: false, code: 'FULL', error: `Party capacity reached (${row.max_players} adventurers max).` }, 409);
      }

      const assignedRole: 'gm' | 'player' = isDm ? 'gm' : 'player';
      const joinedAt = existing ? Number(existing.joined_at) : Date.now();
      this.sql`
        INSERT OR REPLACE INTO party_members (code, peer_id, name, role, kicked, joined_at)
        VALUES (${code}, ${peerId}, ${name}, ${assignedRole}, 0, ${joinedAt})
      `;

      await this.syncRoomActor(row);
      const { party } = this.buildSummary(row);
      return jsonResponse({
        ok: true,
        code: row.code,
        formattedCode: party.formattedCode,
        roomId: row.room_id,
        role: assignedRole,
        party,
      });
    }

    if (request.method === 'POST' && route === 'lock') {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      const code = normalizePartyCode(body.code);
      const dmToken = sanitizeDmToken(body.dmToken);
      const locked = Boolean(body.locked);
      if (!code || !dmToken) return jsonResponse({ ok: false, error: 'Missing party code or DM token' }, 400);

      const row = this.getPartyByCode(code);
      if (!row) return jsonResponse({ ok: false, error: 'Party not found' }, 404);
      if (sha256HexSync(dmToken) !== row.dm_token_hash) {
        return jsonResponse({ ok: false, error: 'Only the DM host can lock/unlock this party' }, 403);
      }

      this.sql`UPDATE parties SET locked = ${locked ? 1 : 0}, updated_at = ${Date.now()} WHERE code = ${code}`;
      const nextRow = this.getPartyByCode(code)!;
      await this.syncRoomActor(nextRow);
      return jsonResponse({ ok: true, party: this.buildSummary(nextRow).party });
    }

    if (request.method === 'POST' && route === 'rotate') {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      const code = normalizePartyCode(body.code);
      const dmToken = sanitizeDmToken(body.dmToken);
      if (!code || !dmToken) return jsonResponse({ ok: false, error: 'Missing party code or DM token' }, 400);

      const row = this.getPartyByCode(code);
      if (!row) return jsonResponse({ ok: false, error: 'Party not found' }, 404);
      if (sha256HexSync(dmToken) !== row.dm_token_hash) {
        return jsonResponse({ ok: false, error: 'Only the DM host can rotate the party code' }, 403);
      }

      let nextCode = '';
      for (let i = 0; i < 12; i++) {
        const candidate = generateUnambiguousPartyCode(6);
        if (candidate !== code && !this.getPartyByCode(candidate)) {
          nextCode = candidate;
          break;
        }
      }
      if (!nextCode) return jsonResponse({ ok: false, error: 'Failed to generate replacement DM code' }, 500);

      this.sql`UPDATE parties SET code = ${nextCode}, updated_at = ${Date.now()} WHERE code = ${code}`;
      this.sql`UPDATE party_members SET code = ${nextCode} WHERE code = ${code}`;
      const nextRow = this.getPartyByCode(nextCode)!;
      await this.syncRoomActor(nextRow);
      return jsonResponse({ ok: true, previousCode: code, code: nextCode, party: this.buildSummary(nextRow).party });
    }

    if (request.method === 'POST' && route === 'kick') {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      const code = normalizePartyCode(body.code);
      const dmToken = sanitizeDmToken(body.dmToken);
      const targetPeerId = sanitizePeerId(body.targetPeerId);
      if (!code || !dmToken || !targetPeerId) {
        return jsonResponse({ ok: false, error: 'Missing party code, DM token, or targetPeerId' }, 400);
      }

      const row = this.getPartyByCode(code);
      if (!row) return jsonResponse({ ok: false, error: 'Party not found' }, 404);
      if (sha256HexSync(dmToken) !== row.dm_token_hash) {
        return jsonResponse({ ok: false, error: 'Only the DM host can remove players' }, 403);
      }
      if (targetPeerId === row.host_peer_id) {
        return jsonResponse({ ok: false, error: 'DM host cannot kick themselves' }, 400);
      }

      this.sql`
        INSERT OR REPLACE INTO party_members (code, peer_id, name, role, kicked, joined_at)
        VALUES (${code}, ${targetPeerId}, ${'Removed Player'}, ${'player'}, 1, ${Date.now()})
      `;
      await this.syncRoomActor(row, targetPeerId);
      return jsonResponse({ ok: true, party: this.buildSummary(row).party });
    }

    return jsonResponse({ error: 'Not Found' }, 404);
  }
}

/**
 * Cloudflare Actor representing one isolated Arcane Table room with Hibernatable WebSockets,
 * SQLite schema migrations, WebRTC signaling relay, and scheduled maintenance alarms.
 */
export class ArcaneTableRoomDO extends Actor<Env> {
  private cachedState: TableRoomState | null = null;
  private cachedPartyAuth: RoomPartyAuthState | null = null;
  private roomId = 'arcane-hall';
  private nextSeq = 0;
  private recoveryLog: RecoveryEventEntry[] = [];

  static configuration = (): ActorConfiguration => ({
    sockets: {
      upgradePath: '/ws/table',
    },
  });

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.storage.migrations = ROOM_MIGRATIONS;
    ctx.blockConcurrencyWhile(async () => {
      await this.storage.runMigrations();
    });
  }

  protected async onInit() {
    await this.storage.runMigrations();
    if (this.name && this.name !== 'default') {
      this.roomId = sanitizeRoomId(this.name);
    }
  }

  protected shouldUpgradeSocket(request: Request): boolean {
    const url = new URL(request.url);
    const roomFromQuery = url.searchParams.get('room');
    if (roomFromQuery) {
      this.roomId = sanitizeRoomId(roomFromQuery);
    }
    return request.headers.get('Upgrade')?.toLowerCase() === 'websocket';
  }

  private loadState(fallbackRoomId: string): TableRoomState {
    if (this.cachedState) return this.cachedState;

    const rows = this.sql<{ value: string }>`SELECT value FROM room_kv WHERE key = ${'state'} LIMIT 1`;
    if (rows.length > 0) {
      try {
        const parsed = JSON.parse(rows[0].value) as TableRoomState;
        if (parsed && typeof parsed === 'object') {
          this.roomId = sanitizeRoomId(parsed.roomId || fallbackRoomId);
          const normalized = normalizeRoomState(parsed, this.roomId);
          this.cachedState = normalized;
          return normalized;
        }
      } catch {
        // Fall through cleanly to default room state
      }
    }

    this.roomId = sanitizeRoomId(fallbackRoomId);
    const fresh = createDefaultRoomState(this.roomId);
    this.saveState(fresh);
    return fresh;
  }

  private saveState(state: TableRoomState) {
    this.cachedState = state;
    this.sql`INSERT OR REPLACE INTO room_kv (key, value) VALUES (${'state'}, ${JSON.stringify(state)})`;
  }

  private getConnectedPeers(): TableParticipant[] {
    const byId = new Map<string, TableParticipant>();
    for (const sock of this.ctx.getWebSockets()) {
      const att = sock.deserializeAttachment() as AttachedPeerSocketData | null;
      if (att && att.peerId) {
        const { connectionId: _cid, ...cleanParticipant } = att;
        byId.set(att.peerId, cleanParticipant);
      }
    }
    return Array.from(byId.values());
  }

  private appendRecovery(
    payload: TableWsServerMessage,
    opts?: { targetPeerId?: string; excludePeerId?: string }
  ): TableWsServerMessage {
    this.nextSeq += 1;
    const withSeq = { ...payload, seq: this.nextSeq } as TableWsServerMessage;
    this.recoveryLog.push({
      seq: this.nextSeq,
      targetPeerId: opts?.targetPeerId,
      excludePeerId: opts?.excludePeerId,
      payload: withSeq,
    });
    if (this.recoveryLog.length > MAX_RECOVERY_EVENTS) {
      this.recoveryLog.shift();
    }
    return withSeq;
  }

  private broadcast(payload: TableWsServerMessage, excludePeerId?: string, trackRecovery = true) {
    const outbound = trackRecovery
      ? this.appendRecovery(payload, { excludePeerId })
      : payload;
    const serialized = JSON.stringify(outbound);
    for (const sock of this.ctx.getWebSockets()) {
      const att = sock.deserializeAttachment() as AttachedPeerSocketData | null;
      if (excludePeerId && att?.peerId === excludePeerId) continue;
      try {
        sock.send(serialized);
      } catch {
        // Closed socket cleanup happens cleanly via webSocketClose / webSocketError
      }
    }
  }

  /**
   * Cloudflare Actor Alarm callback: trims ephemeral recovery buffers when all peers leave.
   */
  public async sweepStaleRoomState(_payload?: { reason?: string }) {
    if (this.ctx.getWebSockets().length === 0) {
      this.recoveryLog = this.recoveryLog.slice(-24);
    }
  }

  private async scheduleIdleSweep() {
    try {
      const existing = this.alarms.getSchedules({ type: 'delayed' });
      if (existing.length === 0) {
        await this.alarms.schedule(300, 'sweepStaleRoomState', { reason: 'idle-sweep' });
      }
    } catch {
      // Non-fatal if alarm scheduling is unavailable in local dev stub
    }
  }

  private loadPartyAuth(): RoomPartyAuthState | null {
    if (this.cachedPartyAuth) return this.cachedPartyAuth;
    const rows = this.sql<{ value: string }>`SELECT value FROM room_kv WHERE key = ${'party_auth'} LIMIT 1`;
    if (rows.length > 0) {
      try {
        const parsed = JSON.parse(rows[0].value) as RoomPartyAuthState;
        if (parsed && typeof parsed === 'object') {
          this.cachedPartyAuth = parsed;
          return parsed;
        }
      } catch {
        // Ignore corrupt JSON
      }
    }
    return null;
  }

  private savePartyAuth(auth: RoomPartyAuthState) {
    this.cachedPartyAuth = auth;
    this.sql`INSERT OR REPLACE INTO room_kv (key, value) VALUES (${'party_auth'}, ${JSON.stringify(auth)})`;
  }

  private loadOwnerHash(): string {
    const rows = this.sql<{ value: string }>`SELECT value FROM room_kv WHERE key = ${'owner_dm_token_hash'} LIMIT 1`;
    return rows.length > 0 && typeof rows[0].value === 'string' ? rows[0].value : '';
  }

  private saveOwnerHash(hash: string) {
    this.sql`INSERT OR IGNORE INTO room_kv (key, value) VALUES (${'owner_dm_token_hash'}, ${hash})`;
  }

  private isRoomInitialized(): boolean {
    const initRows = this.sql<{ value: string }>`SELECT value FROM room_kv WHERE key = ${'room_initialized'} LIMIT 1`;
    if (initRows.length > 0) return true;
    const stateRows = this.sql<{ value: string }>`SELECT value FROM room_kv WHERE key = ${'state'} LIMIT 1`;
    return stateRows.length > 0;
  }

  private markRoomInitialized() {
    this.sql`INSERT OR REPLACE INTO room_kv (key, value) VALUES (${'room_initialized'}, ${'1'})`;
  }

  protected async onRequest(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const roomFromQuery = sanitizeRoomId(url.searchParams.get('room') || this.name || this.roomId);

    if (url.pathname.endsWith('/party-sync') && request.method === 'POST') {
      const payload = (await request.json().catch(() => null)) as
        | (RoomPartyAuthState & { kickedPeerId?: string })
        | null;
      if (payload && payload.party) {
        const { kickedPeerId, ...authState } = payload;
        this.savePartyAuth(authState);
        this.broadcast({ type: 'party:meta', party: authState.party }, undefined, false);
        if (kickedPeerId) {
          for (const sock of this.ctx.getWebSockets()) {
            const att = sock.deserializeAttachment() as AttachedPeerSocketData | null;
            if (att?.peerId === kickedPeerId) {
              try {
                sock.send(
                  JSON.stringify({
                    type: 'party:kicked',
                    reason: 'Removed from party by the Dungeon Master.',
                  } satisfies TableWsServerMessage)
                );
                sock.close(4003, 'Kicked by DM');
              } catch {
                // Ignore socket close failure
              }
              this.sockets.connections.delete(kickedPeerId);
              this.broadcast({ type: 'peer:left', peerId: kickedPeerId }, kickedPeerId);
            }
          }
        }
      }
      return jsonResponse({ ok: true });
    }

    if (url.pathname.endsWith('/a2a-snapshot')) {
      if (request.method === 'POST') {
        const body = (await request.json().catch(() => null)) as {
          snapshot?: DndTableSnapshot;
        } | null;
        if (!body || !body.snapshot || typeof body.snapshot !== 'object') {
          return jsonResponse({ error: 'Invalid tabletop snapshot payload' }, 400);
        }
        const raw = JSON.stringify(body.snapshot);
        this.sql`INSERT OR REPLACE INTO room_kv (key, value) VALUES (${'a2a_table_snapshot'}, ${raw})`;
        return jsonResponse({ ok: true, updatedAt: body.snapshot.updatedAt || Date.now() });
      }
      if (request.method === 'GET') {
        const rows = this.sql<{ value: string }>`
          SELECT value FROM room_kv WHERE key = ${'a2a_table_snapshot'} LIMIT 1
        `;
        let snapshot: DndTableSnapshot | null = null;
        if (rows.length > 0) {
          try {
            snapshot = JSON.parse(rows[0].value) as DndTableSnapshot;
          } catch {
            snapshot = null;
          }
        }
        return jsonResponse({
          snapshot,
          activeBrowsers: this.ctx.getWebSockets().length,
        });
      }
    }

    if (url.pathname.endsWith('/snapshot') && request.method === 'GET') {
      const state = this.loadState(roomFromQuery);
      return jsonResponse({
        ok: true,
        actor: 'ArcaneTableRoomDO',
        roomId: this.roomId,
        state,
        participants: this.getConnectedPeers(),
      });
    }

    return jsonResponse({
      ok: true,
      actor: 'ArcaneTableRoomDO',
      roomId: roomFromQuery,
      sockets: this.ctx.getWebSockets().length,
    });
  }

  protected onWebSocketConnect(_ws: WebSocket, request: Request) {
    const url = new URL(request.url);
    const roomFromQuery = url.searchParams.get('room');
    if (roomFromQuery) {
      this.roomId = sanitizeRoomId(roomFromQuery);
    }
  }

  protected onWebSocketMessage(ws: WebSocket, rawMessage: string | ArrayBuffer) {
    let text = '';
    if (typeof rawMessage === 'string') {
      text = rawMessage;
    } else {
      text = new TextDecoder().decode(rawMessage);
    }

    let msg: TableWsClientMessage | { type: 'ping'; ts?: number };
    try {
      msg = JSON.parse(text);
    } catch {
      ws.send(JSON.stringify({ type: 'error', message: 'Invalid JSON payload' } satisfies TableWsServerMessage));
      return;
    }

    if (!msg || typeof msg.type !== 'string') return;

    // Application heartbeat ping/pong for RTT measurement & mobile edge keepalive
    if (msg.type === 'ping') {
      ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
      return;
    }

    if (msg.type === 'room:join') {
      const reqRoomId = sanitizeRoomId(msg.roomId || this.roomId);
      const peerId = sanitizePeerId(msg.peer?.peerId);
      if (!peerId) {
        ws.send(JSON.stringify({ type: 'error', message: 'Missing peerId on room:join' }));
        return;
      }

      const partyAuth = this.loadPartyAuth();
      const dmToken = sanitizeDmToken(msg.dmToken);
      const isAuthorizedDm = Boolean(
        partyAuth && dmToken && sha256HexSync(dmToken) === partyAuth.dmTokenHash
      );

      if (partyAuth) {
        if (!isAuthorizedDm && partyAuth.kickedPeers.includes(peerId)) {
          ws.send(
            JSON.stringify({
              type: 'room:join_denied',
              code: 'KICKED',
              message: 'You were removed from this party by the DM.',
            } satisfies TableWsServerMessage)
          );
          ws.close(4003, 'Kicked by DM');
          return;
        }
        const alreadyMember = partyAuth.memberPeerIds.includes(peerId);
        if (!isAuthorizedDm && partyAuth.party.locked && !alreadyMember) {
          ws.send(
            JSON.stringify({
              type: 'room:join_denied',
              code: 'LOCKED',
              message: 'This party is locked by the DM.',
            } satisfies TableWsServerMessage)
          );
          ws.close(4003, 'Party locked');
          return;
        }
      }

      const dmTokenHash = dmToken ? sha256HexSync(dmToken) : '';
      let isRoomOwner = false;
      let enforcedRole: 'gm' | 'player' = 'player';
      if (partyAuth) {
        isRoomOwner = isAuthorizedDm;
        enforcedRole = isAuthorizedDm ? 'gm' : 'player';
      } else {
        let ownerHash = this.loadOwnerHash();
        if (!ownerHash && msg.peer?.role === 'gm' && dmTokenHash) {
          this.saveOwnerHash(dmTokenHash);
          ownerHash = this.loadOwnerHash() || dmTokenHash;
        }
        isRoomOwner = Boolean(ownerHash && dmTokenHash && ownerHash === dmTokenHash);
        enforcedRole = isRoomOwner && msg.peer?.role === 'gm' ? 'gm' : 'player';
      }

      const wasInitialized = this.isRoomInitialized();
      this.loadState(reqRoomId);

      // Hydrate brand-new empty room only when the room owner joins for the very first time
      if (!wasInitialized && enforcedRole === 'gm' && msg.initialState && typeof msg.initialState === 'object') {
        const normalized = normalizeRoomState(msg.initialState, reqRoomId);
        const hydrated: TableRoomState = {
          ...normalized,
          tokens: normalized.tokens.slice(0, MAX_TOKENS_PER_ROOM),
          props: normalized.props.slice(0, MAX_PROPS_PER_ROOM),
          pins: normalized.pins.slice(0, MAX_PINS_PER_ROOM),
          drawings: normalized.drawings.slice(0, MAX_DRAWINGS_PER_ROOM),
          walls: normalized.walls.slice(0, MAX_WALLS_PER_ROOM),
          fogShapes: normalized.fogShapes.slice(0, MAX_FOG_SHAPES_PER_ROOM),
          roomId: reqRoomId,
          updatedAt: Date.now(),
        };
        this.saveState(hydrated);
      }
      this.markRoomInitialized();

      const profile: TableParticipant = {
        peerId,
        name: String(msg.peer?.name || 'Adventurer').slice(0, 40),
        color: String(msg.peer?.color || '#dfc088').slice(0, 24),
        role: enforcedRole,
        voiceJoined: Boolean(msg.peer?.voiceJoined),
        micMuted: Boolean(msg.peer?.micMuted),
        isSpeaking: Boolean(msg.peer?.isSpeaking),
        voiceChannel: sanitizeVoiceChannel(msg.peer?.voiceChannel),
        cursor: null,
      };

      // Close any superseded zombie socket for this same peerId before registering the active socket
      for (const existingSock of this.ctx.getWebSockets()) {
        if (existingSock === ws) continue;
        const oldAtt = existingSock.deserializeAttachment() as AttachedPeerSocketData | null;
        if (oldAtt?.peerId === peerId) {
          try {
            existingSock.close(4001, 'Superseded by reconnect');
          } catch {
            // Ignore already-closed socket
          }
        }
      }

      const attached: AttachedPeerSocketData = {
        ...profile,
        connectionId: crypto.randomUUID(),
      };
      ws.serializeAttachment(attached);
      this.sockets.connections.set(peerId, ws as unknown as WebSocket);

      const latestState = this.loadState(reqRoomId);
      ws.send(
        JSON.stringify({
          type: 'room:state',
          state: latestState,
          participants: this.getConnectedPeers(),
          yourPeerId: peerId,
          yourRole: enforcedRole,
          isRoomOwner,
          party: partyAuth?.party ?? null,
          latestSeq: this.nextSeq,
        } satisfies TableWsServerMessage)
      );

      if (typeof msg.sinceSeq === 'number' && Number.isFinite(msg.sinceSeq) && msg.sinceSeq >= 0) {
        for (const evt of this.recoveryLog) {
          if (evt.seq <= msg.sinceSeq) continue;
          if (evt.targetPeerId && evt.targetPeerId !== peerId) continue;
          if (evt.excludePeerId && evt.excludePeerId === peerId) continue;
          try {
            ws.send(JSON.stringify(evt.payload));
          } catch {
            // Ignore transient socket error
          }
        }
      }

      this.broadcast({ type: 'peer:joined', peer: profile }, peerId);
      return;
    }

    const rawAtt = ws.deserializeAttachment() as AttachedPeerSocketData | null;
    if (!rawAtt || !rawAtt.peerId) {
      ws.send(JSON.stringify({ type: 'error', message: 'Join room before mutating state' }));
      return;
    }
    const { connectionId: _cid, ...sender } = rawAtt;

    const state = this.loadState(this.roomId);
    const senderRole: 'gm' | 'player' = sender.role === 'gm' ? 'gm' : 'player';
    const perms = resolveEffectivePermissions(state, sender.peerId, senderRole);
    const denyPermission = (reason: string) => {
      ws.send(JSON.stringify({ type: 'error', message: reason } satisfies TableWsServerMessage));
    };

    switch (msg.type) {
      case 'permissions:set': {
        if (senderRole !== 'gm') {
          denyPermission('Only the Dungeon Master can change player permissions.');
          return;
        }
        const targetPeerId =
          msg.targetPeerId === '__default__' ? '__default__' : sanitizePeerId(msg.targetPeerId);
        if (!targetPeerId) return;
        const prevTarget = state.playerPermissions?.[targetPeerId] || DEFAULT_PLAYER_PERMISSIONS;
        const cleanPerms = sanitizePlayerPermissions(msg.permissions, prevTarget);
        state.playerPermissions = {
          ...(state.playerPermissions || {}),
          [targetPeerId]: cleanPerms,
        };
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast(
          {
            type: 'permissions:updated',
            playerPermissions: state.playerPermissions,
            fromPeerId: sender.peerId,
          },
          sender.peerId
        );
        break;
      }

      case 'map:update': {
        if (!perms.map) {
          denyPermission('You do not have permission to edit the battlemap or grid.');
          return;
        }
        const cleanPatch = sanitizeMapPatch(msg.patch);
        state.map = { ...state.map, ...cleanPatch };
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast({ type: 'map:updated', patch: cleanPatch, fromPeerId: sender.peerId }, sender.peerId);
        break;
      }

      case 'token:upsert': {
        const cleanTok = sanitizeToken(msg.token);
        if (!cleanTok) return;
        const idx = state.tokens.findIndex((t) => t.id === cleanTok.id);
        if (idx >= 0) {
          const existing = state.tokens[idx];
          if (senderRole !== 'gm') {
            if (existing.hiddenFromPlayers || existing.locked) {
              denyPermission('This token is locked or hidden by the DM.');
              return;
            }
            const isOwn = Boolean(existing.ownerPeerId && existing.ownerPeerId === sender.peerId);
            if (!perms.manageTokens && !(perms.moveOwnTokens && isOwn)) {
              denyPermission('You do not have permission to edit this token.');
              return;
            }
            const movedPosition =
              Math.hypot(cleanTok.x - existing.x, cleanTok.y - existing.y) > 0.5;
            if (movedPosition && state.combat.active && state.combat.lockOutOfTurn) {
              const activeEntry = state.combat.entries[state.combat.currentTurnIndex];
              if (!activeEntry || activeEntry.tokenId !== existing.id) {
                denyPermission('Wait for your turn — Turn-Based movement lock is active.');
                return;
              }
            }
            if (!perms.manageTokens) {
              state.tokens[idx] = {
                ...existing,
                name: cleanTok.name,
                x: cleanTok.x,
                y: cleanTok.y,
                shape: cleanTok.shape,
                borderColor: cleanTok.borderColor,
                imageUrl: cleanTok.imageUrl || existing.imageUrl,
                model3dId: cleanTok.model3dId,
                model3dUrl: cleanTok.model3dUrl,
                crop: cleanTok.imageUrl ? cleanTok.crop : existing.crop,
                hpCurrent: cleanTok.hpCurrent,
                hpMax: cleanTok.hpMax,
                elevationFt: cleanTok.elevationFt,
                rotation: cleanTok.rotation,
                conditions: cleanTok.conditions,
                stats5e: cleanTok.stats5e ?? existing.stats5e,
              };
            } else {
              state.tokens[idx] = {
                ...cleanTok,
                hiddenFromPlayers: existing.hiddenFromPlayers,
              };
            }
          } else {
            state.tokens[idx] = cleanTok;
          }
        } else {
          if (!perms.manageTokens) {
            denyPermission('You do not have permission to place new tokens.');
            return;
          }
          if (state.tokens.length >= MAX_TOKENS_PER_ROOM) return;
          state.tokens.push(
            senderRole === 'gm'
              ? cleanTok
              : { ...cleanTok, hiddenFromPlayers: false, ownerPeerId: cleanTok.ownerPeerId || sender.peerId }
          );
        }
        const savedTok = state.tokens.find((t) => t.id === cleanTok.id) || cleanTok;
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast({ type: 'token:upserted', token: savedTok, fromPeerId: sender.peerId }, sender.peerId);
        break;
      }

      case 'token:move': {
        if (!Number.isFinite(msg.x) || !Number.isFinite(msg.y)) return;
        const tok = state.tokens.find((t) => t.id === msg.tokenId);
        if (!tok) return;
        if (senderRole !== 'gm') {
          if (tok.locked || tok.hiddenFromPlayers) {
            denyPermission('This token cannot be moved right now.');
            return;
          }
          const isOwn = Boolean(tok.ownerPeerId && tok.ownerPeerId === sender.peerId);
          if (!perms.manageTokens && !(perms.moveOwnTokens && isOwn)) {
            denyPermission('You can only move tokens assigned to you.');
            return;
          }
          if (state.combat.active && state.combat.lockOutOfTurn) {
            const activeEntry = state.combat.entries[state.combat.currentTurnIndex];
            if (!activeEntry || activeEntry.tokenId !== tok.id) {
              denyPermission('Wait for your turn — Turn-Based movement lock is active.');
              return;
            }
          }
        }
        tok.x = Math.min(50000, Math.max(-50000, msg.x));
        tok.y = Math.min(50000, Math.max(-50000, msg.y));
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast(
          { type: 'token:moved', tokenId: tok.id, x: tok.x, y: tok.y, fromPeerId: sender.peerId },
          sender.peerId
        );
        break;
      }

      case 'token:delete': {
        if (!perms.manageTokens) {
          denyPermission('You do not have permission to remove tokens.');
          return;
        }
        const target = state.tokens.find((t) => t.id === msg.tokenId);
        if (target && senderRole !== 'gm' && (target.locked || target.hiddenFromPlayers)) {
          denyPermission('Locked or DM-hidden tokens can only be removed by the DM.');
          return;
        }
        const prev = state.tokens.length;
        state.tokens = state.tokens.filter((t) => t.id !== msg.tokenId);
        if (state.tokens.length !== prev) {
          state.version += 1;
          state.updatedAt = Date.now();
          this.saveState(state);
          this.broadcast({ type: 'token:deleted', tokenId: msg.tokenId, fromPeerId: sender.peerId }, sender.peerId);
        }
        break;
      }

      case 'prop:upsert': {
        if (!perms.map && !perms.manageTokens) {
          denyPermission('You do not have permission to place or edit map props.');
          return;
        }
        const cleanProp = sanitizeMapProp(msg.prop);
        if (!cleanProp) return;
        const idx = state.props.findIndex((p) => p.id === cleanProp.id);
        if (idx >= 0) {
          const existing = state.props[idx];
          if (senderRole !== 'gm' && (existing.locked || existing.hiddenFromPlayers)) {
            denyPermission('This prop is locked or hidden by the DM.');
            return;
          }
          state.props[idx] =
            senderRole === 'gm'
              ? cleanProp
              : { ...cleanProp, hiddenFromPlayers: existing.hiddenFromPlayers };
        } else {
          if (state.props.length >= MAX_PROPS_PER_ROOM) return;
          state.props.push(
            senderRole === 'gm' ? cleanProp : { ...cleanProp, hiddenFromPlayers: false }
          );
        }
        const savedProp = state.props.find((p) => p.id === cleanProp.id) || cleanProp;
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast({ type: 'prop:upserted', prop: savedProp, fromPeerId: sender.peerId }, sender.peerId);
        break;
      }

      case 'prop:delete': {
        if (!perms.map && !perms.manageTokens) {
          denyPermission('You do not have permission to delete map props.');
          return;
        }
        const targetProp = state.props.find((p) => p.id === msg.propId);
        if (targetProp && senderRole !== 'gm' && (targetProp.locked || targetProp.hiddenFromPlayers)) {
          denyPermission('Locked or DM-hidden props can only be removed by the DM.');
          return;
        }
        const prev = state.props.length;
        state.props = state.props.filter((p) => p.id !== msg.propId);
        if (state.props.length !== prev) {
          state.version += 1;
          state.updatedAt = Date.now();
          this.saveState(state);
          this.broadcast({ type: 'prop:deleted', propId: msg.propId, fromPeerId: sender.peerId }, sender.peerId);
        }
        break;
      }

      case 'pin:upsert': {
        if (!perms.pins) {
          denyPermission('You do not have permission to place or edit map pins.');
          return;
        }
        const cleanPin = sanitizePin(msg.pin);
        if (!cleanPin) return;
        const idx = state.pins.findIndex((p) => p.id === cleanPin.id);
        if (senderRole !== 'gm') {
          if (idx >= 0 && state.pins[idx].gmOnly) {
            denyPermission('GM-only pins cannot be modified by players.');
            return;
          }
          cleanPin.gmOnly = false;
        }
        if (idx >= 0) {
          state.pins[idx] = cleanPin;
        } else if (state.pins.length < MAX_PINS_PER_ROOM) {
          state.pins.push(cleanPin);
        } else {
          return;
        }
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast({ type: 'pin:upserted', pin: cleanPin, fromPeerId: sender.peerId }, sender.peerId);
        break;
      }

      case 'pin:delete': {
        if (!perms.pins) {
          denyPermission('You do not have permission to delete map pins.');
          return;
        }
        const targetPin = state.pins.find((p) => p.id === msg.pinId);
        if (targetPin && senderRole !== 'gm' && targetPin.gmOnly) {
          denyPermission('GM-only pins can only be deleted by the DM.');
          return;
        }
        const prev = state.pins.length;
        state.pins = state.pins.filter((p) => p.id !== msg.pinId);
        if (state.pins.length !== prev) {
          state.version += 1;
          state.updatedAt = Date.now();
          this.saveState(state);
          this.broadcast({ type: 'pin:deleted', pinId: msg.pinId, fromPeerId: sender.peerId }, sender.peerId);
        }
        break;
      }

      case 'drawing:add': {
        if (!perms.draw) {
          denyPermission('You do not have permission to draw on the battlemap.');
          return;
        }
        const cleanDrw = sanitizeDrawing(msg.drawing);
        if (!cleanDrw) return;
        cleanDrw.authorId = sender.peerId;
        if (!state.drawings.some((d) => d.id === cleanDrw.id)) {
          if (state.drawings.length >= MAX_DRAWINGS_PER_ROOM) {
            state.drawings.shift();
          }
          state.drawings.push(cleanDrw);
          state.version += 1;
          state.updatedAt = Date.now();
          this.saveState(state);
          this.broadcast({ type: 'drawing:added', drawing: cleanDrw, fromPeerId: sender.peerId }, sender.peerId);
        }
        break;
      }

      case 'drawing:undo': {
        if (!perms.draw) {
          denyPermission('You do not have permission to undo drawings.');
          return;
        }
        if (state.drawings.length === 0) return;
        const targetAuthor = senderRole === 'gm' ? msg.authorId : sender.peerId;
        if (targetAuthor) {
          const revIdx = [...state.drawings].reverse().findIndex((d) => d.authorId === targetAuthor);
          if (revIdx !== -1) state.drawings.splice(state.drawings.length - 1 - revIdx, 1);
          else return;
        } else {
          state.drawings.pop();
        }
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast({ type: 'drawing:replaced', drawings: state.drawings, fromPeerId: sender.peerId }, sender.peerId);
        break;
      }

      case 'drawing:erase': {
        if (!perms.draw && !perms.eraseAny) {
          denyPermission('You do not have permission to erase drawings.');
          return;
        }
        const ids = Array.isArray(msg.drawingIds)
          ? msg.drawingIds.filter((id): id is string => typeof id === 'string').slice(0, 120)
          : [];
        if (ids.length === 0) return;
        const idSet = new Set(ids);
        const canEraseAny = senderRole === 'gm' || perms.eraseAny;
        const prevLen = state.drawings.length;
        state.drawings = state.drawings.filter((d) => {
          if (!idSet.has(d.id)) return true;
          if (canEraseAny || d.authorId === sender.peerId) return false;
          return true;
        });
        if (state.drawings.length !== prevLen) {
          state.version += 1;
          state.updatedAt = Date.now();
          this.saveState(state);
          this.broadcast(
            { type: 'drawing:replaced', drawings: state.drawings, fromPeerId: sender.peerId },
            sender.peerId
          );
        }
        break;
      }

      case 'drawing:clear': {
        if (senderRole !== 'gm' && !perms.eraseAny) {
          denyPermission('Only the DM (or players granted full erase) can clear all drawings.');
          return;
        }
        state.drawings = [];
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast({ type: 'drawing:replaced', drawings: [], fromPeerId: sender.peerId }, sender.peerId);
        break;
      }

      case 'fog:toggle': {
        if (!perms.fog) {
          denyPermission('You do not have permission to control Fog of War.');
          return;
        }
        state.fogEnabled = Boolean(msg.enabled);
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast(
          { type: 'fog:updated', fogEnabled: state.fogEnabled, fogShapes: state.fogShapes, fromPeerId: sender.peerId },
          sender.peerId
        );
        break;
      }

      case 'fog:add': {
        if (!perms.fog) {
          denyPermission('You do not have permission to paint Fog of War.');
          return;
        }
        const cleanShape = sanitizeFogShape(msg.shape);
        if (!cleanShape) return;
        if (!state.fogShapes.some((s) => s.id === cleanShape.id)) {
          if (state.fogShapes.length >= MAX_FOG_SHAPES_PER_ROOM) {
            state.fogShapes.shift();
          }
          state.fogShapes.push(cleanShape);
          state.version += 1;
          state.updatedAt = Date.now();
          this.saveState(state);
          this.broadcast(
            { type: 'fog:updated', fogEnabled: state.fogEnabled, fogShapes: state.fogShapes, fromPeerId: sender.peerId },
            sender.peerId
          );
        }
        break;
      }

      case 'wall:upsert': {
        if (!perms.fog) {
          denyPermission('You do not have permission to edit walls or doors.');
          return;
        }
        const cleanWall = sanitizeWallSegment(msg.wall);
        if (!cleanWall) return;
        const idx = state.walls.findIndex((w) => w.id === cleanWall.id);
        if (idx >= 0) {
          state.walls[idx] = cleanWall;
        } else {
          if (state.walls.length >= MAX_WALLS_PER_ROOM) {
            state.walls.shift();
          }
          state.walls.push(cleanWall);
        }
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast({ type: 'wall:upserted', wall: cleanWall, fromPeerId: sender.peerId }, sender.peerId);
        break;
      }

      case 'wall:delete': {
        if (!perms.fog) {
          denyPermission('You do not have permission to delete walls or doors.');
          return;
        }
        const prev = state.walls.length;
        state.walls = state.walls.filter((w) => w.id !== msg.wallId);
        if (state.walls.length !== prev) {
          state.version += 1;
          state.updatedAt = Date.now();
          this.saveState(state);
          this.broadcast({ type: 'wall:deleted', wallId: msg.wallId, fromPeerId: sender.peerId }, sender.peerId);
        }
        break;
      }

      case 'wall:clear': {
        if (!perms.fog) {
          denyPermission('You do not have permission to clear walls.');
          return;
        }
        state.walls = [];
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast({ type: 'wall:cleared', fromPeerId: sender.peerId }, sender.peerId);
        break;
      }

      case 'vision:toggle': {
        if (!perms.fog) {
          denyPermission('You do not have permission to toggle dynamic sight.');
          return;
        }
        state.dynamicVision = Boolean(msg.enabled);
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast(
          { type: 'vision:toggled', dynamicVision: state.dynamicVision, fromPeerId: sender.peerId },
          sender.peerId
        );
        break;
      }

      case 'combat:update': {
        const incoming = sanitizeCombatState(msg.combat);
        if (senderRole !== 'gm') {
          const prevCombat = state.combat;
          if (!prevCombat.active || prevCombat.entries.length === 0) {
            denyPermission('Only the Dungeon Master can manage Turn-Based Mode.');
            return;
          }
          const activeEntry = prevCombat.entries[prevCombat.currentTurnIndex];
          const activeToken = activeEntry
            ? state.tokens.find((t) => t.id === activeEntry.tokenId)
            : undefined;
          if (!activeToken || activeToken.ownerPeerId !== sender.peerId) {
            denyPermission('Wait for your turn — only the DM or active turn owner can update combat.');
            return;
          }
          const nextEntries = prevCombat.entries.map((entry, idx) => {
            if (idx !== prevCombat.currentTurnIndex) return entry;
            const match = incoming.entries.find((e) => e.id === entry.id || e.tokenId === entry.tokenId);
            if (!match) return entry;
            return {
              ...entry,
              actionUsed: match.actionUsed,
              bonusUsed: match.bonusUsed,
              reactionUsed: match.reactionUsed,
            };
          });
          const advancedTurn = incoming.currentTurnIndex !== prevCombat.currentTurnIndex;
          if (advancedTurn && nextEntries.length > 0) {
            const expectedNext = (prevCombat.currentTurnIndex + 1) % nextEntries.length;
            const wrapped = expectedNext === 0;
            state.combat = {
              ...prevCombat,
              round: wrapped ? prevCombat.round + 1 : prevCombat.round,
              currentTurnIndex: expectedNext,
              entries: nextEntries.map((entry, idx) =>
                idx === expectedNext
                  ? { ...entry, actionUsed: false, bonusUsed: false, reactionUsed: false }
                  : entry
              ),
            };
          } else {
            state.combat = {
              ...prevCombat,
              entries: nextEntries,
            };
          }
        } else {
          state.combat = incoming;
        }
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast({ type: 'combat:updated', combat: state.combat, fromPeerId: sender.peerId }, sender.peerId);
        break;
      }

      case 'soundscape:update': {
        if (senderRole !== 'gm') {
          denyPermission('Only the Dungeon Master can control the party soundscape.');
          return;
        }
        const cleanSound = sanitizeSoundscapeState({
          ...msg.soundscape,
          updatedBy: sender.name || 'DM',
          updatedAt: Date.now(),
        });
        state.soundscape = cleanSound;
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast(
          { type: 'soundscape:updated', soundscape: cleanSound, fromPeerId: sender.peerId },
          sender.peerId
        );
        break;
      }

      case 'fog:clear': {
        if (!perms.fog) {
          denyPermission('You do not have permission to reset Fog of War.');
          return;
        }
        state.fogShapes = [];
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast(
          { type: 'fog:updated', fogEnabled: state.fogEnabled, fogShapes: [], fromPeerId: sender.peerId },
          sender.peerId
        );
        break;
      }

      case 'ping:emit': {
        if (!perms.ping) {
          denyPermission('You do not have permission to ping the map.');
          return;
        }
        if (!msg.ping) return;
        this.broadcast({ type: 'ping:emitted', ping: msg.ping, fromPeerId: sender.peerId }, sender.peerId, false);
        break;
      }

      case 'cursor:move': {
        if (!Number.isFinite(msg.x) || !Number.isFinite(msg.y)) return;
        this.broadcast(
          { type: 'cursor:moved', peerId: sender.peerId, x: msg.x, y: msg.y },
          sender.peerId,
          false
        );
        break;
      }

      case 'dice:roll': {
        const cleanRoll = sanitizeSharedRoll(msg.roll);
        if (!cleanRoll) return;
        if (!state.recentRolls.some((r) => r.id === cleanRoll.id)) {
          state.recentRolls = [cleanRoll, ...state.recentRolls].slice(0, 25);
          state.version += 1;
          state.updatedAt = Date.now();
          this.saveState(state);
          this.broadcast({ type: 'dice:rolled', roll: cleanRoll, fromPeerId: sender.peerId }, sender.peerId);
        }
        break;
      }

      case 'voice:state': {
        const nextJoined = Boolean(msg.voiceJoined);
        const nextMuted = Boolean(msg.micMuted);
        const nextChannel =
          msg.voiceChannel !== undefined
            ? sanitizeVoiceChannel(msg.voiceChannel)
            : sender.voiceChannel || 'main-hall';

        const structuralChange =
          sender.voiceJoined !== nextJoined ||
          sender.micMuted !== nextMuted ||
          sender.voiceChannel !== nextChannel;

        const updated: AttachedPeerSocketData = {
          ...sender,
          connectionId: sender.peerId,
          voiceJoined: nextJoined,
          micMuted: nextMuted,
          isSpeaking: Boolean(msg.isSpeaking),
          voiceChannel: nextChannel,
        };
        ws.serializeAttachment(updated);
        const { connectionId: _uCid, ...cleanUpdated } = updated;
        this.broadcast({ type: 'peer:updated', peer: cleanUpdated }, sender.peerId, structuralChange);
        break;
      }

      case 'voice:soundboard': {
        const channel = sanitizeVoiceChannel(msg.channel);
        const cueId = String(msg.cueId || '').slice(0, 32);
        const senderName = String(msg.senderName || 'Adventurer').slice(0, 40);
        if (!cueId) return;
        this.broadcast(
          {
            type: 'voice:soundboard',
            channel,
            cueId,
            senderName,
            fromPeerId: sender.peerId,
          },
          sender.peerId,
          false
        );
        break;
      }

      case 'webrtc:signal': {
        if (typeof msg.toPeerId !== 'string' || !msg.toPeerId.trim()) return;
        const toPeerId = msg.toPeerId.slice(0, 64);
        const cleanSignal = sanitizeWebRtcSignal(msg.signal);
        if (!cleanSignal) return;
        const payload = this.appendRecovery(
          {
            type: 'webrtc:signal',
            fromPeerId: sender.peerId,
            signal: cleanSignal,
          },
          { targetPeerId: toPeerId }
        );
        const serialized = JSON.stringify(payload);
        for (const sock of this.ctx.getWebSockets()) {
          if (sock === ws) continue;
          const targetAtt = sock.deserializeAttachment() as AttachedPeerSocketData | null;
          if (targetAtt?.peerId === toPeerId) {
            try {
              sock.send(serialized);
              break;
            } catch {
              // Skip stale socket and keep checking if a newer socket exists
            }
          }
        }
        break;
      }

      case 'template:upsert': {
        const cleanTpl = sanitizeSpellTemplate(msg.template);
        if (!cleanTpl) return;
        const idx = state.spellTemplates.findIndex((t) => t.id === cleanTpl.id);
        if (idx >= 0) {
          const existing = state.spellTemplates[idx];
          if (
            senderRole !== 'gm' &&
            !perms.manageTokens &&
            existing.ownerPeerId !== sender.peerId
          ) {
            denyPermission('You can only edit your own spell templates.');
            return;
          }
          state.spellTemplates[idx] = {
            ...cleanTpl,
            ownerPeerId: existing.ownerPeerId || sender.peerId,
          };
        } else {
          if (state.spellTemplates.length >= MAX_TEMPLATES_PER_ROOM) {
            state.spellTemplates.shift();
          }
          state.spellTemplates.push({
            ...cleanTpl,
            ownerPeerId: sender.peerId,
          });
        }
        const savedTpl = state.spellTemplates.find((t) => t.id === cleanTpl.id) || cleanTpl;
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast({ type: 'template:upserted', template: savedTpl, fromPeerId: sender.peerId }, sender.peerId);
        break;
      }

      case 'template:delete': {
        const existing = state.spellTemplates.find((t) => t.id === msg.templateId);
        if (!existing) return;
        if (
          senderRole !== 'gm' &&
          !perms.manageTokens &&
          existing.ownerPeerId !== sender.peerId
        ) {
          denyPermission('You can only remove your own spell templates.');
          return;
        }
        state.spellTemplates = state.spellTemplates.filter((t) => t.id !== msg.templateId);
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast({ type: 'template:deleted', templateId: msg.templateId, fromPeerId: sender.peerId }, sender.peerId);
        break;
      }

      case 'template:clear': {
        if (senderRole !== 'gm' && !perms.manageTokens) {
          denyPermission('Only the DM or token managers can clear all spell templates.');
          return;
        }
        state.spellTemplates = [];
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast({ type: 'template:cleared', fromPeerId: sender.peerId }, sender.peerId);
        break;
      }

      case 'chat:send': {
        const cleanChat = sanitizeChatMessage(msg.message);
        if (!cleanChat) return;
        const authoritativeChat = {
          ...cleanChat,
          senderPeerId: sender.peerId,
          senderName: sender.name || cleanChat.senderName,
          senderColor: sender.color || cleanChat.senderColor,
          senderRole,
        };
        if (authoritativeChat.recipientPeerId) {
          const payload = this.appendRecovery(
            {
              type: 'chat:sent',
              message: authoritativeChat,
              fromPeerId: sender.peerId,
            },
            { targetPeerId: authoritativeChat.recipientPeerId }
          );
          const serialized = JSON.stringify(payload);
          for (const sock of this.ctx.getWebSockets()) {
            if (sock === ws) continue;
            const targetAtt = sock.deserializeAttachment() as AttachedPeerSocketData | null;
            if (targetAtt?.peerId === authoritativeChat.recipientPeerId) {
              try {
                sock.send(serialized);
                break;
              } catch {
                // Skip stale socket
              }
            }
          }
        } else {
          if (!state.chatMessages.some((m) => m.id === authoritativeChat.id)) {
            state.chatMessages = [...state.chatMessages, authoritativeChat].slice(-MAX_CHAT_MESSAGES);
            state.version += 1;
            state.updatedAt = Date.now();
            this.saveState(state);
          }
          this.broadcast({ type: 'chat:sent', message: authoritativeChat, fromPeerId: sender.peerId }, sender.peerId);
        }
        break;
      }

      case 'handout:upsert': {
        if (senderRole !== 'gm' && !perms.pins) {
          denyPermission('Only the DM (or pin-permitted players) can create or present handouts.');
          return;
        }
        const cleanHandout = sanitizeHandout(msg.handout);
        if (!cleanHandout) return;
        const idx = state.handouts.findIndex((h) => h.id === cleanHandout.id);
        if (idx >= 0) {
          state.handouts[idx] = cleanHandout;
        } else {
          state.handouts = [cleanHandout, ...state.handouts].slice(0, MAX_HANDOUTS_PER_ROOM);
        }
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast({ type: 'handout:upserted', handout: cleanHandout, fromPeerId: sender.peerId }, sender.peerId);
        break;
      }

      case 'handout:delete': {
        if (senderRole !== 'gm' && !perms.pins) {
          denyPermission('Only the DM can remove party handouts.');
          return;
        }
        const prevLen = state.handouts.length;
        state.handouts = state.handouts.filter((h) => h.id !== msg.handoutId);
        if (state.handouts.length !== prevLen) {
          state.version += 1;
          state.updatedAt = Date.now();
          this.saveState(state);
          this.broadcast({ type: 'handout:deleted', handoutId: msg.handoutId, fromPeerId: sender.peerId }, sender.peerId);
        }
        break;
      }

      case 'fx:emit': {
        const cleanFx = sanitizeCombatFx(msg.fx);
        if (!cleanFx) return;
        this.broadcast({ type: 'fx:emitted', fx: cleanFx, fromPeerId: sender.peerId }, sender.peerId, false);
        break;
      }

      case 'room:import': {
        if (senderRole !== 'gm') {
          denyPermission('Only the Dungeon Master can load or import a full campaign snapshot.');
          return;
        }
        const imported = normalizeRoomState(msg.state, this.roomId);
        const nextState: TableRoomState = {
          ...imported,
          roomId: this.roomId,
          tokens: imported.tokens.slice(0, MAX_TOKENS_PER_ROOM),
          props: imported.props.slice(0, MAX_PROPS_PER_ROOM),
          pins: imported.pins.slice(0, MAX_PINS_PER_ROOM),
          spellTemplates: imported.spellTemplates.slice(0, MAX_TEMPLATES_PER_ROOM),
          drawings: imported.drawings.slice(0, MAX_DRAWINGS_PER_ROOM),
          walls: imported.walls.slice(0, MAX_WALLS_PER_ROOM),
          fogShapes: imported.fogShapes.slice(0, MAX_FOG_SHAPES_PER_ROOM),
          chatMessages: imported.chatMessages.filter((m) => !m.recipientPeerId).slice(-MAX_CHAT_MESSAGES),
          handouts: imported.handouts.slice(0, MAX_HANDOUTS_PER_ROOM),
          version: state.version + 1,
          updatedAt: Date.now(),
        };
        this.saveState(nextState);
        this.broadcast({ type: 'room:imported', state: nextState, fromPeerId: sender.peerId }, sender.peerId);
        break;
      }
    }
  }

  protected onWebSocketDisconnect(ws: WebSocket) {
    const att = ws.deserializeAttachment() as AttachedPeerSocketData | null;
    if (att?.peerId) {
      const stillActive = this.ctx.getWebSockets().some((other) => {
        if (other === ws) return false;
        const otherAtt = other.deserializeAttachment() as AttachedPeerSocketData | null;
        return otherAtt?.peerId === att.peerId;
      });
      if (!stillActive) {
        this.sockets.connections.delete(att.peerId);
        this.broadcast({ type: 'peer:left', peerId: att.peerId }, att.peerId);
      }
    }
    if (this.ctx.getWebSockets().length === 0) {
      void this.scheduleIdleSweep();
    }
  }

  async webSocketClose(ws: WebSocket, code: number) {
    try {
      const safeCode = code >= 1000 && code <= 4999 && code !== 1005 && code !== 1006 ? code : 1000;
      ws.close(safeCode, 'Connection closed');
    } catch {
      // Ignore already-closed or invalid-code close
    }
    this.onWebSocketDisconnect(ws);
  }

  async webSocketError(ws: WebSocket) {
    this.onWebSocketDisconnect(ws);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (
      request.method === 'OPTIONS' &&
      (url.pathname.startsWith('/api/') ||
        url.pathname.startsWith('/.well-known/') ||
        url.pathname === '/a2a' ||
        url.pathname === '/mcp')
    ) {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization, A2A-Version, X-A2A-Extensions, Mcp-Session-Id',
        },
      });
    }

    // 1. Health & Runtime Capabilities Probe
    if (url.pathname === '/api/health') {
      const coturnUrls = parseCsvUrls(env.COTURN_URLS);
      const coturnConfigured = Boolean(coturnUrls.length > 0 && env.COTURN_AUTH_SECRET);
      const cfTurnConfigured = Boolean(env.TURN_KEY_ID && env.TURN_KEY_API_TOKEN);
      const livekitConfigured = Boolean(
        env.LIVEKIT_URL && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET
      );

      return jsonResponse({
        ok: true,
        runtime: 'cloudflare-workers',
        edge: Boolean((request as unknown as { cf?: unknown }).cf),
        features: {
          durableObjects: true,
          cloudflareActors: true,
          webSocketHibernation: true,
          socketIoEnabled: false,
          streamRecovery: true,
          turnConfigured: cfTurnConfigured || coturnConfigured,
          cfTurnConfigured,
          coturnConfigured,
          livekitConfigured,
          assetStore: env.ARCANE_ASSETS ? 'r2' : 'actors-sqlite',
          geminiConfigured: Boolean(env.GEMINI_API_KEY?.trim()),
          workersAiConfigured: Boolean(env.AI),
          ikolBridgeConfigured: Boolean(
            env.IKOL_AI &&
              (env.IKOL_AI_SHARED_SECRET?.trim() || env.ARCANE_AI_SHARED_SECRET?.trim())
          ),
          ikolServiceBound: Boolean(env.IKOL_AI),
          ikolCoDmReady: Boolean(
            env.GEMINI_API_KEY?.trim() || env.AI || env.IKOL_AI
          ),
        },
      });
    }

    // 2. A2A Agent Discovery Card, Full Ikol Co-DM /a2a Server & External A2A Proxy
    if (
      url.pathname === '/.well-known/agent-card.json' ||
      url.pathname === '/.well-known/agent.json'
    ) {
      return jsonResponse(buildArcaneDiceAgentCard(url.origin), 200, {
        'Cache-Control': 'public, max-age=300',
      });
    }

    if (url.pathname === '/a2a' && request.method === 'POST') {
      const requestedRoom = url.searchParams.get('room');
      const roomId = requestedRoom ? sanitizeRoomId(requestedRoom) : null;
      let currentSnapshot = roomId ? getEdgeCachedSnapshot(roomId) : null;
      if (roomId && !currentSnapshot) {
        try {
          const roomStub = env.ARCANE_TABLE_ROOM.get(env.ARCANE_TABLE_ROOM.idFromName(roomId));
          await roomStub.setName(roomId);
          const snapRes = await roomStub.fetch(
            new Request(`https://table-room.internal/a2a-snapshot?room=${encodeURIComponent(roomId)}`, {
              method: 'GET',
            })
          );
          if (snapRes.ok) {
            const snapJson = (await snapRes.json()) as { snapshot?: DndTableSnapshot | null };
            if (snapJson.snapshot) {
              currentSnapshot = snapJson.snapshot;
              setEdgeCachedSnapshot(roomId, snapJson.snapshot);
            }
          }
        } catch {
          // Non-fatal fallback to message-embedded snapshot
        }
      }
      return handleEdgeA2ARequest(request, env, currentSnapshot, roomId);
    }

    // 2b. MCP Streamable HTTP adapter over the shared deterministic Command Kernel.
    if (url.pathname === '/mcp') {
      const requestedRoom = url.searchParams.get('room');
      const roomId = requestedRoom ? sanitizeRoomId(requestedRoom) : null;
      let mcpSnapshot = roomId ? getEdgeCachedSnapshot(roomId) : null;
      if (roomId && !mcpSnapshot) {
        try {
          const roomStub = env.ARCANE_TABLE_ROOM.get(env.ARCANE_TABLE_ROOM.idFromName(roomId));
          await roomStub.setName(roomId);
          const snapRes = await roomStub.fetch(
            new Request(`https://table-room.internal/a2a-snapshot?room=${encodeURIComponent(roomId)}`, {
              method: 'GET',
            })
          );
          if (snapRes.ok) {
            const snapJson = (await snapRes.json()) as { snapshot?: DndTableSnapshot | null };
            if (snapJson.snapshot) {
              mcpSnapshot = snapJson.snapshot;
              setEdgeCachedSnapshot(roomId, snapJson.snapshot);
            }
          }
        } catch {
          // Non-fatal
        }
      }
      return handleMcpRequest(request, env, mcpSnapshot, roomId);
    }

    if (url.pathname.startsWith('/api/a2a/equol/')) {
      const proxyRes = await handleEdgeEquolProxy(url.pathname, request);
      if (proxyRes) return proxyRes;
    }

    // 3. Cloudflare Realtime TURN + Coturn HMAC Ephemeral ICE Credentials
    if (url.pathname === '/api/rtc/ice-servers' && (request.method === 'GET' || request.method === 'POST')) {
      const iceServers: RTCIceServer[] = [];
      let cfTurnActive = false;
      let coturnActive = false;
      let peerId = url.searchParams.get('peerId') || 'arcane';

      if (request.method === 'POST') {
        try {
          const body = (await request.clone().json()) as { peerId?: string };
          if (body?.peerId) peerId = String(body.peerId).slice(0, 48);
        } catch {
          // Body may be empty
        }
      }

      if (env.TURN_KEY_ID && env.TURN_KEY_API_TOKEN) {
        try {
          const cfRes = await fetch(
            `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(env.TURN_KEY_ID)}/credentials/generate-ice-servers`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ ttl: 3600 }),
            }
          );
          if (cfRes.ok) {
            const payload = (await cfRes.json()) as { iceServers?: RTCIceServer[] };
            if (Array.isArray(payload.iceServers) && payload.iceServers.length > 0) {
              iceServers.push(...payload.iceServers);
              cfTurnActive = true;
            }
          }
        } catch {
          // Fall through cleanly to Coturn / Anycast STUN fallback
        }
      }

      const coturnUrls = parseCsvUrls(env.COTURN_URLS);
      if (coturnUrls.length > 0 && env.COTURN_AUTH_SECRET) {
        try {
          const coturnEntry = await generateCoturnIceServer({
            urls: coturnUrls,
            authSecret: env.COTURN_AUTH_SECRET,
            peerId,
            ttlSeconds: 3600,
          });
          iceServers.push(coturnEntry);
          coturnActive = true;
        } catch {
          // Ignore malformed Coturn secret
        }
      }

      iceServers.push({
        urls: [
          'stun:stun.cloudflare.com:3478',
          'stun:stun.l.google.com:19302',
        ],
      });

      return jsonResponse({
        iceServers,
        turnConfigured: cfTurnActive || coturnActive,
        cfTurnConfigured: cfTurnActive,
        coturnConfigured: coturnActive,
        livekitConfigured: Boolean(
          env.LIVEKIT_URL && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET
        ),
        provider: cfTurnActive
          ? coturnActive
            ? 'cloudflare-realtime-turn+coturn'
            : 'cloudflare-realtime-turn'
          : coturnActive
          ? 'coturn-hmac-rest'
          : 'public-stun',
        ttl: cfTurnActive || coturnActive ? 3600 : 300,
      });
    }

    // 3b. LiveKit SFU JWT Access Token Minting
    if (url.pathname === '/api/rtc/livekit-token' && request.method === 'POST') {
      const lkUrl = env.LIVEKIT_URL?.trim();
      const lkKey = env.LIVEKIT_API_KEY?.trim();
      const lkSecret = env.LIVEKIT_API_SECRET?.trim();
      if (!lkUrl || !lkKey || !lkSecret) {
        return jsonResponse({ ok: true, configured: false }, 200);
      }

      let body: Record<string, unknown> = {};
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return jsonResponse({ configured: true, error: 'Invalid JSON body' }, 400);
      }

      const roomId = sanitizeRoomId(body.roomId);
      const channel = sanitizeVoiceChannel(body.channel);
      const peerId = String(body.peerId || '')
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 64);
      const name = String(body.name || 'Adventurer').slice(0, 40);
      if (!peerId) {
        return jsonResponse({ configured: true, error: 'Missing peerId' }, 400);
      }

      const roomName = `${roomId}__${channel}`;
      const token = await mintLiveKitAccessToken({
        apiKey: lkKey,
        apiSecret: lkSecret,
        roomName,
        identity: peerId,
        participantName: name,
        ttlSeconds: 7200,
      });

      return jsonResponse({
        configured: true,
        url: lkUrl,
        token,
        roomName,
      });
    }

    // 4. Content-Addressed Media Asset Upload & Immutable CDN Retrieval (R2 or Actors SQLite)
    if (url.pathname === '/api/table/assets' && request.method === 'POST') {
      if (env.ARCANE_ASSETS) {
        const contentType = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        const isImage = ALLOWED_IMAGE_MIMES.has(contentType);
        const isModel = ALLOWED_MODEL_MIMES.has(contentType);
        if (!isImage && !isModel) {
          return jsonResponse({ error: 'Unsupported asset MIME type' }, 415);
        }
        const buf = await request.arrayBuffer();
        const maxBytes = isModel ? MAX_MODEL_ASSET_BYTES : MAX_IMAGE_ASSET_BYTES;
        if (buf.byteLength === 0 || buf.byteLength > maxBytes) {
          return jsonResponse({ error: isModel ? '3D model exceeds 5 MB size cap' : 'Asset exceeds 6 MB size cap' }, 413);
        }
        if (isModel && !isGlbBinaryMagic(buf)) {
          return jsonResponse({ error: 'Uploaded file is not a valid binary .glb model' }, 415);
        }
        const storedMime = isModel ? 'model/gltf-binary' : contentType;
        const assetId = await sha256Hex(buf);
        const existing = await env.ARCANE_ASSETS.head(assetId);
        if (!existing) {
          await env.ARCANE_ASSETS.put(assetId, buf, {
            httpMetadata: { contentType: storedMime, cacheControl: 'public, max-age=31536000, immutable' },
          });
        }
        return jsonResponse({
          assetId,
          url: `/api/table/assets/${assetId}`,
          bytes: buf.byteLength,
          mime: storedMime,
          storage: 'r2',
        });
      }

      const storeStub = env.ARCANE_ASSET_STORE.get(env.ARCANE_ASSET_STORE.idFromName('global-assets'));
      await storeStub.setName('global-assets');
      const res = await storeStub.fetch(
        new Request('https://asset-store.internal/upload', {
          method: 'POST',
          headers: request.headers,
          body: request.body,
        })
      );
      const out = new Response(res.body, res);
      out.headers.set('Access-Control-Allow-Origin', '*');
      return out;
    }

    if (url.pathname.startsWith('/api/table/assets/') && request.method === 'GET') {
      const assetId = url.pathname.slice('/api/table/assets/'.length);
      if (!/^[a-f0-9]{16,64}$/.test(assetId)) {
        return new Response('Invalid asset ID', { status: 400 });
      }
      if (env.ARCANE_ASSETS) {
        const obj = await env.ARCANE_ASSETS.get(assetId);
        if (!obj) return new Response('Not found', { status: 404 });
        return new Response(obj.body, {
          status: 200,
          headers: {
            'Content-Type': obj.httpMetadata?.contentType || 'image/webp',
            'Cache-Control': 'public, max-age=31536000, immutable',
            'Access-Control-Allow-Origin': '*',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }
      const storeStub = env.ARCANE_ASSET_STORE.get(env.ARCANE_ASSET_STORE.idFromName('global-assets'));
      await storeStub.setName('global-assets');
      const res = await storeStub.fetch(new Request(`https://asset-store.internal/${assetId}`, { method: 'GET' }));
      const out = new Response(res.body, res);
      out.headers.set('Access-Control-Allow-Origin', '*');
      return out;
    }

    // 4b. DM Party Invite Code Directory Actor Routing (/api/party/*)
    if (url.pathname.startsWith('/api/party/')) {
      const dirStub = env.ARCANE_PARTY_DIR.get(env.ARCANE_PARTY_DIR.idFromName('global-party-directory'));
      await dirStub.setName('global-party-directory');
      const subPath = url.pathname.slice('/api/party/'.length);
      let mappedPath = subPath;
      if (
        request.method === 'GET' &&
        !subPath.startsWith('by-room/') &&
        !subPath.startsWith('resolve/')
      ) {
        mappedPath = `resolve/${subPath}`;
      }
      const res = await dirStub.fetch(
        new Request(`https://party-dir.internal/${mappedPath}`, {
          method: request.method,
          headers: request.headers,
          body: request.method === 'POST' ? request.body : undefined,
        })
      );
      const out = new Response(res.body, res);
      out.headers.set('Access-Control-Allow-Origin', '*');
      return out;
    }

    // 5. Sharded Room Actor Routing (/ws/table WebSocket & HTTP /snapshot)
    if (url.pathname === '/ws/table' || url.pathname.startsWith('/ws/table/')) {
      const roomId = sanitizeRoomId(url.searchParams.get('room'));
      const roomStub = env.ARCANE_TABLE_ROOM.get(env.ARCANE_TABLE_ROOM.idFromName(roomId));
      await roomStub.setName(roomId);
      return roomStub.fetch(request);
    }

    // 5b. A2A Table State & Events Bridge (prevents SPA HTML fallback / 405 on Edge)
    if (url.pathname === '/api/a2a/table-events' && request.method === 'GET') {
      return new Response('event: edge-ready\ndata: {"ok":true,"mode":"edge"}\n\n', {
        status: 200,
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          'Access-Control-Allow-Origin': '*',
        },
      });
    }

    if (url.pathname === '/api/a2a/table-state') {
      const requestedRoom = url.searchParams.get('room');
      if (!requestedRoom) {
        return jsonResponse({ snapshot: null, activeBrowsers: 0 }, 200);
      }
      const roomId = sanitizeRoomId(requestedRoom);
      const roomStub = env.ARCANE_TABLE_ROOM.get(env.ARCANE_TABLE_ROOM.idFromName(roomId));
      await roomStub.setName(roomId);
      if (request.method === 'POST') {
        const clonedBody = await request.text();
        try {
          const parsed = JSON.parse(clonedBody) as { snapshot?: DndTableSnapshot };
          if (parsed?.snapshot) {
            setEdgeCachedSnapshot(roomId, parsed.snapshot);
          }
        } catch {
          // Let DO validate malformed JSON
        }
        const res = await roomStub.fetch(
          new Request(`https://table-room.internal/a2a-snapshot?room=${encodeURIComponent(roomId)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: clonedBody,
          })
        );
        return res;
      }
      if (request.method === 'GET') {
        return roomStub.fetch(
          new Request(`https://table-room.internal/a2a-snapshot?room=${encodeURIComponent(roomId)}`, {
            method: 'GET',
          })
        );
      }
    }

    // 6. Serve Static Vite SPA Assets (with automatic single-page-application fallback)
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not Found', { status: 404 });
  },
};
