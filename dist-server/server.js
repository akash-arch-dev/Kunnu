// server.ts
import fs2 from "node:fs";
import path2 from "node:path";
import { fileURLToPath } from "node:url";

// shared/src/config.ts
var APP_CONFIG = {
  /** HTTP & Socket.IO server listen port. */
  serverPort: 3e3,
  /** Bind interface for container hosts like Render.com. */
  serverHost: "0.0.0.0",
  /** Allow cross-origin Socket.IO connections when needed. */
  corsOrigin: true,
  /** Special invite route that auto-joins as the Birthday Boy named Kunnu. */
  birthdayBoyPath: "/kunu",
  birthdayBoyName: "Kunnu"
};

// server/src/httpServer.ts
import express from "express";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

// shared/src/constants.ts
var WORLD_WIDTH = 1600;
var WORLD_HEIGHT = 960;
var TILE_SIZE = 32;
var WORLD_COLS = WORLD_WIDTH / TILE_SIZE;
var WORLD_ROWS = WORLD_HEIGHT / TILE_SIZE;
var WALL_TOP_TILES = 3;
var WALL_SIDE_TILES = 1;
var WALL_BOTTOM_TILES = 1;
var PLAYABLE_BOUNDS = {
  minX: WALL_SIDE_TILES * TILE_SIZE,
  // 32
  maxX: WORLD_WIDTH - WALL_SIDE_TILES * TILE_SIZE,
  // 1568
  minY: WALL_TOP_TILES * TILE_SIZE,
  // 96
  maxY: WORLD_HEIGHT - WALL_BOTTOM_TILES * TILE_SIZE
  // 928
};
var MAX_PLAYERS_PER_ROOM = 4;
var MAX_FRIENDS_PER_ROOM = 3;
var MAIN_ROOM_CODE = "PARTY1";
var PLAYER_NAME_MIN_LENGTH = 1;
var PLAYER_NAME_MAX_LENGTH = 16;
var ROOM_CODE_LENGTH = 6;
var ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
var SIMULATION_TICK_RATE = 30;
var SIMULATION_TICK_MS = 1e3 / SIMULATION_TICK_RATE;
var SNAPSHOT_BROADCAST_RATE = 20;
var SNAPSHOT_BROADCAST_MS = 1e3 / SNAPSHOT_BROADCAST_RATE;
var RECONNECT_GRACE_MS = 3e4;
var INPUT_BUFFER_MAX_PER_TICK = 4;
var INPUT_RATE_LIMIT_PER_SECOND = 75;
var INPUT_RATE_WINDOW_MS = 1e3;
var ACTION_RATE_LIMIT_PER_WINDOW = 60;
var ACTION_RATE_WINDOW_MS = 1e4;
var PLAYER_MOVE_SPEED = 192;
var PLAYER_COLLIDER_RADIUS = 12;
var PLAYER_MAX_DT_SECONDS = 0.1;
var PLAYER_INVENTORY_MAX_SLOTS = 6;
var BIRTHDAY_BOY_COLOR = "#d9483b";
var FRIEND_COLORS = [
  "#2f80a0",
  // Harbor teal
  "#3f8f63",
  // Meadow sage
  "#7d5ba6",
  // Mulberry plum
  "#c9822b"
  // Spiced marigold
];
var PLAYER_NAME_REGEX = /^[\p{L}\p{N} _-]+$/u;
var ROOM_CODE_REGEX = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;
var BALLOON_COUNT = 12;
var CAKE_SLICE_COUNT = 4;
var GIFT_MESSAGE_MAX_LENGTH = 300;
var GIFT_MAX_PER_ROOM = 32;
var INTERACTION_RANGE_DJ = 126;
var INTERACTION_RANGE_BALLOON = 88;
var INTERACTION_RANGE_CAKE = 132;
var INTERACTION_RANGE_GIFT = 136;
var INTERACTION_RANGE_PLAYER = 96;
var COOLDOWN_DJ_MS = 220;
var COOLDOWN_BALLOON_POP_MS = 180;
var COOLDOWN_CAKE_ACTION_MS = 250;
var COOLDOWN_GIFT_MS = 400;
var COOLDOWN_THROW_MS = 600;
var COOLDOWN_EMOTE_MS = 1200;
var CAKE_BALL_SPEED = 420;
var CAKE_BALL_RADIUS = 8;
var CAKE_BALL_LIFETIME_MS = 1200;
var CAKE_BALL_MAX_ACTIVE = 16;
var CAKE_HIT_DURATION_MS = 4500;
var CAKE_SMEAR_DURATION_MS = 9e3;
var CAKE_FED_DURATION_MS = 5e3;
var ITEM_TYPE_GOLDEN_KEY = "golden_key";
var ITEM_TYPE_CAKE_SLICE = "cake_slice";
var EFFECT_CAKE_HIT = "cake_hit";
var EFFECT_CAKE_SMEARED = "cake_smeared";
var EFFECT_CAKE_FED = "cake_fed";
var UPLOADED_TRACK_URL = "/assets/aistudio/muc_c97cecc3.mp3";
var DJ_TRACKS = [
  {
    index: 0,
    id: "sunset_groove",
    title: "Sunset Groove",
    artist: "Party Synth",
    bpm: 116,
    source: "synth",
    durationMs: 16552
  },
  {
    index: 1,
    id: "pixel_confetti",
    title: "Pixel Confetti",
    artist: "Chiptune Crew",
    bpm: 128,
    source: "synth",
    durationMs: 15e3
  },
  {
    index: 2,
    id: "candlelight_jam",
    title: "Candlelight Jam",
    artist: "Lo-Fi Keys",
    bpm: 94,
    source: "synth",
    durationMs: 20426
  },
  {
    index: 3,
    id: "birthday_anthem",
    title: "Birthday Party Anthem",
    artist: "Special Track",
    bpm: 124,
    source: "audio",
    url: UPLOADED_TRACK_URL,
    durationMs: 1e4
  }
];
var PARTY_EMOTES = ["wave", "cheer", "heart", "laugh", "party", "cake"];
var BALLOON_PALETTE = [
  "#e05a5a",
  "#f2b84b",
  "#4ea89b",
  "#8c6bb1",
  "#e88354",
  "#5d8fc2",
  "#d96b98",
  "#6db368",
  "#e6c14d",
  "#4ab3c4",
  "#c95f6a",
  "#a678d1"
];

// shared/src/world.ts
var BALLOON_ANCHORS = [
  // 4 x 3 spacious floating balloon cluster inside the upper-right Balloon Area
  { x: 1188, y: 184 },
  { x: 1284, y: 176 },
  { x: 1380, y: 186 },
  { x: 1476, y: 178 },
  { x: 1182, y: 266 },
  { x: 1278, y: 258 },
  { x: 1378, y: 268 },
  { x: 1478, y: 260 },
  { x: 1192, y: 344 },
  { x: 1288, y: 338 },
  { x: 1386, y: 346 },
  { x: 1474, y: 340 }
];
var PARTY_ZONES = {
  dj_corner: {
    id: "dj_corner",
    label: "DJ Corner",
    center: { x: 204, y: 176 },
    bounds: { x: 48, y: 100, width: 348, height: 224 },
    interactionRadius: INTERACTION_RANGE_DJ
  },
  balloon_area: {
    id: "balloon_area",
    label: "Balloon Area",
    center: { x: 1330, y: 260 },
    bounds: { x: 1136, y: 108, width: 416, height: 288 },
    interactionRadius: INTERACTION_RANGE_BALLOON
  },
  cake_area: {
    id: "cake_area",
    label: "Cake Area",
    center: { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2 },
    // exact center: 800, 480
    bounds: { x: 644, y: 376, width: 312, height: 212 },
    interactionRadius: INTERACTION_RANGE_CAKE
  },
  social_area: {
    id: "social_area",
    label: "Social Area",
    center: { x: 280, y: 616 },
    bounds: { x: 56, y: 452, width: 520, height: 396 },
    interactionRadius: 0
  },
  gift_corner: {
    id: "gift_corner",
    label: "Gift Corner",
    center: { x: 1368, y: 742 },
    bounds: { x: 1180, y: 584, width: 364, height: 312 },
    interactionRadius: INTERACTION_RANGE_GIFT
  }
};
var PARTY_ROOM_WORLD = {
  width: WORLD_WIDTH,
  height: WORLD_HEIGHT,
  tileSize: TILE_SIZE,
  playableBounds: PLAYABLE_BOUNDS,
  zones: PARTY_ZONES,
  balloonAnchors: BALLOON_ANCHORS,
  rugs: [
    // Zone 1: DJ Corner dance floor rug (upper-left)
    {
      id: "rug_dj",
      rect: { x: 80, y: 116, width: 292, height: 204 },
      primaryColor: "#37284f",
      borderColor: "#d9a45b",
      accentColor: "#e8d8ff"
    },
    // Zone 2: Balloon Area pastel-rose rug (upper-right)
    {
      id: "rug_balloons",
      rect: { x: 1140, y: 128, width: 392, height: 256 },
      primaryColor: "#4e2f3d",
      borderColor: "#e0a96b",
      accentColor: "#f7e6cf"
    },
    // Zone 3: Grand central Cake Area carpet (exact room center 800, 480)
    {
      id: "rug_center",
      rect: { x: 604, y: 374, width: 392, height: 212 },
      primaryColor: "#8a3735",
      borderColor: "#d9a45b",
      accentColor: "#f2e0c2"
    },
    // Zone 4: West fireside Social Area lounge rug
    {
      id: "rug_lounge_west",
      rect: { x: 96, y: 468, width: 292, height: 268 },
      primaryColor: "#375852",
      borderColor: "#c9a66b",
      accentColor: "#e8d7b9"
    },
    // Zone 5: Gift Corner emerald-plum rug (lower-right)
    {
      id: "rug_gifts",
      rect: { x: 1200, y: 616, width: 320, height: 256 },
      primaryColor: "#3c4b5c",
      borderColor: "#e6b355",
      accentColor: "#f4e8d2"
    },
    // Hearth runner in front of north fireplace
    {
      id: "rug_hearth",
      rect: { x: 704, y: 126, width: 192, height: 60 },
      primaryColor: "#6d312e",
      borderColor: "#d6a04e",
      accentColor: "#f0dfbe"
    },
    // Grand southern entryway runner & mat
    {
      id: "rug_entry_runner",
      rect: { x: 720, y: 716, width: 160, height: 204 },
      primaryColor: "#5c3c2f",
      borderColor: "#cfa05a",
      accentColor: "#ebd4af"
    }
  ],
  windows: [
    { x: 196, y: 18, width: 108, height: 58 },
    { x: 472, y: 18, width: 108, height: 58 },
    { x: 1020, y: 18, width: 108, height: 58 },
    { x: 1296, y: 18, width: 108, height: 58 }
  ],
  buntings: [
    { startX: 48, startY: 22, endX: 432, endY: 26, droop: 32 },
    { startX: 432, startY: 26, endX: 720, endY: 22, droop: 26 },
    { startX: 880, startY: 22, endX: 1168, endY: 26, droop: 26 },
    { startX: 1168, startY: 26, endX: 1552, endY: 22, droop: 32 }
  ],
  framedArt: [
    { x: 110, y: 26, width: 48, height: 36, variant: 0 },
    { x: 356, y: 26, width: 52, height: 36, variant: 1 },
    { x: 616, y: 26, width: 48, height: 36, variant: 2 },
    { x: 936, y: 26, width: 48, height: 36, variant: 2 },
    { x: 1192, y: 26, width: 52, height: 36, variant: 1 },
    { x: 1442, y: 26, width: 48, height: 36, variant: 0 }
  ],
  furniture: [
    // === NORTH FEATURE WALL ===
    {
      id: "fireplace_north",
      kind: "fireplace",
      rect: { x: 720, y: 22, width: 160, height: 116 },
      collider: { x: 726, y: 92, width: 148, height: 42 },
      sortY: 132
    },
    {
      id: "clock_north_left",
      kind: "grandfather_clock",
      rect: { x: 626, y: 36, width: 46, height: 108 },
      collider: { x: 630, y: 98, width: 38, height: 40 },
      sortY: 138
    },
    {
      id: "bookshelf_north_right",
      kind: "bookshelf",
      rect: { x: 904, y: 40, width: 104, height: 104 },
      collider: { x: 908, y: 96, width: 96, height: 42 },
      sortY: 138
    },
    {
      id: "bookshelf_nw_far",
      kind: "bookshelf",
      rect: { x: 384, y: 40, width: 92, height: 104 },
      collider: { x: 388, y: 96, width: 84, height: 42 },
      sortY: 138
    },
    {
      id: "bookshelf_ne_far",
      kind: "bookshelf",
      rect: { x: 1124, y: 40, width: 92, height: 104 },
      collider: { x: 1128, y: 96, width: 84, height: 42 },
      sortY: 138
    },
    // === ZONE 1: DJ CORNER (Upper-Left) ===
    {
      id: "dj_speaker_left",
      kind: "speaker",
      rect: { x: 86, y: 120, width: 38, height: 68 },
      collider: { x: 88, y: 136, width: 34, height: 48 },
      sortY: 184,
      variant: 0
    },
    {
      id: "dj_booth_main",
      kind: "dj_booth",
      rect: { x: 134, y: 132, width: 140, height: 64 },
      collider: { x: 138, y: 142, width: 132, height: 46 },
      sortY: 192
    },
    {
      id: "dj_speaker_right",
      kind: "speaker",
      rect: { x: 284, y: 120, width: 38, height: 68 },
      collider: { x: 286, y: 136, width: 34, height: 48 },
      sortY: 184,
      variant: 1
    },
    {
      id: "record_stand_dj",
      kind: "record_stand",
      rect: { x: 332, y: 244, width: 64, height: 52 },
      collider: { x: 336, y: 254, width: 56, height: 36 },
      sortY: 290
    },
    // === BANQUET DINING TABLE (Social Area North, clear open aisle south before Cake Table) ===
    {
      id: "banquet_table_main",
      kind: "banquet_table",
      rect: { x: 580, y: 214, width: 440, height: 100 },
      collider: { x: 586, y: 230, width: 428, height: 68 },
      sortY: 304
    },
    {
      id: "chair_n_1",
      kind: "chair_north",
      rect: { x: 618, y: 186, width: 34, height: 36 },
      collider: { x: 622, y: 196, width: 26, height: 44 },
      sortY: 214
    },
    {
      id: "chair_n_2",
      kind: "chair_north",
      rect: { x: 726, y: 186, width: 34, height: 36 },
      collider: { x: 730, y: 196, width: 26, height: 44 },
      sortY: 214
    },
    {
      id: "chair_n_3",
      kind: "chair_north",
      rect: { x: 838, y: 186, width: 34, height: 36 },
      collider: { x: 842, y: 196, width: 26, height: 44 },
      sortY: 214
    },
    {
      id: "chair_n_4",
      kind: "chair_north",
      rect: { x: 948, y: 186, width: 34, height: 36 },
      collider: { x: 952, y: 196, width: 26, height: 44 },
      sortY: 214
    },
    {
      id: "chair_s_1",
      kind: "chair_south",
      rect: { x: 618, y: 306, width: 34, height: 38 },
      collider: { x: 622, y: 292, width: 26, height: 44 },
      sortY: 338
    },
    {
      id: "chair_s_2",
      kind: "chair_south",
      rect: { x: 726, y: 306, width: 34, height: 38 },
      collider: { x: 730, y: 292, width: 26, height: 44 },
      sortY: 338
    },
    {
      id: "chair_s_3",
      kind: "chair_south",
      rect: { x: 838, y: 306, width: 34, height: 38 },
      collider: { x: 842, y: 292, width: 26, height: 44 },
      sortY: 338
    },
    {
      id: "chair_s_4",
      kind: "chair_south",
      rect: { x: 948, y: 306, width: 34, height: 38 },
      collider: { x: 952, y: 292, width: 26, height: 44 },
      sortY: 338
    },
    {
      id: "chair_w_1",
      kind: "chair_west",
      rect: { x: 540, y: 244, width: 38, height: 42 },
      collider: { x: 546, y: 254, width: 46, height: 24 },
      sortY: 280
    },
    {
      id: "chair_e_1",
      kind: "chair_east",
      rect: { x: 1022, y: 244, width: 38, height: 42 },
      collider: { x: 1008, y: 254, width: 46, height: 24 },
      sortY: 280
    },
    // === ZONE 3: CENTRAL CAKE AREA (Exact Center: 800, 480) ===
    {
      id: "cake_table_center",
      kind: "cake_table",
      rect: { x: 736, y: 440, width: 128, height: 80 },
      collider: { x: 742, y: 454, width: 116, height: 54 },
      sortY: 512
    },
    // === ZONE 4: WEST SOCIAL LOUNGE ===
    {
      id: "sofa_west_main",
      kind: "sofa_lounge",
      rect: { x: 120, y: 500, width: 164, height: 64 },
      collider: { x: 124, y: 510, width: 156, height: 46 },
      sortY: 558
    },
    {
      id: "coffee_table_west",
      kind: "coffee_table",
      rect: { x: 148, y: 632, width: 108, height: 48 },
      collider: { x: 152, y: 638, width: 100, height: 34 },
      sortY: 672
    },
    {
      id: "armchair_west_south",
      kind: "armchair",
      rect: { x: 302, y: 586, width: 64, height: 62 },
      collider: { x: 308, y: 598, width: 52, height: 42 },
      sortY: 642
    },
    {
      id: "loveseat_east_mid",
      kind: "loveseat_east",
      rect: { x: 1364, y: 456, width: 144, height: 60 },
      collider: { x: 1368, y: 466, width: 136, height: 42 },
      sortY: 510
    },
    // === ZONE 5: GIFT CORNER (Lower-Right) ===
    {
      id: "gift_table_main",
      kind: "gift_table",
      rect: { x: 1280, y: 696, width: 176, height: 74 },
      collider: { x: 1284, y: 708, width: 168, height: 52 },
      sortY: 762
    },
    {
      id: "present_pile_left",
      kind: "present_pile",
      rect: { x: 1218, y: 794, width: 62, height: 48 },
      collider: { x: 1222, y: 806, width: 54, height: 32 },
      sortY: 836,
      variant: 0
    },
    {
      id: "present_pile_right",
      kind: "present_pile",
      rect: { x: 1424, y: 798, width: 64, height: 48 },
      collider: { x: 1428, y: 810, width: 56, height: 32 },
      sortY: 840,
      variant: 1
    },
    // === SOUTH BISTRO CORNERS & ENTRY FOYER ===
    {
      id: "round_table_sw",
      kind: "round_table",
      rect: { x: 404, y: 786, width: 58, height: 56 },
      collider: { x: 410, y: 798, width: 46, height: 36 },
      sortY: 834
    },
    {
      id: "bistro_chair_sw_l",
      kind: "bistro_chair",
      rect: { x: 332, y: 798, width: 32, height: 40 },
      collider: { x: 336, y: 810, width: 24, height: 22 },
      sortY: 832
    },
    {
      id: "bistro_chair_sw_r",
      kind: "bistro_chair",
      rect: { x: 502, y: 798, width: 32, height: 40 },
      collider: { x: 506, y: 810, width: 24, height: 22 },
      sortY: 832
    },
    {
      id: "entry_bench_s",
      kind: "entry_bench",
      rect: { x: 582, y: 848, width: 104, height: 46 },
      collider: { x: 586, y: 856, width: 96, height: 32 },
      sortY: 888
    },
    {
      id: "coat_rack_s",
      kind: "coat_rack",
      rect: { x: 924, y: 818, width: 36, height: 76 },
      collider: { x: 930, y: 866, width: 24, height: 22 },
      sortY: 888
    },
    // === INDOOR TREES, POTTED PLANTS & WARM FLOOR LAMPS ===
    {
      id: "tree_nw",
      kind: "tall_tree",
      rect: { x: 42, y: 84, width: 52, height: 82 },
      collider: { x: 52, y: 132, width: 32, height: 26 },
      sortY: 160
    },
    {
      id: "tree_ne",
      kind: "tall_tree",
      rect: { x: 1506, y: 84, width: 52, height: 82 },
      collider: { x: 1516, y: 132, width: 32, height: 26 },
      sortY: 160
    },
    {
      id: "plant_sw",
      kind: "potted_plant",
      rect: { x: 54, y: 848, width: 42, height: 54 },
      collider: { x: 61, y: 874, width: 28, height: 24 },
      sortY: 898,
      variant: 0
    },
    {
      id: "plant_se",
      kind: "potted_plant",
      rect: { x: 1504, y: 848, width: 42, height: 54 },
      collider: { x: 1511, y: 874, width: 28, height: 24 },
      sortY: 898,
      variant: 1
    },
    {
      id: "plant_mid_w",
      kind: "potted_plant",
      rect: { x: 48, y: 340, width: 42, height: 54 },
      collider: { x: 55, y: 366, width: 28, height: 24 },
      sortY: 390,
      variant: 1
    },
    {
      id: "lamp_nw",
      kind: "floor_lamp",
      rect: { x: 336, y: 98, width: 32, height: 64 },
      collider: { x: 342, y: 138, width: 20, height: 18 },
      sortY: 156
    },
    {
      id: "lamp_ne",
      kind: "floor_lamp",
      rect: { x: 1236, y: 98, width: 32, height: 64 },
      collider: { x: 1242, y: 138, width: 20, height: 18 },
      sortY: 156
    },
    {
      id: "lamp_sw_lounge",
      kind: "floor_lamp",
      rect: { x: 64, y: 500, width: 32, height: 64 },
      collider: { x: 70, y: 540, width: 20, height: 18 },
      sortY: 558
    },
    {
      id: "lamp_se_gifts",
      kind: "floor_lamp",
      rect: { x: 1500, y: 636, width: 32, height: 64 },
      collider: { x: 1506, y: 676, width: 20, height: 18 },
      sortY: 694
    }
  ],
  // Four spacious spawn positions around the southern central foyer facing the Cake Table at (800, 480)
  spawnPoints: [
    { x: 800, y: 626 },
    { x: 704, y: 664 },
    { x: 896, y: 664 },
    { x: 800, y: 724 }
  ]
};
var WORLD_FURNITURE_COLLIDERS = PARTY_ROOM_WORLD.furniture.map((item) => item.collider).filter((rect) => rect !== null);

