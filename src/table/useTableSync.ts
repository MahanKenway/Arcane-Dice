import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { openDB } from 'idb';
import { io, type Socket } from 'socket.io-client';
import { createDefaultTableRoomState } from './presets';
import type {
  TableDrawing,
  TableFogShape,
  TableMapConfig,
  TableParticipant,
  TablePin,
  TablePingEvent,
  TableRoomState,
  TableSharedRoll,
  TableToken,
  TableWsClientMessage,
  TableWsServerMessage,
  VoiceChannelId,
  WebRtcSignal,
} from './types';

const DB_NAME = 'arcane_table_vtt_db';
const STORE_NAME = 'rooms';
const PROFILE_STORAGE_KEY = 'arcane_table_profile_v1';

export type SyncTransportStatus = 'connecting' | 'connected' | 'local-offline';

export interface BackendCapabilities {
  runtime: 'cloudflare-workers' | 'node-express' | 'static-offline';
  cloudflareActors: boolean;
  turnConfigured: boolean;
  coturnConfigured: boolean;
  livekitConfigured: boolean;
  socketIoEnabled: boolean;
  streamRecovery: boolean;
  assetStore: string;
}

export interface TableLocalProfile {
  peerId: string;
  name: string;
  color: string;
  role: 'gm' | 'player';
  customWsUrl: string;
}

const PEER_COLORS = ['#e5c17b', '#38bdf8', '#34d399', '#c084fc', '#fb923c', '#f472b6'];

export function loadLocalProfile(): TableLocalProfile {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.peerId === 'string') {
        return {
          peerId: parsed.peerId,
          name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name : 'Tav',
          color: typeof parsed.color === 'string' ? parsed.color : PEER_COLORS[0],
          role: parsed.role === 'player' ? 'player' : 'gm',
          customWsUrl: typeof parsed.customWsUrl === 'string' ? parsed.customWsUrl : '',
        };
      }
    }
  } catch {
    // Ignore storage read failure
  }

  const fresh: TableLocalProfile = {
    peerId:
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `peer_${crypto.randomUUID().slice(0, 10)}`
        : `peer_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: 'Dungeon Master',
    color: PEER_COLORS[Math.floor(Math.random() * PEER_COLORS.length)],
    role: 'gm',
    customWsUrl: '',
  };
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(fresh));
  } catch {
    // Ignore storage write failure
  }
  return fresh;
}

export function saveLocalProfile(profile: TableLocalProfile) {
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage error
  }
}

export function getInitialRoomIdFromUrl(): string {
  if (typeof window === 'undefined') return 'arcane-hall';
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('room');
  if (raw && /^[a-zA-Z0-9_-]{1,48}$/.test(raw)) {
    return raw;
  }
  return 'arcane-hall';
}

async function getDb() {
  return openDB(DB_NAME, 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    },
  });
}

async function loadRoomFromIdb(roomId: string): Promise<TableRoomState | null> {
  try {
    const db = await getDb();
    const record = await db.get(STORE_NAME, roomId);
    return record && typeof record === 'object' ? (record as TableRoomState) : null;
  } catch {
    return null;
  }
}

async function saveRoomToIdb(state: TableRoomState) {
  try {
    const db = await getDb();
    await db.put(STORE_NAME, state, state.roomId);
  } catch {
    // Ignore IndexedDB quota / private-browsing error
  }
}

export function resolveApiHttpOrigin(customWsUrl: string): string | null {
  if (customWsUrl.trim()) {
    try {
      const parsed = new URL(customWsUrl.trim());
      if (parsed.protocol === 'ws:' || parsed.protocol === 'wss:') {
        const httpProto = parsed.protocol === 'wss:' ? 'https:' : 'http:';
        return `${httpProto}//${parsed.host}`;
      }
    } catch {
      return null;
    }
  }
  if (typeof window === 'undefined') return null;
  if (window.location.hostname.endsWith('github.io')) {
    return null;
  }
  return window.location.origin;
}

