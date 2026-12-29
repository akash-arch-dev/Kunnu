import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { io as createClient, type Socket } from 'socket.io-client';
import {
  BALLOON_COUNT,
  EFFECT_SLAP_STUNNED,
  PARTY_ZONES,
  RABBIT_BAND_DURATION_MS,
  SLAP_COOLDOWN_MS,
  SLAP_RANGE,
  SLAP_STUN_DURATION_MS,
  SLAP_STUN_IMMUNITY_MS,
  type ClientToServerEvents,
  type MemeMediaItem,
  type Player,
  type RabbitBandCelebrationEvent,
  type RoomActionResult,
  type ServerToClientEvents,
  type SessionJoinedData,
  type SlapEvent,
} from '@shared/index.ts';
import { createGameServer, type GameHttpServer } from '@server/httpServer.ts';
import { RoomManager } from '@server/roomManager.ts';
import { SlapSystem, selectNearestSlapCandidate } from '@server/systems/SlapSystem.ts';

type TestSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

function makePlayer(overrides: Partial<Player> & { id: string }): Player {
  return {
    name: overrides.id,
    role: 'friend',
    connectionStatus: 'connected',
    position: { x: 200, y: 200 },
    velocity: { x: 0, y: 0 },
    facing: 'down',
    animationState: 'idle',
    color: '#4ea89b',
    inventory: { maxSlots: 4, items: [] },
    statusEffects: [],
    lastProcessedInputSeq: 0,
    joinedAt: 0,
    disconnectedAt: null,
    seatId: null,
    isSitting: false,
    ...overrides,
  };
}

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
  role: 'birthday_boy' | 'friend',
): Promise<RoomActionResult<SessionJoinedData>> {
  return new Promise((resolve) => {
    socket.emit('room:join', { roomCode, playerName, role }, resolve);
  });
}

