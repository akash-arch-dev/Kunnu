import crypto from 'node:crypto';
import {
  BIRTHDAY_BOY_COLOR,
  FRIEND_COLORS,
  INPUT_BUFFER_MAX_PER_TICK,
  MAIN_ROOM_CODE,
  MAX_FRIENDS_PER_ROOM,
  MAX_PLAYERS_PER_ROOM,
  PARTY_ROOM_WORLD,
  PLAYER_COLLIDER_RADIUS,
  PLAYER_INVENTORY_MAX_SLOTS,
  PLAYER_MOVE_SPEED,
  RECONNECT_GRACE_MS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  SIMULATION_TICK_RATE,
  resolvePlayerCollisions,
  stepPlayerMovement,
  type GameEvent,
  type LobbyStatus,
  type Player,
  type PlayerInput,
  type PlayerRole,
  type PlayerSnapshot,
  type Room,
  type RoomActionResult,
  type RoomSnapshot,
  type SessionJoinedData,
  type Vec2,
} from '@shared/index.ts';

interface PendingInputState {
  queue: PlayerInput[];
  lastAcceptedSeq: number;
  lastTimestamp: number;
}

interface PlayerSessionRecord {
  roomCode: string;
  playerId: string;
  tokenHash: Buffer;
}

interface ManagedRoom extends Room {
  dirty: boolean;
  inputQueues: Map<string, PendingInputState>;
  disconnectTimers: Map<string, ReturnType<typeof setTimeout>>;
}

export interface RoomManagerOptions {
  reconnectGraceMs?: number;
  onEvent?: (roomCode: string, event: GameEvent) => void;
  onSnapshotImmediate?: (roomCode: string, snapshot: RoomSnapshot) => void;
  onLobbyChange?: (status: LobbyStatus) => void;
  now?: () => number;
}

function hashToken(token: string): Buffer {
  return crypto.createHash('sha256').update(token, 'utf8').digest();
}

function generateSessionToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

export function toPlayerSnapshot(player: Player): PlayerSnapshot {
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
      items: player.inventory.items.map((item) => ({ ...item })),
    },
    statusEffects: player.statusEffects.map((effect) => ({ ...effect })),
    connectionStatus: player.connectionStatus,
    lastProcessedInputSeq: player.lastProcessedInputSeq,
  };
}

export function toRoomSnapshot(room: Room, serverTime: number): RoomSnapshot {
  return {
    code: room.code,
    phase: room.phase,
    pausedReason: room.pausedReason,
    maxPlayers: room.maxPlayers,
    tick: room.tick,
    serverTime,
    players: Array.from(room.players.values()).map(toPlayerSnapshot),
  };
}

export class RoomManager {
  private readonly rooms = new Map<string, ManagedRoom>();
  private readonly socketToPlayer = new Map<string, { roomCode: string; playerId: string }>();
  private readonly playerToSocket = new Map<string, string>();
  private readonly sessionsByTokenHash = new Map<string, PlayerSessionRecord>();
  private readonly playerTokenHashKey = new Map<string, string>();
  private readonly reconnectGraceMs: number;
  private readonly onEvent?: (roomCode: string, event: GameEvent) => void;
  private readonly onSnapshotImmediate?: (roomCode: string, snapshot: RoomSnapshot) => void;
  private readonly onLobbyChange?: (status: LobbyStatus) => void;
  private readonly now: () => number;

  constructor(options: RoomManagerOptions = {}) {
    this.reconnectGraceMs = options.reconnectGraceMs ?? RECONNECT_GRACE_MS;
    this.onEvent = options.onEvent;
    this.onSnapshotImmediate = options.onSnapshotImmediate;
    this.onLobbyChange = options.onLobbyChange;
    this.now = options.now ?? (() => Date.now());
  }

  private emitLobbyIfMain(roomCode: string): void {
    if (roomCode === MAIN_ROOM_CODE) {
      this.onLobbyChange?.(this.getLobbyStatus(MAIN_ROOM_CODE));
    }
  }

