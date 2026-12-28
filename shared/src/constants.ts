export const WORLD_WIDTH = 1600;
export const WORLD_HEIGHT = 960;
export const VIEWPORT_WIDTH = 1200;
export const VIEWPORT_HEIGHT = 700;
export const TILE_SIZE = 32;
export const WORLD_COLS = WORLD_WIDTH / TILE_SIZE; // 50
export const WORLD_ROWS = WORLD_HEIGHT / TILE_SIZE; // 30

export const WALL_TOP_TILES = 3; // 96px tall top wall for windows, wainscoting, fireplace, and bunting
export const WALL_SIDE_TILES = 1; // 32px left/right walls
export const WALL_BOTTOM_TILES = 1; // 32px bottom wall

export const PLAYABLE_BOUNDS = {
  minX: WALL_SIDE_TILES * TILE_SIZE, // 32
  maxX: WORLD_WIDTH - WALL_SIDE_TILES * TILE_SIZE, // 1568
  minY: WALL_TOP_TILES * TILE_SIZE, // 96
  maxY: WORLD_HEIGHT - WALL_BOTTOM_TILES * TILE_SIZE, // 928
} as const;

export const MAX_PLAYERS_PER_ROOM = 4;
export const MAX_FRIENDS_PER_ROOM = 3;
export const MAIN_ROOM_CODE = 'PARTY1';
export const PLAYER_NAME_MIN_LENGTH = 1;
export const PLAYER_NAME_MAX_LENGTH = 16;

export const ROOM_CODE_LENGTH = 6;
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const SIMULATION_TICK_RATE = 30; // Hz
export const SIMULATION_TICK_MS = 1000 / SIMULATION_TICK_RATE;
export const SNAPSHOT_BROADCAST_RATE = 20; // Hz (within 15-20 Hz spec)
export const SNAPSHOT_BROADCAST_MS = 1000 / SNAPSHOT_BROADCAST_RATE;

export const RECONNECT_GRACE_MS = 30_000;
export const INPUT_BUFFER_MAX_PER_TICK = 4;
export const INPUT_RATE_LIMIT_PER_SECOND = 75;
export const INPUT_RATE_WINDOW_MS = 1_000;
export const ACTION_RATE_LIMIT_PER_WINDOW = 20;
export const ACTION_RATE_WINDOW_MS = 10_000;

export const PLAYER_MOVE_SPEED = 192; // px/sec (6 tiles/sec)
export const PLAYER_COLLIDER_RADIUS = 12; // Small foot-level body vs 32x48 sprite
export const PLAYER_MAX_DT_SECONDS = 0.1;
export const PLAYER_INVENTORY_MAX_SLOTS = 6;

export const SPRITE_WIDTH = 32;
export const SPRITE_HEIGHT = 48;

export const BIRTHDAY_BOY_COLOR = '#d9483b';
export const FRIEND_COLORS = [
  '#2f80a0', // Harbor teal
  '#3f8f63', // Meadow sage
  '#7d5ba6', // Mulberry plum
  '#c9822b', // Spiced marigold
] as const;

export const PLAYER_NAME_REGEX = /^[\p{L}\p{N} _-]+$/u;
export const ROOM_CODE_REGEX = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;
