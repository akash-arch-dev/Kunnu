import {
  ITEM_TYPE_CAKE_SLICE,
  ITEM_TYPE_GOLDEN_KEY,
  type PartyEmote,
} from './constants.ts';
import type { BalloonPublic, PlayerInventory, PlayerSnapshot, Vec2 } from './types.ts';
import { PARTY_ZONES, type PartyZoneId } from './world.ts';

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