// shared/src/collision.ts
function clamp(value, min, max) {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}
function normalizeInputVector(moveX, moveY) {
  const cx = clamp(Number.isFinite(moveX) ? moveX : 0, -1, 1);
  const cy = clamp(Number.isFinite(moveY) ? moveY : 0, -1, 1);
  const length = Math.hypot(cx, cy);
  if (length <= 1e-4) {
    return { x: 0, y: 0 };
  }
  if (length > 1) {
    return { x: cx / length, y: cy / length };
  }
  return { x: cx, y: cy };
}
function computeFacing(dx, dy, fallback) {
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (absX < 0.01 && absY < 0.01) {
    return fallback;
  }
  if (absX > absY) {
    return dx < 0 ? "left" : "right";
  }
  return dy < 0 ? "up" : "down";
}
function resolveWorldBounds(position, radius = PLAYER_COLLIDER_RADIUS, bounds = PLAYABLE_BOUNDS) {
  return {
    x: clamp(position.x, bounds.minX + radius, bounds.maxX - radius),
    y: clamp(position.y, bounds.minY + radius, bounds.maxY - radius)
  };
}
function resolveCircleAABB(position, radius, rect) {
  const closestX = clamp(position.x, rect.x, rect.x + rect.width);
  const closestY = clamp(position.y, rect.y, rect.y + rect.height);
  const dx = position.x - closestX;
  const dy = position.y - closestY;
  const distSq = dx * dx + dy * dy;
  if (distSq >= radius * radius) {
    return position;
  }
  if (distSq > 1e-6) {
    const dist = Math.sqrt(distSq);
    const push = radius - dist;
    return {
      x: position.x + dx / dist * push,
      y: position.y + dy / dist * push
    };
  }
  const leftOverlap = position.x - rect.x;
  const rightOverlap = rect.x + rect.width - position.x;
  const topOverlap = position.y - rect.y;
  const bottomOverlap = rect.y + rect.height - position.y;
  const minOverlap = Math.min(leftOverlap, rightOverlap, topOverlap, bottomOverlap);
  if (minOverlap === leftOverlap) {
    return { x: rect.x - radius, y: position.y };
  }
  if (minOverlap === rightOverlap) {
    return { x: rect.x + rect.width + radius, y: position.y };
  }
  if (minOverlap === topOverlap) {
    return { x: position.x, y: rect.y - radius };
  }
  return { x: position.x, y: rect.y + rect.height + radius };
}
function resolveFurnitureCollisions(position, radius = PLAYER_COLLIDER_RADIUS, colliders = WORLD_FURNITURE_COLLIDERS) {
  let resolved = { x: position.x, y: position.y };
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < colliders.length; i++) {
      resolved = resolveCircleAABB(resolved, radius, colliders[i]);
    }
  }
  return resolved;
}
function resolvePlayerCollisions(bodies, radius = PLAYER_COLLIDER_RADIUS, bounds = PLAYABLE_BOUNDS, colliders = WORLD_FURNITURE_COLLIDERS) {
  const minDist = radius * 2;
  const minDistSq = minDist * minDist;
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i];
      const b = bodies[j];
      const dx = b.position.x - a.position.x;
      const dy = b.position.y - a.position.y;
      const distSq = dx * dx + dy * dy;
      if (distSq >= minDistSq) continue;
      let nx = 1;
      let ny = 0;
      let overlap = minDist;
      if (distSq > 1e-4) {
        const dist = Math.sqrt(distSq);
        nx = dx / dist;
        ny = dy / dist;
        overlap = minDist - dist;
      } else {
        const angle = (a.id.charCodeAt(0) + j) % 8 * (Math.PI / 4);
        nx = Math.cos(angle);
        ny = Math.sin(angle);
      }
      const push = overlap * 0.5;
      a.position.x -= nx * push;
      a.position.y -= ny * push;
      b.position.x += nx * push;
      b.position.y += ny * push;
    }
  }
  for (let i = 0; i < bodies.length; i++) {
    const body = bodies[i];
    let pos = resolveFurnitureCollisions(body.position, radius, colliders);
    pos = resolveWorldBounds(pos, radius, bounds);
    body.position.x = pos.x;
    body.position.y = pos.y;
  }
}
function stepPlayerMovement(currentPosition, currentFacing, moveX, moveY, dtSeconds, options) {
  const speed = options?.speed ?? PLAYER_MOVE_SPEED;
  const radius = options?.radius ?? PLAYER_COLLIDER_RADIUS;
  const bounds = options?.bounds ?? PLAYABLE_BOUNDS;
  const colliders = options?.colliders ?? WORLD_FURNITURE_COLLIDERS;
  const safeDt = clamp(Number.isFinite(dtSeconds) ? dtSeconds : 0, 0, PLAYER_MAX_DT_SECONDS);
  const dir = normalizeInputVector(moveX, moveY);
  const velocity = {
    x: dir.x * speed,
    y: dir.y * speed
  };
  let nextPos = {
    x: currentPosition.x + velocity.x * safeDt,
    y: currentPosition.y + velocity.y * safeDt
  };
  nextPos = resolveFurnitureCollisions(nextPos, radius, colliders);
  nextPos = resolveWorldBounds(nextPos, radius, bounds);
  const isMoving = Math.hypot(dir.x, dir.y) > 0.01;
  const facing = isMoving ? computeFacing(dir.x, dir.y, currentFacing) : currentFacing;
  return {
    position: nextPos,
    velocity,
    facing,
    isMoving
  };
}

