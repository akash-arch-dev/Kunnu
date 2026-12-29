import crypto from 'node:crypto';
import {
  MEME_SLAP_ITEMS,
  SLAP_COOLDOWN_MS,
  SLAP_RANGE,
  isWithinRange,
  type FacingDirection,
  type MemeMediaItem,
  type Player,
  type RoomActionResult,
  type SlapEvent,
} from '@shared/index.ts';

function computeFacingToward(from: { x: number; y: number }, to: { x: number; y: number }): FacingDirection {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? 'right' : 'left';
  }
  return dy >= 0 ? 'down' : 'up';
}

/**
 * Deterministic nearest-player selector used by both server validation and client UI.
 * Breaks exact distance ties deterministically by lexicographic player ID.
 */
export function selectNearestSlapCandidate(
  actor: Pick<Player, 'id' | 'position'>,
  players: Iterable<Player>,
  maxRange: number = SLAP_RANGE,
): Player | null {
  let best: Player | null = null;
  let bestDist = maxRange;
  const epsilon = 1e-6;

  for (const candidate of players) {
    if (candidate.id === actor.id || candidate.connectionStatus !== 'connected') {
      continue;
    }
    const dist = Math.hypot(
      candidate.position.x - actor.position.x,
      candidate.position.y - actor.position.y,
    );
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

export interface SlapSystemOptions {
  cooldownMs?: number;
  range?: number;
  clips?: readonly MemeMediaItem[];
  rng?: () => number;
}

/**
 * Server-authoritative social slap system:
 * - Role-agnostic (any player can slap any other nearby player)
 * - Validates room presence, target existence, distance, and individual per-player cooldown
 * - No global room cooldown so multiple players can slap simultaneously
 * - Selects a random slap meme sound ID avoiding immediate repeat when >1 clip exists
 */
export class SlapSystem {
  private readonly cooldownMs: number;
  private readonly range: number;
  private readonly clips: readonly MemeMediaItem[];
  private readonly rng: () => number;
  private readonly lastSlapByPlayer = new Map<string, number>();
  private lastSoundId: string | null = null;

  constructor(options: SlapSystemOptions = {}) {
    this.cooldownMs = options.cooldownMs ?? SLAP_COOLDOWN_MS;
    this.range = options.range ?? SLAP_RANGE;
    this.clips = options.clips ?? MEME_SLAP_ITEMS;
    this.rng = options.rng ?? Math.random;
  }

  pickRandomSoundId(): string | null {
    if (this.clips.length === 0) {
      return null;
    }
    if (this.clips.length === 1) {
      this.lastSoundId = this.clips[0].id;
      return this.clips[0].id;
    }
    const pool = this.lastSoundId
      ? this.clips.filter((clip) => clip.id !== this.lastSoundId)
      : this.clips;
    const candidates = pool.length > 0 ? pool : this.clips;
    const index = Math.min(candidates.length - 1, Math.max(0, Math.floor(this.rng() * candidates.length)));
    const chosen = candidates[index];
    this.lastSoundId = chosen.id;
    return chosen.id;
  }

  getRemainingCooldownMs(playerId: string, now: number): number {
    const last = this.lastSlapByPlayer.get(playerId);
    if (last === undefined) return 0;
    return Math.max(0, this.cooldownMs - (now - last));
  }

  performSlap(
    roomCode: string,
    actor: Player,
    players: Map<string, Player>,
    targetPlayerId: string | undefined,
    now: number,
  ): RoomActionResult<SlapEvent> {
    if (actor.connectionStatus !== 'connected') {
      return {
        ok: false,
        error: { code: 'SESSION_EXPIRED', message: 'Reconnect to slap players.' },
      };
    }

    const remaining = this.getRemainingCooldownMs(actor.id, now);
    if (remaining > 0) {
      return {
        ok: false,
        error: {
          code: 'COOLDOWN',
          message: `Slap ready in ${(remaining / 1000).toFixed(1)}s.`,
        },
      };
    }

    let target: Player | null = null;
    if (targetPlayerId !== undefined) {
      if (targetPlayerId === actor.id) {
        return {
          ok: false,
          error: { code: 'INVALID_PAYLOAD', message: 'You cannot slap yourself.' },
        };
      }
      const found = players.get(targetPlayerId);
      if (!found || found.connectionStatus !== 'connected') {
        return {
          ok: false,
          error: { code: 'NOT_FOUND', message: 'That player is no longer nearby.' },
        };
      }
      if (!isWithinRange(actor.position, found.position, this.range)) {
        return {
          ok: false,
          error: { code: 'OUT_OF_RANGE', message: 'Move closer to slap that player.' },
        };
      }
      target = found;
    } else {
      target = selectNearestSlapCandidate(actor, players.values(), this.range);
      if (!target) {
        return {
          ok: false,
          error: { code: 'OUT_OF_RANGE', message: 'Move closer to another player to slap them.' },
        };
      }
    }

    const direction = computeFacingToward(actor.position, target.position);
    actor.facing = direction;
    this.lastSlapByPlayer.set(actor.id, now);

    const soundId = this.pickRandomSoundId();

    const event: SlapEvent = {
      roomCode,
      slapId: `slp_${crypto.randomBytes(6).toString('hex')}`,
      actorId: actor.id,
      actorName: actor.name,
      targetId: target.id,
      targetName: target.name,
      actorPosition: { x: Math.round(actor.position.x * 100) / 100, y: Math.round(actor.position.y * 100) / 100 },
      targetPosition: { x: Math.round(target.position.x * 100) / 100, y: Math.round(target.position.y * 100) / 100 },
      direction,
      soundId,
      cooldownMs: this.cooldownMs,
      timestamp: now,
    };

    return { ok: true, data: event };
  }

  clearPlayer(playerId: string): void {
    this.lastSlapByPlayer.delete(playerId);
  }

  clear(): void {
    this.lastSlapByPlayer.clear();
    this.lastSoundId = null;
  }
}
