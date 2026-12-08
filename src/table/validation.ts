import type {
  TableDrawing,
  TableFogShape,
  TableMapConfig,
  TablePin,
  TableRoomState,
  TableSharedRoll,
  TableToken,
} from './types';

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
