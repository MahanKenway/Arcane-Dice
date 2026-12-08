import fantasyRuinsBg from '../assets/images/fantasy_ruins_1782917939309.jpg';
import pixelTavernBg from '../assets/images/pixel_tavern_1782917884945.jpg';
import pixelDungeonBg from '../assets/images/pixel_dungeon_1782917956406.jpg';
import underdarkBg from '../assets/images/underdark_1782918008872.jpg';
import type { PinCategory, TableRoomState, TableToken } from './types';

export interface StarterMapPreset {
  id: string;
  name: string;
  imageUrl: string;
  width: number;
  height: number;
  gridSizePx: number;
}

export const STARTER_MAP_PRESETS: StarterMapPreset[] = [
  {
    id: 'obsidian-grid',
    name: 'Obsidian Battlegrid (Blank)',
    imageUrl: '',
    width: 2400,
    height: 1600,
    gridSizePx: 70,
  },
  {
    id: 'tavern-brawl',
    name: 'Hearth Tavern Map',
    imageUrl: pixelTavernBg,
    width: 1920,
    height: 1080,
    gridSizePx: 70,
  },
  {
    id: 'dungeon-corridor',
    name: 'Dungeon Crypt',
    imageUrl: pixelDungeonBg,
    width: 1920,
    height: 1080,
    gridSizePx: 70,
  },
  {
    id: 'overgrown-ruins',
    name: 'Overgrown Ruins',
    imageUrl: fantasyRuinsBg,
    width: 1920,
    height: 1080,
    gridSizePx: 70,
  },
  {
    id: 'underdark-cavern',
    name: 'Underdark Cavern',
    imageUrl: underdarkBg,
    width: 1920,
    height: 1080,
    gridSizePx: 70,
  },
];

