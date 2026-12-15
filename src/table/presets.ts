import fantasyRuinsBg from '../assets/images/fantasy_ruins_1782917939309.jpg';
import pixelTavernBg from '../assets/images/pixel_tavern_1782917884945.jpg';
import pixelDungeonBg from '../assets/images/pixel_dungeon_1782917956406.jpg';
import underdarkBg from '../assets/images/underdark_1782918008872.jpg';
import paladinPortrait from '../assets/images/token_paladin_portrait_1797002712839.jpg';
import roguePortrait from '../assets/images/token_rogue_portrait_1797002713040.jpg';
import magePortrait from '../assets/images/token_mage_portrait_1797002713490.jpg';
import clericPortrait from '../assets/images/token_cleric_portrait_1797002714478.jpg';
import goblinPortrait from '../assets/images/token_goblin_portrait_1797002714990.jpg';
import constructPortrait from '../assets/images/token_construct_portrait_1797002715684.jpg';
import type {
  PinCategory,
  SpellTemplateShape,
  TableMapConfig,
  TableRoomState,
  TableSpellTemplate,
  TableToken,
  TableTokenStats5e,
} from './types';
import {
  createDefaultCombatState,
  createDefaultSoundscapeState,
  isGlbBinaryMagic,
  MAX_MODEL_ASSET_BYTES,
} from './validation';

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

export interface StarterTokenPreset {
  id: string;
  name: string;
  imageUrl: string;
  borderColor: string;
  hpMax: number;
  ac: number;
  sizeUnits: number;
  visionRangeFt: number;
  stats5e: TableTokenStats5e;
}

