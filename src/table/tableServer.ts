import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import express, { type Router } from 'express';
import type { Server as HttpServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { WebSocketServer, WebSocket } from 'ws';
import {
  generateCoturnIceServer,
  mintLiveKitAccessToken,
  parseCsvUrls,
} from './rtcAuth';
import type {
  PartyMemberSummary,
  PartySummary,
  TableParticipant,
  TableRoomState,
  TableWsClientMessage,
  TableWsServerMessage,
} from './types';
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
} from './validation';

function sha256HexSync(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

interface ConnectedClient {
  ws: WebSocket;
  peerId: string;
  roomId: string;
  isAlive: boolean;
}

interface RecoveryEventEntry {
  seq: number;
  targetPeerId?: string;
  excludePeerId?: string;
  payload: TableWsServerMessage;
}

interface RoomRecord {
  state: TableRoomState;
  peers: Map<string, { client: ConnectedClient; profile: TableParticipant }>;
  ownerDmTokenHash?: string;
  fallbackOwnerPeerId?: string;
  initialized: boolean;
  lastActiveAt: number;
  nextSeq: number;
  recoveryLog: RecoveryEventEntry[];
}

interface StoredAsset {
  mime: string;
  data: Buffer;
  createdAt: number;
}

const MAX_ROOMS = 80;
const MAX_PEERS_PER_ROOM = 40;
const MAX_TOKENS_PER_ROOM = 250;
const MAX_PROPS_PER_ROOM = 200;
const MAX_PINS_PER_ROOM = 250;
const MAX_DRAWINGS_PER_ROOM = 400;
const MAX_WALLS_PER_ROOM = 600;
const MAX_FOG_SHAPES_PER_ROOM = 500;
const MAX_TEMPLATES_PER_ROOM = 40;
const MAX_CHAT_MESSAGES = 120;
const MAX_HANDOUTS_PER_ROOM = 60;
const MAX_ASSETS = 140;
const MAX_RECOVERY_EVENTS = 120;
const WS_PATH = '/ws/table';

const rooms = new Map<string, RoomRecord>();
const assets = new Map<string, StoredAsset>();

interface DbPartyRow {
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

interface DbPartyMemberRow {
  code: string;
  peer_id: string;
  name: string;
  role: string;
  kicked: number;
  joined_at: number;
}

let partyDbInstance: DatabaseSync | null = null;

function getPartyDb(): DatabaseSync {
  if (partyDbInstance) return partyDbInstance;
  const dbPath =
    process.env.ARCANE_PARTY_DB_PATH ||
    path.join(os.tmpdir(), 'arcane-dice-table-parties.sqlite');
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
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
      PRIMARY KEY (code, peer_id),
      FOREIGN KEY (code) REFERENCES parties(code) ON DELETE CASCADE ON UPDATE CASCADE
    );
    CREATE TABLE IF NOT EXISTS room_owners (
      room_id TEXT PRIMARY KEY,
      dm_token_hash TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);
  partyDbInstance = db;
  return db;
}

function buildPartySummaryFromDb(db: DatabaseSync, row: DbPartyRow): PartySummary {
  const memberRows = db
    .prepare(
      `SELECT code, peer_id, name, role, kicked, joined_at
       FROM party_members
       WHERE code = ? AND kicked = 0
       ORDER BY joined_at ASC`
    )
    .all(row.code) as unknown as DbPartyMemberRow[];

  const members: PartyMemberSummary[] = memberRows.map((m) => ({
    peerId: m.peer_id,
    name: m.name,
    role: m.role === 'gm' ? 'gm' : 'player',
    joinedAt: m.joined_at,
  }));

  return {
    code: row.code,
    formattedCode: formatPartyCode(row.code),
    roomId: row.room_id,
    title: row.title,
    hostPeerId: row.host_peer_id,
    hostName: row.host_name,
    locked: Boolean(row.locked),
    maxPlayers: row.max_players,
    memberCount: members.length,
    members,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function getPartyByCode(code: string): DbPartyRow | undefined {
  const db = getPartyDb();
  return db.prepare(`SELECT * FROM parties WHERE code = ? LIMIT 1`).get(code) as unknown as
    | DbPartyRow
    | undefined;
}

function getPartyByRoomId(roomId: string): DbPartyRow | undefined {
  const db = getPartyDb();
  return db.prepare(`SELECT * FROM parties WHERE room_id = ? LIMIT 1`).get(roomId) as unknown as
    | DbPartyRow
    | undefined;
}

function getRoomOwnerHash(roomId: string): string {
  const db = getPartyDb();
  const row = db
    .prepare(`SELECT dm_token_hash FROM room_owners WHERE room_id = ? LIMIT 1`)
    .get(roomId) as { dm_token_hash?: string } | undefined;
  return typeof row?.dm_token_hash === 'string' ? row.dm_token_hash : '';
}

function claimRoomOwnerHash(roomId: string, dmTokenHash: string): void {
  const db = getPartyDb();
  db.prepare(
    `INSERT OR IGNORE INTO room_owners (room_id, dm_token_hash, updated_at) VALUES (?, ?, ?)`
  ).run(roomId, dmTokenHash, Date.now());
}

function isMemberKicked(code: string, peerId: string): boolean {
  const db = getPartyDb();
  const row = db
    .prepare(`SELECT kicked FROM party_members WHERE code = ? AND peer_id = ? LIMIT 1`)
    .get(code, peerId) as unknown as { kicked: number } | undefined;
  return Boolean(row && row.kicked === 1);
}

function upsertPartyMember(
  code: string,
  peerId: string,
  name: string,
  role: 'gm' | 'player'
): void {
  const db = getPartyDb();
  db.prepare(
    `INSERT INTO party_members (code, peer_id, name, role, kicked, joined_at)
     VALUES (?, ?, ?, ?, 0, ?)
     ON CONFLICT(code, peer_id) DO UPDATE SET
       name = excluded.name,
       role = excluded.role`
  ).run(code, peerId, name, role, Date.now());
}

function rememberAsset(id: string, entry: StoredAsset) {
  if (assets.has(id)) {
    assets.delete(id);
  } else if (assets.size >= MAX_ASSETS) {
    const oldest = assets.keys().next().value;
    if (oldest) assets.delete(oldest);
  }
  assets.set(id, entry);
}

function getOrCreateRoom(roomId: string): RoomRecord {
  const existing = rooms.get(roomId);
  if (existing) {
    existing.lastActiveAt = Date.now();
    return existing;
  }

  if (rooms.size >= MAX_ROOMS) {
    let oldestKey: string | null = null;
    let oldestTime = Infinity;
    for (const [key, rec] of rooms.entries()) {
      if (rec.peers.size === 0 && rec.lastActiveAt < oldestTime) {
        oldestTime = rec.lastActiveAt;
        oldestKey = key;
      }
    }
    if (oldestKey) rooms.delete(oldestKey);
  }

  const state: TableRoomState = createDefaultRoomState(roomId);
  const storedOwnerHash = getRoomOwnerHash(roomId);

  const created: RoomRecord = {
    state,
    peers: new Map(),
    ownerDmTokenHash: storedOwnerHash || undefined,
    initialized: false,
    lastActiveAt: Date.now(),
    nextSeq: 0,
    recoveryLog: [],
  };
  rooms.set(roomId, created);
  return created;
}

function sendJson(ws: WebSocket, payload: TableWsServerMessage) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function appendRecovery(
  room: RoomRecord,
  payload: TableWsServerMessage,
  opts?: { targetPeerId?: string; excludePeerId?: string }
): TableWsServerMessage {
  room.nextSeq += 1;
  const withSeq = { ...payload, seq: room.nextSeq } as TableWsServerMessage;
  room.recoveryLog.push({
    seq: room.nextSeq,
    targetPeerId: opts?.targetPeerId,
    excludePeerId: opts?.excludePeerId,
    payload: withSeq,
  });
  if (room.recoveryLog.length > MAX_RECOVERY_EVENTS) {
    room.recoveryLog.shift();
  }
  return withSeq;
}

function broadcastToRoom(
  room: RoomRecord,
  payload: TableWsServerMessage,
  excludePeerId?: string,
  trackRecovery = true
) {
  const outbound = trackRecovery ? appendRecovery(room, payload, { excludePeerId }) : payload;
  const serialized = JSON.stringify(outbound);
  for (const [peerId, entry] of room.peers.entries()) {
    if (excludePeerId && peerId === excludePeerId) continue;
    if (entry.client.ws.readyState === WebSocket.OPEN) {
      entry.client.ws.send(serialized);
    }
  }
}

function broadcastPartyMetaToRoom(roomId: string, party: PartySummary) {
  const room = rooms.get(roomId);
  if (!room) return;
  broadcastToRoom(room, { type: 'party:meta', party }, undefined, false);
}

function kickPeerFromActiveRoom(roomId: string, targetPeerId: string, reason: string) {
  const room = rooms.get(roomId);
  if (!room) return;
  const entry = room.peers.get(targetPeerId);
  if (entry) {
    sendJson(entry.client.ws, { type: 'party:kicked', reason });
    try {
      entry.client.ws.close(4003, reason);
    } catch {
      // Ignore close error
    }
    room.peers.delete(targetPeerId);
    broadcastToRoom(room, { type: 'peer:left', peerId: targetPeerId });
  }
}

export function createTableApiRouter(): Router {
  const router = express.Router();

  router.get('/api/health', (_req, res) => {
    const coturnUrls = parseCsvUrls(process.env.COTURN_URLS);
    const coturnConfigured = Boolean(coturnUrls.length > 0 && process.env.COTURN_AUTH_SECRET);
    const cfTurnConfigured = Boolean(process.env.TURN_KEY_ID && process.env.TURN_KEY_API_TOKEN);
    const livekitConfigured = Boolean(
      process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET
    );

    res.json({
      ok: true,
      runtime: 'node-express',
      features: {
        durableObjects: false,
        webSocketHibernation: false,
        socketIoEnabled: true,
        streamRecovery: true,
        turnConfigured: cfTurnConfigured || coturnConfigured,
        cfTurnConfigured,
        coturnConfigured,
        livekitConfigured,
        assetStore: 'node-lru',
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
        ikolCoDmReady: Boolean(process.env.GEMINI_API_KEY?.trim()),
      },
    });
  });

  const handleIceServers = async (req: express.Request, res: express.Response) => {
    const turnKeyId = process.env.TURN_KEY_ID;
    const turnToken = process.env.TURN_KEY_API_TOKEN;
    const coturnUrls = parseCsvUrls(process.env.COTURN_URLS);
    const coturnSecret = process.env.COTURN_AUTH_SECRET;
    const peerId = String(req.body?.peerId || req.query?.peerId || 'arcane').slice(0, 48);

    const iceServers: RTCIceServer[] = [];
    let cfTurnActive = false;
    let coturnActive = false;

    if (turnKeyId && turnToken) {
      try {
        const cfRes = await fetch(
          `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(turnKeyId)}/credentials/generate-ice-servers`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${turnToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ ttl: 3600 }),
          }
        );
        if (cfRes.ok) {
          const data = (await cfRes.json()) as { iceServers?: RTCIceServer[] };
          if (Array.isArray(data.iceServers) && data.iceServers.length > 0) {
            iceServers.push(...data.iceServers);
            cfTurnActive = true;
          }
        }
      } catch {
        // Fall through cleanly to Coturn / public STUN
      }
    }

    if (coturnUrls.length > 0 && coturnSecret) {
      try {
        const coturnEntry = await generateCoturnIceServer({
          urls: coturnUrls,
          authSecret: coturnSecret,
          peerId,
          ttlSeconds: 3600,
        });
        iceServers.push(coturnEntry);
        coturnActive = true;
      } catch {
        // Ignore invalid HMAC input cleanly
      }
    }

    iceServers.push({
      urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'],
    });

    return res.json({
      iceServers,
      turnConfigured: cfTurnActive || coturnActive,
      cfTurnConfigured: cfTurnActive,
      coturnConfigured: coturnActive,
      livekitConfigured: Boolean(
        process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET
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
  };

  router.get('/api/rtc/ice-servers', handleIceServers);
  router.post('/api/rtc/ice-servers', handleIceServers);

  router.post('/api/rtc/livekit-token', async (req, res) => {
    const lkUrl = process.env.LIVEKIT_URL?.trim();
    const lkKey = process.env.LIVEKIT_API_KEY?.trim();
    const lkSecret = process.env.LIVEKIT_API_SECRET?.trim();

    if (!lkUrl || !lkKey || !lkSecret) {
      return res.status(200).json({
        ok: true,
        configured: false,
      });
    }

    const roomId = sanitizeRoomId(req.body?.roomId);
    const channel = sanitizeVoiceChannel(req.body?.channel);
    const peerId = String(req.body?.peerId || '')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 64);
    const name = String(req.body?.name || 'Adventurer').slice(0, 40);

    if (!peerId) {
      return res.status(400).json({ configured: true, error: 'Missing peerId' });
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

    return res.json({
      configured: true,
      url: lkUrl,
      token,
      roomName,
    });
  });

  router.post(
    '/api/table/assets',
    express.raw({
      type: ['image/*', 'model/gltf-binary', 'application/octet-stream'],
      limit: MAX_IMAGE_ASSET_BYTES,
    }),
    (req, res) => {
      const contentType = String(req.headers['content-type'] || '')
        .split(';')[0]
        .trim()
        .toLowerCase();

      const isImage = ALLOWED_IMAGE_MIMES.has(contentType);
      const isModel = ALLOWED_MODEL_MIMES.has(contentType);
      if (!isImage && !isModel) {
        return res.status(415).json({ error: 'Unsupported asset MIME type' });
      }

      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const maxBytes = isModel ? MAX_MODEL_ASSET_BYTES : MAX_IMAGE_ASSET_BYTES;
      if (buf.byteLength === 0 || buf.byteLength > maxBytes) {
        return res.status(413).json({
          error: isModel
            ? '3D model must be between 1 byte and 5 MB'
            : 'Asset must be between 1 byte and 6 MB',
        });
      }

      if (isModel && !isGlbBinaryMagic(buf)) {
        return res.status(415).json({ error: 'Uploaded file is not a valid binary .glb model' });
      }

      const storedMime = isModel ? 'model/gltf-binary' : contentType;
      const assetId = crypto.createHash('sha256').update(buf).digest('hex');
      rememberAsset(assetId, {
        mime: storedMime,
        data: buf,
        createdAt: Date.now(),
      });

      return res.json({
        assetId,
        url: `/api/table/assets/${assetId}`,
        bytes: buf.byteLength,
        mime: storedMime,
        storage: 'node-lru',
      });
    }
  );

  router.get('/api/table/assets/:id', (req, res) => {
    const id = String(req.params.id || '');
    if (!/^[a-f0-9]{16,64}$/.test(id)) {
      return res.status(400).send('Invalid asset ID');
    }
    const found = assets.get(id);
    if (!found) {
      return res.status(404).send('Asset not found');
    }
    res.setHeader('Content-Type', found.mime);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(found.data);
  });

  // DM Party Invite Code Directory (Persistent SQLite)
  router.post('/api/party/create', (req, res) => {
    try {
      const hostPeerId = sanitizePeerId(req.body?.hostPeerId);
      if (!hostPeerId) {
        return res.status(400).json({ error: 'Missing valid hostPeerId' });
      }
      const hostName = String(req.body?.hostName || 'Dungeon Master').trim().slice(0, 40) || 'Dungeon Master';
      const title = sanitizePartyTitle(req.body?.title);
      const maxPlayers = clampNum(req.body?.maxPlayers, 2, 40, 12);
      const requestedRoomId = req.body?.roomId ? sanitizeRoomId(req.body.roomId) : '';

      const db = getPartyDb();
      const dmToken = `dm_${crypto.randomBytes(24).toString('hex')}`;
      const dmTokenHash = sha256HexSync(dmToken);
      const now = Date.now();

      let code = '';
      for (let i = 0; i < 12; i++) {
        const candidate = generateUnambiguousPartyCode(6);
        const exists = db.prepare(`SELECT 1 FROM parties WHERE code = ?`).get(candidate);
        if (!exists) {
          code = candidate;
          break;
        }
      }
      if (!code) {
        return res.status(500).json({ error: 'Could not allocate unique DM party code' });
      }

      // Bind to requested roomId if unused, otherwise allocate deterministic party room slug
      let roomId = requestedRoomId || `party-${code.toLowerCase()}`;
      const conflict = db.prepare(`SELECT code FROM parties WHERE room_id = ?`).get(roomId) as
        | { code: string }
        | undefined;
      if (conflict) {
        roomId = `party-${code.toLowerCase()}`;
      }

      db.prepare(
        `INSERT INTO parties (code, room_id, title, host_peer_id, host_name, dm_token_hash, locked, max_players, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
      ).run(code, roomId, title, hostPeerId, hostName, dmTokenHash, maxPlayers, now, now);

      upsertPartyMember(code, hostPeerId, hostName, 'gm');

      const row = getPartyByCode(code)!;
      const party = buildPartySummaryFromDb(db, row);
      broadcastPartyMetaToRoom(roomId, party);

      return res.json({
        ok: true,
        code,
        formattedCode: party.formattedCode,
        roomId,
        dmToken,
        role: 'gm',
        party,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to create DM party',
      });
    }
  });

  router.get('/api/party/by-room/:roomId', (req, res) => {
    const roomId = sanitizeRoomId(req.params.roomId);
    const db = getPartyDb();
    const row = getPartyByRoomId(roomId);
    if (!row) {
      return res.json({ ok: true, party: null });
    }
    return res.json({ ok: true, party: buildPartySummaryFromDb(db, row) });
  });

  router.get('/api/party/:code', (req, res) => {
    const code = normalizePartyCode(req.params.code);
    if (!code) {
      return res.status(400).json({ ok: false, error: 'Invalid DM party code format' });
    }
    const db = getPartyDb();
    const row = getPartyByCode(code);
    if (!row) {
      return res.status(404).json({ ok: false, error: 'No active party found for this DM code' });
    }
    return res.json({ ok: true, party: buildPartySummaryFromDb(db, row) });
  });

  router.post('/api/party/join', (req, res) => {
    const code = normalizePartyCode(req.body?.code);
    const peerId = sanitizePeerId(req.body?.peerId);
    const name = String(req.body?.name || 'Adventurer').trim().slice(0, 40) || 'Adventurer';
    const dmToken = sanitizeDmToken(req.body?.dmToken);

    if (!code) {
      return res.status(400).json({ ok: false, error: 'Enter a valid 6-character DM party code.' });
    }
    if (!peerId) {
      return res.status(400).json({ ok: false, error: 'Missing valid player peerId.' });
    }

    const db = getPartyDb();
    const row = getPartyByCode(code);
    if (!row) {
      return res.status(404).json({ ok: false, error: 'Party code not found or has expired.' });
    }

    const dmTokenHash = dmToken ? sha256HexSync(dmToken) : '';
    const isDm = Boolean(dmTokenHash && dmTokenHash === row.dm_token_hash);

    if (!isDm && isMemberKicked(code, peerId)) {
      return res.status(403).json({
        ok: false,
        code: 'KICKED',
        error: 'You were removed from this party by the DM.',
      });
    }

    const existingMember = db
      .prepare(`SELECT role, kicked FROM party_members WHERE code = ? AND peer_id = ? LIMIT 1`)
      .get(code, peerId) as unknown as { role: string; kicked: number } | undefined;

    if (!isDm && row.locked === 1 && !existingMember) {
      return res.status(423).json({
        ok: false,
        code: 'LOCKED',
        error: 'This party is currently locked by the DM.',
      });
    }

    const countRow = db
      .prepare(`SELECT COUNT(*) as cnt FROM party_members WHERE code = ? AND kicked = 0`)
      .get(code) as unknown as { cnt: number };

    if (!isDm && !existingMember && countRow.cnt >= row.max_players) {
      return res.status(409).json({
        ok: false,
        code: 'FULL',
        error: `Party capacity reached (${row.max_players} adventurers max).`,
      });
    }

    const assignedRole: 'gm' | 'player' = isDm ? 'gm' : 'player';
    upsertPartyMember(code, peerId, name, assignedRole);

    const updated = buildPartySummaryFromDb(db, row);
    broadcastPartyMetaToRoom(row.room_id, updated);

    return res.json({
      ok: true,
      code: row.code,
      formattedCode: updated.formattedCode,
      roomId: row.room_id,
      role: assignedRole,
      party: updated,
    });
  });

  router.post('/api/party/lock', (req, res) => {
    const code = normalizePartyCode(req.body?.code);
    const dmToken = sanitizeDmToken(req.body?.dmToken);
    const locked = Boolean(req.body?.locked);
    if (!code || !dmToken) {
      return res.status(400).json({ ok: false, error: 'Missing party code or DM token' });
    }
    const db = getPartyDb();
    const row = getPartyByCode(code);
    if (!row) return res.status(404).json({ ok: false, error: 'Party not found' });

    const tokenHash = sha256HexSync(dmToken);
    if (tokenHash !== row.dm_token_hash) {
      return res.status(403).json({ ok: false, error: 'Only the DM host can lock/unlock this party' });
    }

    const now = Date.now();
    db.prepare(`UPDATE parties SET locked = ?, updated_at = ? WHERE code = ?`).run(
      locked ? 1 : 0,
      now,
      code
    );
    const nextRow = getPartyByCode(code)!;
    const party = buildPartySummaryFromDb(db, nextRow);
    broadcastPartyMetaToRoom(nextRow.room_id, party);
    return res.json({ ok: true, party });
  });

  router.post('/api/party/rotate', (req, res) => {
    const code = normalizePartyCode(req.body?.code);
    const dmToken = sanitizeDmToken(req.body?.dmToken);
    if (!code || !dmToken) {
      return res.status(400).json({ ok: false, error: 'Missing party code or DM token' });
    }
    const db = getPartyDb();
    const row = getPartyByCode(code);
    if (!row) return res.status(404).json({ ok: false, error: 'Party not found' });

    const tokenHash = sha256HexSync(dmToken);
    if (tokenHash !== row.dm_token_hash) {
      return res.status(403).json({ ok: false, error: 'Only the DM host can rotate the party code' });
    }

    let nextCode = '';
    for (let i = 0; i < 12; i++) {
      const candidate = generateUnambiguousPartyCode(6);
      if (candidate === code) continue;
      const exists = db.prepare(`SELECT 1 FROM parties WHERE code = ?`).get(candidate);
      if (!exists) {
        nextCode = candidate;
        break;
      }
    }
    if (!nextCode) {
      return res.status(500).json({ ok: false, error: 'Failed to generate replacement DM code' });
    }

    const now = Date.now();
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(`UPDATE parties SET code = ?, updated_at = ? WHERE code = ?`).run(
        nextCode,
        now,
        code
      );
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      return res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Rotate transaction failed',
      });
    }

    const nextRow = getPartyByCode(nextCode)!;
    const party = buildPartySummaryFromDb(db, nextRow);
    broadcastPartyMetaToRoom(nextRow.room_id, party);
    return res.json({ ok: true, previousCode: code, code: nextCode, party });
  });

  router.post('/api/party/kick', (req, res) => {
    const code = normalizePartyCode(req.body?.code);
    const dmToken = sanitizeDmToken(req.body?.dmToken);
    const targetPeerId = sanitizePeerId(req.body?.targetPeerId);
    if (!code || !dmToken || !targetPeerId) {
      return res.status(400).json({ ok: false, error: 'Missing party code, DM token, or targetPeerId' });
    }

    const db = getPartyDb();
    const row = getPartyByCode(code);
    if (!row) return res.status(404).json({ ok: false, error: 'Party not found' });

    const tokenHash = sha256HexSync(dmToken);
    if (tokenHash !== row.dm_token_hash) {
      return res.status(403).json({ ok: false, error: 'Only the DM host can remove players' });
    }

    if (targetPeerId === row.host_peer_id) {
      return res.status(400).json({ ok: false, error: 'DM host cannot kick themselves' });
    }

    db.prepare(
      `INSERT INTO party_members (code, peer_id, name, role, kicked, joined_at)
       VALUES (?, ?, 'Removed Player', 'player', 1, ?)
       ON CONFLICT(code, peer_id) DO UPDATE SET kicked = 1`
    ).run(code, targetPeerId, Date.now());

    kickPeerFromActiveRoom(row.room_id, targetPeerId, 'Removed from party by the Dungeon Master.');

    const updated = buildPartySummaryFromDb(db, row);
    broadcastPartyMetaToRoom(row.room_id, updated);
    return res.json({ ok: true, party: updated });
  });

  return router;
}

export function attachTableWebSocketServer(httpServer: HttpServer): WebSocketServer {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 8 * 1024 * 1024,
  });

  httpServer.on('upgrade', (req, socket, head) => {
    const pathname = req.url ? req.url.split('?')[0] : '';
    if (pathname === WS_PATH) {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    }
  });

  const heartbeatInterval = setInterval(() => {
    const now = Date.now();
    for (const [roomKey, room] of rooms.entries()) {
      if (room.peers.size === 0 && now - room.lastActiveAt > 15 * 60 * 1000) {
        rooms.delete(roomKey);
        continue;
      }
      for (const [peerId, entry] of room.peers.entries()) {
        if (!entry.client.isAlive) {
          entry.client.ws.terminate();
          room.peers.delete(peerId);
          broadcastToRoom(room, { type: 'peer:left', peerId });
          continue;
        }
        entry.client.isAlive = false;
        try {
          entry.client.ws.ping();
        } catch {
          // Ignore ping error
        }
      }
    }
  }, 25000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  wss.on('connection', (ws, req) => {
    const reqUrl = req?.url ? new URL(req.url, 'http://localhost') : null;
    const client: ConnectedClient = {
      ws,
      peerId: '',
      roomId: reqUrl ? sanitizeRoomId(reqUrl.searchParams.get('room')) : '',
      isAlive: true,
    };

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('message', (rawBuffer) => {
      client.isAlive = true;
      let msg: TableWsClientMessage;
      try {
        msg = JSON.parse(rawBuffer.toString('utf8')) as TableWsClientMessage;
      } catch {
        sendJson(ws, { type: 'error', message: 'Invalid JSON payload' });
        return;
      }

      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'ping') {
        sendJson(ws, { type: 'pong', ts: Date.now() });
        return;
      }

      if (msg.type === 'room:join') {
        const roomId = sanitizeRoomId(msg.roomId || client.roomId);
        const peerId = sanitizePeerId(msg.peer?.peerId);
        if (!peerId) {
          sendJson(ws, { type: 'error', message: 'Missing peerId on room:join' });
          return;
        }

        const partyRow = getPartyByRoomId(roomId);
        const dmToken = sanitizeDmToken(msg.dmToken);
        const dmTokenHash = dmToken ? sha256HexSync(dmToken) : '';
        const isAuthorizedDm = Boolean(partyRow && dmTokenHash && dmTokenHash === partyRow.dm_token_hash);

        if (partyRow) {
          if (!isAuthorizedDm && isMemberKicked(partyRow.code, peerId)) {
            sendJson(ws, {
              type: 'room:join_denied',
              code: 'KICKED',
              message: 'You were removed from this party by the DM.',
            });
            ws.close(4003, 'Kicked by DM');
            return;
          }

          const db = getPartyDb();
          const alreadyMember = db
            .prepare(`SELECT 1 FROM party_members WHERE code = ? AND peer_id = ? AND kicked = 0`)
            .get(partyRow.code, peerId);

          if (!isAuthorizedDm && partyRow.locked === 1 && !alreadyMember) {
            sendJson(ws, {
              type: 'room:join_denied',
              code: 'LOCKED',
              message: 'This party is locked by the DM.',
            });
            ws.close(4003, 'Party locked');
            return;
          }
        }

        if (client.roomId && client.peerId && client.roomId !== roomId) {
          const prevRoom = rooms.get(client.roomId);
          if (prevRoom?.peers.delete(client.peerId)) {
            broadcastToRoom(prevRoom, { type: 'peer:left', peerId: client.peerId });
          }
        }

        const room = getOrCreateRoom(roomId);

        let isRoomOwner = false;
        let enforcedRole: 'gm' | 'player' = 'player';
        if (partyRow) {
          isRoomOwner = isAuthorizedDm;
          enforcedRole = isAuthorizedDm ? 'gm' : 'player';
        } else {
          if (!room.ownerDmTokenHash && !room.fallbackOwnerPeerId && msg.peer?.role === 'gm') {
            if (dmTokenHash) {
              claimRoomOwnerHash(roomId, dmTokenHash);
              room.ownerDmTokenHash = getRoomOwnerHash(roomId) || dmTokenHash;
            } else {
              room.fallbackOwnerPeerId = peerId;
            }
          }
          if (room.ownerDmTokenHash) {
            isRoomOwner = Boolean(dmTokenHash && dmTokenHash === room.ownerDmTokenHash);
          } else if (room.fallbackOwnerPeerId) {
            isRoomOwner = room.fallbackOwnerPeerId === peerId;
          }
          enforcedRole = isRoomOwner && msg.peer?.role === 'gm' ? 'gm' : 'player';
        }

        if (!room.initialized && enforcedRole === 'gm' && msg.initialState && typeof msg.initialState === 'object') {
          const normalized = normalizeRoomState(msg.initialState, roomId);
          room.state = {
            ...normalized,
            tokens: normalized.tokens.slice(0, MAX_TOKENS_PER_ROOM),
            props: normalized.props.slice(0, MAX_PROPS_PER_ROOM),
            pins: normalized.pins.slice(0, MAX_PINS_PER_ROOM),
            drawings: normalized.drawings.slice(0, MAX_DRAWINGS_PER_ROOM),
            walls: normalized.walls.slice(0, MAX_WALLS_PER_ROOM),
            fogShapes: normalized.fogShapes.slice(0, MAX_FOG_SHAPES_PER_ROOM),
            roomId,
            updatedAt: Date.now(),
          };
        }
        room.initialized = true;

        client.roomId = roomId;
        client.peerId = peerId;

        const cleanName = String(msg.peer?.name || 'Adventurer').slice(0, 40);

        if (partyRow) {
          upsertPartyMember(partyRow.code, peerId, cleanName, enforcedRole);
        }

        const profile: TableParticipant = {
          peerId,
          name: cleanName,
          color: String(msg.peer?.color || '#dfc088').slice(0, 24),
          role: enforcedRole,
          voiceJoined: Boolean(msg.peer?.voiceJoined),
          micMuted: Boolean(msg.peer?.micMuted),
          isSpeaking: Boolean(msg.peer?.isSpeaking),
          voiceChannel: sanitizeVoiceChannel(msg.peer?.voiceChannel),
          cursor: null,
        };

        if (!room.peers.has(peerId) && room.peers.size >= MAX_PEERS_PER_ROOM) {
          sendJson(ws, { type: 'error', message: 'Room voice & table capacity reached (40 peers max)' });
          return;
        }

        room.peers.set(peerId, { client, profile });
        room.lastActiveAt = Date.now();

        const partySummary = partyRow ? buildPartySummaryFromDb(getPartyDb(), partyRow) : null;

        sendJson(ws, {
          type: 'room:state',
          state: room.state,
          participants: Array.from(room.peers.values()).map((p) => p.profile),
          yourPeerId: peerId,
          yourRole: enforcedRole,
          isRoomOwner,
          party: partySummary,
          latestSeq: room.nextSeq,
        });

        // Centrifugo-inspired stream recovery replay on transient reconnect
        if (typeof msg.sinceSeq === 'number' && Number.isFinite(msg.sinceSeq) && msg.sinceSeq >= 0) {
          for (const evt of room.recoveryLog) {
            if (evt.seq <= msg.sinceSeq) continue;
            if (evt.targetPeerId && evt.targetPeerId !== peerId) continue;
            if (evt.excludePeerId && evt.excludePeerId === peerId) continue;
            sendJson(ws, evt.payload);
          }
        }

        broadcastToRoom(room, { type: 'peer:joined', peer: profile }, peerId);
        if (partySummary) {
          broadcastToRoom(room, { type: 'party:meta', party: partySummary }, peerId, false);
        }
        return;
      }

      if (!client.roomId || !client.peerId) {
        sendJson(ws, { type: 'error', message: 'Join a room before sending table mutations' });
        return;
      }

      const room = rooms.get(client.roomId);
      if (!room) return;
      room.lastActiveAt = Date.now();
      const senderEntry = room.peers.get(client.peerId);
      const senderRole: 'gm' | 'player' = senderEntry?.profile.role === 'gm' ? 'gm' : 'player';
      const perms = resolveEffectivePermissions(room.state, client.peerId, senderRole);
      const denyPermission = (reason: string) => {
        sendJson(ws, { type: 'error', message: reason });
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
          const prevTarget =
            room.state.playerPermissions?.[targetPeerId] || DEFAULT_PLAYER_PERMISSIONS;
          const cleanPerms = sanitizePlayerPermissions(msg.permissions, prevTarget);
          room.state.playerPermissions = {
            ...(room.state.playerPermissions || {}),
            [targetPeerId]: cleanPerms,
          };
          room.state.version += 1;
          room.state.updatedAt = Date.now();
          broadcastToRoom(
            room,
            {
              type: 'permissions:updated',
              playerPermissions: room.state.playerPermissions,
              fromPeerId: client.peerId,
            },
            client.peerId
          );
          break;
        }

        case 'map:update': {
          if (!perms.map) {
            denyPermission('You do not have permission to edit the battlemap or grid.');
            return;
          }
          const cleanPatch = sanitizeMapPatch(msg.patch);
          room.state.map = { ...room.state.map, ...cleanPatch };
          room.state.version += 1;
          room.state.updatedAt = Date.now();
          broadcastToRoom(
            room,
            { type: 'map:updated', patch: cleanPatch, fromPeerId: client.peerId },
            client.peerId
          );
          break;
        }

        case 'token:upsert': {
          const cleanTok = sanitizeToken(msg.token);
          if (!cleanTok) return;
          const idx = room.state.tokens.findIndex((t) => t.id === cleanTok.id);
          if (idx >= 0) {
            const existing = room.state.tokens[idx];
            if (senderRole !== 'gm') {
              if (existing.hiddenFromPlayers || existing.locked) {
                denyPermission('This token is locked or hidden by the DM.');
                return;
              }
              const isOwn = Boolean(existing.ownerPeerId && existing.ownerPeerId === client.peerId);
              if (!perms.manageTokens && !(perms.moveOwnTokens && isOwn)) {
                denyPermission('You do not have permission to edit this token.');
                return;
              }
              const movedPosition =
                Math.hypot(cleanTok.x - existing.x, cleanTok.y - existing.y) > 0.5;
              if (
                movedPosition &&
                room.state.combat.active &&
                room.state.combat.lockOutOfTurn
              ) {
                const activeEntry =
                  room.state.combat.entries[room.state.combat.currentTurnIndex];
                if (!activeEntry || activeEntry.tokenId !== existing.id) {
                  denyPermission('Wait for your turn — Turn-Based movement lock is active.');
                  return;
                }
              }
              if (!perms.manageTokens) {
                room.state.tokens[idx] = {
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
                room.state.tokens[idx] = {
                  ...cleanTok,
                  hiddenFromPlayers: existing.hiddenFromPlayers,
                };
              }
            } else {
              room.state.tokens[idx] = cleanTok;
            }
          } else {
            if (!perms.manageTokens) {
              denyPermission('You do not have permission to place new tokens.');
              return;
            }
            if (room.state.tokens.length >= MAX_TOKENS_PER_ROOM) return;
            room.state.tokens.push(
              senderRole === 'gm'
                ? cleanTok
                : { ...cleanTok, hiddenFromPlayers: false, ownerPeerId: cleanTok.ownerPeerId || client.peerId }
            );
          }
          const savedTok = room.state.tokens.find((t) => t.id === cleanTok.id) || cleanTok;
          room.state.version += 1;
          room.state.updatedAt = Date.now();
          broadcastToRoom(
            room,
            { type: 'token:upserted', token: savedTok, fromPeerId: client.peerId },
            client.peerId
          );
          break;
        }

        case 'token:move': {
          if (!Number.isFinite(msg.x) || !Number.isFinite(msg.y)) return;
          const token = room.state.tokens.find((t) => t.id === msg.tokenId);
          if (token) {
            if (senderRole !== 'gm') {
              if (token.locked || token.hiddenFromPlayers) {
                denyPermission('This token cannot be moved right now.');
                return;
              }
              const isOwn = Boolean(token.ownerPeerId && token.ownerPeerId === client.peerId);
              if (!perms.manageTokens && !(perms.moveOwnTokens && isOwn)) {
                denyPermission('You can only move tokens assigned to you.');
                return;
              }
              if (room.state.combat.active && room.state.combat.lockOutOfTurn) {
                const activeEntry =
                  room.state.combat.entries[room.state.combat.currentTurnIndex];
                if (!activeEntry || activeEntry.tokenId !== token.id) {
                  denyPermission('Wait for your turn — Turn-Based movement lock is active.');
                  return;
                }
              }
            }
            token.x = Math.min(50000, Math.max(-50000, msg.x));
            token.y = Math.min(50000, Math.max(-50000, msg.y));
            room.state.version += 1;
            room.state.updatedAt = Date.now();
            broadcastToRoom(
              room,
              {
                type: 'token:moved',
                tokenId: token.id,
                x: token.x,
                y: token.y,
                fromPeerId: client.peerId,
              },
              client.peerId
            );
          }
          break;
        }

        case 'token:delete': {
          if (!perms.manageTokens) {
            denyPermission('You do not have permission to remove tokens.');
            return;
          }
          const target = room.state.tokens.find((t) => t.id === msg.tokenId);
          if (target && senderRole !== 'gm' && (target.locked || target.hiddenFromPlayers)) {
            denyPermission('Locked or DM-hidden tokens can only be removed by the DM.');
            return;
          }
          const prevLen = room.state.tokens.length;
          room.state.tokens = room.state.tokens.filter((t) => t.id !== msg.tokenId);
          if (room.state.tokens.length !== prevLen) {
            room.state.version += 1;
            room.state.updatedAt = Date.now();
            broadcastToRoom(
              room,
              { type: 'token:deleted', tokenId: msg.tokenId, fromPeerId: client.peerId },
              client.peerId
            );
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
          const idx = room.state.props.findIndex((p) => p.id === cleanProp.id);
          if (idx >= 0) {
            const existing = room.state.props[idx];
            if (senderRole !== 'gm' && (existing.locked || existing.hiddenFromPlayers)) {
              denyPermission('This prop is locked or hidden by the DM.');
              return;
            }
            room.state.props[idx] =
              senderRole === 'gm'
                ? cleanProp
                : { ...cleanProp, hiddenFromPlayers: existing.hiddenFromPlayers };
          } else {
            if (room.state.props.length >= MAX_PROPS_PER_ROOM) return;
            room.state.props.push(
              senderRole === 'gm' ? cleanProp : { ...cleanProp, hiddenFromPlayers: false }
            );
          }
          const savedProp = room.state.props.find((p) => p.id === cleanProp.id) || cleanProp;
          room.state.version += 1;
          room.state.updatedAt = Date.now();
          broadcastToRoom(
            room,
            { type: 'prop:upserted', prop: savedProp, fromPeerId: client.peerId },
            client.peerId
          );
          break;
        }

        case 'prop:delete': {
          if (!perms.map && !perms.manageTokens) {
            denyPermission('You do not have permission to delete map props.');
            return;
          }
          const targetProp = room.state.props.find((p) => p.id === msg.propId);
          if (targetProp && senderRole !== 'gm' && (targetProp.locked || targetProp.hiddenFromPlayers)) {
            denyPermission('Locked or DM-hidden props can only be removed by the DM.');
            return;
          }
          const prevLen = room.state.props.length;
          room.state.props = room.state.props.filter((p) => p.id !== msg.propId);
          if (room.state.props.length !== prevLen) {
            room.state.version += 1;
            room.state.updatedAt = Date.now();
            broadcastToRoom(
              room,
              { type: 'prop:deleted', propId: msg.propId, fromPeerId: client.peerId },
              client.peerId
            );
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
          const idx = room.state.pins.findIndex((p) => p.id === cleanPin.id);
          if (senderRole !== 'gm') {
            if (idx >= 0 && room.state.pins[idx].gmOnly) {
              denyPermission('GM-only pins cannot be modified by players.');
              return;
            }
            cleanPin.gmOnly = false;
          }
          if (idx >= 0) {
            room.state.pins[idx] = cleanPin;
          } else if (room.state.pins.length < MAX_PINS_PER_ROOM) {
            room.state.pins.push(cleanPin);
          } else {
            return;
          }
          room.state.version += 1;
          room.state.updatedAt = Date.now();
          broadcastToRoom(
            room,
            { type: 'pin:upserted', pin: cleanPin, fromPeerId: client.peerId },
            client.peerId
          );
          break;
        }

        case 'pin:delete': {
          if (!perms.pins) {
            denyPermission('You do not have permission to delete map pins.');
            return;
          }
          const targetPin = room.state.pins.find((p) => p.id === msg.pinId);
          if (targetPin && senderRole !== 'gm' && targetPin.gmOnly) {
            denyPermission('GM-only pins can only be deleted by the DM.');
            return;
          }
          const prevLen = room.state.pins.length;
          room.state.pins = room.state.pins.filter((p) => p.id !== msg.pinId);
          if (room.state.pins.length !== prevLen) {
            room.state.version += 1;
            room.state.updatedAt = Date.now();
            broadcastToRoom(
              room,
              { type: 'pin:deleted', pinId: msg.pinId, fromPeerId: client.peerId },
              client.peerId
            );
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
          cleanDrw.authorId = client.peerId;
          if (!room.state.drawings.some((d) => d.id === cleanDrw.id)) {
            if (room.state.drawings.length >= MAX_DRAWINGS_PER_ROOM) {
              room.state.drawings.shift();
            }
            room.state.drawings.push(cleanDrw);
            room.state.version += 1;
            room.state.updatedAt = Date.now();
            broadcastToRoom(
              room,
              { type: 'drawing:added', drawing: cleanDrw, fromPeerId: client.peerId },
              client.peerId
            );
          }
          break;
        }

        case 'drawing:undo': {
          if (!perms.draw) {
            denyPermission('You do not have permission to undo drawings.');
            return;
          }
          if (room.state.drawings.length === 0) return;
          const targetAuthor = senderRole === 'gm' ? msg.authorId : client.peerId;
          if (targetAuthor) {
            const idx = [...room.state.drawings]
              .reverse()
              .findIndex((d) => d.authorId === targetAuthor);
            if (idx !== -1) {
              const targetIdx = room.state.drawings.length - 1 - idx;
              room.state.drawings.splice(targetIdx, 1);
            } else {
              return;
            }
          } else {
            room.state.drawings.pop();
          }
          room.state.version += 1;
          room.state.updatedAt = Date.now();
          broadcastToRoom(
            room,
            {
              type: 'drawing:replaced',
              drawings: room.state.drawings,
              fromPeerId: client.peerId,
            },
            client.peerId
          );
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
          const prevLen = room.state.drawings.length;
          room.state.drawings = room.state.drawings.filter((d) => {
            if (!idSet.has(d.id)) return true;
            if (canEraseAny || d.authorId === client.peerId) return false;
            return true;
          });
          if (room.state.drawings.length !== prevLen) {
            room.state.version += 1;
            room.state.updatedAt = Date.now();
            broadcastToRoom(
              room,
              {
                type: 'drawing:replaced',
                drawings: room.state.drawings,
                fromPeerId: client.peerId,
              },
              client.peerId
            );
          }
          break;
        }

        case 'drawing:clear': {
          if (senderRole !== 'gm' && !perms.eraseAny) {
            denyPermission('Only the DM (or players granted full erase) can clear all drawings.');
            return;
          }
          room.state.drawings = [];
          room.state.version += 1;
          room.state.updatedAt = Date.now();
          broadcastToRoom(
            room,
            { type: 'drawing:replaced', drawings: [], fromPeerId: client.peerId },
            client.peerId
          );
          break;
        }

        case 'fog:toggle': {
          if (!perms.fog) {
            denyPermission('You do not have permission to control Fog of War.');
            return;
          }
          room.state.fogEnabled = Boolean(msg.enabled);
          room.state.version += 1;
          room.state.updatedAt = Date.now();
          broadcastToRoom(
            room,
            {
              type: 'fog:updated',
              fogEnabled: room.state.fogEnabled,
              fogShapes: room.state.fogShapes,
              fromPeerId: client.peerId,
            },
            client.peerId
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
          if (!room.state.fogShapes.some((s) => s.id === cleanShape.id)) {
            if (room.state.fogShapes.length >= MAX_FOG_SHAPES_PER_ROOM) {
              room.state.fogShapes.shift();
            }
            room.state.fogShapes.push(cleanShape);
            room.state.version += 1;
            room.state.updatedAt = Date.now();
            broadcastToRoom(
              room,
              {
                type: 'fog:updated',
                fogEnabled: room.state.fogEnabled,
                fogShapes: room.state.fogShapes,
                fromPeerId: client.peerId,
              },
              client.peerId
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
          const idx = room.state.walls.findIndex((w) => w.id === cleanWall.id);
          if (idx >= 0) {
            room.state.walls[idx] = cleanWall;
          } else {
            if (room.state.walls.length >= MAX_WALLS_PER_ROOM) {
              room.state.walls.shift();
            }
            room.state.walls.push(cleanWall);
          }
          room.state.version += 1;
          room.state.updatedAt = Date.now();
          broadcastToRoom(
            room,
            { type: 'wall:upserted', wall: cleanWall, fromPeerId: client.peerId },
            client.peerId
          );
          break;
        }

        case 'wall:delete': {
          if (!perms.fog) {
            denyPermission('You do not have permission to delete walls or doors.');
            return;
          }
          const prevLen = room.state.walls.length;
          room.state.walls = room.state.walls.filter((w) => w.id !== msg.wallId);
          if (room.state.walls.length !== prevLen) {
            room.state.version += 1;
            room.state.updatedAt = Date.now();
            broadcastToRoom(
              room,
              { type: 'wall:deleted', wallId: msg.wallId, fromPeerId: client.peerId },
              client.peerId
            );
          }
          break;
        }

        case 'wall:clear': {
          if (!perms.fog) {
            denyPermission('You do not have permission to clear walls.');
            return;
          }
          room.state.walls = [];
          room.state.version += 1;
          room.state.updatedAt = Date.now();
          broadcastToRoom(
            room,
            { type: 'wall:cleared', fromPeerId: client.peerId },
            client.peerId
          );
          break;
        }

        case 'vision:toggle': {
          if (!perms.fog) {
            denyPermission('You do not have permission to toggle dynamic sight.');
            return;
          }
          room.state.dynamicVision = Boolean(msg.enabled);
          room.state.version += 1;
          room.state.updatedAt = Date.now();
          broadcastToRoom(
            room,
            {
              type: 'vision:toggled',
              dynamicVision: room.state.dynamicVision,
              fromPeerId: client.peerId,
            },
            client.peerId
          );
          break;
        }

        case 'combat:update': {
          const incoming = sanitizeCombatState(msg.combat);
          if (senderRole !== 'gm') {
            const prevCombat = room.state.combat;
            if (!prevCombat.active || prevCombat.entries.length === 0) {
              denyPermission('Only the Dungeon Master can manage Turn-Based Mode.');
              return;
            }
            const activeEntry = prevCombat.entries[prevCombat.currentTurnIndex];
            const activeToken = activeEntry
              ? room.state.tokens.find((t) => t.id === activeEntry.tokenId)
              : undefined;
            if (!activeToken || activeToken.ownerPeerId !== client.peerId) {
              denyPermission('Wait for your turn — only the DM or active turn owner can update combat.');
              return;
            }
            // Active-turn owner may toggle action economy on their entry or advance turn by 1 step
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
              room.state.combat = {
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
              room.state.combat = {
                ...prevCombat,
                entries: nextEntries,
              };
            }
          } else {
            room.state.combat = incoming;
          }
          room.state.version += 1;
          room.state.updatedAt = Date.now();
          broadcastToRoom(
            room,
            {
              type: 'combat:updated',
              combat: room.state.combat,
              fromPeerId: client.peerId,
            },
            client.peerId
          );
          break;
        }

        case 'soundscape:update': {
          if (senderRole !== 'gm') {
            denyPermission('Only the Dungeon Master can control the party soundscape.');
            return;
          }
          const cleanSound = sanitizeSoundscapeState({
            ...msg.soundscape,
            updatedBy: senderEntry?.profile.name || 'DM',
            updatedAt: Date.now(),
          });
          room.state.soundscape = cleanSound;
          room.state.version += 1;
          room.state.updatedAt = Date.now();
          broadcastToRoom(
            room,
            {
              type: 'soundscape:updated',
              soundscape: cleanSound,
              fromPeerId: client.peerId,
            },
            client.peerId
          );
          break;
        }

        case 'fog:clear': {
          if (!perms.fog) {
            denyPermission('You do not have permission to reset Fog of War.');
            return;
          }
          room.state.fogShapes = [];
          room.state.version += 1;
          room.state.updatedAt = Date.now();
          broadcastToRoom(
            room,
            {
              type: 'fog:updated',
              fogEnabled: room.state.fogEnabled,
              fogShapes: [],
              fromPeerId: client.peerId,
            },
            client.peerId
          );
          break;
        }

        case 'ping:emit': {
          if (!perms.ping) {
            denyPermission('You do not have permission to ping the map.');
            return;
          }
          if (!msg.ping) return;
          broadcastToRoom(
            room,
            { type: 'ping:emitted', ping: msg.ping, fromPeerId: client.peerId },
            client.peerId,
            false
          );
          break;
        }

        case 'cursor:move': {
          if (!Number.isFinite(msg.x) || !Number.isFinite(msg.y)) return;
          const peerEntry = room.peers.get(client.peerId);
          if (peerEntry) {
            peerEntry.profile.cursor = { x: msg.x, y: msg.y };
          }
          broadcastToRoom(
            room,
            { type: 'cursor:moved', peerId: client.peerId, x: msg.x, y: msg.y },
            client.peerId,
            false
          );
          break;
        }

        case 'dice:roll': {
          const cleanRoll = sanitizeSharedRoll(msg.roll);
          if (!cleanRoll) return;
          if (!room.state.recentRolls.some((r) => r.id === cleanRoll.id)) {
            room.state.recentRolls = [cleanRoll, ...room.state.recentRolls].slice(0, 25);
            room.state.version += 1;
            room.state.updatedAt = Date.now();
            broadcastToRoom(
              room,
              { type: 'dice:rolled', roll: cleanRoll, fromPeerId: client.peerId },
              client.peerId
            );
          }
          break;
        }

        case 'voice:state': {
          const peerEntry = room.peers.get(client.peerId);
          if (peerEntry) {
            const nextVoiceJoined = Boolean(msg.voiceJoined);
            const nextMicMuted = Boolean(msg.micMuted);
            const nextChannel =
              msg.voiceChannel !== undefined
                ? sanitizeVoiceChannel(msg.voiceChannel)
                : peerEntry.profile.voiceChannel || 'main-hall';

            const structuralChange =
              peerEntry.profile.voiceJoined !== nextVoiceJoined ||
              peerEntry.profile.micMuted !== nextMicMuted ||
              peerEntry.profile.voiceChannel !== nextChannel;

            peerEntry.profile.voiceJoined = nextVoiceJoined;
            peerEntry.profile.micMuted = nextMicMuted;
            peerEntry.profile.isSpeaking = Boolean(msg.isSpeaking);
            peerEntry.profile.voiceChannel = nextChannel;

            broadcastToRoom(
              room,
              { type: 'peer:updated', peer: peerEntry.profile },
              client.peerId,
              structuralChange
            );
          }
          break;
        }

        case 'voice:soundboard': {
          const channel = sanitizeVoiceChannel(msg.channel);
          const cueId = String(msg.cueId || '').slice(0, 32);
          const senderName = String(msg.senderName || 'Adventurer').slice(0, 40);
          if (!cueId) return;
          broadcastToRoom(
            room,
            {
              type: 'voice:soundboard',
              channel,
              cueId,
              senderName,
              fromPeerId: client.peerId,
            },
            client.peerId,
            false
          );
          break;
        }

        case 'webrtc:signal': {
          if (typeof msg.toPeerId !== 'string' || !msg.toPeerId.trim()) return;
          const toPeerId = msg.toPeerId.slice(0, 64);
          const cleanSignal = sanitizeWebRtcSignal(msg.signal);
          if (!cleanSignal) return;
          const payload = appendRecovery(
            room,
            {
              type: 'webrtc:signal',
              fromPeerId: client.peerId,
              signal: cleanSignal,
            },
            { targetPeerId: toPeerId }
          );
          const target = room.peers.get(toPeerId);
          if (target) {
            sendJson(target.client.ws, payload);
          }
          break;
        }

        case 'template:upsert': {
          const cleanTpl = sanitizeSpellTemplate(msg.template);
          if (!cleanTpl) return;
          const idx = room.state.spellTemplates.findIndex((t) => t.id === cleanTpl.id);
          if (idx >= 0) {
            const existing = room.state.spellTemplates[idx];
            if (
              senderRole !== 'gm' &&
              !perms.manageTokens &&
              existing.ownerPeerId !== client.peerId
            ) {
              denyPermission('You can only edit your own spell templates.');
              return;
            }
            room.state.spellTemplates[idx] = {
              ...cleanTpl,
              ownerPeerId: existing.ownerPeerId || client.peerId,
            };
          } else {
            if (room.state.spellTemplates.length >= MAX_TEMPLATES_PER_ROOM) {
              room.state.spellTemplates.shift();
            }
            room.state.spellTemplates.push({
              ...cleanTpl,
              ownerPeerId: client.peerId,
            });
          }
          const savedTpl =
            room.state.spellTemplates.find((t) => t.id === cleanTpl.id) || cleanTpl;
          room.state.version += 1;
          room.state.updatedAt = Date.now();
          broadcastToRoom(
            room,
            { type: 'template:upserted', template: savedTpl, fromPeerId: client.peerId },
            client.peerId
          );
          break;
        }

        case 'template:delete': {
          const existing = room.state.spellTemplates.find((t) => t.id === msg.templateId);
          if (!existing) return;
          if (
            senderRole !== 'gm' &&
            !perms.manageTokens &&
            existing.ownerPeerId !== client.peerId
          ) {
            denyPermission('You can only remove your own spell templates.');
            return;
          }
          room.state.spellTemplates = room.state.spellTemplates.filter(
            (t) => t.id !== msg.templateId
          );
          room.state.version += 1;
          room.state.updatedAt = Date.now();
          broadcastToRoom(
            room,
            { type: 'template:deleted', templateId: msg.templateId, fromPeerId: client.peerId },
            client.peerId
          );
          break;
        }

        case 'template:clear': {
          if (senderRole !== 'gm' && !perms.manageTokens) {
            denyPermission('Only the DM or token managers can clear all spell templates.');
            return;
          }
          room.state.spellTemplates = [];
          room.state.version += 1;
          room.state.updatedAt = Date.now();
          broadcastToRoom(
            room,
            { type: 'template:cleared', fromPeerId: client.peerId },
            client.peerId
          );
          break;
        }

        case 'chat:send': {
          const cleanChat = sanitizeChatMessage(msg.message);
          if (!cleanChat) return;
          const authoritativeChat = {
            ...cleanChat,
            senderPeerId: client.peerId,
            senderName: senderEntry?.profile.name || cleanChat.senderName,
            senderColor: senderEntry?.profile.color || cleanChat.senderColor,
            senderRole,
          };
          if (authoritativeChat.recipientPeerId) {
            const payload = appendRecovery(
              room,
              {
                type: 'chat:sent',
                message: authoritativeChat,
                fromPeerId: client.peerId,
              },
              { targetPeerId: authoritativeChat.recipientPeerId }
            );
            const target = room.peers.get(authoritativeChat.recipientPeerId);
            if (target) {
              sendJson(target.client.ws, payload);
            }
          } else {
            if (!room.state.chatMessages.some((m) => m.id === authoritativeChat.id)) {
              room.state.chatMessages = [...room.state.chatMessages, authoritativeChat].slice(
                -MAX_CHAT_MESSAGES
              );
              room.state.version += 1;
              room.state.updatedAt = Date.now();
            }
            broadcastToRoom(
              room,
              { type: 'chat:sent', message: authoritativeChat, fromPeerId: client.peerId },
              client.peerId
            );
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
          const idx = room.state.handouts.findIndex((h) => h.id === cleanHandout.id);
          if (idx >= 0) {
            room.state.handouts[idx] = cleanHandout;
          } else {
            room.state.handouts = [cleanHandout, ...room.state.handouts].slice(
              0,
              MAX_HANDOUTS_PER_ROOM
            );
          }
          room.state.version += 1;
          room.state.updatedAt = Date.now();
          broadcastToRoom(
            room,
            { type: 'handout:upserted', handout: cleanHandout, fromPeerId: client.peerId },
            client.peerId
          );
          break;
        }

        case 'handout:delete': {
          if (senderRole !== 'gm' && !perms.pins) {
            denyPermission('Only the DM can remove party handouts.');
            return;
          }
          const prevLen = room.state.handouts.length;
          room.state.handouts = room.state.handouts.filter((h) => h.id !== msg.handoutId);
          if (room.state.handouts.length !== prevLen) {
            room.state.version += 1;
            room.state.updatedAt = Date.now();
            broadcastToRoom(
              room,
              { type: 'handout:deleted', handoutId: msg.handoutId, fromPeerId: client.peerId },
              client.peerId
            );
          }
          break;
        }

        case 'fx:emit': {
          const cleanFx = sanitizeCombatFx(msg.fx);
          if (!cleanFx) return;
          broadcastToRoom(
            room,
            { type: 'fx:emitted', fx: cleanFx, fromPeerId: client.peerId },
            client.peerId,
            false
          );
          break;
        }

        case 'room:import': {
          if (senderRole !== 'gm') {
            denyPermission('Only the Dungeon Master can load or import a full campaign snapshot.');
            return;
          }
          const imported = normalizeRoomState(msg.state, room.state.roomId);
          room.state = {
            ...imported,
            roomId: room.state.roomId,
            tokens: imported.tokens.slice(0, MAX_TOKENS_PER_ROOM),
            props: imported.props.slice(0, MAX_PROPS_PER_ROOM),
            pins: imported.pins.slice(0, MAX_PINS_PER_ROOM),
            spellTemplates: imported.spellTemplates.slice(0, MAX_TEMPLATES_PER_ROOM),
            drawings: imported.drawings.slice(0, MAX_DRAWINGS_PER_ROOM),
            walls: imported.walls.slice(0, MAX_WALLS_PER_ROOM),
            fogShapes: imported.fogShapes.slice(0, MAX_FOG_SHAPES_PER_ROOM),
            chatMessages: imported.chatMessages.filter((m) => !m.recipientPeerId).slice(-MAX_CHAT_MESSAGES),
            handouts: imported.handouts.slice(0, MAX_HANDOUTS_PER_ROOM),
            version: room.state.version + 1,
            updatedAt: Date.now(),
          };
          broadcastToRoom(
            room,
            { type: 'room:imported', state: room.state, fromPeerId: client.peerId },
            client.peerId
          );
          break;
        }
      }
    });

    ws.on('close', () => {
      if (client.roomId && client.peerId) {
        const room = rooms.get(client.roomId);
        if (room && room.peers.delete(client.peerId)) {
          room.lastActiveAt = Date.now();
          broadcastToRoom(room, { type: 'peer:left', peerId: client.peerId });
        }
      }
    });
  });

  return wss;
}

/**
 * Socket.IO dedicated Voice & Presence Signaling Namespace with Connection State Recovery.
 * Runs cleanly alongside /ws/table without intercepting raw WS upgrades.
 */
export function attachTableSocketIo(httpServer: HttpServer): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    path: '/socket.io',
    cors: {
      origin: '*',
      methods: ['GET', 'POST'],
    },
    connectionStateRecovery: {
      maxDisconnectionDuration: 2 * 60 * 1000,
      skipMiddlewares: true,
    },
  });

  const peerSocketMap = new Map<string, string>(); // `${roomId}:${peerId}` -> socket.id

  io.on('connection', (socket) => {
    let joinedRoomId = '';
    let joinedPeerId = '';

    socket.on(
      'voice:join',
      (
        payload: { roomId?: string; peerId?: string; channel?: string; voiceChannel?: string },
        ack?: (res: { ok: boolean; recovered?: boolean; channel?: string }) => void
      ) => {
        const roomId = sanitizeRoomId(payload?.roomId);
        const peerId = sanitizePeerId(payload?.peerId);
        const channel = sanitizeVoiceChannel(payload?.channel ?? payload?.voiceChannel);
        if (!peerId) {
          ack?.({ ok: false });
          return;
        }
        const partyRow = getPartyByRoomId(roomId);
        if (partyRow) {
          if (isMemberKicked(partyRow.code, peerId)) {
            ack?.({ ok: false });
            return;
          }
          if (partyRow.locked === 1 && partyRow.host_peer_id !== peerId) {
            const db = getPartyDb();
            const isActiveMember = db
              .prepare(`SELECT 1 FROM party_members WHERE code = ? AND peer_id = ? AND kicked = 0`)
              .get(partyRow.code, peerId);
            if (!isActiveMember) {
              ack?.({ ok: false });
              return;
            }
          }
        }
        if (joinedRoomId && joinedPeerId) {
          socket.leave(`voice:${joinedRoomId}`);
          peerSocketMap.delete(`${joinedRoomId}:${joinedPeerId}`);
        }
        joinedRoomId = roomId;
        joinedPeerId = peerId;
        socket.join(`voice:${roomId}`);
        peerSocketMap.set(`${roomId}:${peerId}`, socket.id);
        ack?.({ ok: true, recovered: socket.recovered, channel });
      }
    );

    socket.on(
      'webrtc:signal',
      (
        payload: { roomId?: string; toPeerId?: string; signal?: unknown },
        ack?: (res: { delivered: boolean }) => void
      ) => {
        if (!joinedRoomId || !joinedPeerId || typeof payload?.toPeerId !== 'string') {
          ack?.({ delivered: false });
          return;
        }
        const cleanSignal = sanitizeWebRtcSignal(payload.signal);
        if (!cleanSignal) {
          ack?.({ delivered: false });
          return;
        }
        const targetSid = peerSocketMap.get(`${joinedRoomId}:${payload.toPeerId.slice(0, 64)}`);
        if (!targetSid) {
          ack?.({ delivered: false });
          return;
        }
        io.to(targetSid).emit('webrtc:signal', {
          fromPeerId: joinedPeerId,
          signal: cleanSignal,
        });
        ack?.({ delivered: true });
      }
    );

    socket.on('voice:soundboard', (payload: { channel?: string; cueId?: string; senderName?: string }) => {
      if (!joinedRoomId || !joinedPeerId || !payload?.cueId) return;
      socket.to(`voice:${joinedRoomId}`).emit('voice:soundboard', {
        fromPeerId: joinedPeerId,
        channel: sanitizeVoiceChannel(payload.channel),
        cueId: String(payload.cueId).slice(0, 32),
        senderName: String(payload.senderName || 'Adventurer').slice(0, 40),
      });
    });

    socket.on('disconnect', () => {
      if (joinedRoomId && joinedPeerId) {
        const key = `${joinedRoomId}:${joinedPeerId}`;
        if (peerSocketMap.get(key) === socket.id) {
          peerSocketMap.delete(key);
        }
      }
    });
  });

  return io;
}
