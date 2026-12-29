import {
  INTERACTION_RANGE_CANDLES,
  INTERACTION_RANGE_FIREPLACE,
  INTERACTION_RANGE_WINDOW,
  ITEM_TYPE_CAKE_SLICE,
  ITEM_TYPE_GOLDEN_KEY,
  PLAYABLE_BOUNDS,
  type PartyEmote,
} from './constants.ts';
import type {
  AmbianceState,
  BalloonPublic,
  CandleTargetId,
  LightingMode,
  PlayerInventory,
  PlayerSnapshot,
  Vec2,
} from './types.ts';
import { PARTY_ROOM_WORLD, PARTY_ZONES, type PartyZoneId } from './world.ts';

export function distanceBetween(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function isWithinRange(a: Vec2, b: Vec2, range: number): boolean {
  return distanceBetween(a, b) <= range;
}

export function detectZoneAt(pos: Vec2): PartyZoneId | null {
  for (const key of Object.keys(PARTY_ZONES) as PartyZoneId[]) {
    const zone = PARTY_ZONES[key];
    const b = zone.bounds;
    if (pos.x >= b.x && pos.x <= b.x + b.width && pos.y >= b.y && pos.y <= b.y + b.height) {
      return zone.id;
    }
  }
  return null;
}

export function isNearZone(pos: Vec2, zoneId: PartyZoneId): boolean {
  const zone = PARTY_ZONES[zoneId];
  return isWithinRange(pos, zone.center, zone.interactionRadius);
}

export function getWindowAnchor(index: number): Vec2 | null {
  const win = PARTY_ROOM_WORLD.windows[index];
  if (!win) return null;
  return { x: win.x + win.width * 0.5, y: PLAYABLE_BOUNDS.minY };
}

export function findNearestWindowIndex(
  pos: Vec2,
  maxRange: number = INTERACTION_RANGE_WINDOW,
): number | null {
  let bestIdx: number | null = null;
  let bestDist = maxRange;
  const windows = PARTY_ROOM_WORLD.windows;
  for (let i = 0; i < windows.length; i++) {
    const anchor = getWindowAnchor(i);
    if (!anchor) continue;
    const dist = distanceBetween(pos, anchor);
    if (dist <= bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function getFireplaceAnchor(): Vec2 {
  const fp = PARTY_ROOM_WORLD.furniture.find((item) => item.kind === 'fireplace');
  if (!fp) {
    return { x: PARTY_ROOM_WORLD.width * 0.5, y: PLAYABLE_BOUNDS.minY + 48 };
  }
  return { x: fp.rect.x + fp.rect.width * 0.5, y: fp.rect.y + fp.rect.height + 8 };
}

export function isNearFireplace(
  pos: Vec2,
  maxRange: number = INTERACTION_RANGE_FIREPLACE,
): boolean {
  return isWithinRange(pos, getFireplaceAnchor(), maxRange);
}

export function getBanquetCandleAnchors(): Vec2[] {
  const table = PARTY_ROOM_WORLD.furniture.find((item) => item.kind === 'banquet_table');
  if (!table) return [];
  return [
    { x: table.rect.x + 113, y: table.rect.y + 40 },
    { x: table.rect.x + table.rect.width - 111, y: table.rect.y + 40 },
  ];
}

export function isNearBanquetCandles(
  pos: Vec2,
  maxRange: number = INTERACTION_RANGE_CANDLES,
): boolean {
  const anchors = getBanquetCandleAnchors();
  for (let i = 0; i < anchors.length; i++) {
    if (isWithinRange(pos, anchors[i], maxRange)) {
      return true;
    }
  }
  return false;
}

export function isNearCandleTarget(
  pos: Vec2,
  target: CandleTargetId,
  cakeIsCut: boolean,
): boolean {
  if (target === 'mantle') {
    return isNearFireplace(pos);
  }
  if (target === 'banquet') {
    return isNearBanquetCandles(pos);
  }
  if (target === 'cake') {
    return !cakeIsCut && isNearZone(pos, 'cake_area');
  }
  return false;
}

export function findNearestCandleTarget(
  pos: Vec2,
  cakeIsCut: boolean,
): { target: CandleTargetId; anchor: Vec2 } | null {
  const candidates: Array<{ target: CandleTargetId; anchor: Vec2; maxRange: number }> = [
    { target: 'mantle', anchor: getFireplaceAnchor(), maxRange: INTERACTION_RANGE_FIREPLACE },
  ];
  for (const anchor of getBanquetCandleAnchors()) {
    candidates.push({ target: 'banquet', anchor, maxRange: INTERACTION_RANGE_CANDLES });
  }
  if (!cakeIsCut) {
    candidates.push({
      target: 'cake',
      anchor: PARTY_ZONES.cake_area.center,
      maxRange: PARTY_ZONES.cake_area.interactionRadius,
    });
  }
  let best: { target: CandleTargetId; anchor: Vec2 } | null = null;
  let bestDist = Infinity;
  for (const c of candidates) {
    const dist = distanceBetween(pos, c.anchor);
    if (dist <= c.maxRange && dist < bestDist) {
      bestDist = dist;
      best = { target: c.target, anchor: c.anchor };
    }
  }
  return best;
}

export function isRoomInCompleteDarkness(
  lightingMode: LightingMode,
  ambiance: AmbianceState | null | undefined,
  cakeIsCut: boolean,
  tvIsOn: boolean,
): boolean {
  if (lightingMode !== 'natural' || !ambiance) return false;
  const allWindowsClosed = ambiance.windowsClosed.every(Boolean);
  const cakeGlows = !cakeIsCut && ambiance.cakeCandlesLit;
  return (
    allWindowsClosed &&
    !ambiance.fireplaceLit &&
    !ambiance.mantleCandlesLit &&
    !ambiance.banquetCandlesLit &&
    !cakeGlows &&
    !tvIsOn
  );
}

export function findNearestUnpoppedBalloon(
  pos: Vec2,
  balloons: readonly BalloonPublic[],
  maxRange: number,
): BalloonPublic | null {
  let best: BalloonPublic | null = null;
  let bestDist = maxRange;
  for (let i = 0; i < balloons.length; i++) {
    const balloon = balloons[i];
    if (balloon.popped) continue;
    const dist = distanceBetween(pos, balloon.position);
    if (dist <= bestDist) {
      bestDist = dist;
      best = balloon;
    }
  }
  return best;
}

export function findNearestOtherPlayer(
  localPos: Vec2,
  localPlayerId: string,
  players: readonly PlayerSnapshot[],
  maxRange: number,
  predicate?: (player: PlayerSnapshot) => boolean,
): PlayerSnapshot | null {
  let best: PlayerSnapshot | null = null;
  let bestDist = maxRange;
  for (let i = 0; i < players.length; i++) {
    const candidate = players[i];
    if (candidate.id === localPlayerId) continue;
    if (candidate.connectionStatus !== 'connected') continue;
    if (predicate && !predicate(candidate)) continue;
    const dist = distanceBetween(localPos, candidate.position);
    if (dist <= bestDist) {
      bestDist = dist;
      best = candidate;
    }
  }
  return best;
}

export function hasGoldenKey(inventory: PlayerInventory): boolean {
  return inventory.items.some((item) => item.itemType === ITEM_TYPE_GOLDEN_KEY);
}

export function getHeldSliceId(inventory: PlayerInventory): string | null {
  const found = inventory.items.find((item) => item.itemType === ITEM_TYPE_CAKE_SLICE);
  if (!found) return null;
  const sliceId = found.metadata?.sliceId;
  return typeof sliceId === 'string' ? sliceId : found.id;
}

export function isEmoteValid(emote: string): emote is PartyEmote {
  return (
    emote === 'wave' ||
    emote === 'cheer' ||
    emote === 'heart' ||
    emote === 'laugh' ||
    emote === 'party' ||
    emote === 'cake'
  );
}
