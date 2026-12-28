export type PlayerRole = 'birthday_boy' | 'friend';

export type FacingDirection = 'up' | 'down' | 'left' | 'right';

export type AnimationState = 'idle' | 'walk';

export type ConnectionStatus = 'connected' | 'reconnecting' | 'disconnected';

export type RoomPhase = 'active' | 'paused_birthday_boy_away';

export interface Vec2 {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Extensible inventory item type so later versions can add
 * keys, cake slices, gifts, and party props without altering Player.
 */
export type InventoryItemCategory = 'key' | 'food' | 'gift' | 'prop' | 'misc';

export interface InventoryItem {
  id: string;
  itemType: string;
  category: InventoryItemCategory;
  label: string;
  quantity: number;
  metadata?: Record<string, string | number | boolean>;
}

export interface PlayerInventory {
  maxSlots: number;
  items: InventoryItem[];
}

export interface StatusEffect {
  id: string;
  effectType: string;
  startedAt: number;
  durationMs: number | null;
  metadata?: Record<string, string | number | boolean>;
}

export interface Player {
  id: string;
  name: string;
  role: PlayerRole;
  position: Vec2;
  velocity: Vec2;
  facing: FacingDirection;
  animationState: AnimationState;
  color: string;
  inventory: PlayerInventory;
  statusEffects: StatusEffect[];
  connectionStatus: ConnectionStatus;
  lastProcessedInputSeq: number;
  joinedAt: number;
  disconnectedAt: number | null;
}

export interface Room {
  code: string;
  phase: RoomPhase;
  createdAt: number;
  pausedReason: string | null;
  maxPlayers: number;
  players: Map<string, Player>;
  tick: number;
}

export interface PlayerInput {
  seq: number;
  moveX: number;
  moveY: number;
  dt: number;
  timestamp: number;
}

export interface PlayerSnapshot {
  id: string;
  name: string;
  role: PlayerRole;
  position: Vec2;
  velocity: Vec2;
  facing: FacingDirection;
  animationState: AnimationState;
  color: string;
  inventory: PlayerInventory;
  statusEffects: StatusEffect[];
  connectionStatus: ConnectionStatus;
  lastProcessedInputSeq: number;
}

export interface RoomSnapshot {
  code: string;
  phase: RoomPhase;
  pausedReason: string | null;
  maxPlayers: number;
  tick: number;
  serverTime: number;
  players: PlayerSnapshot[];
}

export type GameEvent =
  | {
      type: 'player:joined';
      roomCode: string;
      player: PlayerSnapshot;
      timestamp: number;
    }
  | {
      type: 'player:left';
      roomCode: string;
      playerId: string;
      playerName: string;
      timestamp: number;
    }
  | {
      type: 'player:disconnected';
      roomCode: string;
      playerId: string;
      playerName: string;
      role: PlayerRole;
      gracePeriodMs: number;
      timestamp: number;
    }
  | {
      type: 'player:reconnected';
      roomCode: string;
      player: PlayerSnapshot;
      timestamp: number;
    }
  | {
      type: 'room:paused';
      roomCode: string;
      reason: string;
      timestamp: number;
    }
  | {
      type: 'room:resumed';
      roomCode: string;
      timestamp: number;
    };

export type RoomErrorCode =
  | 'INVALID_NAME'
  | 'INVALID_ROOM_CODE'
  | 'INVALID_PAYLOAD'
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'ROLE_TAKEN'
  | 'SESSION_EXPIRED'
  | 'ALREADY_IN_ROOM'
  | 'RATE_LIMITED'
  | 'INTERNAL_ERROR';

export interface CreateRoomPayload {
  playerName: string;
  role: PlayerRole;
}

export interface EnterRoomPayload {
  playerName: string;
  role: PlayerRole;
}

export interface JoinRoomPayload {
  roomCode: string;
  playerName: string;
  role?: PlayerRole;
}

export interface ReconnectRoomPayload {
  roomCode: string;
  sessionToken: string;
}

export interface LobbyStatus {
  roomCode: string;
  playerCount: number;
  maxPlayers: number;
  hasBirthdayBoy: boolean;
  friendCount: number;
  maxFriends: number;
  phase: RoomPhase;
}

export interface SessionJoinedData {
  roomCode: string;
  playerId: string;
  sessionToken: string;
  role: PlayerRole;
  snapshot: RoomSnapshot;
}

export interface RoomErrorData {
  code: RoomErrorCode;
  message: string;
}

export type RoomActionResult<T = SessionJoinedData> =
  | { ok: true; data: T }
  | { ok: false; error: RoomErrorData };

export interface LeaveRoomResult {
  ok: true;
}

export interface ServerToClientEvents {
  'room:snapshot': (snapshot: RoomSnapshot) => void;
  'lobby:status': (status: LobbyStatus) => void;
  'game:event': (event: GameEvent) => void;
  'room:error': (error: RoomErrorData) => void;
  'server:pong': (payload: { clientSentAt: number; serverTime: number }) => void;
}

export interface ClientToServerEvents {
  'room:enter': (
    payload: EnterRoomPayload,
    callback: (result: RoomActionResult<SessionJoinedData>) => void,
  ) => void;
  'room:create': (
    payload: CreateRoomPayload,
    callback: (result: RoomActionResult<SessionJoinedData>) => void,
  ) => void;
  'room:join': (
    payload: JoinRoomPayload,
    callback: (result: RoomActionResult<SessionJoinedData>) => void,
  ) => void;
  'room:reconnect': (
    payload: ReconnectRoomPayload,
    callback: (result: RoomActionResult<SessionJoinedData>) => void,
  ) => void;
  'room:leave': (callback?: (result: LeaveRoomResult) => void) => void;
  'player:input': (payload: PlayerInput) => void;
  'client:ping': (payload: { clientSentAt: number }) => void;
}
