import type { TableAtmospherePreset, TableSharedRoll } from './types';

export type Model3DCategory =
  | 'dungeon'
  | 'tavern'
  | 'ships'
  | 'village'
  | 'nature'
  | 'arcane';

export interface Model3DCatalogItem {
  id: string;
  name: string;
  category: Model3DCategory;
  modelUrl: string;
  /** Default footprint size in tactical grid squares */
  squaresW: number;
  squaresH: number;
  /** Multiplier inside its normalized 1-unit footprint */
  fitFactor: number;
  /** Optional Y rotation offset (radians) so front faces +Z consistently */
  yawOffsetRad?: number;
  /** Optional accent light in 3D diorama mode */
  emitsLight?: {
    color: string;
    intensity: number;
    distanceSquares: number;
    flicker?: boolean;
  };
  /** 2D architectural blueprint accent color (fallback before overhead render) */
  blueprintColor: string;
  blueprintCode: string;
}

export type Character3DCategory = 'heroes' | 'mounts' | 'creatures';

export interface Character3DCatalogItem {
  id: string;
  name: string;
  category: Character3DCategory;
  modelUrl: string;
  accentColor: string;
  /** Scale multiplier relative to grid square on pedestal */
  fitFactor: number;
  /** Optional yaw correction in radians */
  yawOffsetRad?: number;
}

