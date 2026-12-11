import type {
  PlayerTablePermissions,
  TableDrawing,
  TableFogShape,
  TableMapConfig,
  TablePin,
  TableRoomState,
  TableSharedRoll,
  TableToken,
} from './types';

export const DEFAULT_PLAYER_PERMISSIONS: PlayerTablePermissions = {
  measure: true,
  ping: true,
  moveOwnTokens: true,
  manageTokens: false,
  draw: false,
  eraseAny: false,
  pins: false,
  fog: false,
  map: false,
};

export const GM_FULL_PERMISSIONS: PlayerTablePermissions = {
  measure: true,
  ping: true,
  moveOwnTokens: true,
  manageTokens: true,
  draw: true,
  eraseAny: true,
  pins: true,
  fog: true,
  map: true,
};

export function sanitizePlayerPermissions(
  raw: unknown,
  base: PlayerTablePermissions = DEFAULT_PLAYER_PERMISSIONS
): PlayerTablePermissions {
  if (!raw || typeof raw !== 'object') return { ...base };
  const p = raw as Record<string, unknown>;
  return {
    measure: typeof p.measure === 'boolean' ? p.measure : base.measure,
    ping: typeof p.ping === 'boolean' ? p.ping : base.ping,
    moveOwnTokens: typeof p.moveOwnTokens === 'boolean' ? p.moveOwnTokens : base.moveOwnTokens,
    manageTokens: typeof p.manageTokens === 'boolean' ? p.manageTokens : base.manageTokens,
    draw: typeof p.draw === 'boolean' ? p.draw : base.draw,
    eraseAny: typeof p.eraseAny === 'boolean' ? p.eraseAny : base.eraseAny,
    pins: typeof p.pins === 'boolean' ? p.pins : base.pins,
    fog: typeof p.fog === 'boolean' ? p.fog : base.fog,
    map: typeof p.map === 'boolean' ? p.map : base.map,
  };
}

export function sanitizePlayerPermissionsMap(
  raw: unknown
): Record<string, PlayerTablePermissions> {
  if (!raw || typeof raw !== 'object') return {};
  const entries = Object.entries(raw as Record<string, unknown>).slice(0, 64);
  const out: Record<string, PlayerTablePermissions> = {};
  for (const [k, v] of entries) {
    const cleanKey = k === '__default__' ? '__default__' : sanitizePeerId(k);
    if (!cleanKey) continue;
    out[cleanKey] = sanitizePlayerPermissions(v, DEFAULT_PLAYER_PERMISSIONS);
  }
  return out;
}

export function resolveEffectivePermissions(
  state: Pick<TableRoomState, 'playerPermissions'> | null | undefined,
  peerId: string,
  role: 'gm' | 'player'
): PlayerTablePermissions {
  if (role === 'gm') return { ...GM_FULL_PERMISSIONS };
  const tableDefault = state?.playerPermissions?.['__default__']
    ? sanitizePlayerPermissions(state.playerPermissions['__default__'], DEFAULT_PLAYER_PERMISSIONS)
    : DEFAULT_PLAYER_PERMISSIONS;
  const specific = peerId ? state?.playerPermissions?.[peerId] : undefined;
  return specific ? sanitizePlayerPermissions(specific, tableDefault) : { ...tableDefault };
}

export const MAX_IMAGE_ASSET_BYTES = 6 * 1024 * 1024; // 6 MB
export const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

export function sanitizeRoomId(raw: unknown): string {
  const cleaned = String(raw || 'arcane-hall')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 48);
  return cleaned || 'arcane-hall';
}

export function sanitizeVoiceChannel(raw: unknown): 'main-hall' | 'whisper-sanctum' | 'tavern-lounge' {
  if (raw === 'whisper-sanctum' || raw === 'tavern-lounge') return raw;
  return 'main-hall';
}

export const PARTY_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function normalizePartyCode(raw: unknown): string {
  const cleaned = String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);
  if (cleaned.length < 4) return '';
  return cleaned;
}

export function formatPartyCode(raw: unknown): string {
  const clean = normalizePartyCode(raw);
  if (!clean) return '';
  if (clean.length === 6) {
    return `${clean.slice(0, 3)}-${clean.slice(3)}`;
  }
  return clean;
}

export function generateUnambiguousPartyCode(length = 6): string {
  const randomValues = new Uint32Array(length);
  crypto.getRandomValues(randomValues);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += PARTY_CODE_ALPHABET[randomValues[i] % PARTY_CODE_ALPHABET.length];
  }
  return out;
}