// shared/src/interactions.ts
function distanceBetween(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
function isWithinRange(a, b, range) {
  return distanceBetween(a, b) <= range;
}
function isNearZone(pos, zoneId) {
  const zone = PARTY_ZONES[zoneId];
  return isWithinRange(pos, zone.center, zone.interactionRadius);
}

// shared/src/schemas.ts
import { z } from "zod";
var playerRoleSchema = z.enum(["birthday_boy", "friend"]);
var facingDirectionSchema = z.enum(["up", "down", "left", "right"]);
var animationStateSchema = z.enum(["idle", "walk"]);
var connectionStatusSchema = z.enum(["connected", "reconnecting", "disconnected"]);
var roomPhaseSchema = z.enum(["active", "paused_birthday_boy_away"]);
var idempotencyEventIdSchema = z.string().trim().min(4).max(64).regex(/^[A-Za-z0-9_-]+$/).optional();
var playerNameSchema = z.string().trim().min(PLAYER_NAME_MIN_LENGTH, "Please enter a player name.").max(
  PLAYER_NAME_MAX_LENGTH,
  `Player name must be ${PLAYER_NAME_MAX_LENGTH} characters or fewer.`
).regex(
  PLAYER_NAME_REGEX,
  "Use letters, numbers, spaces, hyphens, or underscores only."
);
var roomCodeSchema = z.string().trim().transform((value) => value.toUpperCase()).refine(
  (value) => value.length === ROOM_CODE_LENGTH && ROOM_CODE_REGEX.test(value),
  `Room code must be ${ROOM_CODE_LENGTH} valid letters or numbers.`
);
var sessionTokenSchema = z.string().trim().min(24, "Invalid session token.").max(128, "Invalid session token.").regex(/^[A-Za-z0-9_-]+$/, "Invalid session token.");
var createRoomPayloadSchema = z.object({
  playerName: playerNameSchema,
  role: playerRoleSchema
});
var enterRoomPayloadSchema = z.object({
  playerName: playerNameSchema,
  role: playerRoleSchema
});
var lobbyStatusSchema = z.object({
  roomCode: roomCodeSchema,
  playerCount: z.number().int().min(0).max(MAX_PLAYERS_PER_ROOM),
  maxPlayers: z.number().int().min(1).max(MAX_PLAYERS_PER_ROOM),
  hasBirthdayBoy: z.boolean(),
  friendCount: z.number().int().min(0).max(MAX_PLAYERS_PER_ROOM),
  maxFriends: z.number().int().min(1).max(MAX_PLAYERS_PER_ROOM),
  phase: roomPhaseSchema
});
var joinRoomPayloadSchema = z.object({
  roomCode: roomCodeSchema,
  playerName: playerNameSchema,
  role: playerRoleSchema.optional()
});
var reconnectRoomPayloadSchema = z.object({
  roomCode: roomCodeSchema,
  sessionToken: sessionTokenSchema
});
var playerInputSchema = z.object({
  seq: z.number().int().min(1).max(2e9),
  moveX: z.number().finite().min(-1).max(1),
  moveY: z.number().finite().min(-1).max(1),
  dt: z.number().finite().min(0).max(PLAYER_MAX_DT_SECONDS),
  timestamp: z.number().finite().min(0)
});
var vec2Schema = z.object({
  x: z.number().finite().min(-WORLD_WIDTH).max(WORLD_WIDTH * 2),
  y: z.number().finite().min(-WORLD_HEIGHT).max(WORLD_HEIGHT * 2)
});
var inventoryItemSchema = z.object({
  id: z.string().min(1).max(64),
  itemType: z.string().min(1).max(48),
  category: z.enum(["key", "food", "gift", "prop", "misc"]),
  label: z.string().min(1).max(64),
  quantity: z.number().int().min(1).max(999),
  metadata: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional()
});
var playerInventorySchema = z.object({
  maxSlots: z.number().int().min(1).max(64),
  items: z.array(inventoryItemSchema).max(64)
});
var statusEffectSchema = z.object({
  id: z.string().min(1).max(64),
  effectType: z.string().min(1).max(48),
  startedAt: z.number().finite(),
  durationMs: z.number().finite().nullable(),
  metadata: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional()
});
var playerSnapshotSchema = z.object({
  id: z.string().min(1).max(64),
  name: playerNameSchema,
  role: playerRoleSchema,
  position: vec2Schema,
  velocity: z.object({
    x: z.number().finite(),
    y: z.number().finite()
  }),
  facing: facingDirectionSchema,
  animationState: animationStateSchema,
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  inventory: playerInventorySchema,
  statusEffects: z.array(statusEffectSchema).max(32),
  connectionStatus: connectionStatusSchema,
  lastProcessedInputSeq: z.number().int().min(0)
});
var djControlPayloadSchema = z.object({
  action: z.enum(["play", "pause", "next"]),
  eventId: idempotencyEventIdSchema
});
var djStateSchema = z.object({
  trackIndex: z.number().int().min(0).max(DJ_TRACKS.length - 1),
  isPlaying: z.boolean(),
  startedAtServerTime: z.number().finite().nullable(),
  pausedPositionMs: z.number().finite().min(0),
  revision: z.number().int().min(0),
  updatedBy: z.string().max(64).nullable()
});
var balloonPopPayloadSchema = z.object({
  balloonId: z.string().trim().min(1).max(64),
  eventId: idempotencyEventIdSchema
});
var balloonPublicSchema = z.object({
  id: z.string().min(1).max(64),
  index: z.number().int().min(0).max(BALLOON_COUNT - 1),
  position: vec2Schema,
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  popped: z.boolean(),
  poppedByPlayerId: z.string().max(64).nullable(),
  poppedAt: z.number().finite().nullable()
});
var balloonStateSnapshotSchema = z.object({
  items: z.array(balloonPublicSchema).length(BALLOON_COUNT),
  keyDiscovered: z.boolean(),
  keyPendingForBirthdayBoy: z.boolean(),
  keyHolderId: z.string().max(64).nullable()
});
var cakeActionPayloadSchema = z.object({
  eventId: idempotencyEventIdSchema
});
var cakePickupSlicePayloadSchema = z.object({
  sliceId: z.string().trim().min(1).max(64).optional(),
  eventId: idempotencyEventIdSchema
});
var cakeFeedPayloadSchema = z.object({
  targetPlayerId: z.string().trim().min(1).max(64).optional(),
  eventId: idempotencyEventIdSchema
});
var cakeSmearPayloadSchema = z.object({
  eventId: idempotencyEventIdSchema
});
var cakeThrowPayloadSchema = z.object({
  aimX: z.number().finite().min(-1).max(1).optional(),
  aimY: z.number().finite().min(-1).max(1).optional(),
  eventId: idempotencyEventIdSchema
});
var cakeSliceSchema = z.object({
  id: z.string().min(1).max(64),
  index: z.number().int().min(0).max(CAKE_SLICE_COUNT - 1),
  status: z.enum(["available", "held", "consumed"]),
  holderId: z.string().max(64).nullable(),
  consumedById: z.string().max(64).nullable(),
  interactionKind: z.enum(["feed", "smear"]).nullable()
});
var cakeStateSnapshotSchema = z.object({
  lockState: z.enum(["locked", "unlocked"]),
  isCut: z.boolean(),
  unlockedAt: z.number().finite().nullable(),
  cutAt: z.number().finite().nullable(),
  slices: z.array(cakeSliceSchema).max(CAKE_SLICE_COUNT)
});
var giftMessageSchema = z.string().transform(
  (value) => (
    // Strip ASCII control characters except newline/tab so plain text stays clean.
    value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim()
  )
).refine((value) => value.length >= 1, "Please write a birthday message.").refine(
  (value) => value.length <= GIFT_MESSAGE_MAX_LENGTH,
  `Message must be ${GIFT_MESSAGE_MAX_LENGTH} characters or fewer.`
);
var giftSendPayloadSchema = z.object({
  message: giftMessageSchema,
  eventId: idempotencyEventIdSchema
});
var giftOpenPayloadSchema = z.object({
  giftId: z.string().trim().min(1).max(64),
  eventId: idempotencyEventIdSchema
});
var giftSummarySchema = z.object({
  id: z.string().min(1).max(64),
  senderId: z.string().min(1).max(64),
  senderName: playerNameSchema,
  createdAt: z.number().finite(),
  opened: z.boolean(),
  openedAt: z.number().finite().nullable(),
  message: z.string().max(GIFT_MESSAGE_MAX_LENGTH).optional()
});
var cakeBallSnapshotSchema = z.object({
  id: z.string().min(1).max(64),
  ownerId: z.string().min(1).max(64),
  position: vec2Schema,
  velocity: z.object({
    x: z.number().finite(),
    y: z.number().finite()
  }),
  radius: z.number().finite().positive()
});
var emoteSendPayloadSchema = z.object({
  emote: z.enum(PARTY_EMOTES),
  eventId: idempotencyEventIdSchema
});
var roomSnapshotSchema = z.object({
  code: roomCodeSchema,
  phase: roomPhaseSchema,
  pausedReason: z.string().max(160).nullable(),
  maxPlayers: z.number().int().min(1).max(MAX_PLAYERS_PER_ROOM),
  tick: z.number().int().min(0),
  serverTime: z.number().finite(),
  players: z.array(playerSnapshotSchema).max(MAX_PLAYERS_PER_ROOM),
  dj: djStateSchema,
  balloons: balloonStateSnapshotSchema,
  cake: cakeStateSnapshotSchema,
  gifts: z.array(giftSummarySchema).max(GIFT_MAX_PER_ROOM),
  projectiles: z.array(cakeBallSnapshotSchema).max(32),
  finaleTriggeredAt: z.number().finite().nullable()
});
var gameEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("player:joined"),
    roomCode: roomCodeSchema,
    player: playerSnapshotSchema,
    timestamp: z.number().finite()
  }),
  z.object({
    type: z.literal("player:left"),
    roomCode: roomCodeSchema,
    playerId: z.string().min(1).max(64),
    playerName: playerNameSchema,
    timestamp: z.number().finite()
  }),
  z.object({
    type: z.literal("player:disconnected"),
    roomCode: roomCodeSchema,
    playerId: z.string().min(1).max(64),
    playerName: playerNameSchema,
    role: playerRoleSchema,
    gracePeriodMs: z.number().int().min(0),
    timestamp: z.number().finite()
  }),
  z.object({
    type: z.literal("player:reconnected"),
    roomCode: roomCodeSchema,
    player: playerSnapshotSchema,
    timestamp: z.number().finite()
  }),
  z.object({
    type: z.literal("room:paused"),
    roomCode: roomCodeSchema,
    reason: z.string().min(1).max(160),
    timestamp: z.number().finite()
  }),
  z.object({
    type: z.literal("room:resumed"),
    roomCode: roomCodeSchema,
    timestamp: z.number().finite()
  }),
  z.object({
    type: z.literal("dj:updated"),
    roomCode: roomCodeSchema,
    trackIndex: z.number().int().min(0).max(DJ_TRACKS.length - 1),
    isPlaying: z.boolean(),
    timestamp: z.number().finite()
  }),
  z.object({
    type: z.literal("balloon:popped"),
    roomCode: roomCodeSchema,
    playerName: playerNameSchema,
    containedKey: z.boolean(),
    timestamp: z.number().finite()
  }),
  z.object({
    type: z.literal("cake:unlocked"),
    roomCode: roomCodeSchema,
    playerName: playerNameSchema,
    timestamp: z.number().finite()
  }),
  z.object({
    type: z.literal("cake:cut"),
    roomCode: roomCodeSchema,
    playerName: playerNameSchema,
    timestamp: z.number().finite()
  }),
  z.object({
    type: z.literal("cake:slice_picked"),
    roomCode: roomCodeSchema,
    playerName: playerNameSchema,
    timestamp: z.number().finite()
  }),
  z.object({
    type: z.literal("cake:fed"),
    roomCode: roomCodeSchema,
    fromName: playerNameSchema,
    toName: playerNameSchema,
    timestamp: z.number().finite()
  }),
  z.object({
    type: z.literal("cake:smeared"),
    roomCode: roomCodeSchema,
    fromName: playerNameSchema,
    toName: playerNameSchema,
    timestamp: z.number().finite()
  }),
  z.object({
    type: z.literal("cake:hit"),
    roomCode: roomCodeSchema,
    fromName: playerNameSchema,
    toName: playerNameSchema,
    timestamp: z.number().finite()
  }),
  z.object({
    type: z.literal("gift:received"),
    roomCode: roomCodeSchema,
    senderName: playerNameSchema,
    timestamp: z.number().finite()
  }),
  z.object({
    type: z.literal("gift:opened"),
    roomCode: roomCodeSchema,
    senderName: playerNameSchema,
    timestamp: z.number().finite()
  }),
  z.object({
    type: z.literal("party:finale"),
    roomCode: roomCodeSchema,
    reason: z.string().min(1).max(160),
    timestamp: z.number().finite()
  })
]);

// server/src/socketServer.ts
import { Server } from "socket.io";

// server/src/rateLimiter.ts
var SlidingWindowRateLimiter = class {
  constructor(maxRequests, windowMs) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }
  hits = /* @__PURE__ */ new Map();
  allow(key, now = Date.now()) {
    const cutoff = now - this.windowMs;
    const existing = this.hits.get(key);
    if (!existing) {
      this.hits.set(key, [now]);
      return true;
    }
    let firstValidIdx = 0;
    while (firstValidIdx < existing.length && existing[firstValidIdx] <= cutoff) {
      firstValidIdx++;
    }
    if (firstValidIdx > 0) {
      existing.splice(0, firstValidIdx);
    }
    if (existing.length >= this.maxRequests) {
      return false;
    }
    existing.push(now);
    return true;
  }
  clear(key) {
    this.hits.delete(key);
  }
  clearAll() {
    this.hits.clear();
  }
};

// server/src/roomManager.ts
import crypto5 from "node:crypto";

// server/src/systems/InteractionSystem.ts
var MAX_TRACKED_EVENT_IDS = 512;
var InteractionSystem = class {
  cooldowns = /* @__PURE__ */ new Map();
  seenEventIds = /* @__PURE__ */ new Set();
  eventIdOrder = [];
  checkCooldown(playerId, actionKey, cooldownMs, now) {
    const key = `${playerId}:${actionKey}`;
    const last = this.cooldowns.get(key) ?? 0;
    if (now - last < cooldownMs) {
      return {
        code: "COOLDOWN",
        message: "Please wait a moment before trying that again."
      };
    }
    return null;
  }
  markCooldown(playerId, actionKey, now) {
    this.cooldowns.set(`${playerId}:${actionKey}`, now);
  }
  isDuplicateEvent(eventId) {
    if (!eventId) {
      return false;
    }
    return this.seenEventIds.has(eventId);
  }
  recordEventId(eventId) {
    if (!eventId || this.seenEventIds.has(eventId)) {
      return;
    }
    this.seenEventIds.add(eventId);
    this.eventIdOrder.push(eventId);
    if (this.eventIdOrder.length > MAX_TRACKED_EVENT_IDS) {
      const oldest = this.eventIdOrder.shift();
      if (oldest) {
        this.seenEventIds.delete(oldest);
      }
    }
  }
  validateZoneProximity(player, zoneId) {
    if (!isNearZone(player.position, zoneId)) {
      return {
        code: "OUT_OF_RANGE",
        message: "Move closer to interact with that."
      };
    }
    return null;
  }
  clearPlayer(playerId) {
    const prefix = `${playerId}:`;
    for (const key of this.cooldowns.keys()) {
      if (key.startsWith(prefix)) {
        this.cooldowns.delete(key);
      }
    }
  }
  clear() {
    this.cooldowns.clear();
    this.seenEventIds.clear();
    this.eventIdOrder.length = 0;
  }
};

// server/src/systems/DjSystem.ts
var DjSystem = class {
  trackIndex = 0;
  isPlaying = false;
  startedAtServerTime = null;
  pausedPositionMs = 0;
  revision = 0;
  updatedBy = null;
  getState() {
    return {
      trackIndex: this.trackIndex,
      isPlaying: this.isPlaying,
      startedAtServerTime: this.startedAtServerTime,
      pausedPositionMs: Math.max(0, Math.round(this.pausedPositionMs)),
      revision: this.revision,
      updatedBy: this.updatedBy
    };
  }
  derivePositionMs(now) {
    if (!this.isPlaying || this.startedAtServerTime === null) {
      return Math.max(0, this.pausedPositionMs);
    }
    return Math.max(0, this.pausedPositionMs + Math.max(0, now - this.startedAtServerTime));
  }
  applyAction(action, actorName, now) {
    switch (action) {
      case "play": {
        if (!this.isPlaying) {
          this.isPlaying = true;
          this.startedAtServerTime = now;
          this.revision += 1;
          this.updatedBy = actorName;
        }
        break;
      }
      case "pause": {
        if (this.isPlaying) {
          this.pausedPositionMs = this.derivePositionMs(now);
          this.isPlaying = false;
          this.startedAtServerTime = null;
          this.revision += 1;
          this.updatedBy = actorName;
        }
        break;
      }
      case "next": {
        this.trackIndex = (this.trackIndex + 1) % DJ_TRACKS.length;
        this.pausedPositionMs = 0;
        this.startedAtServerTime = this.isPlaying ? now : null;
        this.revision += 1;
        this.updatedBy = actorName;
        break;
      }
    }
    return this.getState();
  }
};