describe('SlapSystem unit tests', () => {
  it('selects nearest connected player and breaks ties deterministically by player ID', () => {
    const actor = makePlayer({ id: 'p_actor', position: { x: 100, y: 100 } });
    const tiedB = makePlayer({ id: 'p_beta', position: { x: 140, y: 100 } });
    const tiedA = makePlayer({ id: 'p_alpha', position: { x: 60, y: 100 } });
    const offline = makePlayer({
      id: 'p_000',
      position: { x: 105, y: 100 },
      connectionStatus: 'disconnected',
    });
    const tooFar = makePlayer({ id: 'p_far', position: { x: 100 + SLAP_RANGE + 2, y: 100 } });

    const picked = selectNearestSlapCandidate(actor, [actor, tiedB, tiedA, offline, tooFar]);
    expect(picked?.id).toBe('p_alpha');

    const closer = makePlayer({ id: 'p_zzz', position: { x: 120, y: 100 } });
    const pickedCloser = selectNearestSlapCandidate(actor, [actor, tiedB, tiedA, closer]);
    expect(pickedCloser?.id).toBe('p_zzz');
  });

  it('allows role-agnostic slaps, enforces range and independent per-player cooldown', () => {
    const sys = new SlapSystem({ cooldownMs: SLAP_COOLDOWN_MS, range: SLAP_RANGE, clips: [] });
    const bb = makePlayer({ id: 'bb', name: 'Kunnu', role: 'birthday_boy', position: { x: 200, y: 200 } });
    const f1 = makePlayer({ id: 'f1', name: 'Asha', role: 'friend', position: { x: 240, y: 200 } });
    const f2 = makePlayer({ id: 'f2', name: 'Dev', role: 'friend', position: { x: 255, y: 210 } });
    const far = makePlayer({ id: 'far', name: 'Riya', role: 'friend', position: { x: 400, y: 200 } });
    const players = new Map([
      [bb.id, bb],
      [f1.id, f1],
      [f2.id, f2],
      [far.id, far],
    ]);

    // Self-slap rejected
    const selfRes = sys.performSlap('MAIN', f1, players, f1.id, 1000);
    expect(selfRes.ok).toBe(false);

    // Out-of-range rejected
    const farRes = sys.performSlap('MAIN', f1, players, far.id, 1000);
    expect(farRes.ok).toBe(false);
    if (!farRes.ok) expect(farRes.error.code).toBe('OUT_OF_RANGE');

    // Friend slaps Birthday Boy
    const f1SlapsBb = sys.performSlap('MAIN', f1, players, bb.id, 1000);
    expect(f1SlapsBb.ok).toBe(true);
    if (f1SlapsBb.ok) {
      expect(f1SlapsBb.data.actorId).toBe(f1.id);
      expect(f1SlapsBb.data.targetId).toBe(bb.id);
      expect(f1SlapsBb.data.soundId).toBeNull();
    }

    // Immediate repeat by f1 hits individual cooldown
    const f1Repeat = sys.performSlap('MAIN', f1, players, f2.id, 1500);
    expect(f1Repeat.ok).toBe(false);
    if (!f1Repeat.ok) expect(f1Repeat.error.code).toBe('COOLDOWN');

    // f2 can slap immediately (no global room cooldown)
    const f2SlapsF1 = sys.performSlap('MAIN', f2, players, f1.id, 1050);
    expect(f2SlapsF1.ok).toBe(true);

    // BB can slap Friend immediately (role-agnostic)
    const bbSlapsF2 = sys.performSlap('MAIN', bb, players, f2.id, 1100);
    expect(bbSlapsF2.ok).toBe(true);

    // After cooldown expires, f1 can slap again
    const f1AfterCooldown = sys.performSlap('MAIN', f1, players, f2.id, 1000 + SLAP_COOLDOWN_MS);
    expect(f1AfterCooldown.ok).toBe(true);
  });

  it('picks random slap meme IDs without repeating immediately when multiple clips exist', () => {
    const clips: MemeMediaItem[] = [
      { id: 'meme_slap_1', title: 'Bonk', filename: 'bonk.mp3', url: '/assets/media/memes/slap/bonk.mp3', ext: '.mp3' },
      { id: 'meme_slap_2', title: 'Pow', filename: 'pow.mp3', url: '/assets/media/memes/slap/pow.mp3', ext: '.mp3' },
    ];
    const sys = new SlapSystem({ clips, rng: () => 0 });
    const first = sys.pickRandomSoundId();
    const second = sys.pickRandomSoundId();
    const third = sys.pickRandomSoundId();
    expect(first).toBe('meme_slap_1');
    expect(second).toBe('meme_slap_2');
    expect(third).toBe('meme_slap_1');

    const singleSys = new SlapSystem({ clips: [clips[0]], rng: () => 0 });
    expect(singleSys.pickRandomSoundId()).toBe('meme_slap_1');
    expect(singleSys.pickRandomSoundId()).toBe('meme_slap_1');
  });

  it('uses discovered slap meme clips by default (including hard-slap.mp3)', () => {
    const sys = new SlapSystem();
    const soundId = sys.pickRandomSoundId();
    expect(soundId).toBeTruthy();
    expect(soundId).toContain('meme_slap_');
  });

  it('applies ~300ms stun on first slap and prevents stun-lock while still firing rapid slaps', () => {
    const clips: MemeMediaItem[] = [
      { id: 'meme_slap_hard_slap', title: 'Hard Slap', filename: 'hard-slap.mp3', url: '/assets/media/memes/slap/hard-slap.mp3', ext: '.mp3' },
    ];
    const sys = new SlapSystem({ clips });
    const victim = makePlayer({ id: 'v', position: { x: 200, y: 200 } });
    const a1 = makePlayer({ id: 'a1', position: { x: 230, y: 200 } });
    const a2 = makePlayer({ id: 'a2', position: { x: 170, y: 200 } });
    const players = new Map([
      [victim.id, victim],
      [a1.id, a1],
      [a2.id, a2],
    ]);

    const t0 = 5_000;
    const first = sys.performSlap('MAIN', a1, players, victim.id, t0);
    expect(first.ok).toBe(true);
    if (first.ok) {
      expect(first.data.soundId).toBe('meme_slap_hard_slap');
      expect(first.data.stunApplied).toBe(true);
      expect(first.data.stunDurationMs).toBe(SLAP_STUN_DURATION_MS);
    }
    expect(victim.stunnedUntil).toBe(t0 + SLAP_STUN_DURATION_MS);
    expect(victim.statusEffects.some((e) => e.effectType === EFFECT_SLAP_STUNNED)).toBe(true);

    // Second attacker slaps victim immediately within immunity window:
    // MUST still succeed and return soundId, MUST NOT extend stun.
    const t1 = t0 + 150;
    const rapid = sys.performSlap('MAIN', a2, players, victim.id, t1);
    expect(rapid.ok).toBe(true);
    if (rapid.ok) {
      expect(rapid.data.soundId).toBe('meme_slap_hard_slap');
      expect(rapid.data.stunApplied).toBe(false);
      expect(rapid.data.stunDurationMs).toBe(0);
    }
    expect(victim.stunnedUntil).toBe(t0 + SLAP_STUN_DURATION_MS);

    // Once immunity expires, stun can be applied again
    const t2 = t0 + SLAP_STUN_IMMUNITY_MS;
    const later = sys.performSlap('MAIN', a2, players, victim.id, t2);
    expect(later.ok).toBe(false); // a2 is still on 1.5s individual cooldown
    const t3 = t0 + Math.max(SLAP_STUN_IMMUNITY_MS, SLAP_COOLDOWN_MS);
    const afterImmunity = sys.performSlap('MAIN', a1, players, victim.id, t3);
    expect(afterImmunity.ok).toBe(true);
    if (afterImmunity.ok) {
      expect(afterImmunity.data.stunApplied).toBe(true);
      expect(afterImmunity.data.stunDurationMs).toBe(SLAP_STUN_DURATION_MS);
    }
    expect(victim.stunnedUntil).toBe(t3 + SLAP_STUN_DURATION_MS);
  });
});