export function sanitizePeerId(raw: unknown): string {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 64);
}

export function sanitizePartyTitle(raw: unknown): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 64);
  return cleaned || 'Arcane Table Party';
}

export function sanitizeDmToken(raw: unknown): string {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .slice(0, 128);
}

export function sha256HexSync(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const bitLen = bytes.length * 8;
  const padLen = ((bytes.length + 8) >> 6) * 64 + 64;
  const padded = new Uint8Array(padLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(padLen - 4, bitLen >>> 0, false);

  const w = new Uint32Array(64);
  for (let offset = 0; offset < padLen; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  return Array.from(H, (x) => x.toString(16).padStart(8, '0')).join('');
}

export function sanitizeWebRtcSignal(
  raw: unknown
):
  | { kind: 'offer' | 'answer'; sdp: { type: 'offer' | 'answer'; sdp: string } }
  | { kind: 'ice'; candidate: { candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null } }
  | null {
  if (!raw || typeof raw !== 'object') return null;
  const sig = raw as Record<string, unknown>;
  if (sig.kind === 'offer' || sig.kind === 'answer') {
    const sdpObj = sig.sdp && typeof sig.sdp === 'object' ? (sig.sdp as Record<string, unknown>) : null;
    if (!sdpObj || typeof sdpObj.sdp !== 'string' || sdpObj.sdp.length > 24000) return null;
    return {
      kind: sig.kind,
      sdp: {
        type: sig.kind,
        sdp: sdpObj.sdp,
      },
    };
  }
  if (sig.kind === 'ice') {
    const candObj =
      sig.candidate && typeof sig.candidate === 'object'
        ? (sig.candidate as Record<string, unknown>)
        : null;
    if (!candObj || typeof candObj.candidate !== 'string' || candObj.candidate.length > 1500) {
      return null;
    }
    return {
      kind: 'ice',
      candidate: {
        candidate: candObj.candidate,
        sdpMid: typeof candObj.sdpMid === 'string' ? candObj.sdpMid.slice(0, 32) : '0',
        sdpMLineIndex:
          typeof candObj.sdpMLineIndex === 'number' && Number.isFinite(candObj.sdpMLineIndex)
            ? candObj.sdpMLineIndex
            : 0,
      },
    };
  }
  return null;
}

export function sanitizeSafeMediaUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.length > 5_500_000) return '';

  // Allow relative asset URLs & bundled Vite assets
  if (
    trimmed.startsWith('/api/table/assets/') ||
    trimmed.startsWith('/assets/') ||
    trimmed.startsWith('./assets/') ||
    trimmed.startsWith('assets/')
  ) {
    return trimmed;
  }

  // Allow safe raster data URLs and sanitized starter SVG avatars (block scripts/event handlers)
  if (trimmed.startsWith('data:image/')) {
    const lower = trimmed.toLowerCase();
    if (lower.startsWith('data:image/svg+xml')) {
      if (lower.includes('<script') || lower.includes('onload=') || lower.includes('onerror=')) {
        return '';
      }
      return trimmed;
    }
    if (
      lower.startsWith('data:image/png;') ||
      lower.startsWith('data:image/jpeg;') ||
      lower.startsWith('data:image/jpg;') ||
      lower.startsWith('data:image/webp;') ||
      lower.startsWith('data:image/gif;')
    ) {
      return trimmed;
    }
    return '';
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

export function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

export function createDefaultRoomState(roomId: string): TableRoomState {
  return {
    roomId: sanitizeRoomId(roomId),
    version: 1,
    updatedAt: Date.now(),
    map: {
      id: 'default-grid',
      name: 'Obsidian Battlegrid',
      imageUrl: '',
      width: 2400,
      height: 1600,
      offsetX: 0,
      offsetY: 0,
      scale: 1,
      gridType: 'square',
      gridSizePx: 70,
      feetPerSquare: 5,
      gridColor: '#d9b878',
      gridOpacity: 0.24,
      snapToGrid: true,
    },
    tokens: [],
    pins: [],
    drawings: [],
    fogEnabled: false,
    fogShapes: [],
    recentRolls: [],
    playerPermissions: {},
  };
}

export function sanitizeMapPatch(patch: unknown): Partial<TableMapConfig> {
  if (!patch || typeof patch !== 'object') return {};
  const p = patch as Record<string, unknown>;
  const out: Partial<TableMapConfig> = {};

  if (typeof p.id === 'string') out.id = p.id.slice(0, 64);
  if (typeof p.name === 'string') out.name = p.name.slice(0, 80);
  if (p.imageUrl !== undefined) out.imageUrl = sanitizeSafeMediaUrl(p.imageUrl);
  if (p.width !== undefined) out.width = clampNum(p.width, 300, 12000, 2400);
  if (p.height !== undefined) out.height = clampNum(p.height, 300, 12000, 1600);
  if (p.offsetX !== undefined) out.offsetX = clampNum(p.offsetX, -10000, 10000, 0);
  if (p.offsetY !== undefined) out.offsetY = clampNum(p.offsetY, -10000, 10000, 0);
  if (p.scale !== undefined) out.scale = clampNum(p.scale, 0.1, 10, 1);
  if (p.gridType === 'square' || p.gridType === 'hex' || p.gridType === 'none') {
    out.gridType = p.gridType;
  }
  if (p.gridSizePx !== undefined) out.gridSizePx = clampNum(p.gridSizePx, 16, 260, 70);
  if (p.feetPerSquare !== undefined) out.feetPerSquare = clampNum(p.feetPerSquare, 1, 100, 5);
  if (typeof p.gridColor === 'string') out.gridColor = p.gridColor.slice(0, 32);
  if (p.gridOpacity !== undefined) out.gridOpacity = clampNum(p.gridOpacity, 0, 1, 0.24);
  if (typeof p.snapToGrid === 'boolean') out.snapToGrid = p.snapToGrid;

  return out;
}

export function sanitizeToken(raw: unknown): TableToken | null {
  if (!raw || typeof raw !== 'object') return null;
  const t = raw as Record<string, unknown>;
  const id = typeof t.id === 'string' ? t.id.slice(0, 64) : '';
  if (!id) return null;

  const shape = t.shape === 'square' || t.shape === 'hex' ? t.shape : 'circle';
  const cropRaw = t.crop && typeof t.crop === 'object' ? (t.crop as Record<string, unknown>) : null;
  const crop =
    cropRaw &&
    Number.isFinite(Number(cropRaw.width)) &&
    Number.isFinite(Number(cropRaw.height)) &&
    Number(cropRaw.width) > 0 &&
    Number(cropRaw.height) > 0
      ? {
          x: clampNum(cropRaw.x, 0, 10000, 0),
          y: clampNum(cropRaw.y, 0, 10000, 0),
          width: clampNum(cropRaw.width, 1, 10000, 128),
          height: clampNum(cropRaw.height, 1, 10000, 128),
        }
      : undefined;

  return {
    id,
    name: String(t.name || 'Hero').slice(0, 48),
    x: clampNum(t.x, -50000, 50000, 0),
    y: clampNum(t.y, -50000, 50000, 0),
    sizeUnits: clampNum(t.sizeUnits, 0.25, 8, 1),
    rotation: clampNum(t.rotation, -360, 360, 0),
    shape,
    imageUrl: sanitizeSafeMediaUrl(t.imageUrl),
    crop,
    borderColor: String(t.borderColor || '#e5c17b').slice(0, 32),
    hpCurrent: clampNum(t.hpCurrent, 0, 99999, 10),
    hpMax: clampNum(t.hpMax, 1, 99999, 10),
    ac: clampNum(t.ac, 1, 99, 10),
    elevationFt: clampNum(t.elevationFt, -1000, 5000, 0),
    auraRadiusFt: clampNum(t.auraRadiusFt, 0, 300, 0),
    auraColor: String(t.auraColor || 'rgba(223, 192, 136, 0.16)').slice(0, 48),
    conditions: Array.isArray(t.conditions)
      ? t.conditions
          .filter((c): c is string => typeof c === 'string')
          .map((c) => c.slice(0, 32))
          .slice(0, 12)
      : [],
    locked: Boolean(t.locked),
    hiddenFromPlayers: Boolean(t.hiddenFromPlayers),
    ownerPeerId: typeof t.ownerPeerId === 'string' ? t.ownerPeerId.slice(0, 64) : undefined,
  };
}

export function sanitizePin(raw: unknown): TablePin | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  const id = typeof p.id === 'string' ? p.id.slice(0, 64) : '';
  if (!id) return null;

  const validCats = new Set(['lore', 'quest', 'danger', 'loot', 'npc', 'secret']);
  const category =
    typeof p.category === 'string' && validCats.has(p.category)
      ? (p.category as TablePin['category'])
      : 'lore';

  return {
    id,
    x: clampNum(p.x, -50000, 50000, 0),
    y: clampNum(p.y, -50000, 50000, 0),
    title: String(p.title || 'Map Pin').slice(0, 80),
    notes: String(p.notes || '').slice(0, 2000),
    category,
    color: String(p.color || '#dfc088').slice(0, 32),
    gmOnly: Boolean(p.gmOnly),
    createdBy: String(p.createdBy || 'Table').slice(0, 40),
    updatedAt: Number.isFinite(Number(p.updatedAt)) ? Number(p.updatedAt) : Date.now(),
  };
}

export function sanitizeDrawing(raw: unknown): TableDrawing | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  const id = typeof d.id === 'string' ? d.id.slice(0, 64) : '';
  if (!id) return null;
  const validKinds = new Set(['brush', 'line', 'rect', 'circle', 'cone']);
  const kind =
    typeof d.kind === 'string' && validKinds.has(d.kind)
      ? (d.kind as TableDrawing['kind'])
      : 'brush';

  const points = Array.isArray(d.points)
    ? d.points
        .filter((n) => Number.isFinite(Number(n)))
        .map((n) => clampNum(n, -50000, 50000, 0))
        .slice(0, 2000)
    : [];

  return {
    id,
    kind,
    color: String(d.color || '#e5c17b').slice(0, 32),
    strokeWidth: clampNum(d.strokeWidth, 1, 48, 4),
    opacity: clampNum(d.opacity, 0.05, 1, 0.9),
    points,
    x: d.x !== undefined ? clampNum(d.x, -50000, 50000, 0) : undefined,
    y: d.y !== undefined ? clampNum(d.y, -50000, 50000, 0) : undefined,
    width: d.width !== undefined ? clampNum(d.width, 0, 50000, 0) : undefined,
    height: d.height !== undefined ? clampNum(d.height, 0, 50000, 0) : undefined,
    radius: d.radius !== undefined ? clampNum(d.radius, 0, 25000, 0) : undefined,
    angleDeg: d.angleDeg !== undefined ? clampNum(d.angleDeg, -360, 360, 0) : undefined,
    authorId: String(d.authorId || '').slice(0, 64),
  };
}