// server/src/systems/BalloonSystem.ts
import crypto from "node:crypto";
var BalloonSystem = class {
  balloons;
  keyBalloonId;
  keyDiscovered = false;
  keyPendingForBirthdayBoy = false;
  keyHolderId = null;
  constructor(options) {
    const chosenKeyIndex = options?.forcedKeyIndex !== void 0 && options.forcedKeyIndex >= 0 && options.forcedKeyIndex < BALLOON_COUNT ? options.forcedKeyIndex : crypto.randomInt(0, BALLOON_COUNT);
    this.balloons = BALLOON_ANCHORS.slice(0, BALLOON_COUNT).map((pos, index) => ({
      id: crypto.randomUUID(),
      index,
      position: { x: pos.x, y: pos.y },
      color: BALLOON_PALETTE[index % BALLOON_PALETTE.length],
      popped: false,
      poppedByPlayerId: null,
      poppedAt: null,
      hasKey: index === chosenKeyIndex
    }));
    this.keyBalloonId = this.balloons[chosenKeyIndex].id;
  }
  toPublic(balloon) {
    return {
      id: balloon.id,
      index: balloon.index,
      position: { x: balloon.position.x, y: balloon.position.y },
      color: balloon.color,
      popped: balloon.popped,
      poppedByPlayerId: balloon.poppedByPlayerId,
      poppedAt: balloon.poppedAt
    };
  }
  getSnapshot() {
    return {
      items: this.balloons.map((b) => this.toPublic(b)),
      keyDiscovered: this.keyDiscovered,
      keyPendingForBirthdayBoy: this.keyPendingForBirthdayBoy,
      keyHolderId: this.keyHolderId
    };
  }
  findBalloon(balloonId) {
    const found = this.balloons.find((b) => b.id === balloonId);
    return found ? this.toPublic(found) : null;
  }
  /**
   * Used exclusively by server tests/internal checks — never serialized to clients.
   */
  getSecretKeyBalloonIdForTest() {
    return this.keyBalloonId;
  }
  grantKeyToPlayer(player) {
    const alreadyHas = player.inventory.items.some((item) => item.itemType === ITEM_TYPE_GOLDEN_KEY);
    if (!alreadyHas) {
      const keyItem = {
        id: crypto.randomUUID(),
        itemType: ITEM_TYPE_GOLDEN_KEY,
        category: "key",
        label: "Golden Cake Key",
        quantity: 1,
        metadata: { source: "balloon" }
      };
      player.inventory.items.push(keyItem);
    }
    this.keyHolderId = player.id;
    this.keyPendingForBirthdayBoy = false;
  }
  /**
   * Automatically delivers a pending key when the Birthday Boy joins or reconnects.
   */
  deliverPendingKeyIfEligible(player) {
    if (player.role !== "birthday_boy") {
      return false;
    }
    if (this.keyDiscovered && this.keyPendingForBirthdayBoy) {
      this.grantKeyToPlayer(player);
      return true;
    }
    return false;
  }
  markKeyConsumed() {
    this.keyHolderId = null;
    this.keyPendingForBirthdayBoy = false;
  }
  pop(balloonId, actor, birthdayBoy, now) {
    const target = this.balloons.find((b) => b.id === balloonId);
    if (!target) {
      return {
        ok: false,
        error: { code: "NOT_FOUND", message: "That balloon could not be found." }
      };
    }
    if (target.popped) {
      return {
        ok: false,
        error: { code: "ALREADY_DONE", message: "That balloon was already popped!" }
      };
    }
    target.popped = true;
    target.poppedByPlayerId = actor.id;
    target.poppedAt = now;
    const containedKey = target.id === this.keyBalloonId;
    if (containedKey && !this.keyDiscovered) {
      this.keyDiscovered = true;
      if (birthdayBoy) {
        this.grantKeyToPlayer(birthdayBoy);
      } else {
        this.keyPendingForBirthdayBoy = true;
        this.keyHolderId = null;
      }
    }
    return {
      ok: true,
      data: {
        balloon: this.toPublic(target),
        containedKey,
        keyHolderId: this.keyHolderId,
        keyPendingForBirthdayBoy: this.keyPendingForBirthdayBoy,
        snapshot: this.getSnapshot()
      }
    };
  }
};

// server/src/systems/CakeSystem.ts
import crypto2 from "node:crypto";
function cloneSlice(slice) {
  return { ...slice };
}
function removeInventoryItemByType(player, itemType) {
  const idx = player.inventory.items.findIndex((item) => item.itemType === itemType);
  if (idx === -1) return null;
  const [removed] = player.inventory.items.splice(idx, 1);
  return removed;
}
function upsertEffect(player, effectType, startedAt, durationMs) {
  const filtered = player.statusEffects.filter((effect) => effect.effectType !== effectType);
  filtered.push({
    id: crypto2.randomUUID(),
    effectType,
    startedAt,
    durationMs
  });
  player.statusEffects = filtered;
}
var CakeSystem = class {
  lockState = "locked";
  isCut = false;
  unlockedAt = null;
  cutAt = null;
  slices = [];
  getSnapshot() {
    return {
      lockState: this.lockState,
      isCut: this.isCut,
      unlockedAt: this.unlockedAt,
      cutAt: this.cutAt,
      slices: this.slices.map(cloneSlice)
    };
  }
  unlock(actor, now) {
    if (actor.role !== "birthday_boy") {
      return {
        ok: false,
        error: { code: "UNAUTHORIZED_ROLE", message: "Only the Birthday Boy can unlock the cake." }
      };
    }
    if (this.lockState !== "locked") {
      return {
        ok: false,
        error: { code: "ALREADY_DONE", message: "The cake is already unlocked." }
      };
    }
    const keyIdx = actor.inventory.items.findIndex((item) => item.itemType === ITEM_TYPE_GOLDEN_KEY);
    if (keyIdx === -1) {
      return {
        ok: false,
        error: { code: "MISSING_KEY", message: "Find the Golden Key in the balloons first!" }
      };
    }
    actor.inventory.items.splice(keyIdx, 1);
    this.lockState = "unlocked";
    this.unlockedAt = now;
    return { ok: true, data: this.getSnapshot() };
  }
  cut(actor, now) {
    if (actor.role !== "birthday_boy") {
      return {
        ok: false,
        error: { code: "UNAUTHORIZED_ROLE", message: "Only the Birthday Boy can cut the cake." }
      };
    }
    if (this.lockState !== "unlocked") {
      return {
        ok: false,
        error: { code: "INVALID_STATE", message: "Unlock the cake before cutting it." }
      };
    }
    if (this.isCut) {
      return {
        ok: false,
        error: { code: "ALREADY_DONE", message: "The cake has already been cut." }
      };
    }
    this.isCut = true;
    this.cutAt = now;
    this.slices = Array.from({ length: CAKE_SLICE_COUNT }, (_, index) => ({
      id: crypto2.randomUUID(),
      index,
      status: "available",
      holderId: null,
      consumedById: null,
      interactionKind: null
    }));
    return { ok: true, data: this.getSnapshot() };
  }
  pickupSlice(actor, requestedSliceId) {
    if (!this.isCut) {
      return {
        ok: false,
        error: { code: "INVALID_STATE", message: "The cake has not been cut yet." }
      };
    }
    const alreadyHolding = actor.inventory.items.some((item) => item.itemType === ITEM_TYPE_CAKE_SLICE);
    if (alreadyHolding) {
      return {
        ok: false,
        error: { code: "ALREADY_DONE", message: "You are already holding a cake slice!" }
      };
    }
    const slice = requestedSliceId ? this.slices.find((s) => s.id === requestedSliceId) : this.slices.find((s) => s.status === "available");
    if (!slice) {
      return {
        ok: false,
        error: {
          code: requestedSliceId ? "NOT_FOUND" : "ALREADY_DONE",
          message: requestedSliceId ? "That cake slice was not found." : "All cake slices have been taken."
        }
      };
    }
    if (slice.status !== "available" || slice.holderId !== null) {
      return {
        ok: false,
        error: { code: "ALREADY_DONE", message: "Someone else already grabbed that slice!" }
      };
    }
    slice.status = "held";
    slice.holderId = actor.id;
    actor.inventory.items.push({
      id: crypto2.randomUUID(),
      itemType: ITEM_TYPE_CAKE_SLICE,
      category: "food",
      label: `Cake Slice #${slice.index + 1}`,
      quantity: 1,
      metadata: { sliceId: slice.id, sliceIndex: slice.index }
    });
    return {
      ok: true,
      data: { slice: cloneSlice(slice), snapshot: this.getSnapshot() }
    };
  }
  feedSlice(actor, target, now) {
    if (actor.id === target.id) {
      return {
        ok: false,
        error: { code: "INVALID_STATE", message: "Walk near another player to feed them cake!" }
      };
    }
    const slice = this.slices.find((s) => s.status === "held" && s.holderId === actor.id);
    if (!slice) {
      return {
        ok: false,
        error: { code: "MISSING_SLICE", message: "Pick up a cake slice first!" }
      };
    }
    slice.status = "consumed";
    slice.holderId = null;
    slice.consumedById = target.id;
    slice.interactionKind = "feed";
    removeInventoryItemByType(actor, ITEM_TYPE_CAKE_SLICE);
    upsertEffect(target, EFFECT_CAKE_FED, now, CAKE_FED_DURATION_MS);
    return {
      ok: true,
      data: { slice: cloneSlice(slice), snapshot: this.getSnapshot() }
    };
  }
  smearSlice(actor, birthdayBoy, now) {
    if (actor.role !== "friend") {
      return {
        ok: false,
        error: { code: "UNAUTHORIZED_ROLE", message: "Only friends can smear frosting on the Birthday Boy!" }
      };
    }
    if (birthdayBoy.role !== "birthday_boy") {
      return {
        ok: false,
        error: { code: "INVALID_STATE", message: "No Birthday Boy to smear right now." }
      };
    }
    const slice = this.slices.find((s) => s.status === "held" && s.holderId === actor.id);
    if (!slice) {
      return {
        ok: false,
        error: { code: "MISSING_SLICE", message: "Pick up a cake slice first!" }
      };
    }
    slice.status = "consumed";
    slice.holderId = null;
    slice.consumedById = birthdayBoy.id;
    slice.interactionKind = "smear";
    removeInventoryItemByType(actor, ITEM_TYPE_CAKE_SLICE);
    upsertEffect(birthdayBoy, EFFECT_CAKE_SMEARED, now, CAKE_SMEAR_DURATION_MS);
    return {
      ok: true,
      data: {
        slice: cloneSlice(slice),
        durationMs: CAKE_SMEAR_DURATION_MS,
        snapshot: this.getSnapshot()
      }
    };
  }
  /**
   * Returns a slice held by a player who permanently leaves or expires.
   */
  releaseSliceHeldBy(playerId) {
    const slice = this.slices.find((s) => s.status === "held" && s.holderId === playerId);
    if (!slice) return false;
    slice.status = "available";
    slice.holderId = null;
    return true;
  }
  allSlicesClaimedOrConsumed() {
    return this.isCut && this.slices.length === CAKE_SLICE_COUNT && this.slices.every((s) => s.status !== "available");
  }
};

// server/src/systems/ProjectileSystem.ts
import crypto3 from "node:crypto";
function facingToDir(facing) {
  switch (facing) {
    case "up":
      return { x: 0, y: -1 };
    case "down":
      return { x: 0, y: 1 };
    case "left":
      return { x: -1, y: 0 };
    case "right":
      return { x: 1, y: 0 };
  }
}
function circleHitsRect(pos, radius, x, y, w, h) {
  const cx = clamp(pos.x, x, x + w);
  const cy = clamp(pos.y, y, y + h);
  const dx = pos.x - cx;
  const dy = pos.y - cy;
  return dx * dx + dy * dy <= radius * radius;
}
var ProjectileSystem = class {
  active = [];
  spawn(owner, now, aimX, aimY) {
    if (this.active.length >= CAKE_BALL_MAX_ACTIVE) {
      this.active.shift();
    }
    let dir = facingToDir(owner.facing);
    if (typeof aimX === "number" && typeof aimY === "number" && Number.isFinite(aimX) && Number.isFinite(aimY)) {
      const mag = Math.hypot(aimX, aimY);
      if (mag > 0.1) {
        dir = { x: aimX / mag, y: aimY / mag };
      }
    }
    const ball = {
      id: crypto3.randomUUID(),
      ownerId: owner.id,
      ownerName: owner.name,
      position: {
        x: owner.position.x + dir.x * (PLAYER_COLLIDER_RADIUS + CAKE_BALL_RADIUS + 4),
        y: owner.position.y - 6 + dir.y * (PLAYER_COLLIDER_RADIUS + CAKE_BALL_RADIUS + 2)
      },
      velocity: {
        x: dir.x * CAKE_BALL_SPEED,
        y: dir.y * CAKE_BALL_SPEED
      },
      radius: CAKE_BALL_RADIUS,
      createdAt: now,
      expiresAt: now + CAKE_BALL_LIFETIME_MS
    };
    this.active.push(ball);
    return this.toSnapshot(ball);
  }
  toSnapshot(ball) {
    return {
      id: ball.id,
      ownerId: ball.ownerId,
      position: {
        x: Math.round(ball.position.x * 100) / 100,
        y: Math.round(ball.position.y * 100) / 100
      },
      velocity: {
        x: Math.round(ball.velocity.x * 100) / 100,
        y: Math.round(ball.velocity.y * 100) / 100
      },
      radius: ball.radius
    };
  }
  getSnapshots() {
    return this.active.map((ball) => this.toSnapshot(ball));
  }
  hasActive() {
    return this.active.length > 0;
  }
  step(roomCode, players, dtSeconds, now) {
    if (this.active.length === 0) {
      return { changed: false, hits: [] };
    }
    const hits = [];
    const safeDt = clamp(dtSeconds, 0, 0.1);
    for (let i = this.active.length - 1; i >= 0; i--) {
      const ball = this.active[i];
      if (now >= ball.expiresAt) {
        this.active.splice(i, 1);
        continue;
      }
      ball.position.x += ball.velocity.x * safeDt;
      ball.position.y += ball.velocity.y * safeDt;
      if (ball.position.x - ball.radius <= PLAYABLE_BOUNDS.minX || ball.position.x + ball.radius >= PLAYABLE_BOUNDS.maxX || ball.position.y - ball.radius <= PLAYABLE_BOUNDS.minY || ball.position.y + ball.radius >= PLAYABLE_BOUNDS.maxY) {
        this.active.splice(i, 1);
        continue;
      }
      let hitFurniture = false;
      for (let f = 0; f < WORLD_FURNITURE_COLLIDERS.length; f++) {
        const col = WORLD_FURNITURE_COLLIDERS[f];
        if (circleHitsRect(ball.position, ball.radius * 0.6, col.x, col.y, col.width, col.height)) {
          hitFurniture = true;
          break;
        }
      }
      if (hitFurniture) {
        this.active.splice(i, 1);
        continue;
      }
      let hitPlayer = null;
      const hitDist = PLAYER_COLLIDER_RADIUS + ball.radius + 6;
      const hitDistSq = hitDist * hitDist;
      for (let p = 0; p < players.length; p++) {
        const player = players[p];
        if (player.id === ball.ownerId || player.connectionStatus !== "connected") {
          continue;
        }
        const dx = ball.position.x - player.position.x;
        const dy = ball.position.y - (player.position.y - 8);
        if (dx * dx + dy * dy <= hitDistSq) {
          hitPlayer = player;
          break;
        }
      }
      if (hitPlayer) {
        const remaining = hitPlayer.statusEffects.filter((e) => e.effectType !== EFFECT_CAKE_HIT);
        remaining.push({
          id: crypto3.randomUUID(),
          effectType: EFFECT_CAKE_HIT,
          startedAt: now,
          durationMs: CAKE_HIT_DURATION_MS,
          metadata: { fromPlayerId: ball.ownerId }
        });
        hitPlayer.statusEffects = remaining;
        hits.push({
          roomCode,
          projectileId: ball.id,
          attackerId: ball.ownerId,
          attackerName: ball.ownerName,
          targetId: hitPlayer.id,
          targetName: hitPlayer.name,
          position: { x: Math.round(ball.position.x), y: Math.round(ball.position.y) },
          durationMs: CAKE_HIT_DURATION_MS,
          timestamp: now
        });
        this.active.splice(i, 1);
      }
    }
    return { changed: true, hits };
  }
  clear() {
    this.active.length = 0;
  }
};