  private generateUniqueRoomCode(): string {
    const alphabetLen = ROOM_CODE_ALPHABET.length;
    for (let attempt = 0; attempt < 256; attempt++) {
      let code = '';
      const bytes = crypto.randomBytes(ROOM_CODE_LENGTH);
      for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
        code += ROOM_CODE_ALPHABET[bytes[i] % alphabetLen];
      }
      if (!this.rooms.has(code)) {
        return code;
      }
    }
    throw new Error('Failed to generate unique room code.');
  }

  private pickSpawnPosition(room: ManagedRoom, role: PlayerRole): Vec2 {
    const spawns = PARTY_ROOM_WORLD.spawnPoints;
    const occupied = Array.from(room.players.values()).map((p) => p.position);
    if (role === 'birthday_boy' && occupied.length === 0) {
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

  private pickPlayerColor(room: ManagedRoom, role: PlayerRole): string {
    if (role === 'birthday_boy') {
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

  private countRole(room: ManagedRoom, role: PlayerRole): number {
    let count = 0;
    for (const player of room.players.values()) {
      if (player.role === role) {
        count++;
      }
    }
    return count;
  }

  private registerSession(roomCode: string, playerId: string): string {
    const token = generateSessionToken();
    const tokenHash = hashToken(token);
    const key = tokenHash.toString('hex');
    this.sessionsByTokenHash.set(key, { roomCode, playerId, tokenHash });
    this.playerTokenHashKey.set(playerId, key);
    return token;
  }

  private revokePlayerSession(playerId: string): void {
    const key = this.playerTokenHashKey.get(playerId);
    if (key) {
      this.sessionsByTokenHash.delete(key);
      this.playerTokenHashKey.delete(playerId);
    }
  }

  private createPlayerEntity(room: ManagedRoom, name: string, role: PlayerRole): Player {
    const now = this.now();
    return {
      id: crypto.randomUUID(),
      name,
      role,
      position: this.pickSpawnPosition(room, role),
      velocity: { x: 0, y: 0 },
      facing: 'down',
      animationState: 'idle',
      color: this.pickPlayerColor(room, role),
      inventory: {
        maxSlots: PLAYER_INVENTORY_MAX_SLOTS,
        items: [],
      },
      statusEffects: [],
      connectionStatus: 'connected',
      lastProcessedInputSeq: 0,
      joinedAt: now,
      disconnectedAt: null,
    };
  }

  private createRoomWithCode(
    socketId: string,
    code: string,
    playerName: string,
    role: PlayerRole,
  ): RoomActionResult<SessionJoinedData> {
    if (this.socketToPlayer.has(socketId)) {
      return {
        ok: false,
        error: { code: 'ALREADY_IN_ROOM', message: 'You are already in the room.' },
      };
    }

    const room: ManagedRoom = {
      code,
      phase: 'active',
      createdAt: this.now(),
      pausedReason: null,
      maxPlayers: MAX_PLAYERS_PER_ROOM,
      players: new Map(),
      tick: 0,
      dirty: true,
      inputQueues: new Map(),
      disconnectTimers: new Map(),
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
        snapshot,
      },
    };
  }

  createRoom(socketId: string, playerName: string, role: PlayerRole): RoomActionResult<SessionJoinedData> {
    if (this.socketToPlayer.has(socketId)) {
      return {
        ok: false,
        error: { code: 'ALREADY_IN_ROOM', message: 'You are already in a room.' },
      };
    }
    const code = this.generateUniqueRoomCode();
    return this.createRoomWithCode(socketId, code, playerName, role);
  }

  enterMainRoom(
    socketId: string,
    playerName: string,
    role: PlayerRole,
  ): RoomActionResult<SessionJoinedData> {
    if (!this.rooms.has(MAIN_ROOM_CODE)) {
      return this.createRoomWithCode(socketId, MAIN_ROOM_CODE, playerName, role);
    }
    const res = this.joinRoom(socketId, MAIN_ROOM_CODE, playerName, role);
    if (res.ok) {
      this.emitLobbyIfMain(MAIN_ROOM_CODE);
    }
    return res;
  }

  getLobbyStatus(roomCode: string = MAIN_ROOM_CODE): LobbyStatus {
    const room = this.rooms.get(roomCode.trim().toUpperCase());
    if (!room) {
      return {
        roomCode: MAIN_ROOM_CODE,
        playerCount: 0,
        maxPlayers: MAX_PLAYERS_PER_ROOM,
        hasBirthdayBoy: false,
        friendCount: 0,
        maxFriends: MAX_FRIENDS_PER_ROOM,
        phase: 'active',
      };
    }
    return {
      roomCode: room.code,
      playerCount: room.players.size,
      maxPlayers: room.maxPlayers,
      hasBirthdayBoy: this.countRole(room, 'birthday_boy') > 0,
      friendCount: this.countRole(room, 'friend'),
      maxFriends: MAX_FRIENDS_PER_ROOM,
      phase: room.phase,
    };
  }

  joinRoom(
    socketId: string,
    roomCode: string,
    playerName: string,
    requestedRole?: PlayerRole,
  ): RoomActionResult<SessionJoinedData> {
    if (this.socketToPlayer.has(socketId)) {
      return {
        ok: false,
        error: { code: 'ALREADY_IN_ROOM', message: 'You are already in a room.' },
      };
    }

    const normalizedCode = roomCode.trim().toUpperCase();
    const room = this.rooms.get(normalizedCode);
    if (!room) {
      return {
        ok: false,
        error: { code: 'ROOM_NOT_FOUND', message: 'No room found with that code.' },
      };
    }

    if (room.players.size >= room.maxPlayers) {
      return {
        ok: false,
        error: { code: 'ROOM_FULL', message: 'This room is full (4/4 players).' },
      };
    }

    const hasBirthdayBoy = this.countRole(room, 'birthday_boy') > 0;
    const friendCount = this.countRole(room, 'friend');

    let assignedRole: PlayerRole;
    if (requestedRole === 'birthday_boy') {
      if (hasBirthdayBoy) {
        return {
          ok: false,
          error: {
            code: 'ROLE_TAKEN',
            message: 'The Birthday Boy role is already taken in this room.',
          },
        };
      }
      assignedRole = 'birthday_boy';
    } else if (requestedRole === 'friend') {
      if (friendCount >= MAX_FRIENDS_PER_ROOM) {
        return {
          ok: false,
          error: {
            code: 'ROLE_TAKEN',
            message: 'All Friend slots are filled. Select Birthday Boy to join.',
          },
        };
      }
      assignedRole = 'friend';
    } else {
      // Auto-assign when caller omits explicit role preference.
      if (friendCount < MAX_FRIENDS_PER_ROOM) {
        assignedRole = 'friend';
      } else if (!hasBirthdayBoy) {
        assignedRole = 'birthday_boy';
      } else {
        return {
          ok: false,
          error: { code: 'ROOM_FULL', message: 'This room is full (4/4 players).' },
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
      type: 'player:joined',
      roomCode: room.code,
      player: playerSnap,
      timestamp: now,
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
        snapshot,
      },
    };
  }

  reconnectPlayer(
    socketId: string,
    roomCode: string,
    sessionToken: string,
  ): RoomActionResult<SessionJoinedData> {
    const normalizedCode = roomCode.trim().toUpperCase();
    const providedHash = hashToken(sessionToken);
    const key = providedHash.toString('hex');
    const record = this.sessionsByTokenHash.get(key);

    if (!record || !crypto.timingSafeEqual(record.tokenHash, providedHash)) {
      return {
        ok: false,
        error: { code: 'SESSION_EXPIRED', message: 'Your session expired. Please rejoin the room.' },
      };
    }

    if (record.roomCode !== normalizedCode) {
      return {
        ok: false,
        error: { code: 'INVALID_ROOM_CODE', message: 'Session does not match that room code.' },
      };
    }

    const room = this.rooms.get(record.roomCode);
    const player = room?.players.get(record.playerId);
    if (!room || !player) {
      this.revokePlayerSession(record.playerId);
      return {
        ok: false,
        error: { code: 'SESSION_EXPIRED', message: 'That room slot is no longer reserved.' },
      };
    }

    // Detach any stale socket bound to this player or this socket.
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

    player.connectionStatus = 'connected';
    player.disconnectedAt = null;
    player.velocity = { x: 0, y: 0 };
    player.animationState = 'idle';

    this.socketToPlayer.set(socketId, { roomCode: room.code, playerId: player.id });
    this.playerToSocket.set(player.id, socketId);
    room.dirty = true;

    const now = this.now();
    this.onEvent?.(room.code, {
      type: 'player:reconnected',
      roomCode: room.code,
      player: toPlayerSnapshot(player),
      timestamp: now,
    });

    if (player.role === 'birthday_boy' && room.phase === 'paused_birthday_boy_away') {
      room.phase = 'active';
      room.pausedReason = null;
      this.onEvent?.(room.code, {
        type: 'room:resumed',
        roomCode: room.code,
        timestamp: now,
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
        snapshot,
      },
    };
  }

  handleDisconnect(socketId: string): { roomCode: string; playerId: string } | null {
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
    player.connectionStatus = 'disconnected';
    player.disconnectedAt = now;
    player.velocity = { x: 0, y: 0 };
    player.animationState = 'idle';

    const inputState = room.inputQueues.get(player.id);
    if (inputState) {
      inputState.queue.length = 0;
    }

    room.dirty = true;

    this.onEvent?.(room.code, {
      type: 'player:disconnected',
      roomCode: room.code,
      playerId: player.id,
      playerName: player.name,
      role: player.role,
      gracePeriodMs: this.reconnectGraceMs,
      timestamp: now,
    });

    if (player.role === 'birthday_boy' && room.phase !== 'paused_birthday_boy_away') {
      room.phase = 'paused_birthday_boy_away';
      room.pausedReason = `Paused while ${player.name} (Birthday Boy) reconnects.`;
      // Clear pending movement queues while paused.
      for (const state of room.inputQueues.values()) {
        state.queue.length = 0;
      }
      this.onEvent?.(room.code, {
        type: 'room:paused',
        roomCode: room.code,
        reason: room.pausedReason,
        timestamp: now,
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

  expireDisconnectedPlayer(roomCode: string, playerId: string): void {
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
    if (!player || player.connectionStatus === 'connected') {
      return;
    }

    room.players.delete(playerId);
    room.inputQueues.delete(playerId);
    this.playerToSocket.delete(playerId);
    this.revokePlayerSession(playerId);

    const now = this.now();
    room.dirty = true;

    this.onEvent?.(room.code, {
      type: 'player:left',
      roomCode: room.code,
      playerId: player.id,
      playerName: player.name,
      timestamp: now,
    });

    if (player.role === 'birthday_boy' && room.phase === 'paused_birthday_boy_away') {
      room.phase = 'active';
      room.pausedReason = null;
      this.onEvent?.(room.code, {
        type: 'room:resumed',
        roomCode: room.code,
        timestamp: now,
      });
    }

    if (!this.cleanupRoomIfEmpty(room.code)) {
      this.onSnapshotImmediate?.(room.code, toRoomSnapshot(room, now));
    }
  }

  leaveRoom(socketId: string): { roomCode: string; playerId: string } | null {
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
        type: 'player:left',
        roomCode: room.code,
        playerId: player.id,
        playerName: player.name,
        timestamp: now,
      });

      if (player.role === 'birthday_boy' && room.phase === 'paused_birthday_boy_away') {
        room.phase = 'active';
        room.pausedReason = null;
        this.onEvent?.(room.code, {
          type: 'room:resumed',
          roomCode: room.code,
          timestamp: now,
        });
      }
    }

    room.dirty = true;
    if (!this.cleanupRoomIfEmpty(room.code)) {
      this.onSnapshotImmediate?.(room.code, toRoomSnapshot(room, now));
    }

    return binding;
  }

  private cleanupRoomIfEmpty(roomCode: string): boolean {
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

  enqueueInput(socketId: string, input: PlayerInput): boolean {
    const binding = this.socketToPlayer.get(socketId);
    if (!binding) {
      return false;
    }

    const room = this.rooms.get(binding.roomCode);
    if (!room || room.phase !== 'active') {
      return false;
    }

    const player = room.players.get(binding.playerId);
    const inputState = room.inputQueues.get(binding.playerId);
    if (!player || !inputState || player.connectionStatus !== 'connected') {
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

  tick(dtSeconds: number = 1 / SIMULATION_TICK_RATE): void {
    const clampedDt = Math.min(Math.max(dtSeconds, 0), 0.1);

    for (const room of this.rooms.values()) {
      if (room.phase !== 'active') {
        continue;
      }

      room.tick += 1;
      const bodies: Player[] = [];
      let anyMoved = false;

      for (const player of room.players.values()) {
        if (player.connectionStatus !== 'connected') {
          player.velocity = { x: 0, y: 0 };
          player.animationState = 'idle';
          continue;
        }

        const inputState = room.inputQueues.get(player.id);
        if (!inputState) {
          continue;
        }

        let processedCount = 0;
        let movedThisTick = false;

        while (inputState.queue.length > 0 && processedCount < INPUT_BUFFER_MAX_PER_TICK) {
          const input = inputState.queue.shift()!;
          const stepDt = Math.min(input.dt, 1 / SIMULATION_TICK_RATE + 0.02);
          const result = stepPlayerMovement(
            player.position,
            player.facing,
            input.moveX,
            input.moveY,
            stepDt > 0 ? stepDt : clampedDt,
            {
              speed: PLAYER_MOVE_SPEED,
              radius: PLAYER_COLLIDER_RADIUS,
            },
          );

          if (
            Math.abs(result.position.x - player.position.x) > 0.01 ||
            Math.abs(result.position.y - player.position.y) > 0.01 ||
            result.facing !== player.facing
          ) {
            movedThisTick = true;
          }

          player.position = result.position;
          player.velocity = result.velocity;
          player.facing = result.facing;
          player.animationState = result.isMoving ? 'walk' : 'idle';
          player.lastProcessedInputSeq = input.seq;
          processedCount++;
        }

        if (processedCount === 0) {
          // Stop smoothly if client stopped sending inputs (idle or packet pause).
          if (player.velocity.x !== 0 || player.velocity.y !== 0 || player.animationState !== 'idle') {
            player.velocity = { x: 0, y: 0 };
            player.animationState = 'idle';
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
          if (
            Math.abs(bodies[i].position.x - before[i].x) > 0.01 ||
            Math.abs(bodies[i].position.y - before[i].y) > 0.01
          ) {
            anyMoved = true;
          }
        }
      }

      if (anyMoved) {
        room.dirty = true;
      }
    }
  }

  collectDirtySnapshots(): RoomSnapshot[] {
    const snapshots: RoomSnapshot[] = [];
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

  getRoom(roomCode: string): Room | undefined {
    return this.rooms.get(roomCode.trim().toUpperCase());
  }

  getRoomSnapshot(roomCode: string): RoomSnapshot | null {
    const room = this.rooms.get(roomCode.trim().toUpperCase());
    return room ? toRoomSnapshot(room, this.now()) : null;
  }

  getSocketBinding(socketId: string): { roomCode: string; playerId: string } | undefined {
    return this.socketToPlayer.get(socketId);
  }

  getRoomCount(): number {
    return this.rooms.size;
  }

  destroy(): void {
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
}
