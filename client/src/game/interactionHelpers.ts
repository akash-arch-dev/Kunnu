import {
  INTERACTION_RANGE_BALLOON,
  INTERACTION_RANGE_PLAYER,
  SLAP_RANGE,
  findNearestCandleTarget,
  findNearestOtherPlayer,
  findNearestSeat,
  findNearestUnpoppedBalloon,
  findNearestWindowIndex,
  getHeldSliceId,
  hasFreshCake,
  hasGoldenKey,
  isCakeTableOccupied,
  isNearFireplace,
  isNearFridge,
  isNearZone,
  type BalloonPublic,
  type CakeProjectileKind,
  type CandleTargetId,
  type PlayerSnapshot,
  type RoomSeat,
  type RoomSnapshot,
} from '@shared/index.ts';

export interface InteractionEligibility {
  nearDj: boolean;
  nearTv: boolean;
  nearWindowIndex: number | null;
  isNearestWindowClosed: boolean;
  allWindowsClosed: boolean;
  nearFireplace: boolean;
  fireplaceLit: boolean;
  nearCandleTarget: CandleTargetId | null;
  isNearestCandleLit: boolean;
  nearFridge: boolean;
  fridgeIsOpen: boolean;
  hasFreshCake: boolean;
  canTakeFridgeCake: boolean;
  canPlaceFreshCake: boolean;
  cakeTableOccupied: boolean;
  isSitting: boolean;
  nearSeat: RoomSeat | null;
  heldThrowKind: CakeProjectileKind;
  nearestBalloon: BalloonPublic | null;
  nearCake: boolean;
  canUnlockCake: boolean;
  canCutCake: boolean;
  canTakeSlice: boolean;
  nearGiftCorner: boolean;
  canSendGift: boolean;
  canOpenGifts: boolean;
  unopenedGiftCount: number;
  hasKey: boolean;
  hasSlice: boolean;
  canFeed: boolean;
  feedTarget: PlayerSnapshot | null;
  canSmear: boolean;
  smearTarget: PlayerSnapshot | null;
  slapTarget: PlayerSnapshot | null;
  availableSlices: number;
  poppedBalloons: number;
}

/**
 * Finds the nearest valid connected player within SLAP_RANGE.
 * Deterministic tie-breaking by lexicographic player ID.
 */
export function findNearestSlapTarget(
  origin: { x: number; y: number },
  selfId: string,
  players: readonly PlayerSnapshot[],
  maxRange: number = SLAP_RANGE,
): PlayerSnapshot | null {
  let best: PlayerSnapshot | null = null;
  let bestDist = maxRange;
  const epsilon = 1e-6;

  for (const candidate of players) {
    if (candidate.id === selfId || candidate.connectionStatus !== 'connected') {
      continue;
    }
    const dist = Math.hypot(candidate.position.x - origin.x, candidate.position.y - origin.y);
    if (dist > maxRange + epsilon) {
      continue;
    }
    if (
      best === null ||
      dist < bestDist - epsilon ||
      (Math.abs(dist - bestDist) <= epsilon && candidate.id < best.id)
    ) {
      best = candidate;
      bestDist = dist;
    }
  }

  return best;
}