describe('RoomManager rabbit dance-band celebration', () => {
  it('triggers strictly once per valid Birthday Boy cake cut and expires cleanly', () => {
    let fakeNow = 10_000;
    const bandEvents: RabbitBandCelebrationEvent[] = [];
    const manager = new RoomManager({
      forcedKeyBalloonIndex: 0,
      now: () => fakeNow,
      onRabbitBand: (_roomCode, event) => bandEvents.push(event),
    });

    const bbJoin = manager.createRoom('s_bb', 'Kunnu', 'birthday_boy');
    expect(bbJoin.ok).toBe(true);
    if (!bbJoin.ok) return;

    const friendJoin = manager.joinRoom('s_f', bbJoin.data.roomCode, 'Asha', 'friend');
    expect(friendJoin.ok).toBe(true);
    if (!friendJoin.ok) return;

    // Teleport helper via direct room lookup is avoided; move via public API or pop balloon in range.
    const snap = manager.getRoomSnapshot(bbJoin.data.roomCode);
    expect(snap?.balloons.items).toHaveLength(BALLOON_COUNT);
    expect(snap?.activeRabbitBand).toBeNull();

    // Friend cannot cut the cake
    const friendCut = manager.cutCake('s_f');
    expect(friendCut.ok).toBe(false);
    expect(bandEvents).toHaveLength(0);

    // Locked cake cannot trigger rabbit band
    const lockedCut = manager.cutCake('s_bb');
    expect(lockedCut.ok).toBe(false);
    expect(bandEvents).toHaveLength(0);

    // Move BB to key balloon (index 0) and pop it
    const keyBalloon = snap!.balloons.items[0];
    const room = manager['rooms'].get(bbJoin.data.roomCode)!;
    const bbPlayer = room.players.get(bbJoin.data.playerId)!;
    bbPlayer.position = { ...keyBalloon.position };
    const popRes = manager.popBalloon('s_bb', keyBalloon.id);
    expect(popRes.ok).toBe(true);

    // Move BB to cake table, unlock, and cut
    bbPlayer.position = { ...PARTY_ZONES.cake_area.center };
    const unlockRes = manager.unlockCake('s_bb');
    expect(unlockRes.ok).toBe(true);
    expect(bandEvents).toHaveLength(0);

    const cutRes = manager.cutCake('s_bb');
    expect(cutRes.ok).toBe(true);
    expect(bandEvents).toHaveLength(1);
    expect(bandEvents[0].celebrationId).toBeTruthy();
    expect(bandEvents[0].durationMs).toBe(RABBIT_BAND_DURATION_MS);
    expect(bandEvents[0].tableOrigin).toBeTruthy();
    expect(['stems', 'arrangement', 'none']).toContain(bandEvents[0].audioMode);
    expect(bandEvents[0].stems).toBeDefined();

    // Duplicate cut attempt must NOT trigger a second celebration
    const dupCut = manager.cutCake('s_bb');
    expect(dupCut.ok).toBe(false);
    expect(bandEvents).toHaveLength(1);

    // Active rabbit band is exposed in snapshot during duration
    const midSnap = manager.getRoomSnapshot(bbJoin.data.roomCode);
    expect(midSnap?.activeRabbitBand?.celebrationId).toBe(bandEvents[0].celebrationId);

    // Expires cleanly after durationMs
    fakeNow += RABBIT_BAND_DURATION_MS + 100;
    const afterSnap = manager.getRoomSnapshot(bbJoin.data.roomCode);
    expect(afterSnap?.activeRabbitBand).toBeNull();
  });
});