export function sanitizeFogShape(raw: unknown): TableFogShape | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Record<string, unknown>;
  const id = typeof s.id === 'string' ? s.id.slice(0, 64) : '';
  if (!id) return null;

  const mode = s.mode === 'cover' ? 'cover' : 'reveal';
  const kind = s.kind === 'rect' || s.kind === 'circle' ? s.kind : 'brush';

  return {
    id,
    mode,
    kind,
    points: Array.isArray(s.points)
      ? s.points
          .filter((n) => Number.isFinite(Number(n)))
          .map((n) => clampNum(n, -50000, 50000, 0))
          .slice(0, 2000)
      : undefined,
    x: s.x !== undefined ? clampNum(s.x, -50000, 50000, 0) : undefined,
    y: s.y !== undefined ? clampNum(s.y, -50000, 50000, 0) : undefined,
    width: s.width !== undefined ? clampNum(s.width, 0, 50000, 0) : undefined,
    height: s.height !== undefined ? clampNum(s.height, 0, 50000, 0) : undefined,
    radius: s.radius !== undefined ? clampNum(s.radius, 0, 25000, 0) : undefined,
    strokeWidth: s.strokeWidth !== undefined ? clampNum(s.strokeWidth, 10, 600, 90) : undefined,
  };
}

export function sanitizeSharedRoll(raw: unknown): TableSharedRoll | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' ? r.id.slice(0, 64) : '';
  if (!id) return null;

  return {
    id,
    senderName: String(r.senderName || 'Adventurer').slice(0, 40),
    senderColor: String(r.senderColor || '#dfc088').slice(0, 32),
    checkLabel: String(r.checkLabel || 'Roll').slice(0, 48),
    notation: String(r.notation || '1d20').slice(0, 64),
    total: clampNum(r.total, -1000, 100000, 0),
    rolls: Array.isArray(r.rolls)
      ? r.rolls.map((v) => clampNum(v, 0, 10000, 1)).slice(0, 32)
      : [],
    dcTarget:
      r.dcTarget === null || r.dcTarget === undefined
        ? null
        : clampNum(r.dcTarget, 1, 100, 10),
    dcPassed: typeof r.dcPassed === 'boolean' ? r.dcPassed : undefined,
    isCriticalSuccess: Boolean(r.isCriticalSuccess),
    isCriticalFailure: Boolean(r.isCriticalFailure),
    timestamp: Number.isFinite(Number(r.timestamp)) ? Number(r.timestamp) : Date.now(),
  };
}
