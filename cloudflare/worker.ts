import { Actor, type ActorConfiguration } from '@cloudflare/actors';
import { buildArcaneDiceAgentCard } from '../src/a2a/dndSchema';
import {
  generateCoturnIceServer,
  mintLiveKitAccessToken,
  parseCsvUrls,
} from '../src/table/rtcAuth';
import type {
  TableParticipant,
  TableRoomState,
  TableWsClientMessage,
  TableWsServerMessage,
} from '../src/table/types';
import {
  ALLOWED_IMAGE_MIMES,
  createDefaultRoomState,
  MAX_IMAGE_ASSET_BYTES,
  sanitizeDrawing,
  sanitizeFogShape,
  sanitizeMapPatch,
  sanitizePin,
  sanitizeRoomId,
  sanitizeSharedRoll,
  sanitizeToken,
  sanitizeVoiceChannel,
  sanitizeWebRtcSignal,
} from '../src/table/validation';

export interface Env {
  ASSETS: Fetcher;
  ARCANE_TABLE_ROOM: DurableObjectNamespace<ArcaneTableRoomDO>;
  ARCANE_ASSET_STORE: DurableObjectNamespace<ArcaneAssetDO>;
  ARCANE_ASSETS?: R2Bucket;
  TURN_KEY_ID?: string;
  TURN_KEY_API_TOKEN?: string;
  COTURN_URLS?: string;
  COTURN_AUTH_SECRET?: string;
  LIVEKIT_URL?: string;
  LIVEKIT_API_KEY?: string;
  LIVEKIT_API_SECRET?: string;
  GEMINI_API_KEY?: string;
}

const MAX_TOKENS_PER_ROOM = 250;
const MAX_PINS_PER_ROOM = 250;
const MAX_DRAWINGS_PER_ROOM = 400;
const MAX_FOG_SHAPES_PER_ROOM = 500;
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