export const STARTER_TOKEN_PRESETS: StarterTokenPreset[] = [
  {
    id: 'paladin',
    name: 'Paladin',
    imageUrl: paladinPortrait,
    borderColor: '#e5c17b',
    hpMax: 44,
    ac: 18,
    sizeUnits: 1,
    visionRangeFt: 60,
    stats5e: {
      str: 18,
      dex: 10,
      con: 16,
      int: 10,
      wis: 12,
      cha: 16,
      speedFt: 30,
      initBonus: 0,
      profBonus: 3,
      spellSlots: [
        { level: 1, current: 4, max: 4 },
        { level: 2, current: 2, max: 2 },
      ],
      deathSaves: { successes: 0, failures: 0 },
      skills: ['Athletics', 'Persuasion', 'Religion', 'Insight'],
      attacks: [
        { id: 'atk_pal_sword', name: 'Sunblade Longsword', bonus: 7, damage: '1d8+4' },
        { id: 'atk_pal_smite', name: 'Divine Smite', bonus: 7, damage: '2d8+4' },
      ],
    },
  },
  {
    id: 'rogue',
    name: 'Shadow Rogue',
    imageUrl: roguePortrait,
    borderColor: '#a78bfa',
    hpMax: 32,
    ac: 15,
    sizeUnits: 1,
    visionRangeFt: 60,
    stats5e: {
      str: 8,
      dex: 18,
      con: 14,
      int: 13,
      wis: 12,
      cha: 14,
      speedFt: 30,
      initBonus: 4,
      profBonus: 3,
      spellSlots: [],
      deathSaves: { successes: 0, failures: 0 },
      skills: ['Stealth', 'Sleight of Hand', 'Acrobatics', 'Perception', 'Deception'],
      attacks: [
        { id: 'atk_rog_dagger', name: 'Shadow Dagger', bonus: 7, damage: '1d4+4' },
        { id: 'atk_rog_bow', name: 'Shortbow + Sneak', bonus: 7, damage: '3d6+4' },
      ],
    },
  },
  {
    id: 'mage',
    name: 'Arcane Mage',
    imageUrl: magePortrait,
    borderColor: '#38bdf8',
    hpMax: 26,
    ac: 13,
    sizeUnits: 1,
    visionRangeFt: 60,
    stats5e: {
      str: 8,
      dex: 14,
      con: 13,
      int: 18,
      wis: 13,
      cha: 11,
      speedFt: 30,
      initBonus: 2,
      profBonus: 3,
      spellSlots: [
        { level: 1, current: 4, max: 4 },
        { level: 2, current: 3, max: 3 },
        { level: 3, current: 2, max: 2 },
      ],
      deathSaves: { successes: 0, failures: 0 },
      skills: ['Arcana', 'History', 'Investigation'],
      attacks: [
        { id: 'atk_mag_bolt', name: 'Fire Bolt', bonus: 7, damage: '2d10' },
        { id: 'atk_mag_missile', name: 'Chromatic Orb', bonus: 7, damage: '3d8' },
      ],
    },
  },
  {
    id: 'cleric',
    name: 'Light Cleric',
    imageUrl: clericPortrait,
    borderColor: '#34d399',
    hpMax: 38,
    ac: 17,
    sizeUnits: 1,
    visionRangeFt: 60,
    stats5e: {
      str: 12,
      dex: 10,
      con: 15,
      int: 11,
      wis: 18,
      cha: 14,
      speedFt: 30,
      initBonus: 0,
      profBonus: 3,
      spellSlots: [
        { level: 1, current: 4, max: 4 },
        { level: 2, current: 3, max: 3 },
        { level: 3, current: 2, max: 2 },
      ],
      deathSaves: { successes: 0, failures: 0 },
      skills: ['Medicine', 'Religion', 'Insight', 'Persuasion'],
      attacks: [
        { id: 'atk_clr_mace', name: 'Radiant Mace', bonus: 4, damage: '1d6+1' },
        { id: 'atk_clr_bolt', name: 'Guiding Bolt', bonus: 7, damage: '4d6' },
      ],
    },
  },
  {
    id: 'goblin',
    name: 'Goblin Raider',
    imageUrl: goblinPortrait,
    borderColor: '#f87171',
    hpMax: 14,
    ac: 14,
    sizeUnits: 1,
    visionRangeFt: 60,
    stats5e: {
      str: 8,
      dex: 14,
      con: 10,
      int: 10,
      wis: 8,
      cha: 8,
      speedFt: 30,
      initBonus: 2,
      profBonus: 2,
      spellSlots: [],
      deathSaves: { successes: 0, failures: 0 },
      skills: ['Stealth'],
      attacks: [
        { id: 'atk_gob_scimitar', name: 'Scimitar', bonus: 4, damage: '1d6+2' },
        { id: 'atk_gob_bow', name: 'Shortbow', bonus: 4, damage: '1d6+2' },
      ],
    },
  },
  {
    id: 'boss',
    name: 'Dread Construct',
    imageUrl: constructPortrait,
    borderColor: '#fb923c',
    hpMax: 120,
    ac: 17,
    sizeUnits: 2,
    visionRangeFt: 90,
    stats5e: {
      str: 20,
      dex: 10,
      con: 18,
      int: 6,
      wis: 10,
      cha: 6,
      speedFt: 30,
      initBonus: 0,
      profBonus: 4,
      spellSlots: [],
      deathSaves: { successes: 0, failures: 0 },
      skills: ['Athletics', 'Intimidation'],
      attacks: [
        { id: 'atk_con_slam', name: 'Iron Slam', bonus: 9, damage: '2d10+5' },
        { id: 'atk_con_beam', name: 'Arcane Surge', bonus: 7, damage: '3d8' },
      ],
    },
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

export interface SpellTemplatePreset {
  id: string;
  label: string;
  faLabel: string;
  shape: SpellTemplateShape;
  sizeFt: number;
  widthFt?: number;
  color: string;
}

export const SPELL_TEMPLATE_PRESETS: SpellTemplatePreset[] = [
  {
    id: 'fireball',
    label: 'Fireball (20ft)',
    faLabel: 'گوی آتش (۲۰ فوت)',
    shape: 'circle',
    sizeFt: 20,
    color: '#f97316',
  },
  {
    id: 'burning-hands',
    label: 'Burning Hands (15ft)',
    faLabel: 'مخروط شعله (۱۵ فوت)',
    shape: 'cone',
    sizeFt: 15,
    color: '#fb923c',
  },
  {
    id: 'lightning-bolt',
    label: 'Lightning Bolt (100ft)',
    faLabel: 'صاعقه خطی (۱۰۰ فوت)',
    shape: 'line',
    sizeFt: 100,
    widthFt: 5,
    color: '#38bdf8',
  },
  {
    id: 'spirit-guardians',
    label: 'Spirit Guardians (15ft)',
    faLabel: 'ارواح نگهبان (۱۵ فوت)',
    shape: 'circle',
    sizeFt: 15,
    color: '#facc15',
  },
  {
    id: 'entangle',
    label: 'Entangle (20ft Cube)',
    faLabel: 'پیچک گیرانداز (۲۰ فوت)',
    shape: 'cube',
    sizeFt: 20,
    color: '#34d399',
  },
  {
    id: 'fog-cloud',
    label: 'Fog Cloud (20ft)',
    faLabel: 'ابر مه (۲۰ فوت)',
    shape: 'circle',
    sizeFt: 20,
    color: '#94a3b8',
  },
];

export function isTokenInsideSpellTemplate(
  token: Pick<TableToken, 'x' | 'y' | 'sizeUnits'>,
  template: Pick<TableSpellTemplate, 'shape' | 'x' | 'y' | 'sizeFt' | 'widthFt' | 'rotationDeg'>,
  map: Pick<TableMapConfig, 'gridSizePx' | 'feetPerSquare'>
): boolean {
  const pxPerFt = map.gridSizePx / Math.max(1, map.feetPerSquare || 5);
  const tokenR = Math.max(8, (token.sizeUnits * map.gridSizePx) * 0.42);
  const dx = token.x - template.x;
  const dy = token.y - template.y;

  if (template.shape === 'circle') {
    const radPx = template.sizeFt * pxPerFt;
    return Math.hypot(dx, dy) <= radPx + tokenR;
  }

  const rad = (-template.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;

  if (template.shape === 'cone') {
    const lenPx = template.sizeFt * pxPerFt;
    const dist = Math.hypot(lx, ly);
    if (dist > lenPx + tokenR) return false;
    if (dist <= tokenR) return true;
    const angle = Math.abs(Math.atan2(ly, lx));
    // Standard 5e cone (~53.1 deg total, 26.6 deg half-angle)
    const halfAngle = (26.6 * Math.PI) / 180;
    const angularPad = Math.atan2(tokenR, Math.max(1, dist));
    return angle <= halfAngle + angularPad;
  }

  if (template.shape === 'line') {
    const lenPx = template.sizeFt * pxPerFt;
    const halfW = ((template.widthFt || 5) * pxPerFt) / 2;
    return lx >= -tokenR && lx <= lenPx + tokenR && Math.abs(ly) <= halfW + tokenR;
  }

  // Cube centered on template origin
  const halfSide = (template.sizeFt * pxPerFt) / 2;
  return Math.abs(lx) <= halfSide + tokenR && Math.abs(ly) <= halfSide + tokenR;
}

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
        visionRangeFt: 60,
        stats5e: structuredClone(STARTER_TOKEN_PRESETS[0].stats5e),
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
        visionRangeFt: 60,
        stats5e: structuredClone(STARTER_TOKEN_PRESETS[1].stats5e),
      },
    ],
    props: [],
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
    spellTemplates: [],
    drawings: [],
    walls: [],
    fogEnabled: false,
    dynamicVision: false,
    fogShapes: [],
    combat: createDefaultCombatState(),
    soundscape: createDefaultSoundscapeState(),
    recentRolls: [],
    chatMessages: [],
    handouts: [],
    playerPermissions: {},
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

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Validates binary `glTF` (.glb) magic bytes and uploads to `/api/table/assets`,
 * falling back cleanly to a `data:model/gltf-binary;base64,...` URI offline (up to 4 MB).
 */
export async function prepareAndUploadGlbModel(
  file: File,
  apiOrigin: string | null = null
): Promise<{ modelUrl: string; name: string; offloaded: boolean }> {
  const lower = file.name.toLowerCase();
  if (!lower.endsWith('.glb') && file.type !== 'model/gltf-binary') {
    throw new Error('Please choose a valid binary .glb 3D model file.');
  }
  if (file.size > MAX_MODEL_ASSET_BYTES) {
    throw new Error('3D model file exceeds the 10 MB asset limit.');
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (!isGlbBinaryMagic(bytes)) {
    throw new Error('Selected file does not have a valid binary glTF (.glb) header.');
  }

  const cleanName = file.name.replace(/\.glb$/i, '').slice(0, 32) || 'Custom 3D Model';

  if (apiOrigin) {
    try {
      const res = await fetch(`${apiOrigin}/api/table/assets`, {
        method: 'POST',
        headers: { 'Content-Type': 'model/gltf-binary' },
        body: bytes,
      });
      if (res.ok) {
        const json = (await res.json()) as { url?: string };
        if (json.url) {
          const resolvedUrl = json.url.startsWith('http') ? json.url : `${apiOrigin}${json.url}`;
          return { modelUrl: resolvedUrl, name: cleanName, offloaded: true };
        }
      }
    } catch {
      // Offline / network fallback below
    }
  }

  if (bytes.byteLength > 4 * 1024 * 1024) {
    throw new Error('Large (>4 MB) .glb upload requires an active room server connection.');
  }

  return {
    modelUrl: `data:model/gltf-binary;base64,${uint8ToBase64(bytes)}`,
    name: cleanName,
    offloaded: false,
  };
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
    visionRangeFt: preset.visionRangeFt,
    stats5e: structuredClone(preset.stats5e),
  };
}
