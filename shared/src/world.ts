import { PLAYABLE_BOUNDS, TILE_SIZE, WORLD_HEIGHT, WORLD_WIDTH } from './constants.ts';
import type { Rect, Vec2 } from './types.ts';

export type FurnitureKind =
  | 'banquet_table'
  | 'chair_north'
  | 'chair_south'
  | 'chair_west'
  | 'chair_east'
  | 'sideboard_table'
  | 'display_console'
  | 'bookshelf'
  | 'fireplace'
  | 'grandfather_clock'
  | 'sofa_lounge'
  | 'loveseat_east'
  | 'coffee_table'
  | 'round_table'
  | 'bistro_chair'
  | 'armchair'
  | 'entry_bench'
  | 'coat_rack'
  | 'potted_plant'
  | 'tall_tree'
  | 'floor_lamp'
  | 'record_stand';

export interface FurnitureProp {
  id: string;
  kind: FurnitureKind;
  /** Visual bounding box in world coordinates (top-left origin). */
  rect: Rect;
  /** Compact foot-level solid collision box. Null means walkable decoration. */
  collider: Rect | null;
  /** Baseline Y used for depth sorting against characters. */
  sortY: number;
  variant?: number;
}

export interface RugDecal {
  id: string;
  rect: Rect;
  primaryColor: string;
  borderColor: string;
  accentColor: string;
}

export interface WindowPlacement {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BuntingPlacement {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  droop: number;
}

export interface FramedArtPlacement {
  x: number;
  y: number;
  width: number;
  height: number;
  variant: number;
}

export interface WorldDefinition {
  width: number;
  height: number;
  tileSize: number;
  playableBounds: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  };
  rugs: RugDecal[];
  windows: WindowPlacement[];
  buntings: BuntingPlacement[];
  framedArt: FramedArtPlacement[];
  furniture: FurnitureProp[];
  spawnPoints: Vec2[];
}