function jsonResponse(body: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, A2A-Version, X-A2A-Extensions',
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
      if (!ALLOWED_IMAGE_MIMES.has(contentType)) {
        return jsonResponse({ error: 'Unsupported image MIME type' }, 415);
      }

      const buf = await request.arrayBuffer();
      if (buf.byteLength === 0 || buf.byteLength > MAX_IMAGE_ASSET_BYTES) {
        return jsonResponse({ error: 'Asset exceeds 6 MB size cap' }, 413);
      }

      const assetId = await sha256Hex(buf);
      this.ctx.storage.sql.exec(
        `INSERT OR IGNORE INTO table_assets (id, mime, bytes, created_at) VALUES (?, ?, ?, ?)`,
        assetId,
        contentType,
        new Uint8Array(buf),
        Date.now()
      );

      return jsonResponse({
        assetId,
        url: `/api/table/assets/${assetId}`,
        bytes: buf.byteLength,
        mime: contentType,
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

/**
 * Cloudflare Actor representing one isolated Arcane Table room with Hibernatable WebSockets,
 * SQLite schema migrations, WebRTC signaling relay, and scheduled maintenance alarms.
 */
export class ArcaneTableRoomDO extends Actor<Env> {
  private cachedState: TableRoomState | null = null;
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
          this.cachedState = parsed;
          return parsed;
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

  protected async onRequest(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const roomFromQuery = sanitizeRoomId(url.searchParams.get('room') || this.name || this.roomId);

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
      const peerId = String(msg.peer?.peerId || '').slice(0, 64);
      if (!peerId) {
        ws.send(JSON.stringify({ type: 'error', message: 'Missing peerId on room:join' }));
        return;
      }

      const state = this.loadState(reqRoomId);
      const existingPeers = this.getConnectedPeers();

      // Hydrate brand-new empty room if client brought custom local state
      if (
        existingPeers.length === 0 &&
        state.tokens.length === 0 &&
        state.pins.length === 0 &&
        !state.map.imageUrl &&
        msg.initialState
      ) {
        const sanitizedTokens = Array.isArray(msg.initialState.tokens)
          ? msg.initialState.tokens
              .map(sanitizeToken)
              .filter((t): t is NonNullable<typeof t> => Boolean(t))
              .slice(0, MAX_TOKENS_PER_ROOM)
          : [];
        const sanitizedPins = Array.isArray(msg.initialState.pins)
          ? msg.initialState.pins
              .map(sanitizePin)
              .filter((p): p is NonNullable<typeof p> => Boolean(p))
              .slice(0, MAX_PINS_PER_ROOM)
          : [];
        const mapPatch = sanitizeMapPatch(msg.initialState.map);
        const hydrated: TableRoomState = {
          ...state,
          map: { ...state.map, ...mapPatch },
          tokens: sanitizedTokens,
          pins: sanitizedPins,
          fogEnabled: Boolean(msg.initialState.fogEnabled),
          updatedAt: Date.now(),
        };
        this.saveState(hydrated);
      }

      const profile: TableParticipant = {
        peerId,
        name: String(msg.peer?.name || 'Adventurer').slice(0, 40),
        color: String(msg.peer?.color || '#dfc088').slice(0, 24),
        role: msg.peer?.role === 'gm' ? 'gm' : 'player',
        voiceJoined: Boolean(msg.peer?.voiceJoined),
        micMuted: Boolean(msg.peer?.micMuted),
        isSpeaking: Boolean(msg.peer?.isSpeaking),
        voiceChannel: sanitizeVoiceChannel(msg.peer?.voiceChannel),
        cursor: null,
      };

      const attached: AttachedPeerSocketData = {
        ...profile,
        connectionId: peerId,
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

    switch (msg.type) {
      case 'map:update': {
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
          state.tokens[idx] = cleanTok;
        } else if (state.tokens.length < MAX_TOKENS_PER_ROOM) {
          state.tokens.push(cleanTok);
        } else {
          return;
        }
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast({ type: 'token:upserted', token: cleanTok, fromPeerId: sender.peerId }, sender.peerId);
        break;
      }

      case 'token:move': {
        if (!Number.isFinite(msg.x) || !Number.isFinite(msg.y)) return;
        const tok = state.tokens.find((t) => t.id === msg.tokenId);
        if (!tok) return;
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

      case 'pin:upsert': {
        const cleanPin = sanitizePin(msg.pin);
        if (!cleanPin) return;
        const idx = state.pins.findIndex((p) => p.id === cleanPin.id);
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
        const cleanDrw = sanitizeDrawing(msg.drawing);
        if (!cleanDrw) return;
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
        if (state.drawings.length === 0) return;
        if (msg.authorId) {
          const revIdx = [...state.drawings].reverse().findIndex((d) => d.authorId === msg.authorId);
          if (revIdx !== -1) state.drawings.splice(state.drawings.length - 1 - revIdx, 1);
        } else {
          state.drawings.pop();
        }
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast({ type: 'drawing:replaced', drawings: state.drawings, fromPeerId: sender.peerId }, sender.peerId);
        break;
      }

      case 'drawing:clear': {
        state.drawings = [];
        state.version += 1;
        state.updatedAt = Date.now();
        this.saveState(state);
        this.broadcast({ type: 'drawing:replaced', drawings: [], fromPeerId: sender.peerId }, sender.peerId);
        break;
      }

      case 'fog:toggle': {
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

      case 'fog:clear': {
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
          const targetAtt = sock.deserializeAttachment() as AttachedPeerSocketData | null;
          if (targetAtt?.peerId === toPeerId) {
            try {
              sock.send(serialized);
            } catch {
              // Ignore closed target socket
            }
            break;
          }
        }
        break;
      }
    }
  }

  protected onWebSocketDisconnect(ws: WebSocket) {
    const att = ws.deserializeAttachment() as AttachedPeerSocketData | null;
    if (att?.peerId) {
      this.sockets.connections.delete(att.peerId);
      this.broadcast({ type: 'peer:left', peerId: att.peerId }, att.peerId);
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
        url.pathname === '/a2a')
    ) {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, A2A-Version, X-A2A-Extensions',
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
          geminiConfigured: Boolean(env.GEMINI_API_KEY),
        },
      });
    }

    // 2. A2A Agent Discovery Card & Edge JSON-RPC Endpoint
    if (
      url.pathname === '/.well-known/agent-card.json' ||
      url.pathname === '/.well-known/agent.json'
    ) {
      return jsonResponse(buildArcaneDiceAgentCard(url.origin), 200, {
        'Cache-Control': 'public, max-age=300',
      });
    }

    if (url.pathname === '/a2a' && request.method === 'POST') {
      const rpc = (await request.json().catch(() => null)) as Record<string, any> | null;
      if (!rpc || rpc.jsonrpc !== '2.0' || typeof rpc.method !== 'string') {
        return jsonResponse(
          { jsonrpc: '2.0', id: rpc?.id ?? null, error: { code: -32600, message: 'Invalid JSON-RPC request' } },
          400
        );
      }
      if (rpc.method !== 'message/send' && rpc.method !== 'tasks/send' && rpc.method !== 'SendMessage') {
        return jsonResponse(
          { jsonrpc: '2.0', id: rpc.id ?? null, error: { code: -32601, message: `Method not found: ${rpc.method}` } },
          404
        );
      }
      const message = rpc.params?.message || { parts: [{ kind: 'text', text: '' }] };
      const text = (Array.isArray(message.parts) ? message.parts : [])
        .map((p: any) => (typeof p?.text === 'string' ? p.text : ''))
        .filter(Boolean)
        .join('\n')
        .trim();
      const taskId = message.taskId || crypto.randomUUID();
      const contextId = message.contextId || crypto.randomUUID();
      const action = /\b(roll|پرتاب|تاس)\b/i.test(text) ? 'roll-requested' : 'context-ready';
      const responseText =
        action === 'roll-requested'
          ? 'A roll request is ready for the active Arcane Table room.'
          : 'Arcane Dice & Arcane Table Actors are online at Cloudflare Edge.';

      return jsonResponse({
        jsonrpc: '2.0',
        id: rpc.id ?? null,
        result: {
          id: taskId,
          contextId,
          status: { state: 'completed', timestamp: new Date().toISOString() },
          artifacts: [
            {
              artifactId: `artifact_${taskId}`,
              parts: [
                { kind: 'text', text: responseText },
                { kind: 'data', data: { action, query: text, provider: 'arcane-dice-actors' } },
              ],
            },
          ],
        },
      });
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
        return jsonResponse(
          { configured: false, error: 'LiveKit SFU is not configured at Edge.' },
          501
        );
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
        if (!ALLOWED_IMAGE_MIMES.has(contentType)) {
          return jsonResponse({ error: 'Unsupported image MIME type' }, 415);
        }
        const buf = await request.arrayBuffer();
        if (buf.byteLength === 0 || buf.byteLength > MAX_IMAGE_ASSET_BYTES) {
          return jsonResponse({ error: 'Asset exceeds 6 MB size cap' }, 413);
        }
        const assetId = await sha256Hex(buf);
        const existing = await env.ARCANE_ASSETS.head(assetId);
        if (!existing) {
          await env.ARCANE_ASSETS.put(assetId, buf, {
            httpMetadata: { contentType, cacheControl: 'public, max-age=31536000, immutable' },
          });
        }
        return jsonResponse({
          assetId,
          url: `/api/table/assets/${assetId}`,
          bytes: buf.byteLength,
          mime: contentType,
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

    // 5. Sharded Room Actor Routing (/ws/table WebSocket & HTTP /snapshot)
    if (url.pathname === '/ws/table' || url.pathname.startsWith('/ws/table/')) {
      const roomId = sanitizeRoomId(url.searchParams.get('room'));
      const roomStub = env.ARCANE_TABLE_ROOM.get(env.ARCANE_TABLE_ROOM.idFromName(roomId));
      await roomStub.setName(roomId);
      return roomStub.fetch(request);
    }

    // 6. Serve Static Vite SPA Assets (with automatic single-page-application fallback)
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not Found', { status: 404 });
  },
};
