import crypto from 'crypto';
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
  TableParticipant,
  TableRoomState,
  TableWsClientMessage,
  TableWsServerMessage,
} from './types';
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
} from './validation';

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
const MAX_PINS_PER_ROOM = 250;
const MAX_DRAWINGS_PER_ROOM = 400;
const MAX_FOG_SHAPES_PER_ROOM = 500;
const MAX_ASSETS = 140;
const MAX_RECOVERY_EVENTS = 120;
const WS_PATH = '/ws/table';

const rooms = new Map<string, RoomRecord>();
const assets = new Map<string, StoredAsset>();

function rememberAsset(id: string, entry: StoredAsset) {
  if (assets.has(id)) {
    assets.delete(id);
  } else if (assets.size >= MAX_ASSETS) {
    const oldest = assets.keys().next().value;
    if (oldest) assets.delete(oldest);
  }
  assets.set(id, entry);
}

function getOrCreateRoom(roomId: string, initialState?: TableRoomState): RoomRecord {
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

  const base = createDefaultRoomState(roomId);
  const state: TableRoomState =
    initialState && typeof initialState === 'object'
      ? {
          ...base,
          map: { ...base.map, ...sanitizeMapPatch(initialState.map) },
          tokens: Array.isArray(initialState.tokens)
            ? initialState.tokens
                .map(sanitizeToken)
                .filter((t): t is NonNullable<typeof t> => Boolean(t))
                .slice(0, MAX_TOKENS_PER_ROOM)
            : [],
          pins: Array.isArray(initialState.pins)
            ? initialState.pins
                .map(sanitizePin)
                .filter((p): p is NonNullable<typeof p> => Boolean(p))
                .slice(0, MAX_PINS_PER_ROOM)
            : [],
          fogEnabled: Boolean(initialState.fogEnabled),
          updatedAt: Date.now(),
        }
      : base;

  const created: RoomRecord = {
    state,
    peers: new Map(),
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
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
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
      return res.status(501).json({
        configured: false,
        error: 'LiveKit SFU is not configured on this server.',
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
    express.raw({ type: 'image/*', limit: MAX_IMAGE_ASSET_BYTES }),
    (req, res) => {
      const contentType = String(req.headers['content-type'] || '')
        .split(';')[0]
        .trim()
        .toLowerCase();

      if (!ALLOWED_IMAGE_MIMES.has(contentType)) {
        return res.status(415).json({ error: 'Unsupported image MIME type' });
      }

      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (buf.byteLength === 0 || buf.byteLength > MAX_IMAGE_ASSET_BYTES) {
        return res.status(413).json({ error: 'Asset must be between 1 byte and 6 MB' });
      }

      const assetId = crypto.createHash('sha256').update(buf).digest('hex');
      rememberAsset(assetId, {
        mime: contentType,
        data: buf,
        createdAt: Date.now(),
      });

      return res.json({
        assetId,
        url: `/api/table/assets/${assetId}`,
        bytes: buf.byteLength,
        mime: contentType,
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
        const peerId = String(msg.peer?.peerId || '').slice(0, 64);
        if (!peerId) {
          sendJson(ws, { type: 'error', message: 'Missing peerId on room:join' });
          return;
        }

        if (client.roomId && client.peerId && client.roomId !== roomId) {
          const prevRoom = rooms.get(client.roomId);
          if (prevRoom?.peers.delete(client.peerId)) {
            broadcastToRoom(prevRoom, { type: 'peer:left', peerId: client.peerId });
          }
        }

        const room = getOrCreateRoom(roomId, msg.initialState);
        if (
          room.peers.size === 0 &&
          room.state.tokens.length === 0 &&
          room.state.pins.length === 0 &&
          !room.state.map.imageUrl &&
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
          room.state = {
            ...room.state,
            map: { ...room.state.map, ...sanitizeMapPatch(msg.initialState.map) },
            tokens: sanitizedTokens,
            pins: sanitizedPins,
            fogEnabled: Boolean(msg.initialState.fogEnabled),
            roomId,
            updatedAt: Date.now(),
          };
        }

        client.roomId = roomId;
        client.peerId = peerId;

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

        if (!room.peers.has(peerId) && room.peers.size >= MAX_PEERS_PER_ROOM) {
          sendJson(ws, { type: 'error', message: 'Room voice & table capacity reached (40 peers max)' });
          return;
        }

        room.peers.set(peerId, { client, profile });
        room.lastActiveAt = Date.now();

        sendJson(ws, {
          type: 'room:state',
          state: room.state,
          participants: Array.from(room.peers.values()).map((p) => p.profile),
          yourPeerId: peerId,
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
        return;
      }

      if (!client.roomId || !client.peerId) {
        sendJson(ws, { type: 'error', message: 'Join a room before sending table mutations' });
        return;
      }

      const room = rooms.get(client.roomId);
      if (!room) return;
      room.lastActiveAt = Date.now();

      switch (msg.type) {
        case 'map:update': {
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
            room.state.tokens[idx] = cleanTok;
          } else if (room.state.tokens.length < MAX_TOKENS_PER_ROOM) {
            room.state.tokens.push(cleanTok);
          } else {
            return;
          }
          room.state.version += 1;
          room.state.updatedAt = Date.now();
          broadcastToRoom(
            room,
            { type: 'token:upserted', token: cleanTok, fromPeerId: client.peerId },
            client.peerId
          );
          break;
        }

        case 'token:move': {
          if (!Number.isFinite(msg.x) || !Number.isFinite(msg.y)) return;
          const token = room.state.tokens.find((t) => t.id === msg.tokenId);
          if (token) {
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

        case 'pin:upsert': {
          const cleanPin = sanitizePin(msg.pin);
          if (!cleanPin) return;
          const idx = room.state.pins.findIndex((p) => p.id === cleanPin.id);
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
          const cleanDrw = sanitizeDrawing(msg.drawing);
          if (!cleanDrw) return;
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
          if (room.state.drawings.length === 0) return;
          if (msg.authorId) {
            const idx = [...room.state.drawings]
              .reverse()
              .findIndex((d) => d.authorId === msg.authorId);
            if (idx !== -1) {
              const targetIdx = room.state.drawings.length - 1 - idx;
              room.state.drawings.splice(targetIdx, 1);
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

        case 'drawing:clear': {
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

        case 'fog:clear': {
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
        const peerId = String(payload?.peerId || '').slice(0, 64);
        const channel = sanitizeVoiceChannel(payload?.channel ?? payload?.voiceChannel);
        if (!peerId) {
          ack?.({ ok: false });
          return;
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
