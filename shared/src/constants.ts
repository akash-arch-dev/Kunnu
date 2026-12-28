export const WORLD_WIDTH = 1600;
export const WORLD_HEIGHT = 960;
export const VIEWPORT_WIDTH = 1200;
export const VIEWPORT_HEIGHT = 700;
export const TILE_SIZE = 32;
export const WORLD_COLS = WORLD_WIDTH / TILE_SIZE; // 50
export const WORLD_ROWS = WORLD_HEIGHT / TILE_SIZE; // 30

export const WALL_TOP_TILES = 3; // 96px tall top wall for windows, wainscoting, fireplace, banner, and bunting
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
export const ACTION_RATE_LIMIT_PER_WINDOW = 60;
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

// === v0.2 / v0.3 / v1.0 GAMEPLAY CONSTANTS ===

export const BALLOON_COUNT = 12;
export const CAKE_SLICE_COUNT = 4;
export const GIFT_MESSAGE_MAX_LENGTH = 300;
export const GIFT_MAX_PER_ROOM = 32;

export const INTERACTION_RANGE_DJ = 126;
export const INTERACTION_RANGE_BALLOON = 88;
export const INTERACTION_RANGE_CAKE = 132;
export const INTERACTION_RANGE_GIFT = 136;
export const INTERACTION_RANGE_PLAYER = 96;

export const COOLDOWN_DJ_MS = 220;
export const COOLDOWN_BALLOON_POP_MS = 180;
export const COOLDOWN_CAKE_ACTION_MS = 250;
export const COOLDOWN_GIFT_MS = 400;
export const COOLDOWN_THROW_MS = 600;
export const COOLDOWN_EMOTE_MS = 1200;

export const CAKE_BALL_SPEED = 420; // px/sec
export const CAKE_BALL_RADIUS = 8;
export const CAKE_BALL_LIFETIME_MS = 1200;
export const CAKE_BALL_MAX_ACTIVE = 16;
export const CAKE_HIT_DURATION_MS = 4500;
export const CAKE_SMEAR_DURATION_MS = 9000;
export const CAKE_FED_DURATION_MS = 5000;

export const ITEM_TYPE_GOLDEN_KEY = 'golden_key';
export const ITEM_TYPE_CAKE_SLICE = 'cake_slice';

export const EFFECT_CAKE_HIT = 'cake_hit';
export const EFFECT_CAKE_SMEARED = 'cake_smeared';
export const EFFECT_CAKE_FED = 'cake_fed';

export const UPLOADED_TRACK_URL = '/assets/aistudio/muc_c97cecc3.mp3';

export interface DjTrackInfo {
  index: number;
  id: string;
  title: string;
  artist: string;
  bpm: number;
  source: 'synth' | 'audio';
  url?: string;
  durationMs: number;
}

export const DJ_TRACKS: readonly DjTrackInfo[] = [
  {
    index: 0,
    id: 'sunset_groove',
    title: 'Sunset Groove',
    artist: 'Party Synth',
    bpm: 116,
    source: 'synth',
    durationMs: 16_552,
  },
  {
    index: 1,
    id: 'pixel_confetti',
    title: 'Pixel Confetti',
    artist: 'Chiptune Crew',
    bpm: 128,
    source: 'synth',
    durationMs: 15_000,
  },
  {
    index: 2,
    id: 'candlelight_jam',
    title: 'Candlelight Jam',
    artist: 'Lo-Fi Keys',
    bpm: 94,
    source: 'synth',
    durationMs: 20_426,
  },
  {
    index: 3,
    id: 'birthday_anthem',
    title: 'Birthday Party Anthem',
    artist: 'Special Track',
    bpm: 124,
    source: 'audio',
    url: UPLOADED_TRACK_URL,
    durationMs: 10_000,
  },
] as const;

export const PARTY_EMOTES = ['wave', 'cheer', 'heart', 'laugh', 'party', 'cake'] as const;
export type PartyEmote = (typeof PARTY_EMOTES)[number];

export const EMOTE_META: Record<PartyEmote, { label: string; symbol: string }> = {
  wave: { label: 'Wave', symbol: '👋' },
  cheer: { label: 'Cheer', symbol: '🙌' },
  heart: { label: 'Heart', symbol: '❤️' },
  laugh: { label: 'Laugh', symbol: '😄' },
  party: { label: 'Party', symbol: '🎉' },
  cake: { label: 'Cake', symbol: '🍰' },
};

export const BALLOON_PALETTE = [
  '#e05a5a',
  '#f2b84b',
  '#4ea89b',
  '#8c6bb1',
  '#e88354',
  '#5d8fc2',
  '#d96b98',
  '#6db368',
  '#e6c14d',
  '#4ab3c4',
  '#c95f6a',
  '#a678d1',
] as const;
