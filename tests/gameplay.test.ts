import { afterEach, describe, expect, it } from 'vitest';
import {
  BALLOON_COUNT,
  CAKE_KNOCKBACK_MAX_VELOCITY,
  CAKE_SLICE_COUNT,
  CAKE_STUN_DURATION_MS,
  COOLDOWN_EMOTE_MS,
  COOLDOWN_THROW_MS,
  DJ_TRACKS,
  EFFECT_CAKE_FED,
  EFFECT_CAKE_HIT,
  EFFECT_CAKE_SMEARED,
  EFFECT_CAKE_STUNNED,
  ITEM_TYPE_CAKE_SLICE,
  ITEM_TYPE_GOLDEN_KEY,
  PARTY_ZONES,
  PLAYABLE_BOUNDS,
  PLAYER_COLLIDER_RADIUS,
  getBanquetCandleAnchors,
  getFireplaceAnchor,
  getWindowAnchor,
  isRoomInCompleteDarkness,
  tvControlPayloadSchema,
  type PartyFinaleEvent,
} from '@shared/index.ts';
import { RoomManager } from '@server/roomManager.ts';

describe('Birthday Party Room v0.2/v0.3/v1.0 gameplay systems', () => {
  const managers: RoomManager[] = [];

  const createManager = (options?: ConstructorParameters<typeof RoomManager>[0]) => {
    const manager = new RoomManager(options);
    managers.push(manager);
    return manager;
  };

  afterEach(() => {
    while (managers.length > 0) {
      managers.pop()?.destroy();
    }
  });

  function placePlayer(manager: RoomManager, roomCode: string, playerId: string, x: number, y: number) {
    const room = manager.getRoom(roomCode)!;
    const player = room.players.get(playerId)!;
    player.position.x = x;
    player.position.y = y;
  }

  it('cycles DJ playback across all 4 tracks (3 synth + uploaded MP3) with monotonic revision', () => {
    let clock = 1_000_000;
    const manager = createManager({ now: () => clock });
    const bb = manager.createRoom('s-bb', 'Maya', 'birthday_boy');
    if (!bb.ok) throw new Error('create failed');
    const code = bb.data.roomCode;

    // Out of range rejected
    placePlayer(manager, code, bb.data.playerId, 1400, 800);
    expect(manager.controlDj('s-bb', 'play').ok).toBe(false);

    // Move to DJ corner
    placePlayer(manager, code, bb.data.playerId, PARTY_ZONES.dj_corner.center.x, PARTY_ZONES.dj_corner.center.y);
    const played = manager.controlDj('s-bb', 'play');
    expect(played.ok).toBe(true);
    if (!played.ok) return;
    expect(played.data.isPlaying).toBe(true);
    expect(played.data.revision).toBe(1);
    expect(DJ_TRACKS.length).toBeGreaterThanOrEqual(4);
    expect(DJ_TRACKS.some((t) => t.source === 'audio')).toBe(true);
    expect(played.data.trackId).toBe(DJ_TRACKS[0].id);

    clock += 2500;
    const paused = manager.controlDj('s-bb', 'pause');
    expect(paused.ok).toBe(true);
    if (!paused.ok) return;
    expect(paused.data.isPlaying).toBe(false);
    expect(paused.data.pausedPositionMs).toBe(2500);
    expect(paused.data.revision).toBe(2);

    // Cycle forward through all tracks and wrap back to 0
    for (let i = 1; i <= DJ_TRACKS.length; i++) {
      clock += 300;
      const next = manager.controlDj('s-bb', 'next');
      expect(next.ok).toBe(true);
      if (next.ok) {
        expect(next.data.trackIndex).toBe(i % DJ_TRACKS.length);
      }
    }

    // Previous wraps cleanly to last track
    clock += 300;
    const prev = manager.controlDj('s-bb', 'prev');
    expect(prev.ok).toBe(true);
    if (prev.ok) {
      expect(prev.data.trackIndex).toBe(DJ_TRACKS.length - 1);
    }

    // Select specific track by ID, reject unknown trackId
    clock += 300;
    const selected = manager.controlDj('s-bb', 'select', undefined, DJ_TRACKS[1].id);
    expect(selected.ok).toBe(true);
    if (selected.ok) {
      expect(selected.data.trackId).toBe(DJ_TRACKS[1].id);
    }
    clock += 300;
    expect(manager.controlDj('s-bb', 'select', undefined, 'does_not_exist').ok).toBe(false);
  });

  it('switches room lighting between normal, party, and natural modes near DJ', () => {
    let clock = 2_000_000;
    const events: string[] = [];
    const manager = createManager({
      now: () => clock,
      onEvent: (_code, event) => {
        if (event.type === 'lighting:updated') {
          events.push(event.lightingMode);
        }
      },
    });
    const host = manager.createRoom('s-host', 'Kunnu', 'birthday_boy');
    if (!host.ok) throw new Error('create failed');
    const code = host.data.roomCode;
    expect(host.data.snapshot.dj.lightingMode).toBe('normal');

    // Out of range rejected
    placePlayer(manager, code, host.data.playerId, 1400, 800);
    expect(manager.controlDj('s-host', 'set_lighting', undefined, undefined, 'party').ok).toBe(false);

    // Move to DJ corner
    placePlayer(manager, code, host.data.playerId, PARTY_ZONES.dj_corner.center.x, PARTY_ZONES.dj_corner.center.y);

    const party = manager.controlDj('s-host', 'set_lighting', undefined, undefined, 'party');
    expect(party.ok).toBe(true);
    if (party.ok) expect(party.data.lightingMode).toBe('party');

    clock += 300;
    const natural = manager.controlDj('s-host', 'set_lighting', undefined, undefined, 'natural');
    expect(natural.ok).toBe(true);
    if (natural.ok) expect(natural.data.lightingMode).toBe('natural');

    clock += 300;
    const normal = manager.controlDj('s-host', 'set_lighting', undefined, undefined, 'normal');
    expect(normal.ok).toBe(true);
    if (normal.ok) expect(normal.data.lightingMode).toBe('normal');

    expect(events).toEqual(['party', 'natural', 'normal']);
  });

  it('spawns 12 unique balloons, keeps keyBalloonId private, and delivers key even if BB joins later', () => {
    let clock = 500_000;
    const manager = createManager({ now: () => clock, forcedKeyBalloonIndex: 3 });

    // Friend joins FIRST before Birthday Boy exists!
    const f = manager.createRoom('s-f', 'Sam', 'friend');
    if (!f.ok) throw new Error('create failed');
    const code = f.data.roomCode;

    const snap = f.data.snapshot;
    expect(snap.balloons.items).toHaveLength(BALLOON_COUNT);
    const uniqueIds = new Set(snap.balloons.items.map((b) => b.id));
    expect(uniqueIds.size).toBe(BALLOON_COUNT);
    // Secret key balloon ID must NEVER leak in public snapshot
    expect('keyBalloonId' in snap.balloons).toBe(false);

    const keyBalloon = snap.balloons.items[3];
    expect(manager.getSecretKeyBalloonIdForTest(code)).toBe(keyBalloon.id);

    // Pop key balloon as Friend while Birthday Boy has not joined yet
    placePlayer(manager, code, f.data.playerId, keyBalloon.position.x, keyBalloon.position.y);
    const popped = manager.popBalloon('s-f', keyBalloon.id);
    expect(popped.ok).toBe(true);
    if (!popped.ok) return;
    expect(popped.data.containedKey).toBe(true);
    expect(popped.data.keyPendingForBirthdayBoy).toBe(true);
    expect(popped.data.keyHolderId).toBeNull();

    // Double pop rejected
    clock += 500;
    expect(manager.popBalloon('s-f', keyBalloon.id).ok).toBe(false);

    // Birthday Boy joins later and automatically receives the pending golden key!
    const bb = manager.joinRoom('s-bb', code, 'Maya', 'birthday_boy');
    expect(bb.ok).toBe(true);
    if (!bb.ok) return;
    const bbSnap = bb.data.snapshot.players.find((p) => p.id === bb.data.playerId)!;
    expect(bbSnap.inventory.items.some((i) => i.itemType === ITEM_TYPE_GOLDEN_KEY)).toBe(true);
    expect(bb.data.snapshot.balloons.keyPendingForBirthdayBoy).toBe(false);
    expect(bb.data.snapshot.balloons.keyHolderId).toBe(bb.data.playerId);
  });

  it('enforces full cake lifecycle: unauthorized/duplicate unlock rejected, cut once into 4 slices, feed & smear', () => {
    let clock = 700_000;
    const finales: PartyFinaleEvent[] = [];
    const manager = createManager({
      now: () => clock,
      forcedKeyBalloonIndex: 0,
      onFinale: (_code, ev) => finales.push(ev),
    });

    const bb = manager.createRoom('s-bb', 'Maya', 'birthday_boy');
    if (!bb.ok) throw new Error('create bb failed');
    const code = bb.data.roomCode;
    const fr = manager.joinRoom('s-fr', code, 'Sam', 'friend');
    if (!fr.ok) throw new Error('join fr failed');

    const keyBalloon = bb.data.snapshot.balloons.items[0];
    placePlayer(manager, code, fr.data.playerId, keyBalloon.position.x, keyBalloon.position.y);
    expect(manager.popBalloon('s-fr', keyBalloon.id).ok).toBe(true);

    // Move both to cake area
    placePlayer(manager, code, bb.data.playerId, PARTY_ZONES.cake_area.center.x, PARTY_ZONES.cake_area.center.y);
    placePlayer(manager, code, fr.data.playerId, PARTY_ZONES.cake_area.center.x + 24, PARTY_ZONES.cake_area.center.y);

    // Friend cannot unlock or cut
    expect(manager.unlockCake('s-fr').ok).toBe(false);
    expect(manager.cutCake('s-bb').ok).toBe(false); // Still locked

    // Birthday Boy unlocks (consumes golden key)
    const unlock = manager.unlockCake('s-bb');
    expect(unlock.ok).toBe(true);
    const afterUnlock = manager.getRoomSnapshot(code)!;
    expect(afterUnlock.cake.lockState).toBe('unlocked');
    expect(
      afterUnlock.players
        .find((p) => p.id === bb.data.playerId)!
        .inventory.items.some((i) => i.itemType === ITEM_TYPE_GOLDEN_KEY),
    ).toBe(false);

    // Duplicate unlock rejected
    clock += 400;
    expect(manager.unlockCake('s-bb').ok).toBe(false);

    // Cut once into 4 distinct slices
    const cut = manager.cutCake('s-bb');
    expect(cut.ok).toBe(true);
    if (!cut.ok) return;
    expect(cut.data.cake.slices).toHaveLength(CAKE_SLICE_COUNT);
    expect(new Set(cut.data.cake.slices.map((s) => s.id)).size).toBe(CAKE_SLICE_COUNT);

    // Second cut rejected
    clock += 400;
    expect(manager.cutCake('s-bb').ok).toBe(false);

    // Friend picks up slice 0
    const slice0 = cut.data.cake.slices[0].id;
    const picked = manager.pickupCakeSlice('s-fr', slice0);
    expect(picked.ok).toBe(true);
    // Picking same slice again rejected
    clock += 400;
    expect(manager.pickupCakeSlice('s-bb', slice0).ok).toBe(false);

    // Friend smears frosting onto Birthday Boy
    const smear = manager.smearCakeSlice('s-fr');
    expect(smear.ok).toBe(true);
    const bbAfterSmear = manager.getRoomSnapshot(code)!.players.find((p) => p.id === bb.data.playerId)!;
    expect(bbAfterSmear.statusEffects.some((e) => e.effectType === EFFECT_CAKE_SMEARED)).toBe(true);

    // Birthday Boy takes slice 1 and feeds Friend
    clock += 400;
    const slice1 = cut.data.cake.slices[1].id;
    expect(manager.pickupCakeSlice('s-bb', slice1).ok).toBe(true);
    const bbHolding = manager.getRoomSnapshot(code)!.players.find((p) => p.id === bb.data.playerId)!;
    expect(bbHolding.inventory.items.some((i) => i.itemType === ITEM_TYPE_CAKE_SLICE)).toBe(true);

    clock += 400;
    const feed = manager.feedCakeSlice('s-bb', fr.data.playerId);
    expect(feed.ok).toBe(true);
    const frAfterFeed = manager.getRoomSnapshot(code)!.players.find((p) => p.id === fr.data.playerId)!;
    expect(frAfterFeed.statusEffects.some((e) => e.effectType === EFFECT_CAKE_FED)).toBe(true);

    // Birthday Boy cannot smear another player
    clock += 400;
    expect(manager.pickupCakeSlice('s-bb', cut.data.cake.slices[2].id).ok).toBe(true);
    clock += 400;
    expect(manager.smearCakeSlice('s-bb').ok).toBe(false);

    // Gift privacy + open triggers finale since cake is already cut!
    placePlayer(manager, code, fr.data.playerId, PARTY_ZONES.gift_corner.center.x, PARTY_ZONES.gift_corner.center.y);
    const giftRes = manager.sendGift('s-fr', 'Happy birthday Maya!');
    expect(giftRes.ok).toBe(true);
    if (!giftRes.ok) return;
    expect(giftRes.data.message).toBeUndefined(); // Private while unopened

    // Friend cannot open gifts
    expect(manager.openGift('s-fr', giftRes.data.id).ok).toBe(false);

    // Unopened message omitted from room snapshots
    const publicGift = manager.getRoomSnapshot(code)!.gifts[0];
    expect(publicGift.opened).toBe(false);
    expect(publicGift.message).toBeUndefined();

    // Birthday Boy opens gift -> message revealed & Finale triggered!
    const opened = manager.openGift('s-bb', giftRes.data.id);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.data.gift.message).toBe('Happy birthday Maya!');
    expect(finales).toHaveLength(1);
    expect(manager.getRoomSnapshot(code)!.finaleTriggeredAt).not.toBeNull();
  });

  it('spawns cake-ball projectiles and applies frosting cake_hit effect on collision', () => {
    let clock = 900_000;
    const manager = createManager({ now: () => clock });
    const bb = manager.createRoom('s-bb', 'Maya', 'birthday_boy');
    if (!bb.ok) throw new Error('create failed');
    const code = bb.data.roomCode;
    const fr = manager.joinRoom('s-fr', code, 'Sam', 'friend');
    if (!fr.ok) throw new Error('join failed');

    placePlayer(manager, code, fr.data.playerId, 600, 600);
    placePlayer(manager, code, bb.data.playerId, 670, 600);

    const thrown = manager.throwCakeBall('s-fr', 1, 0);
    expect(thrown.ok).toBe(true);

    // Step simulation ticks so the cake ball flies into the Birthday Boy
    for (let i = 0; i < 10; i++) {
      clock += 34;
      manager.tick(1 / 30);
    }

    const bbSnap = manager.getRoomSnapshot(code)!.players.find((p) => p.id === bb.data.playerId)!;
    expect(bbSnap.statusEffects.some((e) => e.effectType === EFFECT_CAKE_HIT)).toBe(true);
  });

  it('ignores duplicate idempotency eventId and enforces action cooldowns', () => {
    let clock = 1_200_000;
    const manager = createManager({ now: () => clock });
    const bb = manager.createRoom('s-bb', 'Maya', 'birthday_boy');
    if (!bb.ok) throw new Error('create failed');
    const code = bb.data.roomCode;

    placePlayer(manager, code, bb.data.playerId, PARTY_ZONES.dj_corner.center.x, PARTY_ZONES.dj_corner.center.y);
    expect(manager.controlDj('s-bb', 'play', 'evt-dj-1').ok).toBe(true);
    clock += 500;
    // Same eventId is idempotent: returns current state without mutating revision or playback
    const replay = manager.controlDj('s-bb', 'pause', 'evt-dj-1');
    expect(replay.ok).toBe(true);
    if (replay.ok) {
      expect(replay.data.revision).toBe(1);
      expect(replay.data.isPlaying).toBe(true);
    }
    // New eventId applies, immediate follow-up blocked by cooldown
    const pauseRes = manager.controlDj('s-bb', 'pause', 'evt-dj-2');
    expect(pauseRes.ok).toBe(true);
    expect(manager.controlDj('s-bb', 'next', 'evt-dj-3').ok).toBe(false);
  });

  it('enforces exact 200ms cake stun, knockback velocity cap, wall clamping, no self-hit, and 800ms cooldown', () => {
    let clock = 2_000_000;
    const hitEvents: Array<{ stunDurationMs: number; knockbackVelocity: { x: number; y: number } }> = [];
    const manager = createManager({
      now: () => clock,
      onCakeBallHit: (_code, evt) => hitEvents.push(evt),
    });
    const bb = manager.createRoom('s-bb', 'Kunnu', 'birthday_boy');
    if (!bb.ok) throw new Error('create failed');
    const code = bb.data.roomCode;
    const fr = manager.joinRoom('s-fr', code, 'Sam', 'friend');
    if (!fr.ok) throw new Error('join failed');

    // Place friend and BB in open central floor
    placePlayer(manager, code, fr.data.playerId, 600, 620);
    placePlayer(manager, code, bb.data.playerId, 660, 620);

    // Throw hits BB
    expect(manager.throwCakeBall('s-fr', 1, 0).ok).toBe(true);
    // Cooldown enforced strictly at 800ms
    clock += COOLDOWN_THROW_MS - 100;
    expect(manager.throwCakeBall('s-fr', 1, 0).ok).toBe(false);
    clock += 100;

    // Drain the first projectile before resetting positions for the stun-window test
    for (let i = 0; i < 15; i++) {
      clock += 20;
      manager.tick(0.02);
    }
    clock += CAKE_STUN_DURATION_MS + 100;
    manager.tick(0.02);

    // Reset BB position and verify a single fresh hit applies exact 200ms stun
    placePlayer(manager, code, fr.data.playerId, 560, 620);
    placePlayer(manager, code, bb.data.playerId, 610, 620);
    hitEvents.length = 0;

    expect(manager.throwCakeBall('s-fr', 1, 0).ok).toBe(true);
    let hitAt = 0;
    for (let i = 0; i < 12; i++) {
      clock += 20;
      manager.tick(0.02);
      if (hitEvents.length > 0 && hitAt === 0) {
        hitAt = clock;
        break;
      }
    }

    expect(hitEvents.length).toBe(1);
    expect(hitEvents[0].stunDurationMs).toBe(CAKE_STUN_DURATION_MS);
    expect(hitEvents[0].stunDurationMs).toBe(200);
    expect(hitEvents[0].knockbackVelocity.x).toBeGreaterThan(0);
    expect(
      Math.hypot(hitEvents[0].knockbackVelocity.x, hitEvents[0].knockbackVelocity.y),
    ).toBeLessThanOrEqual(CAKE_KNOCKBACK_MAX_VELOCITY + 0.01);

    const bbSnapDuringStun = manager.getRoomSnapshot(code)!.players.find((p) => p.id === bb.data.playerId)!;
    expect(bbSnapDuringStun.statusEffects.some((e) => e.effectType === EFFECT_CAKE_STUNNED)).toBe(true);

    // Normal input during stun is ignored (no normal movement control)
    const xBeforeInput = bbSnapDuringStun.position.x;
    manager.enqueueInput('s-bb', { seq: 1, moveX: -1, moveY: 0, dt: 0.03, timestamp: clock });
    clock += 50;
    manager.tick(0.05);
    const bbAfterStunnedInput = manager.getRoomSnapshot(code)!.players.find((p) => p.id === bb.data.playerId)!;
    // Knockback pushes right (+X); moving left (-X) must not pull BB back during stun
    expect(bbAfterStunnedInput.position.x).toBeGreaterThanOrEqual(xBeforeInput);

    // After exact 200ms expires, stun clears and normal movement resumes
    clock = hitAt + CAKE_STUN_DURATION_MS + 10;
    manager.tick(0.03);
    const bbAfterExpiry = manager.getRoomSnapshot(code)!.players.find((p) => p.id === bb.data.playerId)!;
    expect(bbAfterExpiry.statusEffects.some((e) => e.effectType === EFFECT_CAKE_STUNNED)).toBe(false);

    // Wall clamping during heavy knockback near east wall
    placePlayer(manager, code, fr.data.playerId, PLAYABLE_BOUNDS.maxX - 90, 620);
    placePlayer(manager, code, bb.data.playerId, PLAYABLE_BOUNDS.maxX - 30, 620);
    clock += COOLDOWN_THROW_MS + 50;
    expect(manager.throwCakeBall('s-fr', 1, 0).ok).toBe(true);
    for (let i = 0; i < 20; i++) {
      clock += 33;
      manager.tick(1 / 30);
    }
    const bbClamped = manager.getRoomSnapshot(code)!.players.find((p) => p.id === bb.data.playerId)!;
    expect(bbClamped.position.x).toBeLessThanOrEqual(PLAYABLE_BOUNDS.maxX - PLAYER_COLLIDER_RADIUS + 0.01);

    // Self-hit prevented: lone thrower never gets stunned
    placePlayer(manager, code, fr.data.playerId, 700, 700);
    placePlayer(manager, code, bb.data.playerId, 1400, 820);
    clock += COOLDOWN_THROW_MS + 50;
    expect(manager.throwCakeBall('s-fr', 0, 1).ok).toBe(true);
    for (let i = 0; i < 10; i++) {
      clock += 33;
      manager.tick(1 / 30);
    }
    const frSelf = manager.getRoomSnapshot(code)!.players.find((p) => p.id === fr.data.playerId)!;
    expect(frSelf.statusEffects.some((e) => e.effectType === EFFECT_CAKE_STUNNED)).toBe(false);
  });

  it('pops balloons with cake balls atomically and discovers/delivers the hidden golden key', () => {
    let clock = 2_500_000;
    const poppedEvents: Array<{ balloonId: string; containedKey: boolean }> = [];
    const manager = createManager({
      now: () => clock,
      forcedKeyBalloonIndex: 0,
      onBalloonPopped: (_code, evt) =>
        poppedEvents.push({ balloonId: evt.balloonId, containedKey: evt.containedKey }),
    });

    const fr = manager.createRoom('s-fr', 'Sam', 'friend');
    if (!fr.ok) throw new Error('create failed');
    const code = fr.data.roomCode;
    const targetBalloon = fr.data.snapshot.balloons.items[0];

    // Stand west of balloon and shoot east directly into it
    placePlayer(manager, code, fr.data.playerId, targetBalloon.position.x - 90, targetBalloon.position.y - 12);
    expect(manager.throwCakeBall('s-fr', 1, 0).ok).toBe(true);
    for (let i = 0; i < 15; i++) {
      clock += 30;
      manager.tick(0.03);
    }

    expect(poppedEvents).toHaveLength(1);
    expect(poppedEvents[0].balloonId).toBe(targetBalloon.id);
    expect(poppedEvents[0].containedKey).toBe(true);

    // Balloon stays popped only once and key is pending for Birthday Boy
    const afterSnap = manager.getRoomSnapshot(code)!;
    expect(afterSnap.balloons.items[0].popped).toBe(true);
    expect(afterSnap.balloons.keyDiscovered).toBe(true);
    expect(afterSnap.balloons.keyPendingForBirthdayBoy).toBe(true);

    // Late-joining Birthday Boy automatically receives the key
    const bb = manager.joinRoom('s-bb', code, 'Kunnu', 'birthday_boy');
    expect(bb.ok).toBe(true);
    if (!bb.ok) return;
    const bbSnap = bb.data.snapshot.players.find((p) => p.id === bb.data.playerId)!;
    expect(bbSnap.inventory.items.some((item) => item.itemType === ITEM_TYPE_GOLDEN_KEY)).toBe(true);
  });

  it('controls shared TV with proximity validation and rejects arbitrary external URLs', () => {
    let clock = 3_000_000;
    const manager = createManager({ now: () => clock });
    const fr = manager.createRoom('s-fr', 'Sam', 'friend');
    if (!fr.ok) throw new Error('create failed');
    const code = fr.data.roomCode;

    // Out of range rejected
    placePlayer(manager, code, fr.data.playerId, 1400, 820);
    expect(manager.controlTv('s-fr', 'toggle_power').ok).toBe(false);

    // Move to TV zone
    placePlayer(manager, code, fr.data.playerId, PARTY_ZONES.tv_area.center.x, PARTY_ZONES.tv_area.center.y);
    const on = manager.controlTv('s-fr', 'power_on');
    expect(on.ok).toBe(true);
    if (on.ok) expect(on.data.isOn).toBe(true);

    clock += 300;
    const off = manager.controlTv('s-fr', 'power_off');
    expect(off.ok).toBe(true);
    if (off.ok) expect(off.data.isOn).toBe(false);

    // Unknown image ID rejected server-side
    clock += 300;
    expect(manager.controlTv('s-fr', 'select', undefined, 'evil_custom_image').ok).toBe(false);

    // Arbitrary external URL rejected at Zod boundary
    expect(
      tvControlPayloadSchema.safeParse({
        action: 'select',
        imageId: 'https://evil.example/pic.png',
      }).success,
    ).toBe(false);
  });

  it('controls windows, fireplace, and candles with proximity checks to reach complete darkness', () => {
    let clock = 4_000_000;
    const ambianceEvents: string[] = [];
    const manager = createManager({
      now: () => clock,
      onEvent: (_code, event) => {
        if (event.type === 'ambiance:updated') {
          ambianceEvents.push(`${event.action}:${event.candleTarget ?? event.windowIndex ?? 'all'}=${event.value}`);
        }
      },
    });

    const host = manager.createRoom('s-amb', 'Kunnu', 'birthday_boy');
    if (!host.ok) throw new Error('create failed');
    const code = host.data.roomCode;
    const pid = host.data.playerId;

    // Far away -> rejected for window, fireplace, candles
    placePlayer(manager, code, pid, 1300, 820);
    expect(manager.controlAmbiance('s-amb', 'toggle_window', { windowIndex: 0 }).ok).toBe(false);
    expect(manager.controlAmbiance('s-amb', 'toggle_fireplace').ok).toBe(false);
    expect(manager.controlAmbiance('s-amb', 'toggle_candles', { candleTarget: 'banquet' }).ok).toBe(false);
    expect(manager.controlAmbiance('s-amb', 'toggle_candles', { candleTarget: 'cake' }).ok).toBe(false);

    // Switch to natural lighting mode at DJ corner
    placePlayer(manager, code, pid, PARTY_ZONES.dj_corner.center.x, PARTY_ZONES.dj_corner.center.y);
    expect(manager.controlDj('s-amb', 'set_lighting', undefined, undefined, 'natural').ok).toBe(true);

    // Close window 0 near DJ, then close all windows
    const win0 = getWindowAnchor(0)!;
    placePlayer(manager, code, pid, win0.x, win0.y + 80);
    clock += 300;
    const w0 = manager.controlAmbiance('s-amb', 'toggle_window', { windowIndex: 0 });
    expect(w0.ok).toBe(true);
    if (w0.ok) expect(w0.data.windowsClosed[0]).toBe(true);

    clock += 300;
    const allClosed = manager.controlAmbiance('s-amb', 'set_all_windows', { closed: true });
    expect(allClosed.ok).toBe(true);
    if (allClosed.ok) expect(allClosed.data.windowsClosed).toEqual([true, true, true, true]);

    // Put out fireplace and blow out mantle candles
    const fp = getFireplaceAnchor();
    placePlayer(manager, code, pid, fp.x, fp.y + 60);
    clock += 300;
    const fpOff = manager.controlAmbiance('s-amb', 'toggle_fireplace');
    expect(fpOff.ok).toBe(true);
    if (fpOff.ok) expect(fpOff.data.fireplaceLit).toBe(false);

    clock += 300;
    const mantleOff = manager.controlAmbiance('s-amb', 'toggle_candles', { candleTarget: 'mantle' });
    expect(mantleOff.ok).toBe(true);
    if (mantleOff.ok) expect(mantleOff.data.mantleCandlesLit).toBe(false);

    // Blow out banquet candles
    const bq = getBanquetCandleAnchors()[0];
    placePlayer(manager, code, pid, bq.x, bq.y + 60);
    clock += 300;
    const bqOff = manager.controlAmbiance('s-amb', 'toggle_candles', { candleTarget: 'banquet' });
    expect(bqOff.ok).toBe(true);
    if (bqOff.ok) expect(bqOff.data.banquetCandlesLit).toBe(false);

    // Not complete darkness yet because cake candles are still lit
    const beforeCakeSnap = manager.getRoomSnapshot(code)!;
    expect(
      isRoomInCompleteDarkness(
        beforeCakeSnap.dj.lightingMode,
        beforeCakeSnap.ambiance,
        beforeCakeSnap.cake.isCut,
        beforeCakeSnap.tv.isOn,
      ),
    ).toBe(false);

    // Blow out cake candles -> complete darkness!
    placePlayer(manager, code, pid, PARTY_ZONES.cake_area.center.x, PARTY_ZONES.cake_area.center.y);
    clock += 300;
    const cakeOff = manager.controlAmbiance('s-amb', 'toggle_candles', { candleTarget: 'cake' });
    expect(cakeOff.ok).toBe(true);
    if (cakeOff.ok) expect(cakeOff.data.cakeCandlesLit).toBe(false);

    const darkSnap = manager.getRoomSnapshot(code)!;
    expect(
      isRoomInCompleteDarkness(
        darkSnap.dj.lightingMode,
        darkSnap.ambiance,
        darkSnap.cake.isCut,
        darkSnap.tv.isOn,
      ),
    ).toBe(true);

    // Relight fireplace breaks complete darkness
    placePlayer(manager, code, pid, fp.x, fp.y + 60);
    clock += 300;
    const fpOn = manager.controlAmbiance('s-amb', 'toggle_fireplace');
    expect(fpOn.ok).toBe(true);
    const relitSnap = manager.getRoomSnapshot(code)!;
    expect(
      isRoomInCompleteDarkness(
        relitSnap.dj.lightingMode,
        relitSnap.ambiance,
        relitSnap.cake.isCut,
        relitSnap.tv.isOn,
      ),
    ).toBe(false);

    expect(ambianceEvents.length).toBe(7);
  });

  it('broadcasts timed dance/clap/jump emotes and coordinates couple (2) & group (3+) dances', () => {
    let clock = 5_000_000;
    const manager = createManager({ now: () => clock });
    const bb = manager.createRoom('s-bb', 'Kunnu', 'birthday_boy');
    if (!bb.ok) throw new Error('create failed');
    const code = bb.data.roomCode;
    const f1 = manager.joinRoom('s-f1', code, 'Sam', 'friend');
    const f2 = manager.joinRoom('s-f2', code, 'Maya', 'friend');
    if (!f1.ok || !f2.ok) throw new Error('join failed');

    // Solo timed emotes return exact requested durations
    const wiggle = manager.sendEmote('s-bb', 'dance_wiggle');
    expect(wiggle.ok && wiggle.data.durationMs).toBe(4000);
    clock += COOLDOWN_EMOTE_MS + 50;
    const chicken = manager.sendEmote('s-bb', 'dance_chicken');
    expect(chicken.ok && chicken.data.durationMs).toBe(5000);
    clock += COOLDOWN_EMOTE_MS + 50;
    const disco = manager.sendEmote('s-bb', 'dance_disco');
    expect(disco.ok && disco.data.durationMs).toBe(10000);
    clock += COOLDOWN_EMOTE_MS + 50;
    const clap = manager.sendEmote('s-bb', 'clap');
    expect(clap.ok && clap.data.durationMs).toBe(6000);
    clock += COOLDOWN_EMOTE_MS + 50;
    const jump = manager.sendEmote('s-bb', 'jump');
    expect(jump.ok && jump.data.durationMs).toBe(5000);

    // Couple dance pairs initiator + nearest player, rejects 3rd joining same full group
    placePlayer(manager, code, bb.data.playerId, 600, 600);
    placePlayer(manager, code, f1.data.playerId, 680, 600);
    placePlayer(manager, code, f2.data.playerId, 1200, 600);
    clock += COOLDOWN_EMOTE_MS + 50;
    const waltz = manager.sendEmote('s-bb', 'couple_waltz');
    expect(waltz.ok).toBe(true);
    if (!waltz.ok) return;
    expect(waltz.data.participantIds).toEqual([bb.data.playerId, f1.data.playerId]);
    expect(waltz.data.groupId).toBeTruthy();

    clock += COOLDOWN_EMOTE_MS + 50;
    const thirdJoin = manager.sendEmote('s-f2', 'couple_waltz', undefined, waltz.data.groupId);
    expect(thirdJoin.ok).toBe(false);

    // Group dance auto-includes nearby player and allows distant player to join by groupId
    clock += COOLDOWN_EMOTE_MS + 50;
    const conga = manager.sendEmote('s-bb', 'group_conga');
    expect(conga.ok).toBe(true);
    if (!conga.ok) return;
    expect(conga.data.durationMs).toBe(10000);
    expect(conga.data.participantIds).toEqual([bb.data.playerId, f1.data.playerId]);

    clock += COOLDOWN_EMOTE_MS + 50;
    const f2Join = manager.sendEmote('s-f2', 'group_conga', undefined, conga.data.groupId);
    expect(f2Join.ok).toBe(true);
    if (f2Join.ok) {
      expect(f2Join.data.participantIds).toEqual([
        bb.data.playerId,
        f1.data.playerId,
        f2.data.playerId,
      ]);
    }
  });
});