// server/src/systems/GiftSystem.ts
import crypto4 from "node:crypto";
var GiftSystem = class {
  gifts = [];
  toSummary(gift) {
    if (gift.opened) {
      return {
        id: gift.id,
        senderId: gift.senderId,
        senderName: gift.senderName,
        createdAt: gift.createdAt,
        opened: true,
        openedAt: gift.openedAt,
        message: gift.message
      };
    }
    return {
      id: gift.id,
      senderId: gift.senderId,
      senderName: gift.senderName,
      createdAt: gift.createdAt,
      opened: false,
      openedAt: null
    };
  }
  getPublicSummaries() {
    return this.gifts.map((gift) => this.toSummary(gift));
  }
  hasOpenedGift() {
    return this.gifts.some((gift) => gift.opened);
  }
  sendGift(sender, plainTextMessage, now) {
    if (sender.role !== "friend") {
      return {
        ok: false,
        error: { code: "UNAUTHORIZED_ROLE", message: "Only friends can leave gifts for the Birthday Boy." }
      };
    }
    if (this.gifts.length >= GIFT_MAX_PER_ROOM) {
      return {
        ok: false,
        error: { code: "INVALID_STATE", message: "The gift table is already overflowing!" }
      };
    }
    const gift = {
      id: crypto4.randomUUID(),
      senderId: sender.id,
      senderName: sender.name,
      message: plainTextMessage,
      createdAt: now,
      opened: false,
      openedAt: null
    };
    this.gifts.push(gift);
    return { ok: true, data: this.toSummary(gift) };
  }
  openGift(roomCode, actor, giftId, now) {
    if (actor.role !== "birthday_boy") {
      return {
        ok: false,
        error: { code: "UNAUTHORIZED_ROLE", message: "Only the Birthday Boy can open gifts." }
      };
    }
    const gift = this.gifts.find((item) => item.id === giftId);
    if (!gift) {
      return {
        ok: false,
        error: { code: "NOT_FOUND", message: "That gift could not be found." }
      };
    }
    if (!gift.opened) {
      gift.opened = true;
      gift.openedAt = now;
    }
    return {
      ok: true,
      data: {
        roomCode,
        gift: {
          id: gift.id,
          senderId: gift.senderId,
          senderName: gift.senderName,
          createdAt: gift.createdAt,
          opened: true,
          openedAt: gift.openedAt,
          message: gift.message
        },
        openedById: actor.id,
        timestamp: now
      }
    };
  }
};

