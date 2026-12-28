import { z } from 'zod';
import {
  MAX_PLAYERS_PER_ROOM,
  PLAYER_MAX_DT_SECONDS,
  PLAYER_NAME_MAX_LENGTH,
  PLAYER_NAME_MIN_LENGTH,
  PLAYER_NAME_REGEX,
  ROOM_CODE_LENGTH,
  ROOM_CODE_REGEX,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './constants.ts';

export const playerRoleSchema = z.enum(['birthday_boy', 'friend']);

export const facingDirectionSchema = z.enum(['up', 'down', 'left', 'right']);

export const animationStateSchema = z.enum(['idle', 'walk']);

export const connectionStatusSchema = z.enum(['connected', 'reconnecting', 'disconnected']);

export const roomPhaseSchema = z.enum(['active', 'paused_birthday_boy_away']);

export const playerNameSchema = z
  .string()
  .trim()
  .min(PLAYER_NAME_MIN_LENGTH, 'Please enter a player name.')
  .max(
    PLAYER_NAME_MAX_LENGTH,
    `Player name must be ${PLAYER_NAME_MAX_LENGTH} characters or fewer.`,
  )
  .regex(
    PLAYER_NAME_REGEX,
    'Use letters, numbers, spaces, hyphens, or underscores only.',
  );

export const roomCodeSchema = z
  .string()
  .trim()
  .transform((value) => value.toUpperCase())
  .refine(
    (value) => value.length === ROOM_CODE_LENGTH && ROOM_CODE_REGEX.test(value),
    `Room code must be ${ROOM_CODE_LENGTH} valid letters or numbers.`,
  );

export const sessionTokenSchema = z
  .string()
  .trim()
  .min(24, 'Invalid session token.')
  .max(128, 'Invalid session token.')
  .regex(/^[A-Za-z0-9_-]+$/, 'Invalid session token.');

export const createRoomPayloadSchema = z.object({
  playerName: playerNameSchema,
  role: playerRoleSchema,
});

export const enterRoomPayloadSchema = z.object({
  playerName: playerNameSchema,
  role: playerRoleSchema,
});

export const lobbyStatusSchema = z.object({
  roomCode: roomCodeSchema,
  playerCount: z.number().int().min(0).max(MAX_PLAYERS_PER_ROOM),
  maxPlayers: z.number().int().min(1).max(MAX_PLAYERS_PER_ROOM),
  hasBirthdayBoy: z.boolean(),
  friendCount: z.number().int().min(0).max(MAX_PLAYERS_PER_ROOM),
  maxFriends: z.number().int().min(1).max(MAX_PLAYERS_PER_ROOM),
  phase: roomPhaseSchema,
});

export const joinRoomPayloadSchema = z.object({
  roomCode: roomCodeSchema,
  playerName: playerNameSchema,
  role: playerRoleSchema.optional(),
});

export const reconnectRoomPayloadSchema = z.object({
  roomCode: roomCodeSchema,
  sessionToken: sessionTokenSchema,
});

export const playerInputSchema = z.object({
  seq: z.number().int().min(1).max(2_000_000_000),
  moveX: z.number().finite().min(-1).max(1),
  moveY: z.number().finite().min(-1).max(1),
  dt: z.number().finite().min(0).max(PLAYER_MAX_DT_SECONDS),
  timestamp: z.number().finite().min(0),
});

export const vec2Schema = z.object({
  x: z.number().finite().min(-WORLD_WIDTH).max(WORLD_WIDTH * 2),
  y: z.number().finite().min(-WORLD_HEIGHT).max(WORLD_HEIGHT * 2),
});

export const inventoryItemSchema = z.object({
  id: z.string().min(1).max(64),
  itemType: z.string().min(1).max(48),
  category: z.enum(['key', 'food', 'gift', 'prop', 'misc']),
  label: z.string().min(1).max(64),
  quantity: z.number().int().min(1).max(999),
  metadata: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
});

export const playerInventorySchema = z.object({
  maxSlots: z.number().int().min(1).max(64),
  items: z.array(inventoryItemSchema).max(64),
});

export const statusEffectSchema = z.object({
  id: z.string().min(1).max(64),
  effectType: z.string().min(1).max(48),
  startedAt: z.number().finite(),
  durationMs: z.number().finite().nullable(),
  metadata: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
});

export const playerSnapshotSchema = z.object({
  id: z.string().min(1).max(64),
  name: playerNameSchema,
  role: playerRoleSchema,
  position: vec2Schema,
  velocity: z.object({
    x: z.number().finite(),
    y: z.number().finite(),
  }),
  facing: facingDirectionSchema,
  animationState: animationStateSchema,
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  inventory: playerInventorySchema,
  statusEffects: z.array(statusEffectSchema).max(32),
  connectionStatus: connectionStatusSchema,
  lastProcessedInputSeq: z.number().int().min(0),
});

export const roomSnapshotSchema = z.object({
  code: roomCodeSchema,
  phase: roomPhaseSchema,
  pausedReason: z.string().max(160).nullable(),
  maxPlayers: z.number().int().min(1).max(MAX_PLAYERS_PER_ROOM),
  tick: z.number().int().min(0),
  serverTime: z.number().finite(),
  players: z.array(playerSnapshotSchema).max(MAX_PLAYERS_PER_ROOM),
});

export const gameEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('player:joined'),
    roomCode: roomCodeSchema,
    player: playerSnapshotSchema,
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('player:left'),
    roomCode: roomCodeSchema,
    playerId: z.string().min(1).max(64),
    playerName: playerNameSchema,
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('player:disconnected'),
    roomCode: roomCodeSchema,
    playerId: z.string().min(1).max(64),
    playerName: playerNameSchema,
    role: playerRoleSchema,
    gracePeriodMs: z.number().int().min(0),
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('player:reconnected'),
    roomCode: roomCodeSchema,
    player: playerSnapshotSchema,
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('room:paused'),
    roomCode: roomCodeSchema,
    reason: z.string().min(1).max(160),
    timestamp: z.number().finite(),
  }),
  z.object({
    type: z.literal('room:resumed'),
    roomCode: roomCodeSchema,
    timestamp: z.number().finite(),
  }),
]);