function svgAvatar(bg: string, rim: string, label: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
    <defs>
      <radialGradient id="g" cx="35%" cy="30%" r="75%">
        <stop offset="0%" stop-color="${rim}" stop-opacity="0.45"/>
        <stop offset="100%" stop-color="${bg}"/>
      </radialGradient>
    </defs>
    <rect width="128" height="128" fill="url(#g)"/>
    <circle cx="64" cy="64" r="56" fill="none" stroke="${rim}" stroke-width="4" stroke-opacity="0.7"/>
    <text x="64" y="76" text-anchor="middle" font-family="Georgia,serif" font-weight="700" font-size="44" fill="#f7eed9">${label}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export interface StarterTokenPreset {
  id: string;
  name: string;
  imageUrl: string;
  borderColor: string;
  hpMax: number;
  ac: number;
  sizeUnits: number;
}

export const STARTER_TOKEN_PRESETS: StarterTokenPreset[] = [
  {
    id: 'paladin',
    name: 'Paladin',
    imageUrl: svgAvatar('#1d2d44', '#e5c17b', 'PA'),
    borderColor: '#e5c17b',
    hpMax: 44,
    ac: 18,
    sizeUnits: 1,
  },
  {
    id: 'rogue',
    name: 'Shadow Rogue',
    imageUrl: svgAvatar('#201c2b', '#a78bfa', 'RO'),
    borderColor: '#a78bfa',
    hpMax: 32,
    ac: 15,
    sizeUnits: 1,
  },
  {
    id: 'mage',
    name: 'Arcane Mage',
    imageUrl: svgAvatar('#16263b', '#38bdf8', 'MA'),
    borderColor: '#38bdf8',
    hpMax: 26,
    ac: 13,
    sizeUnits: 1,
  },
  {
    id: 'cleric',
    name: 'Light Cleric',
    imageUrl: svgAvatar('#1b3328', '#34d399', 'CL'),
    borderColor: '#34d399',
    hpMax: 38,
    ac: 17,
    sizeUnits: 1,
  },
  {
    id: 'goblin',
    name: 'Goblin Raider',
    imageUrl: svgAvatar('#381d1d', '#f87171', 'GB'),
    borderColor: '#f87171',
    hpMax: 14,
    ac: 14,
    sizeUnits: 1,
  },
  {
    id: 'boss',
    name: 'Dread Construct',
    imageUrl: svgAvatar('#2d1623', '#fb923c', 'DR'),
    borderColor: '#fb923c',
    hpMax: 120,
    ac: 17,
    sizeUnits: 2,
  },
];

export const DND_CONDITIONS = [
  'Concentrating',
  'Blessed',
  'Hasted',
  'Poisoned',
  'Prone',
  'Stunned',
  'Frightened',
  'Invisible',
] as const;

export const PIN_CATEGORY_META: Record<
  PinCategory,
  { label: string; color: string; shortCode: string }
> = {
  lore: { label: 'Lore', color: '#dfc088', shortCode: 'L' },
  quest: { label: 'Quest', color: '#38bdf8', shortCode: 'Q' },
  danger: { label: 'Trap / Hazard', color: '#f43f5e', shortCode: '!' },
  loot: { label: 'Loot', color: '#fbbf24', shortCode: '$' },
  npc: { label: 'NPC', color: '#34d399', shortCode: 'N' },
  secret: { label: 'GM Secret', color: '#c084fc', shortCode: '?' },
};

export function createDefaultTableRoomState(roomId: string): TableRoomState {
  return {
    roomId,
    version: 1,
    updatedAt: Date.now(),
    map: {
      id: 'obsidian-grid',
      name: 'Obsidian Battlegrid (Blank)',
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
    tokens: [
      {
        id: 'starter_paladin',
        name: 'Tav (Paladin)',
        x: 525,
        y: 385,
        sizeUnits: 1,
        rotation: 0,
        shape: 'circle',
        imageUrl: STARTER_TOKEN_PRESETS[0].imageUrl,
        borderColor: '#e5c17b',
        hpCurrent: 44,
        hpMax: 44,
        ac: 18,
        elevationFt: 0,
        auraRadiusFt: 10,
        auraColor: 'rgba(229, 193, 123, 0.16)',
        conditions: ['Blessed'],
        locked: false,
        hiddenFromPlayers: false,
      },
      {
        id: 'starter_rogue',
        name: 'Astarion',
        x: 595,
        y: 455,
        sizeUnits: 1,
        rotation: 0,
        shape: 'circle',
        imageUrl: STARTER_TOKEN_PRESETS[1].imageUrl,
        borderColor: '#a78bfa',
        hpCurrent: 32,
        hpMax: 32,
        ac: 15,
        elevationFt: 0,
        auraRadiusFt: 0,
        auraColor: 'rgba(167, 139, 250, 0.16)',
        conditions: [],
        locked: false,
        hiddenFromPlayers: false,
      },
    ],
    pins: [
      {
        id: 'starter_pin_1',
        x: 735,
        y: 350,
        title: 'Runed Altar',
        notes: 'DC 15 Arcana check reveals a hidden compartment beneath the brazier.',
        category: 'lore',
        color: '#dfc088',
        gmOnly: false,
        createdBy: 'Table',
        updatedAt: Date.now(),
      },
    ],
    drawings: [],
    fogEnabled: false,
    fogShapes: [],
    recentRolls: [],
  };
}

/**
 * Compresses & normalizes uploaded images cleanly so battlemaps and custom token portraits
 * stay crisp on Konva while remaining lightweight enough for instant WebSocket sync & IndexedDB.
 */
export function prepareUploadedImage(
  file: File,
  maxDimension: number,
  quality: number = 0.86
): Promise<{ dataUrl: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please choose a PNG, JPG, GIF, or WebP image file.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.onload = () => {
      const rawUrl = reader.result;
      if (typeof rawUrl !== 'string') {
        reject(new Error('Invalid image stream.'));
        return;
      }

      const img = new Image();
      img.onerror = () => reject(new Error('Failed to decode image dimensions.'));
      img.onload = () => {
        const ratio = Math.min(1, maxDimension / Math.max(img.width, img.height));
        const targetW = Math.max(32, Math.round(img.width * ratio));
        const targetH = Math.max(32, Math.round(img.height * ratio));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ dataUrl: rawUrl, width: img.width, height: img.height });
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);

        // Preserve transparency for PNG/WebP portraits; use WebP or JPEG efficiently
        const outputMime =
          file.type === 'image/png' || file.type === 'image/webp'
            ? 'image/webp'
            : 'image/jpeg';
        const compressed = canvas.toDataURL(outputMime, quality);
        resolve({
          dataUrl: compressed,
          width: targetW,
          height: targetH,
        });
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

function dataUrlToBlob(dataUrl: string): { blob: Blob; mime: string } {
  const [header, b64] = dataUrl.split(',');
  const mimeMatch = /data:([^;]+);/.exec(header || '');
  const mime = mimeMatch ? mimeMatch[1] : 'image/webp';
  const binary = atob(b64 || '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { blob: new Blob([bytes], { type: mime }), mime };
}

/**
 * Compresses an uploaded battlemap/token image and offloads it to the Cloudflare R2 / DO SQLite / Node asset endpoint
 * when a backend origin is reachable, falling back seamlessly to an inline compressed image offline.
 */
export async function prepareAndUploadTableImage(
  file: File,
  maxDimension: number,
  quality: number = 0.86,
  apiOrigin: string | null = null
): Promise<{ imageUrl: string; width: number; height: number; offloaded: boolean }> {
  const prepared = await prepareUploadedImage(file, maxDimension, quality);
  if (!apiOrigin) {
    return { imageUrl: prepared.dataUrl, width: prepared.width, height: prepared.height, offloaded: false };
  }

  try {
    const { blob, mime } = dataUrlToBlob(prepared.dataUrl);
    const res = await fetch(`${apiOrigin}/api/table/assets`, {
      method: 'POST',
      headers: { 'Content-Type': mime },
      body: blob,
    });
    if (res.ok) {
      const json = (await res.json()) as { url?: string };
      if (json.url) {
        const resolvedUrl = json.url.startsWith('http') ? json.url : `${apiOrigin}${json.url}`;
        return {
          imageUrl: resolvedUrl,
          width: prepared.width,
          height: prepared.height,
          offloaded: true,
        };
      }
    }
  } catch {
    // Offline or CORS fallback: use compressed Data URL cleanly
  }

  return { imageUrl: prepared.dataUrl, width: prepared.width, height: prepared.height, offloaded: false };
}

export function createUid(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createStarterTokenFromPreset(
  preset: StarterTokenPreset,
  x: number,
  y: number,
  ownerPeerId?: string
): TableToken {
  return {
    id: createUid('tok'),
    name: preset.name,
    x,
    y,
    sizeUnits: preset.sizeUnits,
    rotation: 0,
    shape: 'circle',
    imageUrl: preset.imageUrl,
    borderColor: preset.borderColor,
    hpCurrent: preset.hpMax,
    hpMax: preset.hpMax,
    ac: preset.ac,
    elevationFt: 0,
    auraRadiusFt: 0,
    auraColor: 'rgba(223, 192, 136, 0.16)',
    conditions: [],
    locked: false,
    hiddenFromPlayers: false,
    ownerPeerId,
  };
}