// server/src/roomManager.ts
function hashToken(token) {
  return crypto5.createHash("sha256").update(token, "utf8").digest();
}
function generateSessionToken() {
  return crypto5.randomBytes(24).toString("base64url");
}
function toPlayerSnapshot(player) {
  return {
    id: player.id,
    name: player.name,
    role: player.role,
    position: { x: Math.round(player.position.x * 100) / 100, y: Math.round(player.position.y * 100) / 100 },
    velocity: { x: Math.round(player.velocity.x * 100) / 100, y: Math.round(player.velocity.y * 100) / 100 },
    facing: player.facing,
    animationState: player.animationState,
    color: player.color,
    inventory: {
      maxSlots: player.inventory.maxSlots,
      items: player.inventory.items.map((item) => ({
        ...item,
        metadata: item.metadata ? { ...item.metadata } : void 0
      }))
    },
    statusEffects: player.statusEffects.map((effect) => ({
      ...effect,
      metadata: effect.metadata ? { ...effect.metadata } : void 0
    })),
    connectionStatus: player.connectionStatus,
    lastProcessedInputSeq: player.lastProcessedInputSeq
  };
}
function toRoomSnapshot(room, serverTime) {
  return {
    code: room.code,
    phase: room.phase,
    pausedReason: room.pausedReason,
    maxPlayers: room.maxPlayers,
    tick: room.tick,
    serverTime,
    players: Array.from(room.players.values()).map(toPlayerSnapshot),
    dj: room.dj.getState(),
    balloons: room.balloons.getSnapshot(),
    cake: room.cake.getSnapshot(),
    gifts: room.gifts.getPublicSummaries(),
    projectiles: room.projectiles.getSnapshots(),
    finaleTriggeredAt: room.finaleTriggeredAt
  };
}
var RoomManager = class {
  rooms = /* @__PURE__ */ new Map();
  socketToPlayer = /* @__PURE__ */ new Map();
  playerToSocket = /* @__PURE__ */ new Map();
  sessionsByTokenHash = /* @__PURE__ */ new Map();
  playerTokenHashKey = /* @__PURE__ */ new Map();
  reconnectGraceMs;
  options;
  now;
  constructor(options = {}) {
    this.options = options;
    this.reconnectGraceMs = options.reconnectGraceMs ?? RECONNECT_GRACE_MS;
    this.now = options.now ?? (() => Date.now());
  }
  emitLobbyIfMain(roomCode) {
    if (roomCode === MAIN_ROOM_CODE) {
      this.options.onLobbyChange?.(this.getLobbyStatus(MAIN_ROOM_CODE));
    }
  }
  generateUniqueRoomCode() {
    const alphabetLen = ROOM_CODE_ALPHABET.length;
    for (let attempt = 0; attempt < 256; attempt++) {
      let code = "";
      const bytes = crypto5.randomBytes(ROOM_CODE_LENGTH);
      for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
        code += ROOM_CODE_ALPHABET[bytes[i] % alphabetLen];
      }
      if (!this.rooms.has(code)) {
        return code;
      }
    }
    throw new Error("Failed to generate unique room code.");
  }
  pickSpawnPosition(room, role) {
    const spawns = PARTY_ROOM_WORLD.spawnPoints;
    const occupied = Array.from(room.players.values()).map((p) => p.position);
    if (role === "birthday_boy" && occupied.length === 0) {
      return { ...spawns[0] };
    }
    let bestSpawn = spawns[0];
    let bestMinDist = -1;
    for (let i = 0; i < spawns.length; i++) {
      const candidate = spawns[i];
      if (occupied.length === 0) {
        return { ...candidate };
      }
      let minDist = Infinity;
      for (let j = 0; j < occupied.length; j++) {
        const d = Math.hypot(candidate.x - occupied[j].x, candidate.y - occupied[j].y);
        if (d < minDist) {
          minDist = d;
        }
      }
      if (minDist > bestMinDist) {
        bestMinDist = minDist;
        bestSpawn = candidate;
      }
    }
    return { ...bestSpawn };
  }
  pickPlayerColor(room, role) {
    if (role === "birthday_boy") {
      return BIRTHDAY_BOY_COLOR;
    }
    const used = new Set(Array.from(room.players.values()).map((p) => p.color));
    for (const color of FRIEND_COLORS) {
      if (!used.has(color)) {
        return color;
      }
    }
    return FRIEND_COLORS[room.players.size % FRIEND_COLORS.length];
  }
  countRole(room, role) {
    let count = 0;
    for (const player of room.players.values()) {
      if (player.role === role) {
        count++;
      }
    }
    return count;
  }
  findBirthdayBoy(room) {
    for (const player of room.players.values()) {
      if (player.role === "birthday_boy") {
        return player;
      }
    }
    return void 0;
  }
  registerSession(roomCode, playerId) {
    const token = generateSessionToken();
    const tokenHash = hashToken(token);
    const key = tokenHash.toString("hex");
    this.sessionsByTokenHash.set(key, { roomCode, playerId, tokenHash });
    this.playerTokenHashKey.set(playerId, key);
    return token;
  }
  revokePlayerSession(playerId) {
    const key = this.playerTokenHashKey.get(playerId);
    if (key) {
      this.sessionsByTokenHash.delete(key);
      this.playerTokenHashKey.delete(playerId);
    }
  }
  createPlayerEntity(room, name, role) {
    const now = this.now();
    return {
      id: crypto5.randomUUID(),
      name,
      role,
      position: this.pickSpawnPosition(room, role),
      velocity: { x: 0, y: 0 },
      facing: "up",
      animationState: "idle",
      color: this.pickPlayerColor(room, role),
      inventory: {
        maxSlots: PLAYER_INVENTORY_MAX_SLOTS,
        items: []
      },
      statusEffects: [],
      connectionStatus: "connected",
      lastProcessedInputSeq: 0,
      joinedAt: now,
      disconnectedAt: null
    };
  }
  resolveActiveActor(socketId, options) {
    const binding = this.socketToPlayer.get(socketId);
    if (!binding) {
      return { ok: false, error: { code: "ROOM_NOT_FOUND", message: "You are not in a room." } };
    }
    const room = this.rooms.get(binding.roomCode);
    if (!room) {
      return { ok: false, error: { code: "ROOM_NOT_FOUND", message: "Room no longer exists." } };
    }
    const player = room.players.get(binding.playerId);
    if (!player || player.connectionStatus !== "connected") {
      return { ok: false, error: { code: "SESSION_EXPIRED", message: "Reconnect to perform actions." } };
    }
    if (!options?.allowWhenPaused && room.phase !== "active") {
      return {
        ok: false,
        error: { code: "ROOM_PAUSED", message: "Room is paused while Birthday Boy reconnects." }
      };
    }
    return { ok: true, room, player };
  }
  maybeTriggerFinale(room, now, reason) {
    if (room.finaleTriggeredAt !== null) {
      return;
    }
    const cakeSnap = room.cake.getSnapshot();
    const shouldFire = cakeSnap.isCut && (room.gifts.hasOpenedGift() || room.cake.allSlicesClaimedOrConsumed());
    if (!shouldFire) {
      return;
    }
    room.finaleTriggeredAt = now;
    const finale = {
      roomCode: room.code,
      triggeredAt: now,
      reason
    };
    this.options.onFinale?.(room.code, finale);
    this.options.onEvent?.(room.code, {
      type: "party:finale",
      roomCode: room.code,
      reason,
      timestamp: now
    });
  }
  pushImmediateSnapshot(room, now) {
    room.dirty = false;
    this.options.onSnapshotImmediate?.(room.code, toRoomSnapshot(room, now));
  }
  createRoomWithCode(socketId, code, playerName, role) {
    if (this.socketToPlayer.has(socketId)) {
      return {
        ok: false,
        error: { code: "ALREADY_IN_ROOM", message: "You are already in the room." }
      };
    }
    const room = {
      code,
      phase: "active",
      createdAt: this.now(),
      pausedReason: null,
      maxPlayers: MAX_PLAYERS_PER_ROOM,
      players: /* @__PURE__ */ new Map(),
      tick: 0,
      dirty: true,
      inputQueues: /* @__PURE__ */ new Map(),
      disconnectTimers: /* @__PURE__ */ new Map(),
      interaction: new InteractionSystem(),
      dj: new DjSystem(),
      balloons: new BalloonSystem({ forcedKeyIndex: this.options.forcedKeyBalloonIndex }),
      cake: new CakeSystem(),
      projectiles: new ProjectileSystem(),
      gifts: new GiftSystem(),
      finaleTriggeredAt: null
    };
    const player = this.createPlayerEntity(room, playerName, role);
    room.players.set(player.id, player);
    room.inputQueues.set(player.id, { queue: [], lastAcceptedSeq: 0, lastTimestamp: 0 });
    this.rooms.set(code, room);
    this.socketToPlayer.set(socketId, { roomCode: code, playerId: player.id });
    this.playerToSocket.set(player.id, socketId);
    const sessionToken = this.registerSession(code, player.id);
    const snapshot = toRoomSnapshot(room, this.now());
    this.emitLobbyIfMain(code);
    return {
      ok: true,
      data: {
        roomCode: code,
        playerId: player.id,
        sessionToken,
        role: player.role,
        snapshot
      }
    };
  }
  createRoom(socketId, playerName, role) {
    if (this.socketToPlayer.has(socketId)) {
      return {
        ok: false,
        error: { code: "ALREADY_IN_ROOM", message: "You are already in a room." }
      };
    }
    const code = this.generateUniqueRoomCode();
    return this.createRoomWithCode(socketId, code, playerName, role);
  }
  enterMainRoom(socketId, playerName, role) {
    if (!this.rooms.has(MAIN_ROOM_CODE)) {
      return this.createRoomWithCode(socketId, MAIN_ROOM_CODE, playerName, role);
    }
    const res = this.joinRoom(socketId, MAIN_ROOM_CODE, playerName, role);
    if (res.ok) {
      this.emitLobbyIfMain(MAIN_ROOM_CODE);
    }
    return res;
  }
  getLobbyStatus(roomCode = MAIN_ROOM_CODE) {
    const room = this.rooms.get(roomCode.trim().toUpperCase());
    if (!room) {
      return {
        roomCode: MAIN_ROOM_CODE,
        playerCount: 0,
        maxPlayers: MAX_PLAYERS_PER_ROOM,
        hasBirthdayBoy: false,
        friendCount: 0,
        maxFriends: MAX_FRIENDS_PER_ROOM,
        phase: "active"
      };
    }
    return {
      roomCode: room.code,
      playerCount: room.players.size,
      maxPlayers: room.maxPlayers,
      hasBirthdayBoy: this.countRole(room, "birthday_boy") > 0,
      friendCount: this.countRole(room, "friend"),
      maxFriends: MAX_FRIENDS_PER_ROOM,
      phase: room.phase
    };
  }
  joinRoom(socketId, roomCode, playerName, requestedRole) {
    if (this.socketToPlayer.has(socketId)) {
      return {
        ok: false,
        error: { code: "ALREADY_IN_ROOM", message: "You are already in a room." }
      };
    }
    const normalizedCode = roomCode.trim().toUpperCase();
    const room = this.rooms.get(normalizedCode);
    if (!room) {
      return {
        ok: false,
        error: { code: "ROOM_NOT_FOUND", message: "No room found with that code." }
      };
    }
    if (room.players.size >= room.maxPlayers) {
      return {
        ok: false,
        error: { code: "ROOM_FULL", message: "This room is full (4/4 players)." }
      };
    }
    const hasBirthdayBoy = this.countRole(room, "birthday_boy") > 0;
    const friendCount = this.countRole(room, "friend");
    let assignedRole;
    if (requestedRole === "birthday_boy") {
      if (hasBirthdayBoy) {
        return {
          ok: false,
          error: {
            code: "ROLE_TAKEN",
            message: "The Birthday Boy role is already taken in this room."
          }
        };
      }
      assignedRole = "birthday_boy";
    } else if (requestedRole === "friend") {
      if (friendCount >= MAX_FRIENDS_PER_ROOM) {
        return {
          ok: false,
          error: {
            code: "ROLE_TAKEN",
            message: "All Friend slots are filled. Select Birthday Boy to join."
          }
        };
      }
      assignedRole = "friend";
    } else {
      if (friendCount < MAX_FRIENDS_PER_ROOM) {
        assignedRole = "friend";
      } else if (!hasBirthdayBoy) {
        assignedRole = "birthday_boy";
      } else {
        return {
          ok: false,
          error: { code: "ROOM_FULL", message: "This room is full (4/4 players)." }
        };
      }
    }
    const player = this.createPlayerEntity(room, playerName, assignedRole);
    room.players.set(player.id, player);
    room.inputQueues.set(player.id, { queue: [], lastAcceptedSeq: 0, lastTimestamp: 0 });
    room.balloons.deliverPendingKeyIfEligible(player);
    room.dirty = true;
    this.socketToPlayer.set(socketId, { roomCode: room.code, playerId: player.id });
    this.playerToSocket.set(player.id, socketId);
    const sessionToken = this.registerSession(room.code, player.id);
    const now = this.now();
    const playerSnap = toPlayerSnapshot(player);
    this.options.onEvent?.(room.code, {
      type: "player:joined",
      roomCode: room.code,
      player: playerSnap,
      timestamp: now
    });
    const snapshot = toRoomSnapshot(room, now);
    this.pushImmediateSnapshot(room, now);
    return {
      ok: true,
      data: {
        roomCode: room.code,
        playerId: player.id,
        sessionToken,
        role: player.role,
        snapshot
      }
    };
  }
  reconnectPlayer(socketId, roomCode, sessionToken) {
    const normalizedCode = roomCode.trim().toUpperCase();
    const providedHash = hashToken(sessionToken);
    const key = providedHash.toString("hex");
    const record = this.sessionsByTokenHash.get(key);
    if (!record || !crypto5.timingSafeEqual(record.tokenHash, providedHash)) {
      return {
        ok: false,
        error: { code: "SESSION_EXPIRED", message: "Your session expired. Please rejoin the room." }
      };
    }
    if (record.roomCode !== normalizedCode) {
      return {
        ok: false,
        error: { code: "INVALID_ROOM_CODE", message: "Session does not match that room code." }
      };
    }
    const room = this.rooms.get(record.roomCode);
    const player = room?.players.get(record.playerId);
    if (!room || !player) {
      this.revokePlayerSession(record.playerId);
      return {
        ok: false,
        error: { code: "SESSION_EXPIRED", message: "That room slot is no longer reserved." }
      };
    }
    const previousSocketId = this.playerToSocket.get(player.id);
    if (previousSocketId && previousSocketId !== socketId) {
      this.socketToPlayer.delete(previousSocketId);
    }
    const existingBinding = this.socketToPlayer.get(socketId);
    if (existingBinding && existingBinding.playerId !== player.id) {
      this.leaveRoom(socketId);
    }
    const timer = room.disconnectTimers.get(player.id);
    if (timer) {
      clearTimeout(timer);
      room.disconnectTimers.delete(player.id);
    }
    player.connectionStatus = "connected";
    player.disconnectedAt = null;
    player.velocity = { x: 0, y: 0 };
    player.animationState = "idle";
    room.balloons.deliverPendingKeyIfEligible(player);
    this.socketToPlayer.set(socketId, { roomCode: room.code, playerId: player.id });
    this.playerToSocket.set(player.id, socketId);
    room.dirty = true;
    const now = this.now();
    this.options.onEvent?.(room.code, {
      type: "player:reconnected",
      roomCode: room.code,
      player: toPlayerSnapshot(player),
      timestamp: now
    });
    if (player.role === "birthday_boy" && room.phase === "paused_birthday_boy_away") {
      room.phase = "active";
      room.pausedReason = null;
      this.options.onEvent?.(room.code, {
        type: "room:resumed",
        roomCode: room.code,
        timestamp: now
      });
    }
    const snapshot = toRoomSnapshot(room, now);
    this.pushImmediateSnapshot(room, now);
    return {
      ok: true,
      data: {
        roomCode: room.code,
        playerId: player.id,
        sessionToken,
        role: player.role,
        snapshot
      }
    };
  }
  handleDisconnect(socketId) {
    const binding = this.socketToPlayer.get(socketId);
    if (!binding) {
      return null;
    }
    this.socketToPlayer.delete(socketId);
    if (this.playerToSocket.get(binding.playerId) === socketId) {
      this.playerToSocket.delete(binding.playerId);
    }
    const room = this.rooms.get(binding.roomCode);
    if (!room) {
      return null;
    }
    const player = room.players.get(binding.playerId);
    if (!player) {
      this.cleanupRoomIfEmpty(room.code);
      return null;
    }
    const now = this.now();
    player.connectionStatus = "disconnected";
    player.disconnectedAt = now;
    player.velocity = { x: 0, y: 0 };
    player.animationState = "idle";
    const inputState = room.inputQueues.get(player.id);
    if (inputState) {
      inputState.queue.length = 0;
    }
    room.dirty = true;
    this.options.onEvent?.(room.code, {
      type: "player:disconnected",
      roomCode: room.code,
      playerId: player.id,
      playerName: player.name,
      role: player.role,
      gracePeriodMs: this.reconnectGraceMs,
      timestamp: now
    });
    if (player.role === "birthday_boy" && room.phase !== "paused_birthday_boy_away") {
      room.phase = "paused_birthday_boy_away";
      room.pausedReason = `Paused while ${player.name} (Birthday Boy) reconnects.`;
      for (const state of room.inputQueues.values()) {
        state.queue.length = 0;
      }
      this.options.onEvent?.(room.code, {
        type: "room:paused",
        roomCode: room.code,
        reason: room.pausedReason,
        timestamp: now
      });
    }
    const existingTimer = room.disconnectTimers.get(player.id);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }
    const timer = setTimeout(() => {
      this.expireDisconnectedPlayer(room.code, player.id);
    }, this.reconnectGraceMs);
    timer.unref?.();
    room.disconnectTimers.set(player.id, timer);
    this.pushImmediateSnapshot(room, now);
    return binding;
  }
  expireDisconnectedPlayer(roomCode, playerId) {
    const room = this.rooms.get(roomCode);
    if (!room) {
      return;
    }
    const timer = room.disconnectTimers.get(playerId);
    if (timer) {
      clearTimeout(timer);
      room.disconnectTimers.delete(playerId);
    }
    const player = room.players.get(playerId);
    if (!player || player.connectionStatus === "connected") {
      return;
    }
    room.cake.releaseSliceHeldBy(playerId);
    room.interaction.clearPlayer(playerId);
    room.players.delete(playerId);
    room.inputQueues.delete(playerId);
    this.playerToSocket.delete(playerId);
    this.revokePlayerSession(playerId);
    const now = this.now();
    room.dirty = true;
    this.options.onEvent?.(room.code, {
      type: "player:left",
      roomCode: room.code,
      playerId: player.id,
      playerName: player.name,
      timestamp: now
    });
    if (player.role === "birthday_boy" && room.phase === "paused_birthday_boy_away") {
      room.phase = "active";
      room.pausedReason = null;
      this.options.onEvent?.(room.code, {
        type: "room:resumed",
        roomCode: room.code,
        timestamp: now
      });
    }
    if (!this.cleanupRoomIfEmpty(room.code)) {
      this.pushImmediateSnapshot(room, now);
    }
  }
  leaveRoom(socketId) {
    const binding = this.socketToPlayer.get(socketId);
    if (!binding) {
      return null;
    }
    this.socketToPlayer.delete(socketId);
    if (this.playerToSocket.get(binding.playerId) === socketId) {
      this.playerToSocket.delete(binding.playerId);
    }
    const room = this.rooms.get(binding.roomCode);
    if (!room) {
      this.revokePlayerSession(binding.playerId);
      return binding;
    }
    const timer = room.disconnectTimers.get(binding.playerId);
    if (timer) {
      clearTimeout(timer);
      room.disconnectTimers.delete(binding.playerId);
    }
    const player = room.players.get(binding.playerId);
    room.cake.releaseSliceHeldBy(binding.playerId);
    room.interaction.clearPlayer(binding.playerId);
    room.players.delete(binding.playerId);
    room.inputQueues.delete(binding.playerId);
    this.revokePlayerSession(binding.playerId);
    const now = this.now();
    if (player) {
      this.options.onEvent?.(room.code, {
        type: "player:left",
        roomCode: room.code,
        playerId: player.id,
        playerName: player.name,
        timestamp: now
      });
      if (player.role === "birthday_boy" && room.phase === "paused_birthday_boy_away") {
        room.phase = "active";
        room.pausedReason = null;
        this.options.onEvent?.(room.code, {
          type: "room:resumed",
          roomCode: room.code,
          timestamp: now
        });
      }
    }
    room.dirty = true;
    if (!this.cleanupRoomIfEmpty(room.code)) {
      this.pushImmediateSnapshot(room, now);
    }
    return binding;
  }
  cleanupRoomIfEmpty(roomCode) {
    const room = this.rooms.get(roomCode);
    if (!room) {
      return true;
    }
    if (room.players.size === 0) {
      for (const timer of room.disconnectTimers.values()) {
        clearTimeout(timer);
      }
      room.disconnectTimers.clear();
      room.interaction.clear();
      room.projectiles.clear();
      this.rooms.delete(roomCode);
      return true;
    }
    return false;
  }
  // === v0.2 / v0.3 / v1.0 GAMEPLAY ACTIONS ===
  controlDj(socketId, action, eventId) {
    const ctx = this.resolveActiveActor(socketId, { allowWhenPaused: true });
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();
    if (room.interaction.isDuplicateEvent(eventId)) {
      return { ok: true, data: room.dj.getState() };
    }
    const rangeErr = room.interaction.validateZoneProximity(player, "dj_corner");
    if (rangeErr) return { ok: false, error: rangeErr };
    const cdErr = room.interaction.checkCooldown(player.id, "dj", COOLDOWN_DJ_MS, now);
    if (cdErr) return { ok: false, error: cdErr };
    room.interaction.markCooldown(player.id, "dj", now);
    room.interaction.recordEventId(eventId);
    const nextState = room.dj.applyAction(action, player.name, now);
    room.dirty = true;
    this.options.onDjState?.(room.code, nextState);
    this.options.onEvent?.(room.code, {
      type: "dj:updated",
      roomCode: room.code,
      trackIndex: nextState.trackIndex,
      isPlaying: nextState.isPlaying,
      timestamp: now
    });
    this.pushImmediateSnapshot(room, now);
    return { ok: true, data: nextState };
  }
  popBalloon(socketId, balloonId, eventId) {
    const ctx = this.resolveActiveActor(socketId);
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();
    if (room.interaction.isDuplicateEvent(eventId)) {
      return {
        ok: false,
        error: { code: "ALREADY_DONE", message: "Duplicate balloon request ignored." }
      };
    }
    const balloon = room.balloons.findBalloon(balloonId);
    if (!balloon) {
      return {
        ok: false,
        error: { code: "NOT_FOUND", message: "That balloon could not be found." }
      };
    }
    if (!isWithinRange(player.position, balloon.position, INTERACTION_RANGE_BALLOON)) {
      return {
        ok: false,
        error: { code: "OUT_OF_RANGE", message: "Walk closer to pop that balloon." }
      };
    }
    const cdErr = room.interaction.checkCooldown(player.id, "balloon", COOLDOWN_BALLOON_POP_MS, now);
    if (cdErr) return { ok: false, error: cdErr };
    const birthdayBoy = this.findBirthdayBoy(room);
    const popResult = room.balloons.pop(balloonId, player, birthdayBoy, now);
    if (!popResult.ok) {
      return popResult;
    }
    room.interaction.markCooldown(player.id, "balloon", now);
    room.interaction.recordEventId(eventId);
    room.dirty = true;
    const event = {
      roomCode: room.code,
      balloonId: popResult.data.balloon.id,
      index: popResult.data.balloon.index,
      position: popResult.data.balloon.position,
      color: popResult.data.balloon.color,
      poppedByPlayerId: player.id,
      poppedByName: player.name,
      containedKey: popResult.data.containedKey,
      keyHolderId: popResult.data.keyHolderId,
      keyPendingForBirthdayBoy: popResult.data.keyPendingForBirthdayBoy,
      balloons: popResult.data.snapshot,
      timestamp: now
    };
    this.options.onBalloonPopped?.(room.code, event);
    this.options.onEvent?.(room.code, {
      type: "balloon:popped",
      roomCode: room.code,
      playerName: player.name,
      containedKey: event.containedKey,
      timestamp: now
    });
    this.pushImmediateSnapshot(room, now);
    return { ok: true, data: event };
  }
  unlockCake(socketId, eventId) {
    const ctx = this.resolveActiveActor(socketId);
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();
    if (room.interaction.isDuplicateEvent(eventId)) {
      return {
        ok: false,
        error: { code: "ALREADY_DONE", message: "Duplicate unlock request ignored." }
      };
    }
    const rangeErr = room.interaction.validateZoneProximity(player, "cake_area");
    if (rangeErr) return { ok: false, error: rangeErr };
    const cdErr = room.interaction.checkCooldown(player.id, "cake_unlock", COOLDOWN_CAKE_ACTION_MS, now);
    if (cdErr) return { ok: false, error: cdErr };
    const res = room.cake.unlock(player, now);
    if (!res.ok) return res;
    room.balloons.markKeyConsumed();
    room.interaction.markCooldown(player.id, "cake_unlock", now);
    room.interaction.recordEventId(eventId);
    room.dirty = true;
    const event = {
      roomCode: room.code,
      unlockedById: player.id,
      unlockedByName: player.name,
      cake: res.data,
      timestamp: now
    };
    this.options.onCakeUnlocked?.(room.code, event);
    this.options.onEvent?.(room.code, {
      type: "cake:unlocked",
      roomCode: room.code,
      playerName: player.name,
      timestamp: now
    });
    this.pushImmediateSnapshot(room, now);
    return { ok: true, data: event };
  }
  cutCake(socketId, eventId) {
    const ctx = this.resolveActiveActor(socketId);
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();
    if (room.interaction.isDuplicateEvent(eventId)) {
      return {
        ok: false,
        error: { code: "ALREADY_DONE", message: "Duplicate cut request ignored." }
      };
    }
    const rangeErr = room.interaction.validateZoneProximity(player, "cake_area");
    if (rangeErr) return { ok: false, error: rangeErr };
    const cdErr = room.interaction.checkCooldown(player.id, "cake_cut", COOLDOWN_CAKE_ACTION_MS, now);
    if (cdErr) return { ok: false, error: cdErr };
    const res = room.cake.cut(player, now);
    if (!res.ok) return res;
    room.interaction.markCooldown(player.id, "cake_cut", now);
    room.interaction.recordEventId(eventId);
    room.dirty = true;
    const event = {
      roomCode: room.code,
      cutById: player.id,
      cutByName: player.name,
      cake: res.data,
      timestamp: now
    };
    this.options.onCakeCut?.(room.code, event);
    this.options.onEvent?.(room.code, {
      type: "cake:cut",
      roomCode: room.code,
      playerName: player.name,
      timestamp: now
    });
    this.maybeTriggerFinale(room, now, "The birthday cake is cut and gifts are open!");
    this.pushImmediateSnapshot(room, now);
    return { ok: true, data: event };
  }
  pickupCakeSlice(socketId, sliceId, eventId) {
    const ctx = this.resolveActiveActor(socketId);
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();
    if (room.interaction.isDuplicateEvent(eventId)) {
      return {
        ok: false,
        error: { code: "ALREADY_DONE", message: "Duplicate slice request ignored." }
      };
    }
    const rangeErr = room.interaction.validateZoneProximity(player, "cake_area");
    if (rangeErr) return { ok: false, error: rangeErr };
    const cdErr = room.interaction.checkCooldown(player.id, "cake_pickup", COOLDOWN_CAKE_ACTION_MS, now);
    if (cdErr) return { ok: false, error: cdErr };
    const res = room.cake.pickupSlice(player, sliceId);
    if (!res.ok) return res;
    room.interaction.markCooldown(player.id, "cake_pickup", now);
    room.interaction.recordEventId(eventId);
    room.dirty = true;
    const event = {
      roomCode: room.code,
      sliceId: res.data.slice.id,
      playerId: player.id,
      playerName: player.name,
      cake: res.data.snapshot,
      timestamp: now
    };
    this.options.onCakeSlicePicked?.(room.code, event);
    this.options.onEvent?.(room.code, {
      type: "cake:slice_picked",
      roomCode: room.code,
      playerName: player.name,
      timestamp: now
    });
    this.maybeTriggerFinale(room, now, "Everyone has a slice of birthday cake!");
    this.pushImmediateSnapshot(room, now);
    return { ok: true, data: event };
  }
  feedCakeSlice(socketId, targetPlayerId, eventId) {
    const ctx = this.resolveActiveActor(socketId);
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();
    if (room.interaction.isDuplicateEvent(eventId)) {
      return { ok: false, error: { code: "ALREADY_DONE", message: "Duplicate feed request ignored." } };
    }
    const cdErr = room.interaction.checkCooldown(player.id, "cake_feed", COOLDOWN_CAKE_ACTION_MS, now);
    if (cdErr) return { ok: false, error: cdErr };
    let target;
    if (targetPlayerId) {
      target = room.players.get(targetPlayerId);
    } else {
      let bestDist = INTERACTION_RANGE_PLAYER;
      for (const candidate of room.players.values()) {
        if (candidate.id === player.id || candidate.connectionStatus !== "connected") continue;
        const d = Math.hypot(candidate.position.x - player.position.x, candidate.position.y - player.position.y);
        if (d <= bestDist) {
          bestDist = d;
          target = candidate;
        }
      }
    }
    if (!target || target.id === player.id || target.connectionStatus !== "connected") {
      return {
        ok: false,
        error: { code: "OUT_OF_RANGE", message: "Move closer to another player to feed them cake!" }
      };
    }
    if (!isWithinRange(player.position, target.position, INTERACTION_RANGE_PLAYER)) {
      return {
        ok: false,
        error: { code: "OUT_OF_RANGE", message: "Move closer to feed them cake!" }
      };
    }
    const res = room.cake.feedSlice(player, target, now);
    if (!res.ok) return res;
    room.interaction.markCooldown(player.id, "cake_feed", now);
    room.interaction.recordEventId(eventId);
    room.dirty = true;
    const event = {
      roomCode: room.code,
      sliceId: res.data.slice.id,
      fromPlayerId: player.id,
      fromPlayerName: player.name,
      toPlayerId: target.id,
      toPlayerName: target.name,
      cake: res.data.snapshot,
      timestamp: now
    };
    this.options.onCakeFed?.(room.code, event);
    this.options.onEvent?.(room.code, {
      type: "cake:fed",
      roomCode: room.code,
      fromName: player.name,
      toName: target.name,
      timestamp: now
    });
    this.pushImmediateSnapshot(room, now);
    return { ok: true, data: event };
  }
  smearCakeSlice(socketId, eventId) {
    const ctx = this.resolveActiveActor(socketId);
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();
    if (room.interaction.isDuplicateEvent(eventId)) {
      return { ok: false, error: { code: "ALREADY_DONE", message: "Duplicate smear request ignored." } };
    }
    if (player.role !== "friend") {
      return {
        ok: false,
        error: { code: "UNAUTHORIZED_ROLE", message: "Only friends can smear frosting on the Birthday Boy!" }
      };
    }
    const birthdayBoy = this.findBirthdayBoy(room);
    if (!birthdayBoy || birthdayBoy.connectionStatus !== "connected") {
      return {
        ok: false,
        error: { code: "NOT_FOUND", message: "The Birthday Boy is not here right now." }
      };
    }
    if (!isWithinRange(player.position, birthdayBoy.position, INTERACTION_RANGE_PLAYER)) {
      return {
        ok: false,
        error: { code: "OUT_OF_RANGE", message: "Sneak closer to the Birthday Boy to smear cake!" }
      };
    }
    const cdErr = room.interaction.checkCooldown(player.id, "cake_smear", COOLDOWN_CAKE_ACTION_MS, now);
    if (cdErr) return { ok: false, error: cdErr };
    const res = room.cake.smearSlice(player, birthdayBoy, now);
    if (!res.ok) return res;
    room.interaction.markCooldown(player.id, "cake_smear", now);
    room.interaction.recordEventId(eventId);
    room.dirty = true;
    const event = {
      roomCode: room.code,
      sliceId: res.data.slice.id,
      fromPlayerId: player.id,
      fromPlayerName: player.name,
      targetPlayerId: birthdayBoy.id,
      targetPlayerName: birthdayBoy.name,
      durationMs: res.data.durationMs,
      cake: res.data.snapshot,
      timestamp: now
    };
    this.options.onCakeSmeared?.(room.code, event);
    this.options.onEvent?.(room.code, {
      type: "cake:smeared",
      roomCode: room.code,
      fromName: player.name,
      toName: birthdayBoy.name,
      timestamp: now
    });
    this.pushImmediateSnapshot(room, now);
    return { ok: true, data: event };
  }
  throwCakeBall(socketId, aimX, aimY, eventId) {
    const ctx = this.resolveActiveActor(socketId);
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();
    if (room.interaction.isDuplicateEvent(eventId)) {
      return { ok: false, error: { code: "ALREADY_DONE", message: "Duplicate throw ignored." } };
    }
    const cdErr = room.interaction.checkCooldown(player.id, "cake_throw", COOLDOWN_THROW_MS, now);
    if (cdErr) return { ok: false, error: cdErr };
    room.interaction.markCooldown(player.id, "cake_throw", now);
    room.interaction.recordEventId(eventId);
    const spawned = room.projectiles.spawn(player, now, aimX, aimY);
    room.dirty = true;
    return { ok: true, data: spawned };
  }
  sendGift(socketId, plainTextMessage, eventId) {
    const ctx = this.resolveActiveActor(socketId);
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();
    if (room.interaction.isDuplicateEvent(eventId)) {
      return { ok: false, error: { code: "ALREADY_DONE", message: "Duplicate gift ignored." } };
    }
    const rangeErr = room.interaction.validateZoneProximity(player, "gift_corner");
    if (rangeErr) return { ok: false, error: rangeErr };
    const cdErr = room.interaction.checkCooldown(player.id, "gift_send", COOLDOWN_GIFT_MS, now);
    if (cdErr) return { ok: false, error: cdErr };
    const res = room.gifts.sendGift(player, plainTextMessage, now);
    if (!res.ok) return res;
    room.interaction.markCooldown(player.id, "gift_send", now);
    room.interaction.recordEventId(eventId);
    room.dirty = true;
    this.options.onGiftReceived?.(room.code, res.data);
    this.options.onEvent?.(room.code, {
      type: "gift:received",
      roomCode: room.code,
      senderName: player.name,
      timestamp: now
    });
    this.pushImmediateSnapshot(room, now);
    return { ok: true, data: res.data };
  }
  openGift(socketId, giftId, eventId) {
    const ctx = this.resolveActiveActor(socketId);
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();
    if (room.interaction.isDuplicateEvent(eventId)) {
      return { ok: false, error: { code: "ALREADY_DONE", message: "Duplicate open request ignored." } };
    }
    const cdErr = room.interaction.checkCooldown(player.id, "gift_open", COOLDOWN_GIFT_MS, now);
    if (cdErr) return { ok: false, error: cdErr };
    const res = room.gifts.openGift(room.code, player, giftId, now);
    if (!res.ok) return res;
    room.interaction.markCooldown(player.id, "gift_open", now);
    room.interaction.recordEventId(eventId);
    room.dirty = true;
    this.options.onGiftOpened?.(room.code, res.data);
    this.options.onEvent?.(room.code, {
      type: "gift:opened",
      roomCode: room.code,
      senderName: res.data.gift.senderName,
      timestamp: now
    });
    this.maybeTriggerFinale(room, now, "Birthday wishes opened \u2014 let\u2019s celebrate!");
    this.pushImmediateSnapshot(room, now);
    return { ok: true, data: res.data };
  }
  sendEmote(socketId, emote, eventId) {
    const ctx = this.resolveActiveActor(socketId, { allowWhenPaused: true });
    if (!ctx.ok) return ctx;
    const { room, player } = ctx;
    const now = this.now();
    if (room.interaction.isDuplicateEvent(eventId)) {
      return { ok: false, error: { code: "ALREADY_DONE", message: "Duplicate emote ignored." } };
    }
    const cdErr = room.interaction.checkCooldown(player.id, "emote", COOLDOWN_EMOTE_MS, now);
    if (cdErr) return { ok: false, error: cdErr };
    room.interaction.markCooldown(player.id, "emote", now);
    room.interaction.recordEventId(eventId);
    const event = {
      roomCode: room.code,
      playerId: player.id,
      playerName: player.name,
      emote,
      timestamp: now
    };
    this.options.onEmote?.(room.code, event);
    return { ok: true, data: event };
  }
  enqueueInput(socketId, input) {
    const binding = this.socketToPlayer.get(socketId);
    if (!binding) {
      return false;
    }
    const room = this.rooms.get(binding.roomCode);
    if (!room || room.phase !== "active") {
      return false;
    }
    const player = room.players.get(binding.playerId);
    const inputState = room.inputQueues.get(binding.playerId);
    if (!player || !inputState || player.connectionStatus !== "connected") {
      return false;
    }
    if (input.seq <= inputState.lastAcceptedSeq) {
      return false;
    }
    inputState.lastAcceptedSeq = input.seq;
    inputState.lastTimestamp = this.now();
    if (inputState.queue.length >= INPUT_BUFFER_MAX_PER_TICK * 2) {
      inputState.queue.shift();
    }
    inputState.queue.push(input);
    return true;
  }
  tick(dtSeconds = 1 / SIMULATION_TICK_RATE) {
    const clampedDt = Math.min(Math.max(dtSeconds, 0), 0.1);
    const now = this.now();
    for (const room of this.rooms.values()) {
      if (room.phase !== "active") {
        continue;
      }
      room.tick += 1;
      const bodies = [];
      let anyChanged = false;
      for (const player of room.players.values()) {
        if (player.statusEffects.length > 0) {
          const beforeLen = player.statusEffects.length;
          player.statusEffects = player.statusEffects.filter(
            (effect) => effect.durationMs === null || now - effect.startedAt < effect.durationMs
          );
          if (player.statusEffects.length !== beforeLen) {
            anyChanged = true;
          }
        }
        if (player.connectionStatus !== "connected") {
          player.velocity = { x: 0, y: 0 };
          player.animationState = "idle";
          continue;
        }
        const inputState = room.inputQueues.get(player.id);
        if (!inputState) {
          continue;
        }
        let processedCount = 0;
        let movedThisTick = false;
        while (inputState.queue.length > 0 && processedCount < INPUT_BUFFER_MAX_PER_TICK) {
          const input = inputState.queue.shift();
          const stepDt = Math.min(input.dt, 1 / SIMULATION_TICK_RATE + 0.02);
          const result = stepPlayerMovement(
            player.position,
            player.facing,
            input.moveX,
            input.moveY,
            stepDt > 0 ? stepDt : clampedDt,
            {
              speed: PLAYER_MOVE_SPEED,
              radius: PLAYER_COLLIDER_RADIUS
            }
          );
          if (Math.abs(result.position.x - player.position.x) > 0.01 || Math.abs(result.position.y - player.position.y) > 0.01 || result.facing !== player.facing) {
            movedThisTick = true;
          }
          player.position = result.position;
          player.velocity = result.velocity;
          player.facing = result.facing;
          player.animationState = result.isMoving ? "walk" : "idle";
          player.lastProcessedInputSeq = input.seq;
          processedCount++;
        }
        if (processedCount === 0) {
          if (player.velocity.x !== 0 || player.velocity.y !== 0 || player.animationState !== "idle") {
            player.velocity = { x: 0, y: 0 };
            player.animationState = "idle";
            anyChanged = true;
          }
        } else if (movedThisTick) {
          anyChanged = true;
        }
        bodies.push(player);
      }
      if (bodies.length > 1) {
        const before = bodies.map((p) => ({ x: p.position.x, y: p.position.y }));
        resolvePlayerCollisions(bodies, PLAYER_COLLIDER_RADIUS);
        for (let i = 0; i < bodies.length; i++) {
          if (Math.abs(bodies[i].position.x - before[i].x) > 0.01 || Math.abs(bodies[i].position.y - before[i].y) > 0.01) {
            anyChanged = true;
          }
        }
      }
      if (room.projectiles.hasActive()) {
        const projStep = room.projectiles.step(room.code, bodies, clampedDt, now);
        if (projStep.changed) {
          anyChanged = true;
        }
        for (let i = 0; i < projStep.hits.length; i++) {
          const hit = projStep.hits[i];
          this.options.onCakeBallHit?.(room.code, hit);
          this.options.onEvent?.(room.code, {
            type: "cake:hit",
            roomCode: room.code,
            fromName: hit.attackerName,
            toName: hit.targetName,
            timestamp: now
          });
        }
      }
      if (anyChanged) {
        room.dirty = true;
      }
    }
  }
  collectDirtySnapshots() {
    const snapshots = [];
    const now = this.now();
    for (const room of this.rooms.values()) {
      if (!room.dirty) {
        continue;
      }
      room.dirty = false;
      snapshots.push(toRoomSnapshot(room, now));
    }
    return snapshots;
  }
  getRoom(roomCode) {
    return this.rooms.get(roomCode.trim().toUpperCase());
  }
  getRoomSnapshot(roomCode) {
    const room = this.rooms.get(roomCode.trim().toUpperCase());
    return room ? toRoomSnapshot(room, this.now()) : null;
  }
  /** Test helper exposing secret key balloon ID solely to verify privacy protections. */
  getSecretKeyBalloonIdForTest(roomCode) {
    const room = this.rooms.get(roomCode.trim().toUpperCase());
    return room ? room.balloons.getSecretKeyBalloonIdForTest() : null;
  }
  getSocketBinding(socketId) {
    return this.socketToPlayer.get(socketId);
  }
  getRoomCount() {
    return this.rooms.size;
  }
  destroy() {
    for (const room of this.rooms.values()) {
      for (const timer of room.disconnectTimers.values()) {
        clearTimeout(timer);
      }
      room.disconnectTimers.clear();
      room.interaction.clear();
      room.projectiles.clear();
    }
    this.rooms.clear();
    this.socketToPlayer.clear();
    this.playerToSocket.clear();
    this.sessionsByTokenHash.clear();
    this.playerTokenHashKey.clear();
  }
};