export const PARTY_ROOM_WORLD: WorldDefinition = {
  width: WORLD_WIDTH,
  height: WORLD_HEIGHT,
  tileSize: TILE_SIZE,
  playableBounds: PLAYABLE_BOUNDS,
  rugs: [
    // Grand central banquet carpet
    {
      id: 'rug_center',
      rect: { x: 480, y: 268, width: 640, height: 296 },
      primaryColor: '#8a3735',
      borderColor: '#d9a45b',
      accentColor: '#f2e0c2',
    },
    // West fireside lounge rug
    {
      id: 'rug_lounge_west',
      rect: { x: 96, y: 468, width: 292, height: 268 },
      primaryColor: '#375852',
      borderColor: '#c9a66b',
      accentColor: '#e8d7b9',
    },
    // East reading & music parlor rug
    {
      id: 'rug_parlor_east',
      rect: { x: 1204, y: 468, width: 300, height: 268 },
      primaryColor: '#4c3e5e',
      borderColor: '#d1a35a',
      accentColor: '#efe1c9',
    },
    // Hearth runner in front of the north fireplace
    {
      id: 'rug_hearth',
      rect: { x: 704, y: 126, width: 192, height: 84 },
      primaryColor: '#6d312e',
      borderColor: '#d6a04e',
      accentColor: '#f0dfbe',
    },
    // Grand southern entryway runner & mat
    {
      id: 'rug_entry_runner',
      rect: { x: 720, y: 696, width: 160, height: 224 },
      primaryColor: '#5c3c2f',
      borderColor: '#cfa05a',
      accentColor: '#ebd4af',
    },
  ],
  windows: [
    { x: 196, y: 18, width: 108, height: 58 },
    { x: 472, y: 18, width: 108, height: 58 },
    { x: 1020, y: 18, width: 108, height: 58 },
    { x: 1296, y: 18, width: 108, height: 58 },
  ],
  buntings: [
    { startX: 48, startY: 22, endX: 432, endY: 26, droop: 32 },
    { startX: 432, startY: 26, endX: 720, endY: 22, droop: 26 },
    { startX: 880, startY: 22, endX: 1168, endY: 26, droop: 26 },
    { startX: 1168, startY: 26, endX: 1552, endY: 22, droop: 32 },
  ],
  framedArt: [
    { x: 110, y: 26, width: 48, height: 36, variant: 0 },
    { x: 356, y: 26, width: 52, height: 36, variant: 1 },
    { x: 616, y: 26, width: 48, height: 36, variant: 2 },
    { x: 936, y: 26, width: 48, height: 36, variant: 2 },
    { x: 1192, y: 26, width: 52, height: 36, variant: 1 },
    { x: 1442, y: 26, width: 48, height: 36, variant: 0 },
  ],
  furniture: [
    // === NORTH FEATURE WALL ===
    // Cozy glowing brick fireplace centered on the north wall
    {
      id: 'fireplace_north',
      kind: 'fireplace',
      rect: { x: 720, y: 22, width: 160, height: 116 },
      collider: { x: 726, y: 92, width: 148, height: 42 },
      sortY: 132,
    },
    // Standing grandfather clock flanking the fireplace
    {
      id: 'clock_north_left',
      kind: 'grandfather_clock',
      rect: { x: 626, y: 36, width: 46, height: 108 },
      collider: { x: 630, y: 98, width: 38, height: 40 },
      sortY: 138,
    },
    // Tall bookshelf packed with colorful books flanking the right
    {
      id: 'bookshelf_north_right',
      kind: 'bookshelf',
      rect: { x: 904, y: 40, width: 104, height: 104 },
      collider: { x: 908, y: 96, width: 96, height: 42 },
      sortY: 138,
    },
    // Upper-left buffet sideboard table
    {
      id: 'sideboard_nw',
      kind: 'sideboard_table',
      rect: { x: 120, y: 104, width: 204, height: 68 },
      collider: { x: 124, y: 112, width: 196, height: 52 },
      sortY: 164,
    },
    // Upper-right keepsake console
    {
      id: 'console_ne',
      kind: 'display_console',
      rect: { x: 1276, y: 104, width: 204, height: 68 },
      collider: { x: 1280, y: 112, width: 196, height: 52 },
      sortY: 164,
    },
    // Corner bookshelves on far north flanks
    {
      id: 'bookshelf_nw_far',
      kind: 'bookshelf',
      rect: { x: 384, y: 40, width: 92, height: 104 },
      collider: { x: 388, y: 96, width: 84, height: 42 },
      sortY: 138,
    },
    {
      id: 'bookshelf_ne_far',
      kind: 'bookshelf',
      rect: { x: 1124, y: 40, width: 92, height: 104 },
      collider: { x: 1128, y: 96, width: 84, height: 42 },
      sortY: 138,
    },

    // === GRAND CENTRAL BANQUET TABLE & TUCKED CHAIRS ===
    {
      id: 'banquet_table_main',
      kind: 'banquet_table',
      rect: { x: 580, y: 344, width: 440, height: 112 },
      collider: { x: 586, y: 362, width: 428, height: 78 },
      sortY: 444,
    },
    // North chairs (overlap cleanly with table collider so players never snag in micro-gaps)
    {
      id: 'chair_n_1',
      kind: 'chair_north',
      rect: { x: 618, y: 314, width: 34, height: 38 },
      collider: { x: 622, y: 326, width: 26, height: 44 },
      sortY: 344,
    },
    {
      id: 'chair_n_2',
      kind: 'chair_north',
      rect: { x: 726, y: 314, width: 34, height: 38 },
      collider: { x: 730, y: 326, width: 26, height: 44 },
      sortY: 344,
    },
    {
      id: 'chair_n_3',
      kind: 'chair_north',
      rect: { x: 838, y: 314, width: 34, height: 38 },
      collider: { x: 842, y: 326, width: 26, height: 44 },
      sortY: 344,
    },
    {
      id: 'chair_n_4',
      kind: 'chair_north',
      rect: { x: 948, y: 314, width: 34, height: 38 },
      collider: { x: 952, y: 326, width: 26, height: 44 },
      sortY: 344,
    },
    // South chairs (overlap cleanly with table collider)
    {
      id: 'chair_s_1',
      kind: 'chair_south',
      rect: { x: 618, y: 448, width: 34, height: 42 },
      collider: { x: 622, y: 434, width: 26, height: 48 },
      sortY: 484,
    },
    {
      id: 'chair_s_2',
      kind: 'chair_south',
      rect: { x: 726, y: 448, width: 34, height: 42 },
      collider: { x: 730, y: 434, width: 26, height: 48 },
      sortY: 484,
    },
    {
      id: 'chair_s_3',
      kind: 'chair_south',
      rect: { x: 838, y: 448, width: 34, height: 42 },
      collider: { x: 842, y: 434, width: 26, height: 48 },
      sortY: 484,
    },
    {
      id: 'chair_s_4',
      kind: 'chair_south',
      rect: { x: 948, y: 448, width: 34, height: 42 },
      collider: { x: 952, y: 434, width: 26, height: 48 },
      sortY: 484,
    },
    // West & East head chairs
    {
      id: 'chair_w_1',
      kind: 'chair_west',
      rect: { x: 540, y: 378, width: 38, height: 44 },
      collider: { x: 546, y: 388, width: 46, height: 26 },
      sortY: 416,
    },
    {
      id: 'chair_e_1',
      kind: 'chair_east',
      rect: { x: 1022, y: 378, width: 38, height: 44 },
      collider: { x: 1008, y: 388, width: 46, height: 26 },
      sortY: 416,
    },

    // === WEST COZY LOUNGE ===
    {
      id: 'sofa_west_main',
      kind: 'sofa_lounge',
      rect: { x: 120, y: 500, width: 164, height: 64 },
      collider: { x: 124, y: 510, width: 156, height: 46 },
      sortY: 558,
    },
    {
      id: 'coffee_table_west',
      kind: 'coffee_table',
      rect: { x: 148, y: 632, width: 108, height: 48 },
      collider: { x: 152, y: 638, width: 100, height: 34 },
      sortY: 672,
    },
    {
      id: 'armchair_west_south',
      kind: 'armchair',
      rect: { x: 302, y: 586, width: 64, height: 62 },
      collider: { x: 308, y: 598, width: 52, height: 42 },
      sortY: 642,
    },

    // === EAST MUSIC & READING PARLOR ===
    {
      id: 'loveseat_east',
      kind: 'loveseat_east',
      rect: { x: 1316, y: 504, width: 152, height: 62 },
      collider: { x: 1320, y: 514, width: 144, height: 44 },
      sortY: 560,
    },
    {
      id: 'record_stand_east',
      kind: 'record_stand',
      rect: { x: 1226, y: 626, width: 68, height: 54 },
      collider: { x: 1230, y: 636, width: 60, height: 38 },
      sortY: 674,
    },
    {
      id: 'round_table_east',
      kind: 'round_table',
      rect: { x: 1364, y: 626, width: 60, height: 58 },
      collider: { x: 1370, y: 638, width: 48, height: 38 },
      sortY: 676,
    },

    // === SOUTH BISTRO CORNERS & ENTRY FOYER ===
    {
      id: 'round_table_sw',
      kind: 'round_table',
      rect: { x: 404, y: 786, width: 58, height: 56 },
      collider: { x: 410, y: 798, width: 46, height: 36 },
      sortY: 834,
    },
    {
      id: 'bistro_chair_sw_l',
      kind: 'bistro_chair',
      rect: { x: 332, y: 798, width: 32, height: 40 },
      collider: { x: 336, y: 810, width: 24, height: 22 },
      sortY: 832,
    },
    {
      id: 'bistro_chair_sw_r',
      kind: 'bistro_chair',
      rect: { x: 502, y: 798, width: 32, height: 40 },
      collider: { x: 506, y: 810, width: 24, height: 22 },
      sortY: 832,
    },
    {
      id: 'round_table_se',
      kind: 'round_table',
      rect: { x: 1138, y: 786, width: 58, height: 56 },
      collider: { x: 1144, y: 798, width: 46, height: 36 },
      sortY: 834,
    },
    {
      id: 'bistro_chair_se_l',
      kind: 'bistro_chair',
      rect: { x: 1066, y: 798, width: 32, height: 40 },
      collider: { x: 1070, y: 810, width: 24, height: 22 },
      sortY: 832,
    },
    {
      id: 'bistro_chair_se_r',
      kind: 'bistro_chair',
      rect: { x: 1236, y: 798, width: 32, height: 40 },
      collider: { x: 1240, y: 810, width: 24, height: 22 },
      sortY: 832,
    },
    {
      id: 'entry_bench_s',
      kind: 'entry_bench',
      rect: { x: 582, y: 848, width: 104, height: 46 },
      collider: { x: 586, y: 856, width: 96, height: 32 },
      sortY: 888,
    },
    {
      id: 'coat_rack_s',
      kind: 'coat_rack',
      rect: { x: 924, y: 818, width: 36, height: 76 },
      collider: { x: 930, y: 866, width: 24, height: 22 },
      sortY: 888,
    },

    // === INDOOR TREES, POTTED PLANTS & WARM FLOOR LAMPS ===
    {
      id: 'tree_nw',
      kind: 'tall_tree',
      rect: { x: 46, y: 84, width: 52, height: 82 },
      collider: { x: 56, y: 132, width: 32, height: 26 },
      sortY: 160,
    },
    {
      id: 'tree_ne',
      kind: 'tall_tree',
      rect: { x: 1502, y: 84, width: 52, height: 82 },
      collider: { x: 1512, y: 132, width: 32, height: 26 },
      sortY: 160,
    },
    {
      id: 'plant_sw',
      kind: 'potted_plant',
      rect: { x: 54, y: 848, width: 42, height: 54 },
      collider: { x: 61, y: 874, width: 28, height: 24 },
      sortY: 898,
      variant: 0,
    },
    {
      id: 'plant_se',
      kind: 'potted_plant',
      rect: { x: 1504, y: 848, width: 42, height: 54 },
      collider: { x: 1511, y: 874, width: 28, height: 24 },
      sortY: 898,
      variant: 1,
    },
    {
      id: 'plant_mid_w',
      kind: 'potted_plant',
      rect: { x: 48, y: 340, width: 42, height: 54 },
      collider: { x: 55, y: 366, width: 28, height: 24 },
      sortY: 390,
      variant: 1,
    },
    {
      id: 'plant_mid_e',
      kind: 'potted_plant',
      rect: { x: 1510, y: 340, width: 42, height: 54 },
      collider: { x: 1517, y: 366, width: 28, height: 24 },
      sortY: 390,
      variant: 0,
    },
    {
      id: 'lamp_nw',
      kind: 'floor_lamp',
      rect: { x: 332, y: 98, width: 32, height: 64 },
      collider: { x: 338, y: 138, width: 20, height: 18 },
      sortY: 156,
    },
    {
      id: 'lamp_ne',
      kind: 'floor_lamp',
      rect: { x: 1236, y: 98, width: 32, height: 64 },
      collider: { x: 1242, y: 138, width: 20, height: 18 },
      sortY: 156,
    },
    {
      id: 'lamp_sw_lounge',
      kind: 'floor_lamp',
      rect: { x: 64, y: 500, width: 32, height: 64 },
      collider: { x: 70, y: 540, width: 20, height: 18 },
      sortY: 558,
    },
    {
      id: 'lamp_se_parlor',
      kind: 'floor_lamp',
      rect: { x: 1500, y: 500, width: 32, height: 64 },
      collider: { x: 1506, y: 540, width: 20, height: 18 },
      sortY: 558,
    },
  ],
  // Four spacious, welcoming spawn positions around the central foyer below the banquet table
  spawnPoints: [
    { x: 800, y: 616 }, // Center facing the grand banquet table
    { x: 704, y: 656 },
    { x: 896, y: 656 },
    { x: 800, y: 716 },
  ],
};

export const WORLD_FURNITURE_COLLIDERS: readonly Rect[] = PARTY_ROOM_WORLD.furniture
  .map((item) => item.collider)
  .filter((rect): rect is Rect => rect !== null);
