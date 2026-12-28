import { afterEach, describe, expect, it } from 'vitest';
import {
  BALLOON_COUNT,
  CAKE_SLICE_COUNT,
  DJ_TRACKS,
  EFFECT_CAKE_FED,
  EFFECT_CAKE_HIT,
  EFFECT_CAKE_SMEARED,
  ITEM_TYPE_CAKE_SLICE,
  ITEM_TYPE_GOLDEN_KEY,
  PARTY_ZONES,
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
    expect(DJ_TRACKS).toHaveLength(4);
    expect(DJ_TRACKS[3].source).toBe('audio');

    clock += 2500;
    const paused = manager.controlDj('s-bb', 'pause');
    expect(paused.ok).toBe(true);
    if (!paused.ok) return;
    expect(paused.data.isPlaying).toBe(false);
    expect(paused.data.pausedPositionMs).toBe(2500);
    expect(paused.data.revision).toBe(2);

    // Cycle through all tracks and wrap back to 0
    for (let i = 1; i <= DJ_TRACKS.length; i++) {
      clock += 300;
      const next = manager.controlDj('s-bb', 'next');
      expect(next.ok).toBe(true);
      if (next.ok) {
        expect(next.data.trackIndex).toBe(i % DJ_TRACKS.length);
      }
    }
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
});
