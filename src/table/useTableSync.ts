import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { openDB } from 'idb';
import { io, type Socket } from 'socket.io-client';
import {
  createFirestoreParty,
  joinFirestoreParty,
  kickFirestorePartyMember,
  setFirestorePartyLocked,
} from './firebaseVoice';
import { createDefaultTableRoomState } from './presets';
import type {
  PartySummary,
  PlayerTablePermissions,
  TableChatMessage,
  TableCombatFxEvent,
  TableCombatState,
  TableDrawing,
  TableFogShape,
  TableHandout,
  TableMapConfig,
  TableMapProp,
  TableParticipant,
  TablePin,
  TablePingEvent,
  TableRoomState,
  TableSharedRoll,
  TableSoundscapeState,
  TableSpellTemplate,
  TableToken,
  TableWallSegment,
  TableWsClientMessage,
  TableWsServerMessage,
  VoiceChannelId,
  WebRtcSignal,
} from './types';
import {
  DEFAULT_PLAYER_PERMISSIONS,
  normalizePartyCode,
  normalizeRoomState,
  resolveEffectivePermissions,
  sanitizeChatMessage,
  sanitizeCombatFx,
  sanitizeCombatState,
  sanitizeHandout,
  sanitizePlayerPermissions,
  sanitizePlayerPermissionsMap,
  sanitizeSoundscapeState,
  sanitizeSpellTemplate,
} from './validation';

const DB_NAME = 'arcane_table_vtt_db';
const STORE_NAME = 'rooms';
const PROFILE_STORAGE_KEY = 'arcane_table_profile_v1';
const DM_TOKENS_STORAGE_KEY = 'arcane_table_dm_tokens_v1';
const PERSONAL_ROOM_STORAGE_KEY = 'arcane_table_personal_room_v1';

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

export function hasExplicitRoomInUrl(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('room');
  return Boolean(raw && /^[a-zA-Z0-9_-]{1,48}$/.test(raw));
}