function buildWebSocketUrl(customWsUrl: string, roomId: string): string | null {
  if (customWsUrl.trim()) {
    try {
      const parsed = new URL(customWsUrl.trim());
      if (parsed.protocol === 'ws:' || parsed.protocol === 'wss:') {
        parsed.searchParams.set('room', roomId);
        return parsed.toString();
      }
    } catch {
      return null;
    }
  }
  if (typeof window === 'undefined') return null;
  // Static GitHub Pages hosts have no built-in WebSocket server unless customWsUrl is provided
  if (window.location.hostname.endsWith('github.io')) {
    return null;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws/table?room=${encodeURIComponent(roomId)}`;
}

export function useTableSync(params: {
  roomId: string;
  profile: TableLocalProfile;
  voiceState: {
    voiceJoined: boolean;
    micMuted: boolean;
    isSpeaking: boolean;
    voiceChannel: VoiceChannelId;
  };
  onRemotePing: (ping: TablePingEvent) => void;
  onWebRtcSignal?: (fromPeerId: string, signal: WebRtcSignal) => void;
  onSoundboardCue?: (evt: { channel: VoiceChannelId; cueId: string; senderName: string; fromPeerId: string }) => void;
}) {
  const { roomId, profile, voiceState, onRemotePing, onWebRtcSignal, onSoundboardCue } = params;
  const [roomState, setRoomState] = useState<TableRoomState>(() =>
    createDefaultTableRoomState(roomId)
  );
  const [participants, setParticipants] = useState<TableParticipant[]>([]);
  const [status, setStatus] = useState<SyncTransportStatus>('connecting');
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [capabilities, setCapabilities] = useState<BackendCapabilities>({
    runtime: 'static-offline',
    cloudflareActors: false,
    turnConfigured: false,
    coturnConfigured: false,
    livekitConfigured: false,
    socketIoEnabled: false,
    streamRecovery: false,
    assetStore: 'indexeddb',
  });
  const [remoteCursors, setRemoteCursors] = useState<Record<string, { x: number; y: number }>>({});

  const wsRef = useRef<WebSocket | null>(null);
  const socketIoRef = useRef<Socket | null>(null);
  const bcRef = useRef<BroadcastChannel | null>(null);
  const lastSeqRef = useRef<number>(0);
  const hasJoinedRoomRef = useRef<boolean>(false);
  const recentCueTimestampsRef = useRef<Map<string, number>>(new Map());
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const heartbeatIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const heartbeatTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPingSentAtRef = useRef<number>(0);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const roomStateRef = useRef(roomState);
  roomStateRef.current = roomState;

  const onRemotePingRef = useRef(onRemotePing);
  onRemotePingRef.current = onRemotePing;
  const onWebRtcSignalRef = useRef(onWebRtcSignal);
  onWebRtcSignalRef.current = onWebRtcSignal;
  const onSoundboardCueRef = useRef(onSoundboardCue);
  onSoundboardCueRef.current = onSoundboardCue;

  const profileRef = useRef(profile);
  profileRef.current = profile;
  const voiceStateRef = useRef(voiceState);
  voiceStateRef.current = voiceState;

  const apiHttpOrigin = useMemo(
    () => resolveApiHttpOrigin(profile.customWsUrl),
    [profile.customWsUrl]
  );

  // Probe Edge / Node health capabilities cleanly
  useEffect(() => {
    let cancelled = false;
    if (!apiHttpOrigin) {
      setCapabilities({
        runtime: 'static-offline',
        cloudflareActors: false,
        turnConfigured: false,
        coturnConfigured: false,
        livekitConfigured: false,
        socketIoEnabled: false,
        streamRecovery: false,
        assetStore: 'indexeddb',
      });
      return;
    }

    fetch(`${apiHttpOrigin}/api/health`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        setCapabilities({
          runtime:
            data.runtime === 'cloudflare-workers'
              ? 'cloudflare-workers'
              : data.runtime === 'node-express'
              ? 'node-express'
              : 'static-offline',
          cloudflareActors: Boolean(data.features?.cloudflareActors),
          turnConfigured: Boolean(data.features?.turnConfigured),
          coturnConfigured: Boolean(data.features?.coturnConfigured),
          livekitConfigured: Boolean(data.features?.livekitConfigured),
          socketIoEnabled: Boolean(data.features?.socketIoEnabled),
          streamRecovery: Boolean(data.features?.streamRecovery),
          assetStore: String(data.features?.assetStore || 'indexeddb'),
        });
      })
      .catch(() => {
        if (!cancelled) {
          setCapabilities({
            runtime: 'static-offline',
            cloudflareActors: false,
            turnConfigured: false,
            coturnConfigured: false,
            livekitConfigured: false,
            socketIoEnabled: false,
            streamRecovery: false,
            assetStore: 'indexeddb',
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [apiHttpOrigin]);

  // Persist room state debounced to IndexedDB
  useEffect(() => {
    if (saveTimerRef.current !== null) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      saveRoomToIdb(roomState);
    }, 320);
    return () => {
      if (saveTimerRef.current !== null) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [roomState]);

  const applyIncomingServerMessage = useCallback((msg: TableWsServerMessage) => {
    if ('seq' in msg && typeof msg.seq === 'number' && msg.seq > lastSeqRef.current) {
      lastSeqRef.current = msg.seq;
    }
    switch (msg.type) {
      case 'pong': {
        if (heartbeatTimeoutRef.current !== null) {
          clearTimeout(heartbeatTimeoutRef.current);
          heartbeatTimeoutRef.current = null;
        }
        if (lastPingSentAtRef.current > 0) {
          setRttMs(Math.max(1, Date.now() - lastPingSentAtRef.current));
        }
        break;
      }
      case 'room:state':
        hasJoinedRoomRef.current = true;
        if (typeof msg.latestSeq === 'number' && msg.latestSeq > lastSeqRef.current) {
          lastSeqRef.current = msg.latestSeq;
        }
        setRoomState(msg.state);
        setParticipants(msg.participants);
        break;
      case 'peer:joined':
        setParticipants((prev) =>
          prev.some((p) => p.peerId === msg.peer.peerId)
            ? prev.map((p) => (p.peerId === msg.peer.peerId ? msg.peer : p))
            : [...prev, msg.peer]
        );
        break;
      case 'peer:updated':
        setParticipants((prev) =>
          prev.map((p) => (p.peerId === msg.peer.peerId ? msg.peer : p))
        );
        break;
      case 'peer:left':
        setParticipants((prev) => prev.filter((p) => p.peerId !== msg.peerId));
        setRemoteCursors((prev) => {
          const next = { ...prev };
          delete next[msg.peerId];
          return next;
        });
        break;
      case 'map:updated':
        setRoomState((prev) => ({
          ...prev,
          map: { ...prev.map, ...msg.patch },
          version: prev.version + 1,
          updatedAt: Date.now(),
        }));
        break;
      case 'token:upserted':
        setRoomState((prev) => {
          const exists = prev.tokens.some((t) => t.id === msg.token.id);
          return {
            ...prev,
            tokens: exists
              ? prev.tokens.map((t) => (t.id === msg.token.id ? msg.token : t))
              : [...prev.tokens, msg.token],
            version: prev.version + 1,
            updatedAt: Date.now(),
          };
        });
        break;
      case 'token:moved':
        setRoomState((prev) => ({
          ...prev,
          tokens: prev.tokens.map((t) =>
            t.id === msg.tokenId ? { ...t, x: msg.x, y: msg.y } : t
          ),
          version: prev.version + 1,
          updatedAt: Date.now(),
        }));
        break;
      case 'token:deleted':
        setRoomState((prev) => ({
          ...prev,
          tokens: prev.tokens.filter((t) => t.id !== msg.tokenId),
          version: prev.version + 1,
          updatedAt: Date.now(),
        }));
        break;
      case 'pin:upserted':
        setRoomState((prev) => {
          const exists = prev.pins.some((p) => p.id === msg.pin.id);
          return {
            ...prev,
            pins: exists
              ? prev.pins.map((p) => (p.id === msg.pin.id ? msg.pin : p))
              : [...prev.pins, msg.pin],
            version: prev.version + 1,
            updatedAt: Date.now(),
          };
        });
        break;
      case 'pin:deleted':
        setRoomState((prev) => ({
          ...prev,
          pins: prev.pins.filter((p) => p.id !== msg.pinId),
          version: prev.version + 1,
          updatedAt: Date.now(),
        }));
        break;
      case 'drawing:added':
        setRoomState((prev) =>
          prev.drawings.some((d) => d.id === msg.drawing.id)
            ? prev
            : {
                ...prev,
                drawings: [...prev.drawings, msg.drawing],
                version: prev.version + 1,
                updatedAt: Date.now(),
              }
        );
        break;
      case 'drawing:replaced':
        setRoomState((prev) => ({
          ...prev,
          drawings: msg.drawings,
          version: prev.version + 1,
          updatedAt: Date.now(),
        }));
        break;
      case 'fog:updated':
        setRoomState((prev) => ({
          ...prev,
          fogEnabled: msg.fogEnabled,
          fogShapes: msg.fogShapes,
          version: prev.version + 1,
          updatedAt: Date.now(),
        }));
        break;
      case 'ping:emitted':
        onRemotePingRef.current(msg.ping);
        break;
      case 'cursor:moved':
        setRemoteCursors((prev) => ({
          ...prev,
          [msg.peerId]: { x: msg.x, y: msg.y },
        }));
        break;
      case 'dice:rolled':
        setRoomState((prev) =>
          prev.recentRolls.some((r) => r.id === msg.roll.id)
            ? prev
            : {
                ...prev,
                recentRolls: [msg.roll, ...prev.recentRolls].slice(0, 25),
                version: prev.version + 1,
                updatedAt: Date.now(),
              }
        );
        break;
      case 'voice:soundboard': {
        const dedupeKey = `${msg.fromPeerId}:${msg.cueId}`;
        const now = Date.now();
        const prevTs = recentCueTimestampsRef.current.get(dedupeKey) || 0;
        if (now - prevTs < 350) break;
        recentCueTimestampsRef.current.set(dedupeKey, now);
        onSoundboardCueRef.current?.({
          channel: msg.channel,
          cueId: msg.cueId,
          senderName: msg.senderName,
          fromPeerId: msg.fromPeerId,
        });
        break;
      }
      case 'webrtc:signal':
        onWebRtcSignalRef.current?.(msg.fromPeerId, msg.signal);
        break;
    }
  }, []);

  // Connect WebSocket (with ?room= DO routing + App Heartbeat + Jitter Backoff) + BroadcastChannel
  useEffect(() => {
    let cancelled = false;
    let attempt = 0;
    lastSeqRef.current = 0;
    hasJoinedRoomRef.current = false;

    if (typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href);
        url.searchParams.set('room', roomId);
        window.history.replaceState(null, '', url.toString());
      } catch {
        // Ignore history error
      }
    }

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const bc = new BroadcastChannel(`arcane-table-${roomId}`);
        bc.onmessage = (evt) => {
          if (evt.data?.sourcePeerId === profileRef.current.peerId) return;
          if (evt.data?.serverMsg) {
            applyIncomingServerMessage(evt.data.serverMsg as TableWsServerMessage);
          }
        };
        bcRef.current = bc;
      } catch {
        bcRef.current = null;
      }
    }

    const stopHeartbeat = () => {
      if (heartbeatIntervalRef.current !== null) {
        clearInterval(heartbeatIntervalRef.current);
        heartbeatIntervalRef.current = null;
      }
      if (heartbeatTimeoutRef.current !== null) {
        clearTimeout(heartbeatTimeoutRef.current);
        heartbeatTimeoutRef.current = null;
      }
    };

    const connect = async () => {
      const cached = await loadRoomFromIdb(roomId);
      if (cancelled) return;
      const initial = cached || createDefaultTableRoomState(roomId);
      setRoomState(initial);

      const wsUrl = buildWebSocketUrl(profileRef.current.customWsUrl, roomId);
      if (!wsUrl) {
        setStatus('local-offline');
        setRttMs(null);
        setParticipants([
          {
            peerId: profileRef.current.peerId,
            name: profileRef.current.name,
            color: profileRef.current.color,
            role: profileRef.current.role,
            ...voiceStateRef.current,
          },
        ]);
        return;
      }

      setStatus('connecting');
      try {
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          if (cancelled) {
            ws.close();
            return;
          }
          attempt = 0;
          setStatus('connected');

          const joinMsg: TableWsClientMessage = {
            type: 'room:join',
            roomId,
            peer: {
              peerId: profileRef.current.peerId,
              name: profileRef.current.name,
              color: profileRef.current.color,
              role: profileRef.current.role,
              ...voiceStateRef.current,
            },
            initialState: initial,
            sinceSeq: hasJoinedRoomRef.current ? lastSeqRef.current : undefined,
          };
          ws.send(JSON.stringify(joinMsg));

          // Send an immediate ping to measure RTT + start 18s edge keepalive
          stopHeartbeat();
          lastPingSentAtRef.current = Date.now();
          ws.send(JSON.stringify({ type: 'ping', ts: lastPingSentAtRef.current }));

          heartbeatIntervalRef.current = setInterval(() => {
            if (ws.readyState !== WebSocket.OPEN) return;
            lastPingSentAtRef.current = Date.now();
            ws.send(JSON.stringify({ type: 'ping', ts: lastPingSentAtRef.current }));
            if (heartbeatTimeoutRef.current !== null) {
              clearTimeout(heartbeatTimeoutRef.current);
            }
            heartbeatTimeoutRef.current = setTimeout(() => {
              if (ws.readyState === WebSocket.OPEN) {
                ws.close();
              }
            }, 9000);
          }, 18000);
        };

        ws.onmessage = (evt) => {
          try {
            const msg = JSON.parse(String(evt.data)) as TableWsServerMessage;
            applyIncomingServerMessage(msg);
          } catch {
            // Ignore malformed WS message
          }
        };

        ws.onerror = () => {
          // Handled cleanly in onclose
        };

        ws.onclose = () => {
          stopHeartbeat();
          if (wsRef.current === ws) wsRef.current = null;
          if (cancelled) return;
          setStatus('local-offline');
          setRttMs(null);
          attempt += 1;
          const jitter = Math.random() * 450;
          const delayMs = Math.min(12000, 900 * Math.pow(1.55, attempt) + jitter);
          reconnectTimerRef.current = setTimeout(() => {
            if (!cancelled) connect();
          }, delayMs);
        };
      } catch {
        setStatus('local-offline');
      }
    };

    connect();

    return () => {
      cancelled = true;
      stopHeartbeat();
      if (reconnectTimerRef.current !== null) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      if (bcRef.current) {
        bcRef.current.close();
        bcRef.current = null;
      }
    };
  }, [roomId, profile.customWsUrl, applyIncomingServerMessage]);

  const emitWs = useCallback((msg: TableWsClientMessage, mirrorToBroadcast?: TableWsServerMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    } else if (mirrorToBroadcast && bcRef.current) {
      bcRef.current.postMessage({
        sourcePeerId: profileRef.current.peerId,
        serverMsg: mirrorToBroadcast,
      });
    }
  }, []);

  // Socket.IO fallback signaling ONLY when primary /ws/table socket is down on Node/Express
  useEffect(() => {
    const needsFallback = capabilities.socketIoEnabled && Boolean(apiHttpOrigin) && status !== 'connected';
    if (!needsFallback || !apiHttpOrigin) {
      if (socketIoRef.current) {
        socketIoRef.current.disconnect();
        socketIoRef.current = null;
      }
      return;
    }

    const sock = io(apiHttpOrigin, {
      path: '/socket.io',
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 8,
    });
    socketIoRef.current = sock;

    sock.on('connect', () => {
      sock.emit('voice:join', {
        roomId,
        peerId: profileRef.current.peerId,
        channel: voiceStateRef.current.voiceChannel,
      });
    });

    sock.on(
      'voice:soundboard',
      (evt: { channel: VoiceChannelId; cueId: string; senderName: string; fromPeerId: string }) => {
        const dedupeKey = `${evt.fromPeerId}:${evt.cueId}`;
        const now = Date.now();
        const prevTs = recentCueTimestampsRef.current.get(dedupeKey) || 0;
        if (now - prevTs < 350) return;
        recentCueTimestampsRef.current.set(dedupeKey, now);
        onSoundboardCueRef.current?.(evt);
      }
    );

    sock.on('webrtc:signal', (evt: { fromPeerId: string; signal: WebRtcSignal }) => {
      if (evt?.fromPeerId && evt?.signal) {
        onWebRtcSignalRef.current?.(evt.fromPeerId, evt.signal);
      }
    });

    return () => {
      sock.disconnect();
      if (socketIoRef.current === sock) socketIoRef.current = null;
    };
  }, [capabilities.socketIoEnabled, apiHttpOrigin, roomId, status]);

  useEffect(() => {
    emitWs({
      type: 'voice:state',
      roomId,
      voiceJoined: voiceState.voiceJoined,
      micMuted: voiceState.micMuted,
      isSpeaking: voiceState.isSpeaking,
      voiceChannel: voiceState.voiceChannel,
    });
    if (socketIoRef.current?.connected) {
      socketIoRef.current.emit('voice:join', {
        roomId,
        peerId: profileRef.current.peerId,
        channel: voiceState.voiceChannel,
      });
    }
  }, [roomId, voiceState.voiceJoined, voiceState.micMuted, voiceState.isSpeaking, voiceState.voiceChannel, emitWs]);

  useEffect(() => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: 'room:join',
          roomId,
          peer: {
            peerId: profile.peerId,
            name: profile.name,
            color: profile.color,
            role: profile.role,
            ...voiceStateRef.current,
          },
        } satisfies TableWsClientMessage)
      );
    } else {
      setParticipants((prev) =>
        prev.map((p) =>
          p.peerId === profile.peerId
            ? { ...p, name: profile.name, role: profile.role, color: profile.color }
            : p
        )
      );
    }
  }, [roomId, profile.peerId, profile.name, profile.color, profile.role]);

  const updateMap = useCallback(
    (patch: Partial<TableMapConfig>) => {
      setRoomState((prev) => ({
        ...prev,
        map: { ...prev.map, ...patch },
        updatedAt: Date.now(),
      }));
      emitWs(
        { type: 'map:update', roomId, patch },
        { type: 'map:updated', patch, fromPeerId: profileRef.current.peerId }
      );
    },
    [roomId, emitWs]
  );

  const upsertToken = useCallback(
    (token: TableToken) => {
      setRoomState((prev) => {
        const exists = prev.tokens.some((t) => t.id === token.id);
        return {
          ...prev,
          tokens: exists
            ? prev.tokens.map((t) => (t.id === token.id ? token : t))
            : [...prev.tokens, token],
          updatedAt: Date.now(),
        };
      });
      emitWs(
        { type: 'token:upsert', roomId, token },
        { type: 'token:upserted', token, fromPeerId: profileRef.current.peerId }
      );
    },
    [roomId, emitWs]
  );

  const lastMoveEmitRef = useRef<number>(0);
  const moveToken = useCallback(
    (tokenId: string, x: number, y: number, commit: boolean) => {
      setRoomState((prev) => ({
        ...prev,
        tokens: prev.tokens.map((t) => (t.id === tokenId ? { ...t, x, y } : t)),
        updatedAt: Date.now(),
      }));
      const now = Date.now();
      if (commit || now - lastMoveEmitRef.current > 45) {
        lastMoveEmitRef.current = now;
        emitWs(
          { type: 'token:move', roomId, tokenId, x, y },
          { type: 'token:moved', tokenId, x, y, fromPeerId: profileRef.current.peerId }
        );
      }
    },
    [roomId, emitWs]
  );

  const deleteToken = useCallback(
    (tokenId: string) => {
      setRoomState((prev) => ({
        ...prev,
        tokens: prev.tokens.filter((t) => t.id !== tokenId),
        updatedAt: Date.now(),
      }));
      emitWs(
        { type: 'token:delete', roomId, tokenId },
        { type: 'token:deleted', tokenId, fromPeerId: profileRef.current.peerId }
      );
    },
    [roomId, emitWs]
  );

  const upsertPin = useCallback(
    (pin: TablePin) => {
      setRoomState((prev) => {
        const exists = prev.pins.some((p) => p.id === pin.id);
        return {
          ...prev,
          pins: exists
            ? prev.pins.map((p) => (p.id === pin.id ? pin : p))
            : [...prev.pins, pin],
          updatedAt: Date.now(),
        };
      });
      emitWs(
        { type: 'pin:upsert', roomId, pin },
        { type: 'pin:upserted', pin, fromPeerId: profileRef.current.peerId }
      );
    },
    [roomId, emitWs]
  );

  const deletePin = useCallback(
    (pinId: string) => {
      setRoomState((prev) => ({
        ...prev,
        pins: prev.pins.filter((p) => p.id !== pinId),
        updatedAt: Date.now(),
      }));
      emitWs(
        { type: 'pin:delete', roomId, pinId },
        { type: 'pin:deleted', pinId, fromPeerId: profileRef.current.peerId }
      );
    },
    [roomId, emitWs]
  );

  const addDrawing = useCallback(
    (drawing: TableDrawing) => {
      setRoomState((prev) => ({
        ...prev,
        drawings: [...prev.drawings, drawing],
        updatedAt: Date.now(),
      }));
      emitWs(
        { type: 'drawing:add', roomId, drawing },
        { type: 'drawing:added', drawing, fromPeerId: profileRef.current.peerId }
      );
    },
    [roomId, emitWs]
  );

  const undoDrawing = useCallback(() => {
    const nextDrawings = roomStateRef.current.drawings.slice(0, -1);
    setRoomState((prev) => ({
      ...prev,
      drawings: prev.drawings.slice(0, -1),
      updatedAt: Date.now(),
    }));
    emitWs(
      { type: 'drawing:undo', roomId },
      { type: 'drawing:replaced', drawings: nextDrawings, fromPeerId: profileRef.current.peerId }
    );
  }, [roomId, emitWs]);

  const clearDrawings = useCallback(() => {
    setRoomState((prev) => ({ ...prev, drawings: [], updatedAt: Date.now() }));
    emitWs(
      { type: 'drawing:clear', roomId },
      { type: 'drawing:replaced', drawings: [], fromPeerId: profileRef.current.peerId }
    );
  }, [roomId, emitWs]);

  const toggleFog = useCallback(
    (enabled: boolean) => {
      setRoomState((prev) => ({ ...prev, fogEnabled: enabled, updatedAt: Date.now() }));
      emitWs(
        { type: 'fog:toggle', roomId, enabled },
        {
          type: 'fog:updated',
          fogEnabled: enabled,
          fogShapes: roomStateRef.current.fogShapes,
          fromPeerId: profileRef.current.peerId,
        }
      );
    },
    [roomId, emitWs]
  );

  const addFogShape = useCallback(
    (shape: TableFogShape) => {
      const nextShapes = [...roomStateRef.current.fogShapes, shape];
      setRoomState((prev) => ({
        ...prev,
        fogShapes: [...prev.fogShapes, shape],
        updatedAt: Date.now(),
      }));
      emitWs(
        { type: 'fog:add', roomId, shape },
        {
          type: 'fog:updated',
          fogEnabled: roomStateRef.current.fogEnabled,
          fogShapes: nextShapes,
          fromPeerId: profileRef.current.peerId,
        }
      );
    },
    [roomId, emitWs]
  );

  const clearFog = useCallback(() => {
    setRoomState((prev) => ({ ...prev, fogShapes: [], updatedAt: Date.now() }));
    emitWs(
      { type: 'fog:clear', roomId },
      {
        type: 'fog:updated',
        fogEnabled: roomStateRef.current.fogEnabled,
        fogShapes: [],
        fromPeerId: profileRef.current.peerId,
      }
    );
  }, [roomId, emitWs]);

  const emitPing = useCallback(
    (ping: TablePingEvent) => {
      onRemotePingRef.current(ping);
      emitWs(
        { type: 'ping:emit', roomId, ping },
        { type: 'ping:emitted', ping, fromPeerId: profileRef.current.peerId }
      );
    },
    [roomId, emitWs]
  );

  const lastCursorEmitRef = useRef<number>(0);
  const emitCursor = useCallback(
    (x: number, y: number) => {
      const now = Date.now();
      if (now - lastCursorEmitRef.current < 65) return;
      lastCursorEmitRef.current = now;
      emitWs({ type: 'cursor:move', roomId, x, y });
    },
    [roomId, emitWs]
  );

  const broadcastRoll = useCallback(
    (roll: TableSharedRoll) => {
      setRoomState((prev) => ({
        ...prev,
        recentRolls: [roll, ...prev.recentRolls].slice(0, 25),
        updatedAt: Date.now(),
      }));
      emitWs(
        { type: 'dice:roll', roomId, roll },
        { type: 'dice:rolled', roll, fromPeerId: profileRef.current.peerId }
      );
    },
    [roomId, emitWs]
  );

  const sendWebRtcSignal = useCallback(
    (toPeerId: string, signal: WebRtcSignal) => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'webrtc:signal', roomId, toPeerId, signal }));
      } else if (socketIoRef.current?.connected) {
        socketIoRef.current.emit('webrtc:signal', { roomId, toPeerId, signal });
      }
    },
    [roomId]
  );

  const emitSoundboardCue = useCallback(
    (channel: VoiceChannelId, cueId: string, senderName: string) => {
      const wsOpen = wsRef.current && wsRef.current.readyState === WebSocket.OPEN;
      if (wsOpen) {
        emitWs({ type: 'voice:soundboard', roomId, channel, cueId, senderName });
      } else if (socketIoRef.current?.connected) {
        socketIoRef.current.emit('voice:soundboard', { channel, cueId, senderName });
      } else {
        emitWs(
          { type: 'voice:soundboard', roomId, channel, cueId, senderName },
          {
            type: 'voice:soundboard',
            channel,
            cueId,
            senderName,
            fromPeerId: profileRef.current.peerId,
          }
        );
      }
    },
    [roomId, emitWs]
  );

  const importRoomSnapshot = useCallback(
    (imported: TableRoomState) => {
      const normalized: TableRoomState = {
        ...createDefaultTableRoomState(roomId),
        ...imported,
        roomId,
        updatedAt: Date.now(),
      };
      setRoomState(normalized);
      saveRoomToIdb(normalized);
      updateMap(normalized.map);
      normalized.tokens.forEach((tok) => upsertToken(tok));
      normalized.pins.forEach((pin) => upsertPin(pin));
      emitWs(
        { type: 'drawing:clear', roomId },
        { type: 'drawing:replaced', drawings: normalized.drawings, fromPeerId: profileRef.current.peerId }
      );
      normalized.drawings.forEach((drw) => {
        emitWs({ type: 'drawing:add', roomId, drawing: drw });
      });
      emitWs({ type: 'fog:clear', roomId });
      normalized.fogShapes.forEach((shape) => {
        emitWs({ type: 'fog:add', roomId, shape });
      });
      toggleFog(normalized.fogEnabled);
    },
    [roomId, updateMap, upsertToken, upsertPin, toggleFog, emitWs]
  );

  return {
    roomState,
    participants,
    status,
    rttMs,
    capabilities,
    apiHttpOrigin,
    remoteCursors,
    updateMap,
    upsertToken,
    moveToken,
    deleteToken,
    upsertPin,
    deletePin,
    addDrawing,
    undoDrawing,
    clearDrawings,
    toggleFog,
    addFogShape,
    clearFog,
    emitPing,
    emitCursor,
    broadcastRoll,
    sendWebRtcSignal,
    emitSoundboardCue,
    importRoomSnapshot,
  };
}