function encodeBlueprintSvg(code: string, color: string, label: string): string {
  const safeCode = code.replace(/[^a-zA-Z0-9+!?]/g, '').slice(0, 3) || '3D';
  const safeLabel = label.replace(/[^a-zA-Z0-9 -]/g, '').slice(0, 18);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">` +
    `<rect x="8" y="8" width="112" height="112" rx="18" fill="#12101c" fill-opacity="0.88" stroke="${color}" stroke-width="5"/>` +
    `<rect x="18" y="18" width="92" height="92" rx="12" fill="none" stroke="${color}" stroke-opacity="0.32" stroke-dasharray="6 5" stroke-width="2"/>` +
    `<text x="64" y="68" text-anchor="middle" font-family="ui-monospace, monospace" font-weight="700" font-size="34" fill="${color}">${safeCode}</text>` +
    `<text x="64" y="96" text-anchor="middle" font-family="sans-serif" font-size="13" fill="#e2e8f0" fill-opacity="0.82">${safeLabel}</text>` +
    `</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const CHARACTER_3D_CATALOG: Character3DCatalogItem[] = [
  // Heroes & NPCs
  {
    id: 'char_knight',
    name: 'Armored Knight',
    category: 'heroes',
    modelUrl: '/assets/models3d/char_knight.glb',
    accentColor: '#e5c17b',
    fitFactor: 0.92,
  },
  {
    id: 'char_king',
    name: 'Royal Sovereign',
    category: 'heroes',
    modelUrl: '/assets/models3d/char_king.glb',
    accentColor: '#f59e0b',
    fitFactor: 0.92,
  },
  {
    id: 'char_adventurer',
    name: 'Ranger Scout',
    category: 'heroes',
    modelUrl: '/assets/models3d/char_adventurer.glb',
    accentColor: '#34d399',
    fitFactor: 0.92,
  },
  {
    id: 'char_witch',
    name: 'Arcane Witch',
    category: 'heroes',
    modelUrl: '/assets/models3d/char_witch.glb',
    accentColor: '#c084fc',
    fitFactor: 0.9,
  },
  {
    id: 'char_maiden',
    name: 'Medieval Noble',
    category: 'heroes',
    modelUrl: '/assets/models3d/char_maiden.glb',
    accentColor: '#f472b6',
    fitFactor: 0.9,
  },
  {
    id: 'char_rogue',
    name: 'Nimble Rogue',
    category: 'heroes',
    modelUrl: '/assets/models3d/char_rogue.glb',
    accentColor: '#38bdf8',
    fitFactor: 0.88,
  },

  // Mounts & Beasts
  {
    id: 'char_horse',
    name: 'Warhorse',
    category: 'mounts',
    modelUrl: '/assets/models3d/char_horse.glb',
    accentColor: '#d97706',
    fitFactor: 0.98,
  },
  {
    id: 'char_horse_white',
    name: 'White Steed',
    category: 'mounts',
    modelUrl: '/assets/models3d/char_horse_white.glb',
    accentColor: '#e2e8f0',
    fitFactor: 0.98,
  },
  {
    id: 'char_wolf',
    name: 'Dire Wolf',
    category: 'mounts',
    modelUrl: '/assets/models3d/char_wolf.glb',
    accentColor: '#94a3b8',
    fitFactor: 0.94,
  },
  {
    id: 'char_stag',
    name: 'Forest Stag',
    category: 'mounts',
    modelUrl: '/assets/models3d/char_stag.glb',
    accentColor: '#4ade80',
    fitFactor: 0.96,
  },
  {
    id: 'char_fox',
    name: 'Wild Fox',
    category: 'mounts',
    modelUrl: '/assets/models3d/char_fox.glb',
    accentColor: '#fb923c',
    fitFactor: 0.82,
  },

  // Creatures & Monsters
  {
    id: 'char_spider',
    name: 'Giant Spider',
    category: 'creatures',
    modelUrl: '/assets/models3d/char_spider.glb',
    accentColor: '#a855f7',
    fitFactor: 0.96,
  },
  {
    id: 'char_snake',
    name: 'Viper Serpent',
    category: 'creatures',
    modelUrl: '/assets/models3d/char_snake.glb',
    accentColor: '#22c55e',
    fitFactor: 0.9,
  },
  {
    id: 'char_rat',
    name: 'Plague Rat',
    category: 'creatures',
    modelUrl: '/assets/models3d/char_rat.glb',
    accentColor: '#a8a29e',
    fitFactor: 0.86,
  },
  {
    id: 'char_goblin',
    name: 'Goblin Raider',
    category: 'creatures',
    modelUrl: '/assets/models3d/char_goblin.glb',
    accentColor: '#ef4444',
    fitFactor: 0.88,
  },
  {
    id: 'char_raptor',
    name: 'Drake Stalker',
    category: 'creatures',
    modelUrl: '/assets/models3d/char_raptor.glb',
    accentColor: '#f43f5e',
    fitFactor: 0.96,
  },
];

export const CHARACTER_3D_BY_ID: Record<string, Character3DCatalogItem> = Object.fromEntries(
  CHARACTER_3D_CATALOG.map((item) => [item.id, item])
);

export const MODEL_3D_CATALOG: Model3DCatalogItem[] = [
  // === Starter Dungeon / Tavern / Arcane / Nature ===
  {
    id: 'chest',
    name: 'Treasure Chest',
    category: 'dungeon',
    modelUrl: '/assets/models3d/chest.glb',
    squaresW: 1,
    squaresH: 1,
    fitFactor: 0.85,
    blueprintColor: '#dfc088',
    blueprintCode: 'CH',
  },
  {
    id: 'barrel',
    name: 'Oak Barrel',
    category: 'tavern',
    modelUrl: '/assets/models3d/barrel.glb',
    squaresW: 0.85,
    squaresH: 0.85,
    fitFactor: 0.82,
    blueprintColor: '#d97706',
    blueprintCode: 'BR',
  },
  {
    id: 'crate',
    name: 'Supply Crate',
    category: 'tavern',
    modelUrl: '/assets/models3d/crate.glb',
    squaresW: 1,
    squaresH: 1,
    fitFactor: 0.82,
    blueprintColor: '#ca8a04',
    blueprintCode: 'CR',
  },
  {
    id: 'table_big',
    name: 'Banquet Table',
    category: 'tavern',
    modelUrl: '/assets/models3d/table_big.glb',
    squaresW: 2,
    squaresH: 1.15,
    fitFactor: 0.94,
    blueprintColor: '#b45309',
    blueprintCode: 'TB',
  },
  {
    id: 'chair',
    name: 'Tavern Chair',
    category: 'tavern',
    modelUrl: '/assets/models3d/chair.glb',
    squaresW: 0.75,
    squaresH: 0.75,
    fitFactor: 0.76,
    blueprintColor: '#a16207',
    blueprintCode: 'HR',
  },
  {
    id: 'column',
    name: 'Stone Column',
    category: 'dungeon',
    modelUrl: '/assets/models3d/column.glb',
    squaresW: 1,
    squaresH: 1,
    fitFactor: 0.88,
    blueprintColor: '#94a3b8',
    blueprintCode: 'CL',
  },
  {
    id: 'column_broken',
    name: 'Ruined Pillar',
    category: 'dungeon',
    modelUrl: '/assets/models3d/column_broken.glb',
    squaresW: 1,
    squaresH: 1,
    fitFactor: 0.88,
    blueprintColor: '#64748b',
    blueprintCode: 'RP',
  },
  {
    id: 'arch',
    name: 'Stone Archway',
    category: 'dungeon',
    modelUrl: '/assets/models3d/arch.glb',
    squaresW: 2,
    squaresH: 1,
    fitFactor: 0.96,
    blueprintColor: '#94a3b8',
    blueprintCode: 'AR',
  },
  {
    id: 'pedestal',
    name: 'Runed Pedestal',
    category: 'arcane',
    modelUrl: '/assets/models3d/pedestal.glb',
    squaresW: 1,
    squaresH: 1,
    fitFactor: 0.84,
    blueprintColor: '#c084fc',
    blueprintCode: 'PD',
  },
  {
    id: 'torch',
    name: 'Standing Torch',
    category: 'dungeon',
    modelUrl: '/assets/models3d/torch.glb',
    squaresW: 0.7,
    squaresH: 0.7,
    fitFactor: 0.65,
    emitsLight: { color: '#ff9d42', intensity: 2.8, distanceSquares: 5.5, flicker: true },
    blueprintColor: '#fb923c',
    blueprintCode: 'TR',
  },
  {
    id: 'candelabrum',
    name: 'Tall Candelabrum',
    category: 'arcane',
    modelUrl: '/assets/models3d/candelabrum.glb',
    squaresW: 0.8,
    squaresH: 0.8,
    fitFactor: 0.72,
    emitsLight: { color: '#ffd185', intensity: 2.4, distanceSquares: 5, flicker: true },
    blueprintColor: '#fbbf24',
    blueprintCode: 'CN',
  },
  {
    id: 'bonfire',
    name: 'Lit Campfire',
    category: 'nature',
    modelUrl: '/assets/models3d/bonfire.glb',
    squaresW: 1.2,
    squaresH: 1.2,
    fitFactor: 0.9,
    emitsLight: { color: '#ff7b29', intensity: 3.6, distanceSquares: 7, flicker: true },
    blueprintColor: '#f97316',
    blueprintCode: 'BF',
  },
  {
    id: 'cauldron',
    name: 'Witch Cauldron',
    category: 'arcane',
    modelUrl: '/assets/models3d/cauldron.glb',
    squaresW: 1,
    squaresH: 1,
    fitFactor: 0.86,
    emitsLight: { color: '#4ade80', intensity: 1.6, distanceSquares: 3.5, flicker: true },
    blueprintColor: '#34d399',
    blueprintCode: 'CD',
  },
  {
    id: 'crystal',
    name: 'Arcane Crystal',
    category: 'arcane',
    modelUrl: '/assets/models3d/crystal.glb',
    squaresW: 0.9,
    squaresH: 0.9,
    fitFactor: 0.78,
    emitsLight: { color: '#38bdf8', intensity: 2.2, distanceSquares: 4.5, flicker: false },
    blueprintColor: '#38bdf8',
    blueprintCode: 'CY',
  },
  {
    id: 'book_open',
    name: 'Grimoire Lectern',
    category: 'arcane',
    modelUrl: '/assets/models3d/book_open.glb',
    squaresW: 0.85,
    squaresH: 0.85,
    fitFactor: 0.78,
    blueprintColor: '#a78bfa',
    blueprintCode: 'BK',
  },
  {
    id: 'statue_horse',
    name: 'Warhorse Statue',
    category: 'dungeon',
    modelUrl: '/assets/models3d/statue_horse.glb',
    squaresW: 1.5,
    squaresH: 1.5,
    fitFactor: 0.92,
    blueprintColor: '#cbd5e1',
    blueprintCode: 'ST',
  },
  {
    id: 'well',
    name: 'Stone Well',
    category: 'village',
    modelUrl: '/assets/models3d/well.glb',
    squaresW: 1.8,
    squaresH: 1.8,
    fitFactor: 0.94,
    blueprintColor: '#60a5fa',
    blueprintCode: 'WL',
  },
  {
    id: 'trap_spikes',
    name: 'Spike Trap',
    category: 'dungeon',
    modelUrl: '/assets/models3d/trap_spikes.glb',
    squaresW: 1,
    squaresH: 1,
    fitFactor: 0.92,
    blueprintColor: '#f43f5e',
    blueprintCode: 'SP',
  },
  {
    id: 'banner',
    name: 'Royal Banner',
    category: 'dungeon',
    modelUrl: '/assets/models3d/banner.glb',
    squaresW: 0.8,
    squaresH: 0.8,
    fitFactor: 0.78,
    blueprintColor: '#ef4444',
    blueprintCode: 'BN',
  },
  {
    id: 'skull',
    name: 'Ancient Skull',
    category: 'dungeon',
    modelUrl: '/assets/models3d/skull.glb',
    squaresW: 0.7,
    squaresH: 0.7,
    fitFactor: 0.65,
    blueprintColor: '#e2e8f0',
    blueprintCode: 'SK',
  },
  {
    id: 'tree',
    name: 'Pine Tree',
    category: 'nature',
    modelUrl: '/assets/models3d/tree.glb',
    squaresW: 2,
    squaresH: 2,
    fitFactor: 0.96,
    blueprintColor: '#22c55e',
    blueprintCode: 'TR',
  },
  {
    id: 'rock_moss',
    name: 'Mossy Boulder',
    category: 'nature',
    modelUrl: '/assets/models3d/rock_moss.glb',
    squaresW: 1.4,
    squaresH: 1.4,
    fitFactor: 0.92,
    blueprintColor: '#4ade80',
    blueprintCode: 'RK',
  },

  // === Expanded Tavern & Interior ===
  {
    id: 'prop_bed_king',
    name: 'Royal Bed',
    category: 'tavern',
    modelUrl: '/assets/models3d/prop_bed_king.glb',
    squaresW: 2,
    squaresH: 2,
    fitFactor: 0.94,
    blueprintColor: '#e11d48',
    blueprintCode: 'BD',
  },
  {
    id: 'prop_bed_single',
    name: 'Inn Cot',
    category: 'tavern',
    modelUrl: '/assets/models3d/prop_bed_single.glb',
    squaresW: 1,
    squaresH: 1.8,
    fitFactor: 0.92,
    blueprintColor: '#fb7185',
    blueprintCode: 'CT',
  },
  {
    id: 'prop_bookshelf',
    name: 'Oak Bookshelf',
    category: 'tavern',
    modelUrl: '/assets/models3d/prop_bookshelf.glb',
    squaresW: 1.5,
    squaresH: 0.7,
    fitFactor: 0.94,
    blueprintColor: '#a16207',
    blueprintCode: 'SH',
  },
  {
    id: 'prop_carpet_rect',
    name: 'Hall Runner Rug',
    category: 'tavern',
    modelUrl: '/assets/models3d/prop_carpet_rect.glb',
    squaresW: 2.2,
    squaresH: 1.5,
    fitFactor: 0.98,
    blueprintColor: '#dc2626',
    blueprintCode: 'RG',
  },
  {
    id: 'prop_carpet_round',
    name: 'Round Carpet',
    category: 'tavern',
    modelUrl: '/assets/models3d/prop_carpet_round.glb',
    squaresW: 2,
    squaresH: 2,
    fitFactor: 0.98,
    blueprintColor: '#b91c1c',
    blueprintCode: 'CR',
  },
  {
    id: 'prop_fireplace',
    name: 'Stone Hearth',
    category: 'tavern',
    modelUrl: '/assets/models3d/prop_fireplace.glb',
    squaresW: 1.8,
    squaresH: 1,
    fitFactor: 0.94,
    emitsLight: { color: '#ff873b', intensity: 3.1, distanceSquares: 6, flicker: true },
    blueprintColor: '#f97316',
    blueprintCode: 'FP',
  },
  {
    id: 'prop_chandelier',
    name: 'Iron Chandelier',
    category: 'tavern',
    modelUrl: '/assets/models3d/prop_chandelier.glb',
    squaresW: 1.5,
    squaresH: 1.5,
    fitFactor: 0.88,
    emitsLight: { color: '#ffd98e', intensity: 2.6, distanceSquares: 6.5, flicker: true },
    blueprintColor: '#facc15',
    blueprintCode: 'CL',
  },
  {
    id: 'prop_couch',
    name: 'Lounge Sofa',
    category: 'tavern',
    modelUrl: '/assets/models3d/prop_couch.glb',
    squaresW: 2,
    squaresH: 1,
    fitFactor: 0.94,
    blueprintColor: '#9333ea',
    blueprintCode: 'SF',
  },
  {
    id: 'prop_table_round',
    name: 'Round Tavern Table',
    category: 'tavern',
    modelUrl: '/assets/models3d/prop_table_round.glb',
    squaresW: 1.5,
    squaresH: 1.5,
    fitFactor: 0.92,
    blueprintColor: '#b45309',
    blueprintCode: 'RT',
  },
  {
    id: 'prop_stool',
    name: 'Bar Stool',
    category: 'tavern',
    modelUrl: '/assets/models3d/prop_stool.glb',
    squaresW: 0.65,
    squaresH: 0.65,
    fitFactor: 0.74,
    blueprintColor: '#ca8a04',
    blueprintCode: 'SL',
  },
  {
    id: 'prop_drawer',
    name: 'Cabinet Chest',
    category: 'tavern',
    modelUrl: '/assets/models3d/prop_drawer.glb',
    squaresW: 1,
    squaresH: 0.8,
    fitFactor: 0.88,
    blueprintColor: '#a16207',
    blueprintCode: 'DR',
  },
  {
    id: 'prop_plant',
    name: 'Potted Fern',
    category: 'tavern',
    modelUrl: '/assets/models3d/prop_plant.glb',
    squaresW: 0.8,
    squaresH: 0.8,
    fitFactor: 0.82,
    blueprintColor: '#22c55e',
    blueprintCode: 'PL',
  },

  // === Ships & Docks ===
  {
    id: 'prop_viking_boat',
    name: 'Viking Longship',
    category: 'ships',
    modelUrl: '/assets/models3d/prop_viking_boat.glb',
    squaresW: 4,
    squaresH: 2,
    fitFactor: 0.96,
    blueprintColor: '#d97706',
    blueprintCode: 'VK',
  },
  {
    id: 'prop_sail_ship',
    name: 'Galleon Brig',
    category: 'ships',
    modelUrl: '/assets/models3d/prop_sail_ship.glb',
    squaresW: 5,
    squaresH: 2.5,
    fitFactor: 0.96,
    blueprintColor: '#b45309',
    blueprintCode: 'GL',
  },
  {
    id: 'prop_boat_sail',
    name: 'Coastal Sloop',
    category: 'ships',
    modelUrl: '/assets/models3d/prop_boat_sail.glb',
    squaresW: 2.6,
    squaresH: 1.5,
    fitFactor: 0.94,
    blueprintColor: '#38bdf8',
    blueprintCode: 'SL',
  },
  {
    id: 'prop_rowboat',
    name: 'Wooden Rowboat',
    category: 'ships',
    modelUrl: '/assets/models3d/prop_rowboat.glb',
    squaresW: 1.8,
    squaresH: 1,
    fitFactor: 0.92,
    blueprintColor: '#92400e',
    blueprintCode: 'RB',
  },
  {
    id: 'prop_dock',
    name: 'Harbor Timber Dock',
    category: 'ships',
    modelUrl: '/assets/models3d/prop_dock.glb',
    squaresW: 3,
    squaresH: 2,
    fitFactor: 0.96,
    blueprintColor: '#78716c',
    blueprintCode: 'DK',
  },

  // === Village & Siege ===
  {
    id: 'prop_cart',
    name: 'Merchant Wagon',
    category: 'village',
    modelUrl: '/assets/models3d/prop_cart.glb',
    squaresW: 2,
    squaresH: 1.2,
    fitFactor: 0.94,
    blueprintColor: '#ca8a04',
    blueprintCode: 'WG',
  },
  {
    id: 'prop_market_stand',
    name: 'Market Stall',
    category: 'village',
    modelUrl: '/assets/models3d/prop_market_stand.glb',
    squaresW: 2,
    squaresH: 1.3,
    fitFactor: 0.94,
    blueprintColor: '#ef4444',
    blueprintCode: 'MK',
  },
  {
    id: 'prop_gazebo',
    name: 'Pavilion Gazebo',
    category: 'village',
    modelUrl: '/assets/models3d/prop_gazebo.glb',
    squaresW: 2.5,
    squaresH: 2.5,
    fitFactor: 0.95,
    blueprintColor: '#dfc088',
    blueprintCode: 'GZ',
  },
  {
    id: 'prop_bench',
    name: 'Wood Bench',
    category: 'village',
    modelUrl: '/assets/models3d/prop_bench.glb',
    squaresW: 1.4,
    squaresH: 0.7,
    fitFactor: 0.88,
    blueprintColor: '#a16207',
    blueprintCode: 'BC',
  },
  {
    id: 'prop_hay',
    name: 'Hay Bale',
    category: 'village',
    modelUrl: '/assets/models3d/prop_hay.glb',
    squaresW: 1,
    squaresH: 1,
    fitFactor: 0.86,
    blueprintColor: '#eab308',
    blueprintCode: 'HY',
  },
  {
    id: 'prop_fence',
    name: 'Timber Fence',
    category: 'village',
    modelUrl: '/assets/models3d/prop_fence.glb',
    squaresW: 1.5,
    squaresH: 0.5,
    fitFactor: 0.94,
    blueprintColor: '#a16207',
    blueprintCode: 'FN',
  },
  {
    id: 'prop_tower',
    name: 'Watchtower Keep',
    category: 'village',
    modelUrl: '/assets/models3d/prop_tower.glb',
    squaresW: 2.4,
    squaresH: 2.4,
    fitFactor: 0.96,
    blueprintColor: '#94a3b8',
    blueprintCode: 'TW',
  },
  {
    id: 'prop_bridge',
    name: 'Stone Footbridge',
    category: 'village',
    modelUrl: '/assets/models3d/prop_bridge.glb',
    squaresW: 2.6,
    squaresH: 1.4,
    fitFactor: 0.96,
    blueprintColor: '#64748b',
    blueprintCode: 'BG',
  },
  {
    id: 'prop_cannon',
    name: 'Siege Cannon',
    category: 'village',
    modelUrl: '/assets/models3d/prop_cannon.glb',
    squaresW: 1.5,
    squaresH: 1,
    fitFactor: 0.9,
    blueprintColor: '#475569',
    blueprintCode: 'CN',
  },
  {
    id: 'prop_target',
    name: 'Archery Target',
    category: 'village',
    modelUrl: '/assets/models3d/prop_target.glb',
    squaresW: 0.9,
    squaresH: 0.9,
    fitFactor: 0.86,
    blueprintColor: '#f43f5e',
    blueprintCode: 'TG',
  },
  {
    id: 'prop_tent',
    name: 'Camp Tent',
    category: 'village',
    modelUrl: '/assets/models3d/prop_tent.glb',
    squaresW: 2,
    squaresH: 2,
    fitFactor: 0.94,
    blueprintColor: '#10b981',
    blueprintCode: 'TN',
  },

  // === Expanded Dungeon & Arcane Loot/Relics ===
  {
    id: 'prop_stairs',
    name: 'Dungeon Stairs',
    category: 'dungeon',
    modelUrl: '/assets/models3d/prop_stairs.glb',
    squaresW: 2,
    squaresH: 1.5,
    fitFactor: 0.96,
    blueprintColor: '#94a3b8',
    blueprintCode: 'SR',
  },
  {
    id: 'prop_trapdoor',
    name: 'Open Trapdoor',
    category: 'dungeon',
    modelUrl: '/assets/models3d/prop_trapdoor.glb',
    squaresW: 1.2,
    squaresH: 1.2,
    fitFactor: 0.92,
    blueprintColor: '#78716c',
    blueprintCode: 'TD',
  },
  {
    id: 'prop_bars',
    name: 'Iron Prison Bars',
    category: 'dungeon',
    modelUrl: '/assets/models3d/prop_bars.glb',
    squaresW: 1.6,
    squaresH: 0.5,
    fitFactor: 0.94,
    blueprintColor: '#64748b',
    blueprintCode: 'PR',
  },
  {
    id: 'prop_cobweb',
    name: 'Spider Cobweb',
    category: 'dungeon',
    modelUrl: '/assets/models3d/prop_cobweb.glb',
    squaresW: 1.2,
    squaresH: 1.2,
    fitFactor: 0.92,
    blueprintColor: '#cbd5e1',
    blueprintCode: 'WB',
  },
  {
    id: 'prop_lever',
    name: 'Dungeon Lever',
    category: 'dungeon',
    modelUrl: '/assets/models3d/prop_lever.glb',
    squaresW: 0.7,
    squaresH: 0.7,
    fitFactor: 0.76,
    blueprintColor: '#f59e0b',
    blueprintCode: 'LV',
  },
  {
    id: 'prop_coin_pile',
    name: 'Dragon Gold Pile',
    category: 'arcane',
    modelUrl: '/assets/models3d/prop_coin_pile.glb',
    squaresW: 1.1,
    squaresH: 1.1,
    fitFactor: 0.88,
    emitsLight: { color: '#facc15', intensity: 1.1, distanceSquares: 2.5, flicker: false },
    blueprintColor: '#facc15',
    blueprintCode: 'GP',
  },
  {
    id: 'prop_bag_coins',
    name: 'Coin Satchel',
    category: 'arcane',
    modelUrl: '/assets/models3d/prop_bag_coins.glb',
    squaresW: 0.7,
    squaresH: 0.7,
    fitFactor: 0.74,
    blueprintColor: '#eab308',
    blueprintCode: 'BG',
  },
  {
    id: 'prop_crown',
    name: 'Sovereign Crown',
    category: 'arcane',
    modelUrl: '/assets/models3d/prop_crown.glb',
    squaresW: 0.75,
    squaresH: 0.75,
    fitFactor: 0.72,
    blueprintColor: '#fbbf24',
    blueprintCode: 'CW',
  },
  {
    id: 'prop_chalice',
    name: 'Gilded Chalice',
    category: 'arcane',
    modelUrl: '/assets/models3d/prop_chalice.glb',
    squaresW: 0.65,
    squaresH: 0.65,
    fitFactor: 0.68,
    blueprintColor: '#f59e0b',
    blueprintCode: 'CH',
  },
  {
    id: 'prop_potion',
    name: 'Elixir Flask',
    category: 'arcane',
    modelUrl: '/assets/models3d/prop_potion.glb',
    squaresW: 0.65,
    squaresH: 0.65,
    fitFactor: 0.66,
    emitsLight: { color: '#f43f5e', intensity: 1.2, distanceSquares: 2.5, flicker: false },
    blueprintColor: '#fb7185',
    blueprintCode: 'PT',
  },
  {
    id: 'prop_scroll',
    name: 'Spell Scroll',
    category: 'arcane',
    modelUrl: '/assets/models3d/prop_scroll.glb',
    squaresW: 0.75,
    squaresH: 0.75,
    fitFactor: 0.74,
    blueprintColor: '#e2e8f0',
    blueprintCode: 'SC',
  },
  {
    id: 'prop_sword',
    name: 'Longsword Relic',
    category: 'arcane',
    modelUrl: '/assets/models3d/prop_sword.glb',
    squaresW: 0.9,
    squaresH: 0.9,
    fitFactor: 0.84,
    blueprintColor: '#38bdf8',
    blueprintCode: 'SW',
  },
  {
    id: 'prop_armor_gold',
    name: 'Golden Armor Stand',
    category: 'arcane',
    modelUrl: '/assets/models3d/prop_armor_gold.glb',
    squaresW: 0.95,
    squaresH: 0.95,
    fitFactor: 0.86,
    blueprintColor: '#f59e0b',
    blueprintCode: 'AR',
  },

  // === Expanded Nature ===
  {
    id: 'prop_willow',
    name: 'Weeping Willow',
    category: 'nature',
    modelUrl: '/assets/models3d/prop_willow.glb',
    squaresW: 2.2,
    squaresH: 2.2,
    fitFactor: 0.96,
    blueprintColor: '#16a34a',
    blueprintCode: 'WL',
  },
  {
    id: 'prop_dead_tree',
    name: 'Blighted Tree',
    category: 'nature',
    modelUrl: '/assets/models3d/prop_dead_tree.glb',
    squaresW: 2,
    squaresH: 2,
    fitFactor: 0.94,
    blueprintColor: '#78716c',
    blueprintCode: 'DT',
  },
  {
    id: 'prop_stump_moss',
    name: 'Mossy Stump',
    category: 'nature',
    modelUrl: '/assets/models3d/prop_stump_moss.glb',
    squaresW: 1,
    squaresH: 1,
    fitFactor: 0.86,
    blueprintColor: '#4ade80',
    blueprintCode: 'MS',
  },
  {
    id: 'prop_log_moss',
    name: 'Fallen Timber Log',
    category: 'nature',
    modelUrl: '/assets/models3d/prop_log_moss.glb',
    squaresW: 1.8,
    squaresH: 0.9,
    fitFactor: 0.92,
    blueprintColor: '#65a30d',
    blueprintCode: 'LG',
  },
];

export const MODEL_3D_BY_ID: Record<string, Model3DCatalogItem> = Object.fromEntries(
  MODEL_3D_CATALOG.map((item) => [item.id, item])
);

export const MODEL_3D_ARCHITECTURAL = {
  doorWood: '/assets/models3d/door_wood.glb',
  stoneWall: '/assets/models3d/stone_wall.glb',
};

export function getPropBlueprintImageUrl(item: Model3DCatalogItem): string {
  return encodeBlueprintSvg(item.blueprintCode, item.blueprintColor, item.name);
}

export type WeatherParticleKind = 'none' | 'stars' | 'rain' | 'snow' | 'ember';

export interface AtmospherePresetSpec {
  id: TableAtmospherePreset;
  label: string;
  shortLabel: string;
  /** CSS gradient background shown behind the battlegrid in 2D (or fallback behind sky plane in 3D) */
  backdropCss: string;
  /** 3D scene sky color */
  skyColorHex: string;
  /** 3D fog color & exponential density */
  fogColorHex: string;
  fogDensity: number;
  /** Ambient hemisphere light */
  hemiSkyHex: string;
  hemiGroundHex: string;
  hemiIntensity: number;
  /** Key directional light (sun / moon) */
  keyColorHex: string;
  keyIntensity: number;
  /** Rim fill light */
  rimColorHex: string;
  rimIntensity: number;
  /** Optional weather particles for both 2D & 3D */
  weatherKind: WeatherParticleKind;
}

export const ATMOSPHERE_PRESETS: Record<TableAtmospherePreset, AtmospherePresetSpec> = {
  obsidian: {
    id: 'obsidian',
    label: 'Obsidian Sanctum',
    shortLabel: 'Obsidian',
    backdropCss:
      'radial-gradient(circle at 50% 35%, #191529 0%, #0b0913 58%, #050409 100%)',
    skyColorHex: '#07060d',
    fogColorHex: '#07060d',
    fogDensity: 0.0085,
    hemiSkyHex: '#d5cff0',
    hemiGroundHex: '#181426',
    hemiIntensity: 1.0,
    keyColorHex: '#ffe9c6',
    keyIntensity: 1.85,
    rimColorHex: '#8fa9ff',
    rimIntensity: 0.72,
    weatherKind: 'none',
  },
  daylight: {
    id: 'daylight',
    label: 'Sunlit Meadow',
    shortLabel: 'Day',
    backdropCss:
      'linear-gradient(180deg, #3b82b6 0%, #7ec0e6 52%, #cbe4f2 100%)',
    skyColorHex: '#6eb2dc',
    fogColorHex: '#9acbe8',
    fogDensity: 0.006,
    hemiSkyHex: '#f5fbff',
    hemiGroundHex: '#596b4d',
    hemiIntensity: 1.45,
    keyColorHex: '#fff5d6',
    keyIntensity: 2.35,
    rimColorHex: '#a9d6ff',
    rimIntensity: 0.8,
    weatherKind: 'none',
  },
  sunset: {
    id: 'sunset',
    label: 'Crimson Dusk',
    shortLabel: 'Sunset',
    backdropCss:
      'linear-gradient(180deg, #2a183b 0%, #8a3654 45%, #d97c43 85%, #422026 100%)',
    skyColorHex: '#5c2c44',
    fogColorHex: '#7d3e49',
    fogDensity: 0.008,
    hemiSkyHex: '#ffb98c',
    hemiGroundHex: '#281726',
    hemiIntensity: 1.15,
    keyColorHex: '#ff9457',
    keyIntensity: 2.15,
    rimColorHex: '#b388ff',
    rimIntensity: 0.85,
    weatherKind: 'none',
  },
  night: {
    id: 'night',
    label: 'Starlit Midnight',
    shortLabel: 'Night',
    backdropCss:
      'radial-gradient(circle at 50% 20%, #152142 0%, #090e20 55%, #04060f 100%)',
    skyColorHex: '#070b1a',
    fogColorHex: '#090e21',
    fogDensity: 0.0095,
    hemiSkyHex: '#7e9be0',
    hemiGroundHex: '#0d1221',
    hemiIntensity: 0.78,
    keyColorHex: '#b5ceff',
    keyIntensity: 1.25,
    rimColorHex: '#6366f1',
    rimIntensity: 0.65,
    weatherKind: 'stars',
  },
  rain: {
    id: 'rain',
    label: 'Tempest Rain',
    shortLabel: 'Rain',
    backdropCss:
      'linear-gradient(180deg, #121c2a 0%, #1d2c3d 55%, #0d141f 100%)',
    skyColorHex: '#15202e',
    fogColorHex: '#1c2a3a',
    fogDensity: 0.0115,
    hemiSkyHex: '#95b2cf',
    hemiGroundHex: '#16202a',
    hemiIntensity: 0.95,
    keyColorHex: '#bdd8f5',
    keyIntensity: 1.4,
    rimColorHex: '#60a5fa',
    rimIntensity: 0.75,
    weatherKind: 'rain',
  },
  snow: {
    id: 'snow',
    label: 'Frostfall Snow',
    shortLabel: 'Snow',
    backdropCss:
      'linear-gradient(180deg, #4b627d 0%, #8aa5c2 55%, #d6e3f0 100%)',
    skyColorHex: '#708aa6',
    fogColorHex: '#93aec9',
    fogDensity: 0.01,
    hemiSkyHex: '#eef6ff',
    hemiGroundHex: '#4b5e73',
    hemiIntensity: 1.35,
    keyColorHex: '#f0f7ff',
    keyIntensity: 1.95,
    rimColorHex: '#93c5fd',
    rimIntensity: 0.9,
    weatherKind: 'snow',
  },
  ember: {
    id: 'ember',
    label: 'Cinder Battlefield',
    shortLabel: 'Ember',
    backdropCss:
      'radial-gradient(circle at 50% 60%, #451612 0%, #1c0b0e 58%, #0a0406 100%)',
    skyColorHex: '#1c0b0d',
    fogColorHex: '#2b1012',
    fogDensity: 0.01,
    hemiSkyHex: '#ffa87a',
    hemiGroundHex: '#1f0b0b',
    hemiIntensity: 0.95,
    keyColorHex: '#ff7847',
    keyIntensity: 1.85,
    rimColorHex: '#f59e0b',
    rimIntensity: 0.82,
    weatherKind: 'ember',
  },
};

export const ATMOSPHERE_PRESET_LIST: AtmospherePresetSpec[] = [
  ATMOSPHERE_PRESETS.obsidian,
  ATMOSPHERE_PRESETS.daylight,
  ATMOSPHERE_PRESETS.sunset,
  ATMOSPHERE_PRESETS.night,
  ATMOSPHERE_PRESETS.rain,
  ATMOSPHERE_PRESETS.snow,
  ATMOSPHERE_PRESETS.ember,
];

export type MiniDieType = 'd4' | 'd6' | 'd8' | 'd10' | 'd12' | 'd20' | 'd100';

export interface MiniDieVisualSpec {
  dieType: MiniDieType;
  value: number;
  isCriticalSuccess: boolean;
  isCriticalFailure: boolean;
}

function normalizeDieSidesToType(sides: number): MiniDieType {
  if (sides <= 4) return 'd4';
  if (sides <= 6) return 'd6';
  if (sides <= 8) return 'd8';
  if (sides <= 10) return 'd10';
  if (sides <= 12) return 'd12';
  if (sides <= 20) return 'd20';
  return 'd100';
}

export function parseTableRollMiniDice(roll: TableSharedRoll): MiniDieVisualSpec[] {
  const rolls = Array.isArray(roll.rolls) ? roll.rolls : [];
  const rawNotation = String(roll.notation || '1d20');

  // Parse all XdY terms from notations like "2d6 + 1d8 + 3" or "1d20+5"
  const dieSequence: MiniDieType[] = [];
  const termRegex = /(\d*)d(\d+)/gi;
  let match: RegExpExecArray | null;
  while ((match = termRegex.exec(rawNotation)) !== null) {
    const count = Math.max(1, Math.min(12, parseInt(match[1] || '1', 10) || 1));
    const sides = parseInt(match[2] || '20', 10) || 20;
    const dtype = normalizeDieSidesToType(sides);
    for (let i = 0; i < count; i++) {
      dieSequence.push(dtype);
    }
  }

  if (dieSequence.length === 0) {
    dieSequence.push('d20');
  }

  // Handle Advantage / Disadvantage where rolls.length === 2 on 1d20
  const values = rolls.length > 0 ? rolls.slice(0, 12) : [roll.total];
  const primaryType = dieSequence[0] || 'd20';

  return values.map((val, idx) => {
    const dtype = dieSequence[idx] || primaryType;
    return {
      dieType: dtype,
      value: val,
      isCriticalSuccess: Boolean(roll.isCriticalSuccess && dtype === 'd20' && val === 20),
      isCriticalFailure: Boolean(roll.isCriticalFailure && dtype === 'd20' && val === 1),
    };
  });
}
