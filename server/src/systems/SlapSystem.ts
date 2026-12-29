import crypto from 'node:crypto';
import {
  EFFECT_SLAP_STUNNED,
  MEME_SLAP_ITEMS,
  SLAP_COOLDOWN_MS,
  SLAP_RANGE,
  SLAP_STUN_DURATION_MS,
  SLAP_STUN_IMMUNITY_MS,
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
  stunDurationMs?: number;
  stunImmunityMs?: number;
  clips?: readonly MemeMediaItem[];
  rng?: () => number;
}

/**
 * Server-authoritative social slap system:
 * - Role-agnostic (any player can slap any other nearby player)
 * - Validates room presence, target existence, distance, and individual per-player cooldown
 * - No global room cooldown so multiple players can slap simultaneously
 * - Selects a random slap meme sound ID avoiding immediate repeat when >1 clip exists
 * - Applies a short ~300ms victim stun with anti-stun-lock immunity window:
 *   rapid slaps still play their audio and reaction visuals without extending the stun!
 */
export class SlapSystem {
  private readonly cooldownMs: number;
  private readonly range: number;
  private readonly stunDurationMs: number;
  private readonly stunImmunityMs: number;
  private readonly clips: readonly MemeMediaItem[];
  private readonly rng: () => number;
  private readonly lastSlapByPlayer = new Map<string, number>();
  private readonly lastStunByVictim = new Map<string, number>();
  private lastSoundId: string | null = null;

  constructor(options: SlapSystemOptions = {}) {
    this.cooldownMs = options.cooldownMs ?? SLAP_COOLDOWN_MS;
    this.range = options.range ?? SLAP_RANGE;
    this.stunDurationMs = options.stunDurationMs ?? SLAP_STUN_DURATION_MS;
    this.stunImmunityMs = options.stunImmunityMs ?? SLAP_STUN_IMMUNITY_MS;
    this.clips = options.clips ?? MEME_SLAP_ITEMS;
    this.rng = options.rng ?? Math.random;
  }

  private isBaseSlapClip(clip: MemeMediaItem): boolean {
    const lower = `${clip.id} ${clip.filename}`.toLowerCase();
    return lower.includes('hard_slap') || lower.includes('hard-slap');
  }

  pickRandomSoundId(): string | null {
    if (this.clips.length === 0) {
      return null;
    }
    if (this.clips.length === 1) {
      this.lastSoundId = this.clips[0].id;
      return this.clips[0].id;
    }
    // Prefer funny meme clips other than the base hard-slap so both play cleanly together.
    const nonBase = this.clips.filter((clip) => !this.isBaseSlapClip(clip));
    const basePool = nonBase.length > 0 ? nonBase : this.clips;
    const pool =
      this.lastSoundId && basePool.length > 1
        ? basePool.filter((clip) => clip.id !== this.lastSoundId)
        : basePool;
    const candidates = pool.length > 0 ? pool : basePool;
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
    actor.velocity.x = 0;
    actor.velocity.y = 0;
    this.lastSlapByPlayer.set(actor.id, now);

    // Apply brief ~300ms victim stun ONLY if outside the anti-stun-lock immunity window.
    // Subsequent rapid slaps still broadcast sound + visual impact without extending stun.
    const lastStunAt = this.lastStunByVictim.get(target.id);
    const canStunVictim =
      this.stunDurationMs > 0 &&
      (lastStunAt === undefined || now - lastStunAt >= this.stunImmunityMs);

    let stunApplied = false;
    if (canStunVictim) {
      stunApplied = true;
      this.lastStunByVictim.set(target.id, now);
      const stunUntil = now + this.stunDurationMs;
      target.stunnedUntil = Math.max(target.stunnedUntil ?? 0, stunUntil);
      target.velocity.x = 0;
      target.velocity.y = 0;
      target.statusEffects = target.statusEffects.filter(
        (effect) => effect.effectType !== EFFECT_SLAP_STUNNED,
      );
      target.statusEffects.push({
        id: `slap_stun_${now}_${crypto.randomBytes(3).toString('hex')}`,
        effectType: EFFECT_SLAP_STUNNED,
        startedAt: now,
        durationMs: this.stunDurationMs,
        metadata: { source: 'slap', actorId: actor.id, direction },
      });
    }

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
      stunApplied,
      stunDurationMs: stunApplied ? this.stunDurationMs : 0,
      timestamp: now,
    };

    return { ok: true, data: event };
  }

  clearPlayer(playerId: string): void {
    this.lastSlapByPlayer.delete(playerId);
    this.lastStunByVictim.delete(playerId);
  }

  clear(): void {
    this.lastSlapByPlayer.clear();
    this.lastStunByVictim.clear();
    this.lastSoundId = null;
  }
}
