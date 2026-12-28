// server.ts
import "dotenv/config";
import fs2 from "node:fs";
import path2 from "node:path";
import { fileURLToPath } from "node:url";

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
var ACTION_RATE_LIMIT_PER_WINDOW = 20;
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

// shared/src/world.ts
var PARTY_ROOM_WORLD = {
  width: WORLD_WIDTH,
  height: WORLD_HEIGHT,
  tileSize: TILE_SIZE,
  playableBounds: PLAYABLE_BOUNDS,
  rugs: [
    // Grand central banquet carpet
    {
      id: "rug_center",
      rect: { x: 480, y: 268, width: 640, height: 296 },
      primaryColor: "#8a3735",
      borderColor: "#d9a45b",
      accentColor: "#f2e0c2"
    },
    // West fireside lounge rug
    {
      id: "rug_lounge_west",
      rect: { x: 96, y: 468, width: 292, height: 268 },
      primaryColor: "#375852",
      borderColor: "#c9a66b",
      accentColor: "#e8d7b9"
    },
    // East reading & music parlor rug
    {
      id: "rug_parlor_east",
      rect: { x: 1204, y: 468, width: 300, height: 268 },
      primaryColor: "#4c3e5e",
      borderColor: "#d1a35a",
      accentColor: "#efe1c9"
    },
    // Hearth runner in front of the north fireplace
    {
      id: "rug_hearth",
      rect: { x: 704, y: 126, width: 192, height: 84 },
      primaryColor: "#6d312e",
      borderColor: "#d6a04e",
      accentColor: "#f0dfbe"
    },
    // Grand southern entryway runner & mat
    {
      id: "rug_entry_runner",
      rect: { x: 720, y: 696, width: 160, height: 224 },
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
    // Cozy glowing brick fireplace centered on the north wall
    {
      id: "fireplace_north",
      kind: "fireplace",
      rect: { x: 720, y: 22, width: 160, height: 116 },
      collider: { x: 726, y: 92, width: 148, height: 42 },
      sortY: 132
    },
    // Standing grandfather clock flanking the fireplace
    {
      id: "clock_north_left",
      kind: "grandfather_clock",
      rect: { x: 626, y: 36, width: 46, height: 108 },
      collider: { x: 630, y: 98, width: 38, height: 40 },
      sortY: 138
    },
    // Tall bookshelf packed with colorful books flanking the right
    {
      id: "bookshelf_north_right",
      kind: "bookshelf",
      rect: { x: 904, y: 40, width: 104, height: 104 },
      collider: { x: 908, y: 96, width: 96, height: 42 },
      sortY: 138
    },
    // Upper-left buffet sideboard table
    {
      id: "sideboard_nw",
      kind: "sideboard_table",
      rect: { x: 120, y: 104, width: 204, height: 68 },
      collider: { x: 124, y: 112, width: 196, height: 52 },
      sortY: 164
    },
    // Upper-right keepsake console
    {
      id: "console_ne",
      kind: "display_console",
      rect: { x: 1276, y: 104, width: 204, height: 68 },
      collider: { x: 1280, y: 112, width: 196, height: 52 },
      sortY: 164
    },
    // Corner bookshelves on far north flanks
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
    // === GRAND CENTRAL BANQUET TABLE & TUCKED CHAIRS ===
    {
      id: "banquet_table_main",
      kind: "banquet_table",
      rect: { x: 580, y: 344, width: 440, height: 112 },
      collider: { x: 586, y: 362, width: 428, height: 78 },
      sortY: 444
    },
    // North chairs (overlap cleanly with table collider so players never snag in micro-gaps)
    {
      id: "chair_n_1",
      kind: "chair_north",
      rect: { x: 618, y: 314, width: 34, height: 38 },
      collider: { x: 622, y: 326, width: 26, height: 44 },
      sortY: 344
    },
    {
      id: "chair_n_2",
      kind: "chair_north",
      rect: { x: 726, y: 314, width: 34, height: 38 },
      collider: { x: 730, y: 326, width: 26, height: 44 },
      sortY: 344
    },
    {
      id: "chair_n_3",
      kind: "chair_north",
      rect: { x: 838, y: 314, width: 34, height: 38 },
      collider: { x: 842, y: 326, width: 26, height: 44 },
      sortY: 344
    },
    {
      id: "chair_n_4",
      kind: "chair_north",
      rect: { x: 948, y: 314, width: 34, height: 38 },
      collider: { x: 952, y: 326, width: 26, height: 44 },
      sortY: 344
    },
    // South chairs (overlap cleanly with table collider)
    {
      id: "chair_s_1",
      kind: "chair_south",
      rect: { x: 618, y: 448, width: 34, height: 42 },
      collider: { x: 622, y: 434, width: 26, height: 48 },
      sortY: 484
    },
    {
      id: "chair_s_2",
      kind: "chair_south",
      rect: { x: 726, y: 448, width: 34, height: 42 },
      collider: { x: 730, y: 434, width: 26, height: 48 },
      sortY: 484
    },
    {
      id: "chair_s_3",
      kind: "chair_south",
      rect: { x: 838, y: 448, width: 34, height: 42 },
      collider: { x: 842, y: 434, width: 26, height: 48 },
      sortY: 484
    },
    {
      id: "chair_s_4",
      kind: "chair_south",
      rect: { x: 948, y: 448, width: 34, height: 42 },
      collider: { x: 952, y: 434, width: 26, height: 48 },
      sortY: 484
    },
    // West & East head chairs
    {
      id: "chair_w_1",
      kind: "chair_west",
      rect: { x: 540, y: 378, width: 38, height: 44 },
      collider: { x: 546, y: 388, width: 46, height: 26 },
      sortY: 416
    },
    {
      id: "chair_e_1",
      kind: "chair_east",
      rect: { x: 1022, y: 378, width: 38, height: 44 },
      collider: { x: 1008, y: 388, width: 46, height: 26 },
      sortY: 416
    },
    // === WEST COZY LOUNGE ===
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
    // === EAST MUSIC & READING PARLOR ===
    {
      id: "loveseat_east",
      kind: "loveseat_east",
      rect: { x: 1316, y: 504, width: 152, height: 62 },
      collider: { x: 1320, y: 514, width: 144, height: 44 },
      sortY: 560
    },
    {
      id: "record_stand_east",
      kind: "record_stand",
      rect: { x: 1226, y: 626, width: 68, height: 54 },
      collider: { x: 1230, y: 636, width: 60, height: 38 },
      sortY: 674
    },
    {
      id: "round_table_east",
      kind: "round_table",
      rect: { x: 1364, y: 626, width: 60, height: 58 },
      collider: { x: 1370, y: 638, width: 48, height: 38 },
      sortY: 676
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
      id: "round_table_se",
      kind: "round_table",
      rect: { x: 1138, y: 786, width: 58, height: 56 },
      collider: { x: 1144, y: 798, width: 46, height: 36 },
      sortY: 834
    },
    {
      id: "bistro_chair_se_l",
      kind: "bistro_chair",
      rect: { x: 1066, y: 798, width: 32, height: 40 },
      collider: { x: 1070, y: 810, width: 24, height: 22 },
      sortY: 832
    },
    {
      id: "bistro_chair_se_r",
      kind: "bistro_chair",
      rect: { x: 1236, y: 798, width: 32, height: 40 },
      collider: { x: 1240, y: 810, width: 24, height: 22 },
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
      rect: { x: 46, y: 84, width: 52, height: 82 },
      collider: { x: 56, y: 132, width: 32, height: 26 },
      sortY: 160
    },
    {
      id: "tree_ne",
      kind: "tall_tree",
      rect: { x: 1502, y: 84, width: 52, height: 82 },
      collider: { x: 1512, y: 132, width: 32, height: 26 },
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
      id: "plant_mid_e",
      kind: "potted_plant",
      rect: { x: 1510, y: 340, width: 42, height: 54 },
      collider: { x: 1517, y: 366, width: 28, height: 24 },
      sortY: 390,
      variant: 0
    },
    {
      id: "lamp_nw",
      kind: "floor_lamp",
      rect: { x: 332, y: 98, width: 32, height: 64 },
      collider: { x: 338, y: 138, width: 20, height: 18 },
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
      id: "lamp_se_parlor",
      kind: "floor_lamp",
      rect: { x: 1500, y: 500, width: 32, height: 64 },
      collider: { x: 1506, y: 540, width: 20, height: 18 },
      sortY: 558
    }
  ],
  // Four spacious, welcoming spawn positions around the central foyer below the banquet table
  spawnPoints: [
    { x: 800, y: 616 },
    // Center facing the grand banquet table
    { x: 704, y: 656 },
    { x: 896, y: 656 },
    { x: 800, y: 716 }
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

// shared/src/schemas.ts
import { z } from "zod";
var playerRoleSchema = z.enum(["birthday_boy", "friend"]);
var facingDirectionSchema = z.enum(["up", "down", "left", "right"]);
var animationStateSchema = z.enum(["idle", "walk"]);
var connectionStatusSchema = z.enum(["connected", "reconnecting", "disconnected"]);
var roomPhaseSchema = z.enum(["active", "paused_birthday_boy_away"]);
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
var roomSnapshotSchema = z.object({
  code: roomCodeSchema,
  phase: roomPhaseSchema,
  pausedReason: z.string().max(160).nullable(),
  maxPlayers: z.number().int().min(1).max(MAX_PLAYERS_PER_ROOM),
  tick: z.number().int().min(0),
  serverTime: z.number().finite(),
  players: z.array(playerSnapshotSchema).max(MAX_PLAYERS_PER_ROOM)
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
import crypto from "node:crypto";
function hashToken(token) {
  return crypto.createHash("sha256").update(token, "utf8").digest();
}
function generateSessionToken() {
  return crypto.randomBytes(24).toString("base64url");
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
      items: player.inventory.items.map((item) => ({ ...item }))
    },
    statusEffects: player.statusEffects.map((effect) => ({ ...effect })),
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
    players: Array.from(room.players.values()).map(toPlayerSnapshot)
  };
}
var RoomManager = class {
  rooms = /* @__PURE__ */ new Map();
  socketToPlayer = /* @__PURE__ */ new Map();
  playerToSocket = /* @__PURE__ */ new Map();
  sessionsByTokenHash = /* @__PURE__ */ new Map();
  playerTokenHashKey = /* @__PURE__ */ new Map();
  reconnectGraceMs;
  onEvent;
  onSnapshotImmediate;
  onLobbyChange;
  now;
  constructor(options = {}) {
    this.reconnectGraceMs = options.reconnectGraceMs ?? RECONNECT_GRACE_MS;
    this.onEvent = options.onEvent;
    this.onSnapshotImmediate = options.onSnapshotImmediate;
    this.onLobbyChange = options.onLobbyChange;
    this.now = options.now ?? (() => Date.now());
  }
  emitLobbyIfMain(roomCode) {
    if (roomCode === MAIN_ROOM_CODE) {
      this.onLobbyChange?.(this.getLobbyStatus(MAIN_ROOM_CODE));
    }
  }
  generateUniqueRoomCode() {
    const alphabetLen = ROOM_CODE_ALPHABET.length;
    for (let attempt = 0; attempt < 256; attempt++) {
      let code = "";
      const bytes = crypto.randomBytes(ROOM_CODE_LENGTH);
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
      id: crypto.randomUUID(),
      name,
      role,
      position: this.pickSpawnPosition(room, role),
      velocity: { x: 0, y: 0 },
      facing: "down",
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
      disconnectTimers: /* @__PURE__ */ new Map()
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
    room.dirty = true;
    this.socketToPlayer.set(socketId, { roomCode: room.code, playerId: player.id });
    this.playerToSocket.set(player.id, socketId);
    const sessionToken = this.registerSession(room.code, player.id);
    const now = this.now();
    const playerSnap = toPlayerSnapshot(player);
    this.onEvent?.(room.code, {
      type: "player:joined",
      roomCode: room.code,
      player: playerSnap,
      timestamp: now
    });
    const snapshot = toRoomSnapshot(room, now);
    this.onSnapshotImmediate?.(room.code, snapshot);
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
    if (!record || !crypto.timingSafeEqual(record.tokenHash, providedHash)) {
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
    this.socketToPlayer.set(socketId, { roomCode: room.code, playerId: player.id });
    this.playerToSocket.set(player.id, socketId);
    room.dirty = true;
    const now = this.now();
    this.onEvent?.(room.code, {
      type: "player:reconnected",
      roomCode: room.code,
      player: toPlayerSnapshot(player),
      timestamp: now
    });
    if (player.role === "birthday_boy" && room.phase === "paused_birthday_boy_away") {
      room.phase = "active";
      room.pausedReason = null;
      this.onEvent?.(room.code, {
        type: "room:resumed",
        roomCode: room.code,
        timestamp: now
      });
    }
    const snapshot = toRoomSnapshot(room, now);
    this.onSnapshotImmediate?.(room.code, snapshot);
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
    this.onEvent?.(room.code, {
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
      this.onEvent?.(room.code, {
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
    this.onSnapshotImmediate?.(room.code, toRoomSnapshot(room, now));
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
    room.players.delete(playerId);
    room.inputQueues.delete(playerId);
    this.playerToSocket.delete(playerId);
    this.revokePlayerSession(playerId);
    const now = this.now();
    room.dirty = true;
    this.onEvent?.(room.code, {
      type: "player:left",
      roomCode: room.code,
      playerId: player.id,
      playerName: player.name,
      timestamp: now
    });
    if (player.role === "birthday_boy" && room.phase === "paused_birthday_boy_away") {
      room.phase = "active";
      room.pausedReason = null;
      this.onEvent?.(room.code, {
        type: "room:resumed",
        roomCode: room.code,
        timestamp: now
      });
    }
    if (!this.cleanupRoomIfEmpty(room.code)) {
      this.onSnapshotImmediate?.(room.code, toRoomSnapshot(room, now));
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
    room.players.delete(binding.playerId);
    room.inputQueues.delete(binding.playerId);
    this.revokePlayerSession(binding.playerId);
    const now = this.now();
    if (player) {
      this.onEvent?.(room.code, {
        type: "player:left",
        roomCode: room.code,
        playerId: player.id,
        playerName: player.name,
        timestamp: now
      });
      if (player.role === "birthday_boy" && room.phase === "paused_birthday_boy_away") {
        room.phase = "active";
        room.pausedReason = null;
        this.onEvent?.(room.code, {
          type: "room:resumed",
          roomCode: room.code,
          timestamp: now
        });
      }
    }
    room.dirty = true;
    if (!this.cleanupRoomIfEmpty(room.code)) {
      this.onSnapshotImmediate?.(room.code, toRoomSnapshot(room, now));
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
      this.rooms.delete(roomCode);
      return true;
    }
    return false;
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
    for (const room of this.rooms.values()) {
      if (room.phase !== "active") {
        continue;
      }
      room.tick += 1;
      const bodies = [];
      let anyMoved = false;
      for (const player of room.players.values()) {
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
            anyMoved = true;
          }
        } else if (movedThisTick) {
          anyMoved = true;
        }
        bodies.push(player);
      }
      if (bodies.length > 1) {
        const before = bodies.map((p) => ({ x: p.position.x, y: p.position.y }));
        resolvePlayerCollisions(bodies, PLAYER_COLLIDER_RADIUS);
        for (let i = 0; i < bodies.length; i++) {
          if (Math.abs(bodies[i].position.x - before[i].x) > 0.01 || Math.abs(bodies[i].position.y - before[i].y) > 0.01) {
            anyMoved = true;
          }
        }
      }
      if (anyMoved) {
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
  const raw = configuredOrigin ?? process.env.CLIENT_ORIGIN ?? "";
  const trimmed = raw.trim();
  if (!trimmed) {
    return true;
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
    // 16 KB max packet size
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
    socket.emit("lobby:status", roomManager.getLobbyStatus());
    socket.on("room:enter", (rawPayload, callback) => {
      if (!actionLimiter.allow(rateKey)) {
        safeAck(callback, {
          ok: false,
          error: { code: "RATE_LIMITED", message: "Too many requests. Please wait a moment." }
        });
        return;
      }
      const parsed = enterRoomPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        const firstIssue = parsed.error.issues[0];
        const code = firstIssue?.path[0] === "playerName" ? "INVALID_NAME" : "INVALID_PAYLOAD";
        safeAck(callback, {
          ok: false,
          error: {
            code,
            message: firstIssue?.message ?? "Invalid player details."
          }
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
      if (!actionLimiter.allow(rateKey)) {
        safeAck(callback, {
          ok: false,
          error: { code: "RATE_LIMITED", message: "Too many requests. Please wait a moment." }
        });
        return;
      }
      const parsed = createRoomPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        const firstIssue = parsed.error.issues[0];
        const code = firstIssue?.path[0] === "playerName" ? "INVALID_NAME" : "INVALID_PAYLOAD";
        safeAck(callback, {
          ok: false,
          error: {
            code,
            message: firstIssue?.message ?? "Invalid room creation details."
          }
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
      if (!actionLimiter.allow(rateKey)) {
        safeAck(callback, {
          ok: false,
          error: { code: "RATE_LIMITED", message: "Too many requests. Please wait a moment." }
        });
        return;
      }
      const parsed = joinRoomPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        const firstIssue = parsed.error.issues[0];
        const field = firstIssue?.path[0];
        const code = field === "playerName" ? "INVALID_NAME" : field === "roomCode" ? "INVALID_ROOM_CODE" : "INVALID_PAYLOAD";
        safeAck(callback, {
          ok: false,
          error: {
            code,
            message: firstIssue?.message ?? "Invalid join details."
          }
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
      if (!actionLimiter.allow(rateKey)) {
        safeAck(callback, {
          ok: false,
          error: { code: "RATE_LIMITED", message: "Too many reconnect attempts. Please wait." }
        });
        return;
      }
      const parsed = reconnectRoomPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(callback, {
          ok: false,
          error: {
            code: "SESSION_EXPIRED",
            message: "Invalid reconnect session data."
          }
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
      if (!inputLimiter.allow(rateKey)) {
        return;
      }
      const parsed = playerInputSchema.safeParse(rawPayload);
      if (!parsed.success) {
        return;
      }
      roomManager.enqueueInput(socket.id, parsed.data);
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
  const port = Number.parseInt(process.env.PORT ?? "3000", 10);
  const isProd = process.env.NODE_ENV === "production";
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
  const boundPort = await gameServer.listen(port, "0.0.0.0");
  console.log(`Birthday Party Room server listening on http://0.0.0.0:${boundPort}`);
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
