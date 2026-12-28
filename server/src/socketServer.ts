import {
  ACTION_RATE_LIMIT_PER_WINDOW,
  ACTION_RATE_WINDOW_MS,
  INPUT_RATE_LIMIT_PER_SECOND,
  INPUT_RATE_WINDOW_MS,
  SIMULATION_TICK_MS,
  SNAPSHOT_BROADCAST_MS,
  createRoomPayloadSchema,
  enterRoomPayloadSchema,
  joinRoomPayloadSchema,
  playerInputSchema,
  reconnectRoomPayloadSchema,
  type ClientToServerEvents,
  type RoomActionResult,
  type ServerToClientEvents,
  type SessionJoinedData,
} from '@shared/index.ts';
import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { SlidingWindowRateLimiter } from './rateLimiter.ts';
import { RoomManager } from './roomManager.ts';

export type TypedSocketServer = Server<ClientToServerEvents, ServerToClientEvents>;

export interface GameSocketRuntime {
  io: TypedSocketServer;
  roomManager: RoomManager;
  stop: () => Promise<void>;
}

function resolveAllowedOrigins(configuredOrigin?: string): string[] | boolean {
  const raw = configuredOrigin ?? process.env.CLIENT_ORIGIN ?? '';
  const trimmed = raw.trim();
  if (!trimmed) {
    // Allow same-origin requests and localhost dev origins.
    return true;
  }
  return trimmed
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

function safeAck<T>(
  callback: unknown,
  result: RoomActionResult<T>,
): void {
  if (typeof callback === 'function') {
    (callback as (res: RoomActionResult<T>) => void)(result);
  }
}

export function attachGameSocketServer(
  httpServer: HttpServer,
  options?: {
    reconnectGraceMs?: number;
    corsOrigin?: string;
    tickMs?: number;
    snapshotMs?: number;
  },
): GameSocketRuntime {
  const io: TypedSocketServer = new Server(httpServer, {
    cors: {
      origin: resolveAllowedOrigins(options?.corsOrigin),
      methods: ['GET', 'POST'],
      credentials: false,
    },
    maxHttpBufferSize: 16 * 1024, // 16 KB max packet size
    pingTimeout: 10_000,
    pingInterval: 5_000,
  });

  const inputLimiter = new SlidingWindowRateLimiter(
    INPUT_RATE_LIMIT_PER_SECOND,
    INPUT_RATE_WINDOW_MS,
  );
  const actionLimiter = new SlidingWindowRateLimiter(
    ACTION_RATE_LIMIT_PER_WINDOW,
    ACTION_RATE_WINDOW_MS,
  );

  const roomManager = new RoomManager({
    reconnectGraceMs: options?.reconnectGraceMs,
    onEvent: (roomCode, event) => {
      io.to(roomCode).emit('game:event', event);
      io.emit('lobby:status', roomManager.getLobbyStatus());
    },
    onSnapshotImmediate: (roomCode, snapshot) => {
      io.to(roomCode).emit('room:snapshot', snapshot);
      io.emit('lobby:status', roomManager.getLobbyStatus());
    },
    onLobbyChange: (status) => {
      io.emit('lobby:status', status);
    },
  });

  const tickMs = options?.tickMs ?? SIMULATION_TICK_MS;
  const snapshotMs = options?.snapshotMs ?? SNAPSHOT_BROADCAST_MS;

  let lastTickTime = Date.now();
  const simulationInterval = setInterval(() => {
    const now = Date.now();
    const dt = (now - lastTickTime) / 1000;
    lastTickTime = now;
    roomManager.tick(dt);
  }, tickMs);
  simulationInterval.unref?.();

  const snapshotInterval = setInterval(() => {
    const snapshots = roomManager.collectDirtySnapshots();
    for (let i = 0; i < snapshots.length; i++) {
      const snapshot = snapshots[i];
      io.to(snapshot.code).emit('room:snapshot', snapshot);
    }
  }, snapshotMs);
  snapshotInterval.unref?.();

  io.on('connection', (socket) => {
    const rateKey = socket.id;

    // Immediately send live room occupancy so join screen reflects open roles.
    socket.emit('lobby:status', roomManager.getLobbyStatus());

    socket.on('room:enter', (rawPayload, callback) => {
      if (!actionLimiter.allow(rateKey)) {
        safeAck<SessionJoinedData>(callback, {
          ok: false,
          error: { code: 'RATE_LIMITED', message: 'Too many requests. Please wait a moment.' },
        });
        return;
      }

      const parsed = enterRoomPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        const firstIssue = parsed.error.issues[0];
        const code = firstIssue?.path[0] === 'playerName' ? 'INVALID_NAME' : 'INVALID_PAYLOAD';
        safeAck<SessionJoinedData>(callback, {
          ok: false,
          error: {
            code,
            message: firstIssue?.message ?? 'Invalid player details.',
          },
        });
        return;
      }

      const result = roomManager.enterMainRoom(socket.id, parsed.data.playerName, parsed.data.role);
      if (result.ok) {
        socket.join(result.data.roomCode);
      }
      safeAck(callback, result);
      io.emit('lobby:status', roomManager.getLobbyStatus());
    });

    socket.on('room:create', (rawPayload, callback) => {
      if (!actionLimiter.allow(rateKey)) {
        safeAck<SessionJoinedData>(callback, {
          ok: false,
          error: { code: 'RATE_LIMITED', message: 'Too many requests. Please wait a moment.' },
        });
        return;
      }

      const parsed = createRoomPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        const firstIssue = parsed.error.issues[0];
        const code = firstIssue?.path[0] === 'playerName' ? 'INVALID_NAME' : 'INVALID_PAYLOAD';
        safeAck<SessionJoinedData>(callback, {
          ok: false,
          error: {
            code,
            message: firstIssue?.message ?? 'Invalid room creation details.',
          },
        });
        return;
      }

      const result = roomManager.createRoom(socket.id, parsed.data.playerName, parsed.data.role);
      if (result.ok) {
        socket.join(result.data.roomCode);
      }
      safeAck(callback, result);
    });

    socket.on('room:join', (rawPayload, callback) => {
      if (!actionLimiter.allow(rateKey)) {
        safeAck<SessionJoinedData>(callback, {
          ok: false,
          error: { code: 'RATE_LIMITED', message: 'Too many requests. Please wait a moment.' },
        });
        return;
      }

      const parsed = joinRoomPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        const firstIssue = parsed.error.issues[0];
        const field = firstIssue?.path[0];
        const code =
          field === 'playerName'
            ? 'INVALID_NAME'
            : field === 'roomCode'
              ? 'INVALID_ROOM_CODE'
              : 'INVALID_PAYLOAD';
        safeAck<SessionJoinedData>(callback, {
          ok: false,
          error: {
            code,
            message: firstIssue?.message ?? 'Invalid join details.',
          },
        });
        return;
      }

      const result = roomManager.joinRoom(
        socket.id,
        parsed.data.roomCode,
        parsed.data.playerName,
        parsed.data.role,
      );
      if (result.ok) {
        socket.join(result.data.roomCode);
      }
      safeAck(callback, result);
    });

    socket.on('room:reconnect', (rawPayload, callback) => {
      if (!actionLimiter.allow(rateKey)) {
        safeAck<SessionJoinedData>(callback, {
          ok: false,
          error: { code: 'RATE_LIMITED', message: 'Too many reconnect attempts. Please wait.' },
        });
        return;
      }

      const parsed = reconnectRoomPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck<SessionJoinedData>(callback, {
          ok: false,
          error: {
            code: 'SESSION_EXPIRED',
            message: 'Invalid reconnect session data.',
          },
        });
        return;
      }

      const result = roomManager.reconnectPlayer(
        socket.id,
        parsed.data.roomCode,
        parsed.data.sessionToken,
      );
      if (result.ok) {
        socket.join(result.data.roomCode);
      }
      safeAck(callback, result);
    });

    socket.on('room:leave', (callback) => {
      const binding = roomManager.leaveRoom(socket.id);
      if (binding) {
        socket.leave(binding.roomCode);
      }
      if (typeof callback === 'function') {
        callback({ ok: true });
      }
    });

    socket.on('player:input', (rawPayload) => {
      if (!inputLimiter.allow(rateKey)) {
        return;
      }
      const parsed = playerInputSchema.safeParse(rawPayload);
      if (!parsed.success) {
        return;
      }
      roomManager.enqueueInput(socket.id, parsed.data);
    });

    socket.on('client:ping', (rawPayload) => {
      const sentAt =
        rawPayload && typeof rawPayload === 'object' && typeof rawPayload.clientSentAt === 'number'
          ? rawPayload.clientSentAt
          : Date.now();
      socket.emit('server:pong', {
        clientSentAt: sentAt,
        serverTime: Date.now(),
      });
    });

    socket.on('disconnect', () => {
      inputLimiter.clear(rateKey);
      actionLimiter.clear(rateKey);
      roomManager.handleDisconnect(socket.id);
    });
  });

  const stop = async (): Promise<void> => {
    clearInterval(simulationInterval);
    clearInterval(snapshotInterval);
    inputLimiter.clearAll();
    actionLimiter.clearAll();
    roomManager.destroy();
    await new Promise<void>((resolve) => {
      io.close(() => resolve());
    });
  };

  return { io, roomManager, stop };
}