export function generatePersonalRoomId(): string {
  const slug =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`.slice(0, 10);
  return `hall-${slug}`;
}

function generateSecureRoomToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
}

export function getDmTokenForRoom(roomId: string): string {
  try {
    const raw = localStorage.getItem(DM_TOKENS_STORAGE_KEY);
    if (!raw) return '';
    const map = JSON.parse(raw) as Record<string, string>;
    return typeof map[roomId] === 'string' ? map[roomId] : '';
  } catch {
    return '';
  }
}

export function saveDmTokenForRoom(roomId: string, token: string): void {
  try {
    const raw = localStorage.getItem(DM_TOKENS_STORAGE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    map[roomId] = token;
    localStorage.setItem(DM_TOKENS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota error
  }
}

export function ensureDmTokenForRoom(roomId: string): string {
  const existing = getDmTokenForRoom(roomId);
  if (existing) return existing;
  const fresh = generateSecureRoomToken();
  saveDmTokenForRoom(roomId, fresh);
  return fresh;
}

export function getOrCreatePersonalRoomId(): string {
  if (typeof window === 'undefined') return 'arcane-hall';
  try {
    const saved = localStorage.getItem(PERSONAL_ROOM_STORAGE_KEY);
    if (saved && saved !== 'arcane-hall' && /^[a-zA-Z0-9_-]{1,48}$/.test(saved)) {
      ensureDmTokenForRoom(saved);
      return saved;
    }
  } catch {
    // Ignore storage read failure
  }
  const fresh = generatePersonalRoomId();
  try {
    localStorage.setItem(PERSONAL_ROOM_STORAGE_KEY, fresh);
  } catch {
    // Ignore storage write failure
  }
  ensureDmTokenForRoom(fresh);
  return fresh;
}

export function createNewPersonalRoom(): string {
  const fresh = generatePersonalRoomId();
  try {
    localStorage.setItem(PERSONAL_ROOM_STORAGE_KEY, fresh);
  } catch {
    // Ignore storage write failure
  }
  ensureDmTokenForRoom(fresh);
  return fresh;
}

export function getInitialRoomIdFromUrl(): string {
  if (typeof window === 'undefined') return 'arcane-hall';
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('room');
  if (raw && /^[a-zA-Z0-9_-]{1,48}$/.test(raw)) {
    return raw;
  }
  return getOrCreatePersonalRoomId();
}

export function getInitialPartyCodeFromUrl(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  return normalizePartyCode(params.get('code') || '');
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
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return `${parsed.protocol}//${parsed.host}`;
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
      if (parsed.protocol === 'http:') parsed.protocol = 'ws:';
      else if (parsed.protocol === 'https:') parsed.protocol = 'wss:';
      if (parsed.protocol === 'ws:' || parsed.protocol === 'wss:') {
        if (!parsed.pathname || parsed.pathname === '/') {
          parsed.pathname = '/ws/table';
        }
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
  onCombatFx?: (fx: TableCombatFxEvent) => void;
  onWebRtcSignal?: (fromPeerId: string, signal: WebRtcSignal) => void;
  onSoundboardCue?: (evt: { channel: VoiceChannelId; cueId: string; senderName: string; fromPeerId: string }) => void;
  onServerEnforcedRole?: (role: 'gm' | 'player') => void;
  onTableError?: (message: string) => void;
}) {
  const {
    roomId,
    profile,
    voiceState,
    onRemotePing,
    onCombatFx,
    onWebRtcSignal,
    onSoundboardCue,
    onServerEnforcedRole,
    onTableError,
  } = params;
  const [roomState, setRoomState] = useState<TableRoomState>(() =>
    createDefaultTableRoomState(roomId)
  );
  const [participants, setParticipants] = useState<TableParticipant[]>([]);
  const [party, setParty] = useState<PartySummary | null>(null);
  const [partyBusy, setPartyBusy] = useState<boolean>(false);
  const [partyError, setPartyError] = useState<string | null>(null);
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
  const [serverRoomOwner, setServerRoomOwner] = useState<boolean | null>(null);
  const onServerEnforcedRoleRef = useRef(onServerEnforcedRole);
  onServerEnforcedRoleRef.current = onServerEnforcedRole;
  const onTableErrorRef = useRef(onTableError);
  onTableErrorRef.current = onTableError;
  const partyBlockedRef = useRef<boolean>(false);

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
  const onCombatFxRef = useRef(onCombatFx);
  onCombatFxRef.current = onCombatFx;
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
      case 'room:state': {
        hasJoinedRoomRef.current = true;
        partyBlockedRef.current = false;
        if (typeof msg.latestSeq === 'number' && msg.latestSeq > lastSeqRef.current) {
          lastSeqRef.current = msg.latestSeq;
        }
        const normalized = normalizeRoomState(msg.state, roomId);
        setRoomState((prev) => {
          const localWhispers =
            prev.roomId === roomId
              ? prev.chatMessages.filter((m) => Boolean(m.recipientPeerId))
              : [];
          if (localWhispers.length === 0) return normalized;
          const merged = [...normalized.chatMessages, ...localWhispers]
            .sort((a, b) => a.timestamp - b.timestamp)
            .slice(-120);
          return { ...normalized, chatMessages: merged };
        });
        setParticipants(msg.participants);
        if (msg.party !== undefined) {
          setParty(msg.party);
        }
        if (typeof msg.isRoomOwner === 'boolean') {
          setServerRoomOwner(msg.isRoomOwner);
        } else if (msg.yourRole) {
          setServerRoomOwner(msg.yourRole === 'gm');
        }
        if (msg.yourRole && msg.yourRole !== profileRef.current.role) {
          onServerEnforcedRoleRef.current?.(msg.yourRole);
        }
        break;
      }
      case 'party:meta':
        setParty(msg.party);
        break;
      case 'party:kicked':
        partyBlockedRef.current = true;
        setPartyError(msg.reason || 'Removed from party by the DM.');
        break;
      case 'room:join_denied':
        partyBlockedRef.current = true;
        setPartyError(msg.message || 'Unable to join this party.');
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
      case 'permissions:updated':
        setRoomState((prev) => ({
          ...prev,
          playerPermissions: sanitizePlayerPermissionsMap(msg.playerPermissions),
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
      case 'prop:upserted':
        setRoomState((prev) => {
          const exists = prev.props.some((p) => p.id === msg.prop.id);
          return {
            ...prev,
            props: exists
              ? prev.props.map((p) => (p.id === msg.prop.id ? msg.prop : p))
              : [...prev.props, msg.prop],
            version: prev.version + 1,
            updatedAt: Date.now(),
          };
        });
        break;
      case 'prop:deleted':
        setRoomState((prev) => ({
          ...prev,
          props: prev.props.filter((p) => p.id !== msg.propId),
          version: prev.version + 1,
          updatedAt: Date.now(),
        }));
        break;
      case 'wall:upserted':
        setRoomState((prev) => {
          const exists = prev.walls.some((w) => w.id === msg.wall.id);
          return {
            ...prev,
            walls: exists
              ? prev.walls.map((w) => (w.id === msg.wall.id ? msg.wall : w))
              : [...prev.walls, msg.wall],
            version: prev.version + 1,
            updatedAt: Date.now(),
          };
        });
        break;
      case 'wall:deleted':
        setRoomState((prev) => ({
          ...prev,
          walls: prev.walls.filter((w) => w.id !== msg.wallId),
          version: prev.version + 1,
          updatedAt: Date.now(),
        }));
        break;
      case 'wall:cleared':
        setRoomState((prev) => ({
          ...prev,
          walls: [],
          version: prev.version + 1,
          updatedAt: Date.now(),
        }));
        break;
      case 'vision:toggled':
        setRoomState((prev) => ({
          ...prev,
          dynamicVision: msg.dynamicVision,
          version: prev.version + 1,
          updatedAt: Date.now(),
        }));
        break;
      case 'combat:updated':
        setRoomState((prev) => ({
          ...prev,
          combat: sanitizeCombatState(msg.combat),
          version: prev.version + 1,
          updatedAt: Date.now(),
        }));
        break;
      case 'soundscape:updated':
        setRoomState((prev) => ({
          ...prev,
          soundscape: sanitizeSoundscapeState(msg.soundscape),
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
      case 'template:upserted':
        setRoomState((prev) => {
          const exists = prev.spellTemplates.some((t) => t.id === msg.template.id);
          return {
            ...prev,
            spellTemplates: exists
              ? prev.spellTemplates.map((t) => (t.id === msg.template.id ? msg.template : t))
              : [...prev.spellTemplates, msg.template],
            version: prev.version + 1,
            updatedAt: Date.now(),
          };
        });
        break;
      case 'template:deleted':
        setRoomState((prev) => ({
          ...prev,
          spellTemplates: prev.spellTemplates.filter((t) => t.id !== msg.templateId),
          version: prev.version + 1,
          updatedAt: Date.now(),
        }));
        break;
      case 'template:cleared':
        setRoomState((prev) => ({
          ...prev,
          spellTemplates: [],
          version: prev.version + 1,
          updatedAt: Date.now(),
        }));
        break;
      case 'chat:sent': {
        const cleanMsg = sanitizeChatMessage(msg.message);
        if (!cleanMsg) break;
        const myPeerId = profileRef.current.peerId;
        if (
          cleanMsg.recipientPeerId &&
          cleanMsg.recipientPeerId !== myPeerId &&
          cleanMsg.senderPeerId !== myPeerId
        ) {
          break;
        }
        setRoomState((prev) =>
          prev.chatMessages.some((m) => m.id === cleanMsg.id)
            ? prev
            : {
                ...prev,
                chatMessages: [...prev.chatMessages, cleanMsg].slice(-120),
                updatedAt: Date.now(),
              }
        );
        break;
      }
      case 'handout:upserted': {
        const cleanHandout = sanitizeHandout(msg.handout);
        if (!cleanHandout) break;
        setRoomState((prev) => {
          const exists = prev.handouts.some((h) => h.id === cleanHandout.id);
          return {
            ...prev,
            handouts: exists
              ? prev.handouts.map((h) => (h.id === cleanHandout.id ? cleanHandout : h))
              : [cleanHandout, ...prev.handouts].slice(0, 60),
            version: prev.version + 1,
            updatedAt: Date.now(),
          };
        });
        break;
      }
      case 'handout:deleted':
        setRoomState((prev) => ({
          ...prev,
          handouts: prev.handouts.filter((h) => h.id !== msg.handoutId),
          version: prev.version + 1,
          updatedAt: Date.now(),
        }));
        break;
      case 'fx:emitted': {
        const cleanFx = sanitizeCombatFx(msg.fx);
        if (cleanFx) {
          onCombatFxRef.current?.(cleanFx);
        }
        break;
      }
      case 'room:imported':
        setRoomState(normalizeRoomState(msg.state, roomId));
        break;
      case 'error':
        if (msg.message) {
          onTableErrorRef.current?.(msg.message);
        }
        break;
    }
  }, [roomId]);

  // Connect WebSocket (with ?room= DO routing + App Heartbeat + Jitter Backoff) + BroadcastChannel
  useEffect(() => {
    let cancelled = false;
    let attempt = 0;
    lastSeqRef.current = 0;
    hasJoinedRoomRef.current = false;
    partyBlockedRef.current = false;
    setServerRoomOwner(null);

    if (typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href);
        // Only reflect ?room= in the address bar when already in an explicit/shared room URL;
        // private per-browser personal tables keep the URL clean so copying the homepage doesn't leak room IDs.
        if (url.searchParams.has('room')) {
          url.searchParams.set('room', roomId);
          window.history.replaceState(null, '', url.toString());
        }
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
      const initial = cached ? normalizeRoomState(cached, roomId) : createDefaultTableRoomState(roomId);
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
          partyBlockedRef.current = false;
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
            dmToken: getDmTokenForRoom(roomId) || undefined,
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
          if (partyBlockedRef.current) return;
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

  // Fetch party record attached to current room (if any) on room/origin changes
  useEffect(() => {
    let cancelled = false;
    if (!apiHttpOrigin) return;
    fetch(`${apiHttpOrigin}/api/party/by-room/${encodeURIComponent(roomId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return;
        if (data?.ok && data.party) {
          setParty(data.party as PartySummary);
        } else {
          setParty((prev) => (prev && prev.roomId === roomId ? prev : null));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [apiHttpOrigin, roomId]);

  useEffect(() => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: 'room:join',
          roomId,
          dmToken: getDmTokenForRoom(roomId) || undefined,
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

  const canEditPermission = useCallback(
    (permKey: keyof ReturnType<typeof resolveEffectivePermissions>): boolean => {
      const perms = resolveEffectivePermissions(
        roomStateRef.current,
        profileRef.current.peerId,
        profileRef.current.role
      );
      return Boolean(perms[permKey]);
    },
    []
  );

  const updateMap = useCallback(
    (patch: Partial<TableMapConfig>) => {
      if (!canEditPermission('map')) return;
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
    [roomId, emitWs, canEditPermission]
  );

  const upsertToken = useCallback(
    (token: TableToken) => {
      const role = profileRef.current.role;
      const peerId = profileRef.current.peerId;
      const perms = resolveEffectivePermissions(roomStateRef.current, peerId, role);
      const existing = roomStateRef.current.tokens.find((t) => t.id === token.id);
      if (role !== 'gm') {
        if (!existing && !perms.manageTokens) return;
        if (existing) {
          if (existing.hiddenFromPlayers || existing.locked) return;
          const isOwn = Boolean(existing.ownerPeerId && existing.ownerPeerId === peerId);
          if (!perms.manageTokens && !(perms.moveOwnTokens && isOwn)) return;
        }
      }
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
      const role = profileRef.current.role;
      const peerId = profileRef.current.peerId;
      const perms = resolveEffectivePermissions(roomStateRef.current, peerId, role);
      const existing = roomStateRef.current.tokens.find((t) => t.id === tokenId);
      if (role !== 'gm' && existing) {
        if (existing.locked || existing.hiddenFromPlayers) return;
        const isOwn = Boolean(existing.ownerPeerId && existing.ownerPeerId === peerId);
        if (!perms.manageTokens && !(perms.moveOwnTokens && isOwn)) return;
      }
      if (commit) {
        setRoomState((prev) => ({
          ...prev,
          tokens: prev.tokens.map((t) => (t.id === tokenId ? { ...t, x, y } : t)),
          updatedAt: Date.now(),
        }));
      }
      const now = Date.now();
      if (commit || now - lastMoveEmitRef.current > 45) {
        lastMoveEmitRef.current = now;
        emitWs(
          { type: 'token:move', roomId, tokenId, x, y },
          commit
            ? { type: 'token:moved', tokenId, x, y, fromPeerId: profileRef.current.peerId }
            : undefined
        );
      }
    },
    [roomId, emitWs]
  );

  const deleteToken = useCallback(
    (tokenId: string) => {
      if (!canEditPermission('manageTokens')) return;
      const existing = roomStateRef.current.tokens.find((t) => t.id === tokenId);
      if (
        existing &&
        profileRef.current.role !== 'gm' &&
        (existing.locked || existing.hiddenFromPlayers)
      ) {
        return;
      }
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
    [roomId, emitWs, canEditPermission]
  );

  const upsertPin = useCallback(
    (pin: TablePin) => {
      if (!canEditPermission('pins')) return;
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
    [roomId, emitWs, canEditPermission]
  );

  const deletePin = useCallback(
    (pinId: string) => {
      if (!canEditPermission('pins')) return;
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
    [roomId, emitWs, canEditPermission]
  );

  const addDrawing = useCallback(
    (drawing: TableDrawing) => {
      if (!canEditPermission('draw')) return;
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
    [roomId, emitWs, canEditPermission]
  );

  const undoDrawing = useCallback(() => {
    if (!canEditPermission('draw')) return;
    const cur = roomStateRef.current.drawings;
    if (cur.length === 0) return;
    const isGm = profileRef.current.role === 'gm';
    const peerId = profileRef.current.peerId;
    let nextDrawings: TableDrawing[];
    if (isGm) {
      nextDrawings = cur.slice(0, -1);
    } else {
      const revIdx = [...cur].reverse().findIndex((d) => d.authorId === peerId);
      if (revIdx === -1) return;
      const targetIdx = cur.length - 1 - revIdx;
      nextDrawings = [...cur.slice(0, targetIdx), ...cur.slice(targetIdx + 1)];
    }
    setRoomState((prev) => ({
      ...prev,
      drawings: nextDrawings,
      updatedAt: Date.now(),
    }));
    emitWs(
      isGm ? { type: 'drawing:undo', roomId } : { type: 'drawing:undo', roomId, authorId: peerId },
      { type: 'drawing:replaced', drawings: nextDrawings, fromPeerId: peerId }
    );
  }, [roomId, emitWs, canEditPermission]);

  const eraseDrawings = useCallback(
    (drawingIds: string[]) => {
      if (!Array.isArray(drawingIds) || drawingIds.length === 0) return;
      const idSet = new Set(drawingIds);
      const peerId = profileRef.current.peerId;
      const role = profileRef.current.role;
      const perms = resolveEffectivePermissions(roomStateRef.current, peerId, role);
      const canEraseAny = role === 'gm' || perms.eraseAny;
      if (role !== 'gm' && !perms.draw && !perms.eraseAny) return;
      const cur = roomStateRef.current.drawings;
      const nextDrawings = cur.filter((d) => {
        if (!idSet.has(d.id)) return true;
        if (canEraseAny || d.authorId === peerId) return false;
        return true;
      });
      if (nextDrawings.length === cur.length) return;
      setRoomState((prev) => ({
        ...prev,
        drawings: nextDrawings,
        updatedAt: Date.now(),
      }));
      emitWs(
        { type: 'drawing:erase', roomId, drawingIds },
        { type: 'drawing:replaced', drawings: nextDrawings, fromPeerId: peerId }
      );
    },
    [roomId, emitWs]
  );

  const clearDrawings = useCallback(() => {
    if (profileRef.current.role !== 'gm' && !canEditPermission('eraseAny')) return;
    setRoomState((prev) => ({ ...prev, drawings: [], updatedAt: Date.now() }));
    emitWs(
      { type: 'drawing:clear', roomId },
      { type: 'drawing:replaced', drawings: [], fromPeerId: profileRef.current.peerId }
    );
  }, [roomId, emitWs, canEditPermission]);

  const setPlayerPermissions = useCallback(
    (targetPeerId: string, permissions: Partial<PlayerTablePermissions>) => {
      if (profileRef.current.role !== 'gm') return;
      const cleanTarget = targetPeerId === '__default__' ? '__default__' : targetPeerId.trim();
      if (!cleanTarget) return;
      const prevTarget =
        roomStateRef.current.playerPermissions?.[cleanTarget] || DEFAULT_PLAYER_PERMISSIONS;
      const cleanPerms = sanitizePlayerPermissions(permissions, prevTarget);
      const nextMap = {
        ...(roomStateRef.current.playerPermissions || {}),
        [cleanTarget]: cleanPerms,
      };
      setRoomState((prev) => ({
        ...prev,
        playerPermissions: nextMap,
        updatedAt: Date.now(),
      }));
      emitWs(
        { type: 'permissions:set', roomId, targetPeerId: cleanTarget, permissions: cleanPerms },
        {
          type: 'permissions:updated',
          playerPermissions: nextMap,
          fromPeerId: profileRef.current.peerId,
        }
      );
    },
    [roomId, emitWs]
  );

  const toggleFog = useCallback(
    (enabled: boolean) => {
      if (!canEditPermission('fog')) return;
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
    [roomId, emitWs, canEditPermission]
  );

  const addFogShape = useCallback(
    (shape: TableFogShape) => {
      if (!canEditPermission('fog')) return;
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
    [roomId, emitWs, canEditPermission]
  );

  const upsertProp = useCallback(
    (prop: TableMapProp) => {
      if (!canEditPermission('map') && !canEditPermission('manageTokens')) return;
      setRoomState((prev) => {
        const exists = prev.props.some((p) => p.id === prop.id);
        return {
          ...prev,
          props: exists
            ? prev.props.map((p) => (p.id === prop.id ? prop : p))
            : [...prev.props, prop],
          updatedAt: Date.now(),
        };
      });
      emitWs(
        { type: 'prop:upsert', roomId, prop },
        { type: 'prop:upserted', prop, fromPeerId: profileRef.current.peerId }
      );
    },
    [roomId, emitWs, canEditPermission]
  );

  const deleteProp = useCallback(
    (propId: string) => {
      if (!canEditPermission('map') && !canEditPermission('manageTokens')) return;
      setRoomState((prev) => ({
        ...prev,
        props: prev.props.filter((p) => p.id !== propId),
        updatedAt: Date.now(),
      }));
      emitWs(
        { type: 'prop:delete', roomId, propId },
        { type: 'prop:deleted', propId, fromPeerId: profileRef.current.peerId }
      );
    },
    [roomId, emitWs, canEditPermission]
  );

  const upsertWall = useCallback(
    (wall: TableWallSegment) => {
      if (!canEditPermission('fog')) return;
      setRoomState((prev) => {
        const exists = prev.walls.some((w) => w.id === wall.id);
        return {
          ...prev,
          walls: exists
            ? prev.walls.map((w) => (w.id === wall.id ? wall : w))
            : [...prev.walls, wall],
          updatedAt: Date.now(),
        };
      });
      emitWs(
        { type: 'wall:upsert', roomId, wall },
        { type: 'wall:upserted', wall, fromPeerId: profileRef.current.peerId }
      );
    },
    [roomId, emitWs, canEditPermission]
  );

  const deleteWall = useCallback(
    (wallId: string) => {
      if (!canEditPermission('fog')) return;
      setRoomState((prev) => ({
        ...prev,
        walls: prev.walls.filter((w) => w.id !== wallId),
        updatedAt: Date.now(),
      }));
      emitWs(
        { type: 'wall:delete', roomId, wallId },
        { type: 'wall:deleted', wallId, fromPeerId: profileRef.current.peerId }
      );
    },
    [roomId, emitWs, canEditPermission]
  );

  const clearWalls = useCallback(() => {
    if (!canEditPermission('fog')) return;
    setRoomState((prev) => ({ ...prev, walls: [], updatedAt: Date.now() }));
    emitWs(
      { type: 'wall:clear', roomId },
      { type: 'wall:cleared', fromPeerId: profileRef.current.peerId }
    );
  }, [roomId, emitWs, canEditPermission]);

  const toggleDynamicVision = useCallback(
    (enabled: boolean) => {
      if (!canEditPermission('fog')) return;
      setRoomState((prev) => ({ ...prev, dynamicVision: enabled, updatedAt: Date.now() }));
      emitWs(
        { type: 'vision:toggle', roomId, enabled },
        { type: 'vision:toggled', dynamicVision: enabled, fromPeerId: profileRef.current.peerId }
      );
    },
    [roomId, emitWs, canEditPermission]
  );

  const updateCombat = useCallback(
    (combat: TableCombatState) => {
      const clean = sanitizeCombatState(combat);
      setRoomState((prev) => ({
        ...prev,
        combat: clean,
        updatedAt: Date.now(),
      }));
      emitWs(
        { type: 'combat:update', roomId, combat: clean },
        { type: 'combat:updated', combat: clean, fromPeerId: profileRef.current.peerId }
      );
    },
    [roomId, emitWs]
  );

  const updateSoundscape = useCallback(
    (soundscape: TableSoundscapeState) => {
      if (profileRef.current.role !== 'gm') return;
      const clean = sanitizeSoundscapeState({
        ...soundscape,
        updatedBy: profileRef.current.name,
        updatedAt: Date.now(),
      });
      setRoomState((prev) => ({
        ...prev,
        soundscape: clean,
        updatedAt: Date.now(),
      }));
      emitWs(
        { type: 'soundscape:update', roomId, soundscape: clean },
        { type: 'soundscape:updated', soundscape: clean, fromPeerId: profileRef.current.peerId }
      );
    },
    [roomId, emitWs]
  );

  const clearFog = useCallback(() => {
    if (!canEditPermission('fog')) return;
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
  }, [roomId, emitWs, canEditPermission]);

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

  const upsertTemplate = useCallback(
    (template: TableSpellTemplate) => {
      const clean = sanitizeSpellTemplate(template);
      if (!clean) return;
      setRoomState((prev) => {
        const exists = prev.spellTemplates.some((t) => t.id === clean.id);
        return {
          ...prev,
          spellTemplates: exists
            ? prev.spellTemplates.map((t) => (t.id === clean.id ? clean : t))
            : [...prev.spellTemplates, clean].slice(-40),
          updatedAt: Date.now(),
        };
      });
      emitWs(
        { type: 'template:upsert', roomId, template: clean },
        { type: 'template:upserted', template: clean, fromPeerId: profileRef.current.peerId }
      );
    },
    [roomId, emitWs]
  );

  const deleteTemplate = useCallback(
    (templateId: string) => {
      setRoomState((prev) => ({
        ...prev,
        spellTemplates: prev.spellTemplates.filter((t) => t.id !== templateId),
        updatedAt: Date.now(),
      }));
      emitWs(
        { type: 'template:delete', roomId, templateId },
        { type: 'template:deleted', templateId, fromPeerId: profileRef.current.peerId }
      );
    },
    [roomId, emitWs]
  );

  const clearTemplates = useCallback(() => {
    setRoomState((prev) => ({ ...prev, spellTemplates: [], updatedAt: Date.now() }));
    emitWs(
      { type: 'template:clear', roomId },
      { type: 'template:cleared', fromPeerId: profileRef.current.peerId }
    );
  }, [roomId, emitWs]);

  const sendChatMessage = useCallback(
    (message: TableChatMessage) => {
      const clean = sanitizeChatMessage(message);
      if (!clean) return;
      setRoomState((prev) => ({
        ...prev,
        chatMessages: prev.chatMessages.some((m) => m.id === clean.id)
          ? prev.chatMessages
          : [...prev.chatMessages, clean].slice(-120),
        updatedAt: Date.now(),
      }));
      emitWs(
        { type: 'chat:send', roomId, message: clean },
        { type: 'chat:sent', message: clean, fromPeerId: profileRef.current.peerId }
      );
    },
    [roomId, emitWs]
  );

  const upsertHandout = useCallback(
    (handout: TableHandout) => {
      const clean = sanitizeHandout(handout);
      if (!clean) return;
      setRoomState((prev) => {
        const exists = prev.handouts.some((h) => h.id === clean.id);
        return {
          ...prev,
          handouts: exists
            ? prev.handouts.map((h) => (h.id === clean.id ? clean : h))
            : [clean, ...prev.handouts].slice(0, 60),
          updatedAt: Date.now(),
        };
      });
      emitWs(
        { type: 'handout:upsert', roomId, handout: clean },
        { type: 'handout:upserted', handout: clean, fromPeerId: profileRef.current.peerId }
      );
    },
    [roomId, emitWs]
  );

  const deleteHandout = useCallback(
    (handoutId: string) => {
      setRoomState((prev) => ({
        ...prev,
        handouts: prev.handouts.filter((h) => h.id !== handoutId),
        updatedAt: Date.now(),
      }));
      emitWs(
        { type: 'handout:delete', roomId, handoutId },
        { type: 'handout:deleted', handoutId, fromPeerId: profileRef.current.peerId }
      );
    },
    [roomId, emitWs]
  );

  const emitCombatFx = useCallback(
    (fx: TableCombatFxEvent) => {
      const clean = sanitizeCombatFx(fx);
      if (!clean) return;
      onCombatFxRef.current?.(clean);
      emitWs(
        { type: 'fx:emit', roomId, fx: clean },
        { type: 'fx:emitted', fx: clean, fromPeerId: profileRef.current.peerId }
      );
    },
    [roomId, emitWs]
  );

  const importRoomSnapshot = useCallback(
    (imported: TableRoomState) => {
      if (profileRef.current.role !== 'gm') return;
      const normalized = {
        ...normalizeRoomState(imported, roomId),
        roomId,
        updatedAt: Date.now(),
      };
      setRoomState(normalized);
      saveRoomToIdb(normalized);
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        emitWs(
          { type: 'room:import', roomId, state: normalized },
          { type: 'room:imported', state: normalized, fromPeerId: profileRef.current.peerId }
        );
      } else if (bcRef.current) {
        bcRef.current.postMessage({
          sourcePeerId: profileRef.current.peerId,
          serverMsg: {
            type: 'room:imported',
            state: normalized,
            fromPeerId: profileRef.current.peerId,
          } satisfies TableWsServerMessage,
        });
      }
    },
    [roomId, emitWs]
  );

  const isHostDm = useMemo(() => {
    if (!party) return false;
    return Boolean(getDmTokenForRoom(party.roomId)) || party.hostPeerId === profile.peerId;
  }, [party, profile.peerId]);

  const canClaimGm = useMemo(() => {
    if (party) return isHostDm;
    if (serverRoomOwner !== null) return serverRoomOwner;
    return Boolean(getDmTokenForRoom(roomId));
  }, [party, isHostDm, serverRoomOwner, roomId]);

  const createParty = useCallback(
    async (opts?: { title?: string; maxPlayers?: number; bindCurrentRoom?: boolean; firestoreUid?: string | null }) => {
      setPartyError(null);
      setPartyBusy(true);
      try {
        if (!apiHttpOrigin) {
          if (!opts?.firestoreUid) {
            throw new Error('Sign in with Google or connect a backend server to host a DM Party Code.');
          }
          const created = await createFirestoreParty({
            uid: opts.firestoreUid,
            hostPeerId: profileRef.current.peerId,
            hostName: profileRef.current.name,
            title: opts.title,
            maxPlayers: opts.maxPlayers,
          });
          setParty(created);
          return { party: created, roomId: created.roomId, role: 'gm' as const };
        }

        const res = await fetch(`${apiHttpOrigin}/api/party/create`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            hostPeerId: profileRef.current.peerId,
            hostName: profileRef.current.name,
            title: opts?.title || roomStateRef.current.map.name,
            maxPlayers: opts?.maxPlayers || 12,
            roomId: opts?.bindCurrentRoom ? roomId : undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data?.ok) {
          throw new Error(data?.error || 'Could not create DM party code.');
        }
        if (typeof data.dmToken === 'string' && data.dmToken) {
          saveDmTokenForRoom(data.roomId, data.dmToken);
        }
        setParty(data.party as PartySummary);
        return {
          party: data.party as PartySummary,
          roomId: String(data.roomId),
          role: 'gm' as const,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to create DM party.';
        setPartyError(msg);
        throw err;
      } finally {
        setPartyBusy(false);
      }
    },
    [apiHttpOrigin, roomId]
  );

  const joinPartyByCode = useCallback(
    async (opts: { code: string; playerName?: string; firestoreUid?: string | null }) => {
      setPartyError(null);
      setPartyBusy(true);
      try {
        const cleanCode = normalizePartyCode(opts.code);
        if (!cleanCode) {
          throw new Error('Enter a valid 6-character DM party code.');
        }
        const playerName = (opts.playerName ?? profileRef.current.name).trim() || 'Adventurer';

        if (!apiHttpOrigin) {
          if (!opts.firestoreUid) {
            throw new Error('Sign in with Google or connect a sync endpoint to join by DM code.');
          }
          const res = await joinFirestoreParty({
            code: cleanCode,
            uid: opts.firestoreUid,
            peerId: profileRef.current.peerId,
            name: playerName,
          });
          setParty(res.party);
          return { party: res.party, roomId: res.party.roomId, role: res.role };
        }

        const lookupRes = await fetch(`${apiHttpOrigin}/api/party/${encodeURIComponent(cleanCode)}`);
        const lookupData = await lookupRes.json().catch(() => null);
        if (!lookupRes.ok || !lookupData?.ok) {
          throw new Error(lookupData?.error || 'Party code not found.');
        }
        const existingRoomId = String(lookupData.party?.roomId || '');
        const storedDmToken = existingRoomId ? getDmTokenForRoom(existingRoomId) : '';

        const res = await fetch(`${apiHttpOrigin}/api/party/join`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: cleanCode,
            peerId: profileRef.current.peerId,
            name: playerName,
            dmToken: storedDmToken || undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data?.ok) {
          throw new Error(data?.error || 'Could not join party.');
        }
        partyBlockedRef.current = false;
        setParty(data.party as PartySummary);
        return {
          party: data.party as PartySummary,
          roomId: String(data.roomId),
          role: (data.role === 'gm' ? 'gm' : 'player') as 'gm' | 'player',
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to join party.';
        setPartyError(msg);
        throw err;
      } finally {
        setPartyBusy(false);
      }
    },
    [apiHttpOrigin]
  );

  const togglePartyLock = useCallback(
    async (locked: boolean, firestoreUid?: string | null) => {
      if (!party) return;
      setPartyError(null);
      setPartyBusy(true);
      try {
        if (!apiHttpOrigin) {
          if (!firestoreUid) throw new Error('Backend server required.');
          await setFirestorePartyLocked(party.code, locked);
          setParty((prev) => (prev ? { ...prev, locked } : prev));
          return;
        }
        const dmToken = getDmTokenForRoom(party.roomId);
        const res = await fetch(`${apiHttpOrigin}/api/party/lock`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: party.code, dmToken, locked }),
        });
        const data = await res.json();
        if (!res.ok || !data?.ok) throw new Error(data?.error || 'Could not update party lock.');
        setParty(data.party as PartySummary);
      } catch (err) {
        setPartyError(err instanceof Error ? err.message : 'Failed to toggle party lock.');
      } finally {
        setPartyBusy(false);
      }
    },
    [apiHttpOrigin, party]
  );

  const rotatePartyCode = useCallback(async () => {
    if (!party || !apiHttpOrigin) return;
    setPartyError(null);
    setPartyBusy(true);
    try {
      const dmToken = getDmTokenForRoom(party.roomId);
      const res = await fetch(`${apiHttpOrigin}/api/party/rotate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: party.code, dmToken }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) throw new Error(data?.error || 'Could not rotate DM code.');
      setParty(data.party as PartySummary);
    } catch (err) {
      setPartyError(err instanceof Error ? err.message : 'Failed to rotate DM code.');
    } finally {
      setPartyBusy(false);
    }
  }, [apiHttpOrigin, party]);

  const kickPartyMember = useCallback(
    async (targetPeerId: string, firestoreUid?: string | null) => {
      if (!party) return;
      setPartyError(null);
      setPartyBusy(true);
      try {
        if (!apiHttpOrigin) {
          if (!firestoreUid) throw new Error('Backend server required.');
          await kickFirestorePartyMember(party.code, targetPeerId);
          setParty((prev) =>
            prev
              ? {
                  ...prev,
                  members: prev.members.filter((m) => m.peerId !== targetPeerId),
                  memberCount: Math.max(1, prev.memberCount - 1),
                }
              : prev
          );
          return;
        }
        const dmToken = getDmTokenForRoom(party.roomId);
        const res = await fetch(`${apiHttpOrigin}/api/party/kick`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: party.code, dmToken, targetPeerId }),
        });
        const data = await res.json();
        if (!res.ok || !data?.ok) throw new Error(data?.error || 'Could not remove player.');
        setParty(data.party as PartySummary);
      } catch (err) {
        setPartyError(err instanceof Error ? err.message : 'Failed to kick player.');
      } finally {
        setPartyBusy(false);
      }
    },
    [apiHttpOrigin, party]
  );

  return {
    roomState,
    participants,
    party,
    isHostDm,
    canClaimGm,
    partyBusy,
    partyError,
    setPartyError,
    status,
    rttMs,
    capabilities,
    apiHttpOrigin,
    remoteCursors,
    updateMap,
    upsertToken,
    moveToken,
    deleteToken,
    upsertProp,
    deleteProp,
    upsertPin,
    deletePin,
    addDrawing,
    undoDrawing,
    eraseDrawings,
    clearDrawings,
    upsertWall,
    deleteWall,
    clearWalls,
    setPlayerPermissions,
    toggleFog,
    toggleDynamicVision,
    addFogShape,
    clearFog,
    updateCombat,
    updateSoundscape,
    emitPing,
    emitCursor,
    broadcastRoll,
    sendWebRtcSignal,
    emitSoundboardCue,
    upsertTemplate,
    deleteTemplate,
    clearTemplates,
    sendChatMessage,
    upsertHandout,
    deleteHandout,
    emitCombatFx,
    importRoomSnapshot,
    createParty,
    joinPartyByCode,
    togglePartyLock,
    rotatePartyCode,
    kickPartyMember,
  };
}