describe('Socket.IO slap & rabbit band integration', () => {
  let server: GameHttpServer;
  let url: string;
  const sockets: TestSocket[] = [];

  beforeEach(async () => {
    server = createGameServer({ reconnectGraceMs: 2500 });
    const port = await server.listen(0, '127.0.0.1');
    url = `http://127.0.0.1:${port}`;
  });

  afterEach(async () => {
    for (const socket of sockets) {
      socket.disconnect();
    }
    sockets.length = 0;
    await server.close();
  });

  it('broadcasts player:slapped to room players when two players are within slap range', async () => {
    const bb = await connectSocket(url);
    const friend = await connectSocket(url);
    sockets.push(bb, friend);

    const created = await emitCreate(bb, 'Kunnu', 'birthday_boy');
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const joined = await emitJoin(friend, created.data.roomCode, 'Asha', 'friend');
    expect(joined.ok).toBe(true);
    if (!joined.ok) return;

    // Move both players to exact same spawn zone spot via RoomManager for deterministic proximity test
    const room = server.socketRuntime.roomManager['rooms'].get(created.data.roomCode)!;
    const bbPlayer = room.players.get(created.data.playerId)!;
    const friendPlayer = room.players.get(joined.data.playerId)!;
    bbPlayer.position = { x: 400, y: 360 };
    friendPlayer.position = { x: 440, y: 360 };

    const receivedByBb = new Promise<SlapEvent>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('BB did not receive player:slapped')), 3000);
      bb.once('player:slapped', (evt) => {
        clearTimeout(t);
        resolve(evt);
      });
    });

    const receivedByFriend = new Promise<SlapEvent>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Friend did not receive player:slapped')), 3000);
      friend.once('player:slapped', (evt) => {
        clearTimeout(t);
        resolve(evt);
      });
    });

    const ack = await new Promise<RoomActionResult<SlapEvent>>((resolve) => {
      friend.emit('player:slap', { targetPlayerId: created.data.playerId }, resolve);
    });
    expect(ack.ok).toBe(true);

    const [bbEvt, friendEvt] = await Promise.all([receivedByBb, receivedByFriend]);
    expect(bbEvt.actorId).toBe(joined.data.playerId);
    expect(bbEvt.targetId).toBe(created.data.playerId);
    expect(friendEvt.slapId).toBe(bbEvt.slapId);
  });

  it('broadcasts cake:rabbit_band strictly once when Birthday Boy cuts unlocked cake', async () => {
    const bb = await connectSocket(url);
    const friend = await connectSocket(url);
    sockets.push(bb, friend);

    const created = await emitCreate(bb, 'Kunnu', 'birthday_boy');
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const joined = await emitJoin(friend, created.data.roomCode, 'Asha', 'friend');
    expect(joined.ok).toBe(true);
    if (!joined.ok) return;

    const room = server.socketRuntime.roomManager['rooms'].get(created.data.roomCode)!;
    const bbPlayer = room.players.get(created.data.playerId)!;
    const keyBalloon = room.balloons['balloons'].find((b) => b.hasKey)!;
    bbPlayer.position = { ...keyBalloon.position };

    await new Promise<void>((resolve) => {
      bb.emit('balloon:pop', { balloonId: keyBalloon.id }, () => resolve());
    });

    bbPlayer.position = { ...PARTY_ZONES.cake_area.center };
    await new Promise<void>((resolve) => {
      bb.emit('cake:unlock', {}, () => resolve());
    });

    const bandReceived = new Promise<RabbitBandCelebrationEvent>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Friend did not receive cake:rabbit_band')), 3000);
      friend.once('cake:rabbit_band', (evt) => {
        clearTimeout(t);
        resolve(evt);
      });
    });

    const cutAck = await new Promise<RoomActionResult<unknown>>((resolve) => {
      bb.emit('cake:cut', {}, resolve);
    });
    expect(cutAck.ok).toBe(true);

    const bandEvt = await bandReceived;
    expect(bandEvt.cutById).toBe(created.data.playerId);
    expect(bandEvt.durationMs).toBe(RABBIT_BAND_DURATION_MS);
    expect(bandEvt.tableOrigin).toBeTruthy();
    expect(['stems', 'arrangement', 'none']).toContain(bandEvt.audioMode);
  });
});
