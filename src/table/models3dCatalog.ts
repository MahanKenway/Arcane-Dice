export type Model3DCategory = 'dungeon' | 'tavern' | 'nature' | 'arcane';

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
  /** 2D architectural blueprint accent color */
  blueprintColor: string;
  blueprintCode: string;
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

export const MODEL_3D_CATALOG: Model3DCatalogItem[] = [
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
    category: 'tavern',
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