// server/src/socketServer.ts
function resolveAllowedOrigins(configuredOrigin) {
  const raw = configuredOrigin ?? "";
  const trimmed = raw.trim();
  if (!trimmed) {
    return APP_CONFIG.corsOrigin;
  }
  return trimmed.split(",").map((origin) => origin.trim()).filter((origin) => origin.length > 0);
}
function safeAck(callback, result) {
  if (typeof callback === "function") {
    callback(result);
  }
}
function attachGameSocketServer(httpServer, options) {
  const io = new Server(httpServer, {
    cors: {
      origin: resolveAllowedOrigins(options?.corsOrigin),
      methods: ["GET", "POST"],
      credentials: false
    },
    maxHttpBufferSize: 16 * 1024,
    pingTimeout: 1e4,
    pingInterval: 5e3
  });
  const inputLimiter = new SlidingWindowRateLimiter(
    INPUT_RATE_LIMIT_PER_SECOND,
    INPUT_RATE_WINDOW_MS
  );
  const actionLimiter = new SlidingWindowRateLimiter(
    ACTION_RATE_LIMIT_PER_WINDOW,
    ACTION_RATE_WINDOW_MS
  );
  const roomManager = new RoomManager({
    reconnectGraceMs: options?.reconnectGraceMs,
    forcedKeyBalloonIndex: options?.forcedKeyBalloonIndex,
    onEvent: (roomCode, event) => {
      io.to(roomCode).emit("game:event", event);
      io.emit("lobby:status", roomManager.getLobbyStatus());
    },
    onSnapshotImmediate: (roomCode, snapshot) => {
      io.to(roomCode).emit("room:snapshot", snapshot);
      io.emit("lobby:status", roomManager.getLobbyStatus());
    },
    onLobbyChange: (status) => {
      io.emit("lobby:status", status);
    },
    onDjState: (roomCode, state) => {
      io.to(roomCode).emit("dj:state", state);
    },
    onBalloonPopped: (roomCode, event) => {
      io.to(roomCode).emit("balloon:popped", event);
    },
    onCakeUnlocked: (roomCode, event) => {
      io.to(roomCode).emit("cake:unlocked", event);
      io.to(roomCode).emit("cake:state", event.cake);
    },
    onCakeCut: (roomCode, event) => {
      io.to(roomCode).emit("cake:cut_result", event);
      io.to(roomCode).emit("cake:state", event.cake);
    },
    onCakeSlicePicked: (roomCode, event) => {
      io.to(roomCode).emit("cake:slice_picked", event);
      io.to(roomCode).emit("cake:state", event.cake);
    },
    onCakeFed: (roomCode, event) => {
      io.to(roomCode).emit("cake:fed", event);
      io.to(roomCode).emit("cake:state", event.cake);
    },
    onCakeSmeared: (roomCode, event) => {
      io.to(roomCode).emit("cake:smeared", event);
      io.to(roomCode).emit("cake:state", event.cake);
    },
    onCakeBallHit: (roomCode, event) => {
      io.to(roomCode).emit("cake:ball_hit", event);
    },
    onGiftReceived: (roomCode, gift) => {
      io.to(roomCode).emit("gift:received", gift);
    },
    onGiftOpened: (roomCode, event) => {
      io.to(roomCode).emit("gift:opened", event);
    },
    onEmote: (roomCode, event) => {
      io.to(roomCode).emit("emote:broadcast", event);
    },
    onFinale: (roomCode, event) => {
      io.to(roomCode).emit("party:finale", event);
    }
  });
  const tickMs = options?.tickMs ?? SIMULATION_TICK_MS;
  const snapshotMs = options?.snapshotMs ?? SNAPSHOT_BROADCAST_MS;
  let lastTickTime = Date.now();
  const simulationInterval = setInterval(() => {
    const now = Date.now();
    const dt = (now - lastTickTime) / 1e3;
    lastTickTime = now;
    roomManager.tick(dt);
  }, tickMs);
  simulationInterval.unref?.();
  const snapshotInterval = setInterval(() => {
    const snapshots = roomManager.collectDirtySnapshots();
    for (let i = 0; i < snapshots.length; i++) {
      const snapshot = snapshots[i];
      io.to(snapshot.code).emit("room:snapshot", snapshot);
    }
  }, snapshotMs);
  snapshotInterval.unref?.();
  io.on("connection", (socket) => {
    const rateKey = socket.id;
    const checkActionRate = (callback) => {
      if (!actionLimiter.allow(rateKey)) {
        safeAck(callback, {
          ok: false,
          error: { code: "RATE_LIMITED", message: "Too many requests. Please wait a moment." }
        });
        return false;
      }
      return true;
    };
    socket.emit("lobby:status", roomManager.getLobbyStatus());
    socket.on("room:enter", (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = enterRoomPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        const firstIssue = parsed.error.issues[0];
        const code = firstIssue?.path[0] === "playerName" ? "INVALID_NAME" : "INVALID_PAYLOAD";
        safeAck(callback, {
          ok: false,
          error: { code, message: firstIssue?.message ?? "Invalid player details." }
        });
        return;
      }
      const result = roomManager.enterMainRoom(socket.id, parsed.data.playerName, parsed.data.role);
      if (result.ok) {
        socket.join(result.data.roomCode);
      }
      safeAck(callback, result);
      io.emit("lobby:status", roomManager.getLobbyStatus());
    });
    socket.on("room:create", (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = createRoomPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        const firstIssue = parsed.error.issues[0];
        const code = firstIssue?.path[0] === "playerName" ? "INVALID_NAME" : "INVALID_PAYLOAD";
        safeAck(callback, {
          ok: false,
          error: { code, message: firstIssue?.message ?? "Invalid room creation details." }
        });
        return;
      }
      const result = roomManager.createRoom(socket.id, parsed.data.playerName, parsed.data.role);
      if (result.ok) {
        socket.join(result.data.roomCode);
      }
      safeAck(callback, result);
    });
    socket.on("room:join", (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = joinRoomPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        const firstIssue = parsed.error.issues[0];
        const field = firstIssue?.path[0];
        const code = field === "playerName" ? "INVALID_NAME" : field === "roomCode" ? "INVALID_ROOM_CODE" : "INVALID_PAYLOAD";
        safeAck(callback, {
          ok: false,
          error: { code, message: firstIssue?.message ?? "Invalid join details." }
        });
        return;
      }
      const result = roomManager.joinRoom(
        socket.id,
        parsed.data.roomCode,
        parsed.data.playerName,
        parsed.data.role
      );
      if (result.ok) {
        socket.join(result.data.roomCode);
      }
      safeAck(callback, result);
    });
    socket.on("room:reconnect", (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = reconnectRoomPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: { code: "SESSION_EXPIRED", message: "Invalid reconnect session data." }
        });
        return;
      }
      const result = roomManager.reconnectPlayer(
        socket.id,
        parsed.data.roomCode,
        parsed.data.sessionToken
      );
      if (result.ok) {
        socket.join(result.data.roomCode);
      }
      safeAck(callback, result);
    });
    socket.on("room:leave", (callback) => {
      const binding = roomManager.leaveRoom(socket.id);
      if (binding) {
        socket.leave(binding.roomCode);
      }
      if (typeof callback === "function") {
        callback({ ok: true });
      }
    });
    socket.on("player:input", (rawPayload) => {
      if (!inputLimiter.allow(rateKey)) return;
      const parsed = playerInputSchema.safeParse(rawPayload);
      if (!parsed.success) return;
      roomManager.enqueueInput(socket.id, parsed.data);
    });
    socket.on("dj:control", (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = djControlPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: { code: "INVALID_PAYLOAD", message: "Invalid DJ control command." }
        });
        return;
      }
      safeAck(callback, roomManager.controlDj(socket.id, parsed.data.action, parsed.data.eventId));
    });
    socket.on("balloon:pop", (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = balloonPopPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: { code: "INVALID_PAYLOAD", message: "Invalid balloon request." }
        });
        return;
      }
      safeAck(callback, roomManager.popBalloon(socket.id, parsed.data.balloonId, parsed.data.eventId));
    });
    socket.on("cake:unlock", (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = cakeActionPayloadSchema.safeParse(rawPayload ?? {});
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: { code: "INVALID_PAYLOAD", message: "Invalid cake unlock request." }
        });
        return;
      }
      safeAck(callback, roomManager.unlockCake(socket.id, parsed.data.eventId));
    });
    socket.on("cake:cut", (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = cakeActionPayloadSchema.safeParse(rawPayload ?? {});
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: { code: "INVALID_PAYLOAD", message: "Invalid cake cut request." }
        });
        return;
      }
      safeAck(callback, roomManager.cutCake(socket.id, parsed.data.eventId));
    });
    socket.on("cake:pickup_slice", (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = cakePickupSlicePayloadSchema.safeParse(rawPayload ?? {});
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: { code: "INVALID_PAYLOAD", message: "Invalid slice pickup request." }
        });
        return;
      }
      safeAck(callback, roomManager.pickupCakeSlice(socket.id, parsed.data.sliceId, parsed.data.eventId));
    });
    socket.on("cake:feed", (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = cakeFeedPayloadSchema.safeParse(rawPayload ?? {});
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: { code: "INVALID_PAYLOAD", message: "Invalid feed request." }
        });
        return;
      }
      safeAck(callback, roomManager.feedCakeSlice(socket.id, parsed.data.targetPlayerId, parsed.data.eventId));
    });
    socket.on("cake:smear", (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = cakeSmearPayloadSchema.safeParse(rawPayload ?? {});
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: { code: "INVALID_PAYLOAD", message: "Invalid smear request." }
        });
        return;
      }
      safeAck(callback, roomManager.smearCakeSlice(socket.id, parsed.data.eventId));
    });
    socket.on("cake:throw", (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = cakeThrowPayloadSchema.safeParse(rawPayload ?? {});
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: { code: "INVALID_PAYLOAD", message: "Invalid throw request." }
        });
        return;
      }
      safeAck(
        callback,
        roomManager.throwCakeBall(socket.id, parsed.data.aimX, parsed.data.aimY, parsed.data.eventId)
      );
    });
    socket.on("gift:send", (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = giftSendPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: {
            code: "INVALID_PAYLOAD",
            message: parsed.error.issues[0]?.message ?? "Invalid gift message."
          }
        });
        return;
      }
      safeAck(callback, roomManager.sendGift(socket.id, parsed.data.message, parsed.data.eventId));
    });
    socket.on("gift:open", (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = giftOpenPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: { code: "INVALID_PAYLOAD", message: "Invalid gift open request." }
        });
        return;
      }
      safeAck(callback, roomManager.openGift(socket.id, parsed.data.giftId, parsed.data.eventId));
    });
    socket.on("emote:send", (rawPayload, callback) => {
      if (!checkActionRate(callback)) return;
      const parsed = emoteSendPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: { code: "INVALID_PAYLOAD", message: "Invalid emote." }
        });
        return;
      }
      safeAck(callback, roomManager.sendEmote(socket.id, parsed.data.emote, parsed.data.eventId));
    });
    socket.on("client:ping", (rawPayload) => {
      const sentAt = rawPayload && typeof rawPayload === "object" && typeof rawPayload.clientSentAt === "number" ? rawPayload.clientSentAt : Date.now();
      socket.emit("server:pong", {
        clientSentAt: sentAt,
        serverTime: Date.now()
      });
    });
    socket.on("disconnect", () => {
      inputLimiter.clear(rateKey);
      actionLimiter.clear(rateKey);
      roomManager.handleDisconnect(socket.id);
    });
  });
  const stop = async () => {
    clearInterval(simulationInterval);
    clearInterval(snapshotInterval);
    inputLimiter.clearAll();
    actionLimiter.clearAll();
    roomManager.destroy();
    await new Promise((resolve) => {
      io.close(() => resolve());
    });
  };
  return { io, roomManager, stop };
}