export function computeInteractionEligibility(
  snapshot: RoomSnapshot | null,
  localPlayerId: string | null,
): InteractionEligibility {
  const empty: InteractionEligibility = {
    nearDj: false,
    nearTv: false,
    nearWindowIndex: null,
    isNearestWindowClosed: false,
    allWindowsClosed: false,
    nearFireplace: false,
    fireplaceLit: true,
    nearCandleTarget: null,
    isNearestCandleLit: true,
    nearFridge: false,
    fridgeIsOpen: false,
    hasFreshCake: false,
    canTakeFridgeCake: false,
    canPlaceFreshCake: false,
    cakeTableOccupied: false,
    isSitting: false,
    nearSeat: null,
    heldThrowKind: 'cake_ball',
    nearestBalloon: null,
    nearCake: false,
    canUnlockCake: false,
    canCutCake: false,
    canTakeSlice: false,
    nearGiftCorner: false,
    canSendGift: false,
    canOpenGifts: false,
    unopenedGiftCount: 0,
    hasKey: false,
    hasSlice: false,
    canFeed: false,
    feedTarget: null,
    canSmear: false,
    smearTarget: null,
    slapTarget: null,
    availableSlices: 0,
    poppedBalloons: 0,
  };

  if (!snapshot || !localPlayerId) {
    return empty;
  }

  const local = snapshot.players.find((p) => p.id === localPlayerId);
  if (!local) {
    return empty;
  }

  const pos = local.position;
  const isBb = local.role === 'birthday_boy';
  const isFriend = local.role === 'friend';
  const hasKey = hasGoldenKey(local.inventory);
  const hasSlice = getHeldSliceId(local.inventory) !== null;
  const playerHasFreshCake = hasFreshCake(local.inventory);
  const nearDj = isNearZone(pos, 'dj_corner');
  const nearTv = isNearZone(pos, 'tv_area');
  const nearWindowIndex = findNearestWindowIndex(pos);
  const ambiance = snapshot.ambiance;
  const fridgeIsOpen = Boolean(ambiance?.fridgeIsOpen);
  const nearFridge = isNearFridge(pos);
  const isNearestWindowClosed =
    nearWindowIndex !== null ? Boolean(ambiance?.windowsClosed?.[nearWindowIndex]) : false;
  const allWindowsClosed = Boolean(
    ambiance?.windowsClosed && ambiance.windowsClosed.length > 0 && ambiance.windowsClosed.every(Boolean),
  );
  const nearFireplace = isNearFireplace(pos);
  const fireplaceLit = ambiance ? ambiance.fireplaceLit : true;
  const nearestCandle = findNearestCandleTarget(pos, snapshot.cake.isCut);
  const nearCandleTarget = nearestCandle?.target ?? null;
  const isNearestCandleLit = nearestCandle
    ? nearestCandle.target === 'mantle'
      ? ambiance
        ? ambiance.mantleCandlesLit
        : true
      : nearestCandle.target === 'banquet'
        ? ambiance
          ? ambiance.banquetCandlesLit
          : true
        : ambiance
          ? ambiance.cakeCandlesLit
          : true
    : false;
  const nearestBalloon = findNearestUnpoppedBalloon(pos, snapshot.balloons.items, INTERACTION_RANGE_BALLOON);
  const nearCake = isNearZone(pos, 'cake_area');
  const nearGiftCorner = isNearZone(pos, 'gift_corner');
  const unopenedGiftCount = snapshot.gifts.filter((g) => !g.opened).length;
  const availableSlices = snapshot.cake.slices.filter((s) => s.status === 'available').length;
  const poppedBalloons = snapshot.balloons.items.filter((b) => b.popped).length;

  const cakeTableOccupied = isCakeTableOccupied(snapshot.cake);
  const canUnlockCake = isBb && hasKey && nearCake && snapshot.cake.lockState === 'locked';
  const canCutCake = isBb && nearCake && snapshot.cake.lockState === 'unlocked' && !snapshot.cake.isCut;
  const canTakeSlice = nearCake && snapshot.cake.isCut && !hasSlice && availableSlices > 0;
  const canTakeFridgeCake = nearFridge && fridgeIsOpen && !playerHasFreshCake;
  const canPlaceFreshCake = playerHasFreshCake && nearCake && !cakeTableOccupied;
  const canSendGift = isFriend && nearGiftCorner;
  const canOpenGifts = isBb && unopenedGiftCount > 0;

  const isSitting = Boolean(local.isSitting ?? local.seatId);
  const occupiedSeatIds = new Set<string>();
  for (const p of snapshot.players) {
    if (p.seatId && p.connectionStatus === 'connected') {
      occupiedSeatIds.add(p.seatId);
    }
  }
  const nearSeat = isSitting ? null : findNearestSeat(pos, occupiedSeatIds);
  const heldThrowKind: CakeProjectileKind = playerHasFreshCake
    ? 'whole_cake'
    : hasSlice
      ? 'cake_slice'
      : 'cake_ball';

  const feedTarget = hasSlice
    ? findNearestOtherPlayer(pos, local.id, snapshot.players, INTERACTION_RANGE_PLAYER)
    : null;
  const canFeed = feedTarget !== null;

  const smearTarget =
    isFriend && hasSlice
      ? findNearestOtherPlayer(
          pos,
          local.id,
          snapshot.players,
          INTERACTION_RANGE_PLAYER,
          (candidate) => candidate.role === 'birthday_boy',
        )
      : null;
  const canSmear = smearTarget !== null;

  const slapTarget = findNearestSlapTarget(pos, local.id, snapshot.players, SLAP_RANGE);

  return {
    nearDj,
    nearTv,
    nearWindowIndex,
    isNearestWindowClosed,
    allWindowsClosed,
    nearFireplace,
    fireplaceLit,
    nearCandleTarget,
    isNearestCandleLit,
    nearFridge,
    fridgeIsOpen,
    hasFreshCake: playerHasFreshCake,
    canTakeFridgeCake,
    canPlaceFreshCake,
    cakeTableOccupied,
    isSitting,
    nearSeat,
    heldThrowKind,
    nearestBalloon,
    nearCake,
    canUnlockCake,
    canCutCake,
    canTakeSlice,
    nearGiftCorner,
    canSendGift,
    canOpenGifts,
    unopenedGiftCount,
    hasKey,
    hasSlice,
    canFeed,
    feedTarget,
    canSmear,
    smearTarget,
    slapTarget,
    availableSlices,
    poppedBalloons,
  };
}
