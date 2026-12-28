import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { io as createClient, type Socket } from 'socket.io-client';
import type {
  ClientToServerEvents,
  RoomActionResult,
  RoomSnapshot,
  ServerToClientEvents,
  SessionJoinedData,
} from '@shared/index.ts';
import { createGameServer, type GameHttpServer } from '@server/httpServer.ts';

type TestSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

function connectSocket(url: string): Promise<TestSocket> {
  return new Promise((resolve, reject) => {
    const socket: TestSocket = createClient(url, {
      transports: ['websocket'],
      reconnection: false,
      timeout: 5000,
    });
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
}

function waitForSnapshot(
  socket: TestSocket,
  predicate: (snapshot: RoomSnapshot) => boolean,
  timeoutMs = 4000,
): Promise<RoomSnapshot> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off('room:snapshot', onSnap);
      reject(new Error('Timed out waiting for matching room snapshot.'));
    }, timeoutMs);
    const onSnap = (snapshot: RoomSnapshot) => {
      if (predicate(snapshot)) {
        clearTimeout(timer);
        socket.off('room:snapshot', onSnap);
        resolve(snapshot);
      }
    };
    socket.on('room:snapshot', onSnap);
  });
}

function emitCreate(
  socket: TestSocket,
  playerName: string,
  role: 'birthday_boy' | 'friend',
): Promise<RoomActionResult<SessionJoinedData>> {
  return new Promise((resolve) => {
    socket.emit('room:create', { playerName, role }, resolve);
  });
}

function emitJoin(
  socket: TestSocket,
  roomCode: string,
  playerName: string,
  role?: 'birthday_boy' | 'friend',
): Promise<RoomActionResult<SessionJoinedData>> {
  return new Promise((resolve) => {
    socket.emit('room:join', { roomCode, playerName, role }, resolve);
  });
}

function emitReconnect(
  socket: TestSocket,
  roomCode: string,
  sessionToken: string,
): Promise<RoomActionResult<SessionJoinedData>> {
  return new Promise((resolve) => {
    socket.emit('room:reconnect', { roomCode, sessionToken }, resolve);
  });
}

describe('Socket.IO multiplayer integration', () => {
  let server: GameHttpServer;
  let url: string;
  let clients: TestSocket[] = [];

  beforeEach(async () => {
    clients = [];
    server = createGameServer({ reconnectGraceMs: 2500 });
    const port = await server.listen(0, '127.0.0.1');
    url = `http://127.0.0.1:${port}`;
  });

  afterEach(async () => {
    for (const c of clients) {
      c.disconnect();
    }
    await server.close();
  });

  it('supports 4 players in one room, synchronizes movement, rejects 5th, and handles BB reconnect', async () => {
    const c1 = await connectSocket(url);
    const c2 = await connectSocket(url);
    const c3 = await connectSocket(url);
    const c4 = await connectSocket(url);
    const c5 = await connectSocket(url);
    clients.push(c1, c2, c3, c4, c5);

    const created = await emitCreate(c1, 'Host', 'birthday_boy');
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const roomCode = created.data.roomCode;

    // Duplicate Birthday Boy rejected
    const dupBb = await emitJoin(c2, roomCode, 'Other', 'birthday_boy');
    expect(dupBb.ok).toBe(false);
    if (!dupBb.ok) expect(dupBb.error.code).toBe('ROLE_TAKEN');

    // Join 3 Friends
    const j2 = await emitJoin(c2, roomCode, 'Ben', 'friend');
    const j3 = await emitJoin(c3, roomCode, 'Chloe', 'friend');
    const j4 = await emitJoin(c4, roomCode, 'Dev', 'friend');
    expect(j2.ok && j3.ok && j4.ok).toBe(true);
    if (!j2.ok || !j3.ok || !j4.ok) return;

    // 5th player rejected
    const full = await emitJoin(c5, roomCode, 'Fifth', 'friend');
    expect(full.ok).toBe(false);
    if (!full.ok) expect(full.error.code).toBe('ROOM_FULL');

    // Synchronized movement: Host moves right and Friend 2 observes the updated position.
    const startX = created.data.snapshot.players[0].position.x;
    const movePromise = waitForSnapshot(c2, (snap) => {
      const host = snap.players.find((p) => p.id === created.data.playerId);
      return Boolean(host && host.position.x > startX + 10);
    });

    for (let seq = 1; seq <= 6; seq++) {
      c1.emit('player:input', {
        seq,
        moveX: 1,
        moveY: 0,
        dt: 1 / 30,
        timestamp: Date.now(),
      });
    }

    const syncedSnap = await movePromise;
    expect(syncedSnap.players).toHaveLength(4);
    const syncedHost = syncedSnap.players.find((p) => p.id === created.data.playerId)!;
    expect(syncedHost.position.x).toBeGreaterThan(startX + 10);

    // Birthday Boy disconnects -> room pauses for remaining friends
    const pausedPromise = waitForSnapshot(
      c2,
      (snap) => snap.phase === 'paused_birthday_boy_away',
    );
    c1.disconnect();
    const pausedSnap = await pausedPromise;
    expect(pausedSnap.phase).toBe('paused_birthday_boy_away');

    // Reconnect Birthday Boy using session token -> room resumes & keeps exact slot
    const c1Rejoined = await connectSocket(url);
    clients.push(c1Rejoined);
    const resumedPromise = waitForSnapshot(c2, (snap) => snap.phase === 'active');
    const restored = await emitReconnect(c1Rejoined, roomCode, created.data.sessionToken);
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    expect(restored.data.playerId).toBe(created.data.playerId);
    expect(restored.data.role).toBe('birthday_boy');
    await resumedPromise;

    // Leave all clients -> room automatically cleaned up
    await new Promise<void>((resolve) => c1Rejoined.emit('room:leave', () => resolve()));
    await new Promise<void>((resolve) => c2.emit('room:leave', () => resolve()));
    await new Promise<void>((resolve) => c3.emit('room:leave', () => resolve()));
    await new Promise<void>((resolve) => c4.emit('room:leave', () => resolve()));
    expect(server.socketRuntime.roomManager.getRoomCount()).toBe(0);
  });

  it('broadcasts live lobby:status and places players in one shared room via room:enter', async () => {
    const c1 = await connectSocket(url);
    const c2 = await connectSocket(url);
    clients.push(c1, c2);

    const lobbyUpdate = new Promise<{ playerCount: number; hasBirthdayBoy: boolean }>((resolve) => {
      c2.on('lobby:status', (status) => {
        if (status.playerCount === 1 && status.hasBirthdayBoy) {
          resolve(status);
        }
      });
    });

    const enter1 = await new Promise<RoomActionResult<SessionJoinedData>>((resolve) => {
      c1.emit('room:enter', { playerName: 'Maya', role: 'birthday_boy' }, resolve);
    });
    expect(enter1.ok).toBe(true);
    if (!enter1.ok) return;

    const status = await lobbyUpdate;
    expect(status.playerCount).toBe(1);
    expect(status.hasBirthdayBoy).toBe(true);

    const enter2 = await new Promise<RoomActionResult<SessionJoinedData>>((resolve) => {
      c2.emit('room:enter', { playerName: 'Sam', role: 'friend' }, resolve);
    });
    expect(enter2.ok).toBe(true);
    if (!enter2.ok) return;
    expect(enter2.data.roomCode).toBe(enter1.data.roomCode);
    expect(enter2.data.snapshot.players).toHaveLength(2);
  });
});