// server/src/httpServer.ts
function createGameServer(options = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });
  const httpServer = http.createServer(app);
  const socketRuntime = attachGameSocketServer(httpServer, {
    reconnectGraceMs: options.reconnectGraceMs,
    corsOrigin: options.corsOrigin,
    tickMs: options.tickMs,
    snapshotMs: options.snapshotMs
  });
  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      rooms: socketRuntime.roomManager.getRoomCount(),
      timestamp: Date.now()
    });
  });
  if (options.serveStaticDir && fs.existsSync(options.serveStaticDir)) {
    const resolvedStaticDir = path.resolve(options.serveStaticDir);
    app.use(express.static(resolvedStaticDir));
    app.get(/^(?!\/api|\/socket\.io).*/, (_req, res) => {
      res.sendFile(path.join(resolvedStaticDir, "index.html"));
    });
  }
  const listen = async (port, host = "0.0.0.0") => {
    await new Promise((resolve, reject) => {
      const onError = (err) => {
        httpServer.off("listening", onListening);
        reject(err);
      };
      const onListening = () => {
        httpServer.off("error", onError);
        resolve();
      };
      httpServer.once("error", onError);
      httpServer.once("listening", onListening);
      httpServer.listen(port, host);
    });
    const addr = httpServer.address();
    if (addr && typeof addr !== "string") {
      return addr.port;
    }
    return port;
  };
  const close = async () => {
    await socketRuntime.stop();
    await new Promise((resolve) => {
      if (!httpServer.listening) {
        resolve();
        return;
      }
      httpServer.close(() => resolve());
    });
  };
  return { app, httpServer, socketRuntime, listen, close };
}

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path2.dirname(__filename);
async function start() {
  const port = APP_CONFIG.serverPort;
  const host = APP_CONFIG.serverHost;
  const isProd = process.argv.includes("--prod");
  const distDir = path2.resolve(__dirname, isProd ? "../dist" : "dist");
  const altDistDir = path2.resolve(process.cwd(), "dist");
  const staticDir = fs2.existsSync(distDir) ? distDir : altDistDir;
  const gameServer = createGameServer({
    serveStaticDir: isProd ? staticDir : void 0
  });
  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false
      },
      appType: "spa"
    });
    const viteClientStub = `
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (!url.startsWith('.') && !url.startsWith('/')) return url;
  const hashIndex = url.indexOf('#');
  const hash = hashIndex === -1 ? '' : url.slice(hashIndex);
  const withoutHash = hashIndex === -1 ? url : url.slice(0, hashIndex);
  const sep = withoutHash.includes('?') ? '&' : '?';
  return withoutHash + sep + queryToInject + hash;
}
export class ErrorOverlay extends HTMLElement {}
`;
    gameServer.app.get("/@vite/client", (_req, res) => {
      res.setHeader("Cache-Control", "no-cache");
      res.type("application/javascript").send(viteClientStub);
    });
    gameServer.app.use(vite.middlewares);
  }
  const boundPort = await gameServer.listen(port, host);
  console.log(`Birthday Party Room server listening on http://${host}:${boundPort}`);
  const shutdown = async () => {
    await gameServer.close();
    process.exit(0);
  };
  process.once("SIGINT", () => {
    void shutdown();
  });
  process.once("SIGTERM", () => {
    void shutdown();
  });
}
start().catch((err) => {
  console.error("Failed to start Birthday Party Room server:", err);
  process.exit(1);
});
