import {
  CAKE_BALL_RADIUS,
  DJ_DANCE_FLOOR,
  DJ_TRACKS,
  EMOTE_META,
  FIREPLACE_WARMTH_OUTER_RADIUS,
  PLAYABLE_BOUNDS,
  PLAYER_COLLIDER_RADIUS,
  SPRITE_HEIGHT,
  SPRITE_WIDTH,
  WORLD_FURNITURE_COLLIDERS,
  clamp,
  findSeatById,
  getEffectiveChillIntensity,
  getFireplaceAnchor,
  getFireplaceWarmthAt,
  getTvMediaById,
  isRoomInCompleteDarkness,
  RABBIT_BAND_EMERGE_MS,
  RABBIT_BAND_ENTER_MS,
  RABBIT_BAND_EXIT_MS,
  type AmbianceState,
  type BandInstrument,
  type BalloonPublic,
  type CakeBallSnapshot,
  type CakeFloorSplat,
  type CakeStateSnapshot,
  type DjState,
  type FacingDirection,
  type FurnitureProp,
  type GiftSummary,
  type PartyEmote,
  type PlayerRole,
  type RabbitBandCelebrationEvent,
  type RoomSeat,
  type TvState,
  type Vec2,
} from '@shared/index.ts';
import { AssetLoader, FACING_TO_ROW } from './AssetLoader.ts';
import { Camera } from './Camera.ts';
import type { RenderableEntity } from './EntityManager.ts';
import {
  buildCharacterSpriteSheet,
  buildStaticWorldCanvas,
  drawFurnitureProp,
} from './SpriteSheetFactory.ts';
import { World } from './World.ts';

const BUNTING_COLORS = ['#d94e4e', '#f2b84b', '#3f8f63', '#3b7ea1', '#f7efe2'];
const MAX_PARTICLES = 180;

export interface ActiveEmoteBubble {
  playerId: string;
  emote: PartyEmote;
  startedAt: number;
  expiresAt: number;
  groupId?: string;
  participantIds?: string[];
  groupIndex?: number;
  groupSize?: number;
}

export interface ActiveSlapVisual {
  slapId: string;
  actorId: string;
  targetId: string;
  direction: FacingDirection;
  startedAt: number;
  durationMs: number;
  impactPosition: Vec2;
  stunApplied?: boolean;
}

export interface CakeAimPreview {
  playerId: string;
  dirX: number;
  dirY: number;
}

export interface DynamicWorldRenderState {
  dj: DjState | null;
  tv: TvState | null;
  ambiance: AmbianceState | null;
  balloons: readonly BalloonPublic[];
  cake: CakeStateSnapshot | null;
  gifts: readonly GiftSummary[];
  projectiles: readonly CakeBallSnapshot[];
  floorSplats?: readonly CakeFloorSplat[];
  highlightedBalloonId: string | null;
  emotes: readonly ActiveEmoteBubble[];
  localRole: PlayerRole | null;
  cakeUnlockAnimUntil: number;
  cakeCutAnimUntil: number;
  finaleUntil: number;
  aimPreview: CakeAimPreview | null;
  throwAnimByPlayer?: ReadonlyMap<string, number>;
  hitFlashByPlayer?: ReadonlyMap<string, number>;
  activeSlaps?: readonly ActiveSlapVisual[];
  activeRabbitBand?: RabbitBandCelebrationEvent | null;
  bandInstrumentLevels?: Partial<Record<BandInstrument, number>>;
  serverTimeOffsetMs?: number;
  onDanceFloorStep?: (col: number, row: number, isDancing: boolean) => void;
  onBunnyEmerge?: (index: number, isKunu: boolean) => void;
  onParadePopper?: (isFinale: boolean) => void;
}

interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  gravity: number;
  shape: 'square' | 'shard';
}

interface FloatingImpactText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

interface FloatingEmojiPop {
  x: number;
  y: number;
  vx: number;
  vy: number;
  symbol: string;
  size: number;
  life: number;
  maxLife: number;
  wobblePhase: number;
  wobbleAmp: number;
  rotAmp: number;
}

interface CachedTvImage {
  url: string;
  img: HTMLImageElement;
  status: 'loading' | 'loaded' | 'error';
}

interface DrawableItem {
  sortY: number;
  draw: (ctx: CanvasRenderingContext2D) => void;
}

/**
 * Pure Canvas 2D pixel-art renderer with cached static world layers,
 * Y-sorted props/players, animated DJ booth, 12 floating balloons,
 * central locked/sliced birthday cake, gift boxes, cake-ball projectiles,
 * frosting status effects, pooled particles, emotes, and contextual prompts.
 */
export class Renderer {
  private readonly world: World;
  private readonly camera: Camera;
  private readonly assets: AssetLoader;
  private readonly staticWorldCanvas: HTMLCanvasElement;
  private readonly particlePool: Particle[] = [];
  private poolCursor = 0;
  private readonly floatingTexts: FloatingImpactText[] = [];
  private readonly emojiPops: FloatingEmojiPop[] = [];
  private readonly emojiPopTimers = new Map<string, number>();
  private readonly tvImageCache = new Map<string, CachedTvImage>();
  private lastTvImageKey: string | null = null;
  private tvFadeStartMs = 0;
  private shakeUntil = 0;
  private shakeDurationMs = 1;
  private shakeStrength = 0;
  private readonly lightmapCanvas: HTMLCanvasElement | null = null;
  private readonly lightmapCtx: CanvasRenderingContext2D | null = null;
  private readonly playerChillById = new Map<string, number>();
  private readonly furnitureById: Map<string, FurnitureProp>;
  private darknessAlpha = 0;
  private partyLightsAlpha = 0;
  private completeDarkBlend = 0;
  // Interactive pressure-sensitive LED DJ dance floor state
  private readonly floorTilePressure: number[] = new Array(
    DJ_DANCE_FLOOR.cols * DJ_DANCE_FLOOR.rows,
  ).fill(0);
  private readonly floorTileColorR: number[] = new Array(
    DJ_DANCE_FLOOR.cols * DJ_DANCE_FLOOR.rows,
  ).fill(255);
  private readonly floorTileColorG: number[] = new Array(
    DJ_DANCE_FLOOR.cols * DJ_DANCE_FLOOR.rows,
  ).fill(255);
  private readonly floorTileColorB: number[] = new Array(
    DJ_DANCE_FLOOR.cols * DJ_DANCE_FLOOR.rows,
  ).fill(255);
  private readonly floorPlayerLastTile = new Map<string, number>();
  private readonly floorPlayerLastSparkMs = new Map<string, number>();
  private readonly floorRipples: Array<{
    cx: number;
    cy: number;
    startedAt: number;
    durationMs: number;
    r: number;
    g: number;
    b: number;
    strength: number;
  }> = [];
  private readonly playerFloorGlow = new Map<string, { r: number; g: number; b: number; intensity: number }>();
  private readonly floorPlayerLastSoundMs = new Map<string, number>();
  private lastParadePopperBurstIdx = -1;
  private lastParadeCelebrationId: string | null = null;
  private readonly emergedBunnySoundSet = new Set<number>();
  private kunuEmergeSoundPlayed = false;

  constructor(world: World, camera: Camera) {
    this.world = world;
    this.camera = camera;
    this.furnitureById = new Map(world.definition.furniture.map((prop) => [prop.id, prop]));
    this.assets = new AssetLoader((color: string, role: PlayerRole) =>
      buildCharacterSpriteSheet(color, role),
    );
    this.staticWorldCanvas = buildStaticWorldCanvas();
    if (typeof document !== 'undefined') {
      const lm = document.createElement('canvas');
      lm.width = Math.max(1, Math.floor(this.world.width * 0.5));
      lm.height = Math.max(1, Math.floor(this.world.height * 0.5));
      this.lightmapCanvas = lm;
      this.lightmapCtx = lm.getContext('2d');
    }

    // Pre-allocate object pool to minimize GC pauses on Android browsers.
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particlePool.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        size: 4,
        color: '#ffffff',
        life: 0,
        maxLife: 1,
        gravity: 220,
        shape: 'square',
      });
    }
  }

  private acquireParticle(): Particle {
    for (let i = 0; i < this.particlePool.length; i++) {
      const idx = (this.poolCursor + i) % this.particlePool.length;
      if (!this.particlePool[idx].active) {
        this.poolCursor = (idx + 1) % this.particlePool.length;
        return this.particlePool[idx];
      }
    }
    const recycled = this.particlePool[this.poolCursor];
    this.poolCursor = (this.poolCursor + 1) % this.particlePool.length;
    return recycled;
  }

  triggerScreenShake(strength = 6, durationMs = 180): void {
    this.shakeStrength = Math.max(this.shakeStrength, strength);
    this.shakeDurationMs = Math.max(80, durationMs);
    this.shakeUntil = Date.now() + this.shakeDurationMs;
  }

  spawnImpactText(x: number, y: number, text: string, color = '#ffe588'): void {
    if (this.floatingTexts.length >= 16) {
      this.floatingTexts.shift();
    }
    this.floatingTexts.push({
      x,
      y,
      text,
      color,
      life: 0,
      maxLife: 760,
    });
  }

  spawnEmojiPop(x: number, y: number, symbol: string, count = 1): void {
    for (let i = 0; i < count; i++) {
      if (this.emojiPops.length >= 90) {
        this.emojiPops.shift();
      }
      const spread = (Math.random() - 0.5) * 18;
      this.emojiPops.push({
        x: x + spread,
        y: y + (Math.random() - 0.5) * 6,
        vx: (Math.random() - 0.5) * 48,
        vy: -(52 + Math.random() * 38),
        symbol,
        size: 11 + Math.random() * 5,
        life: 0,
        maxLife: 920 + Math.random() * 380,
        wobblePhase: Math.random() * Math.PI * 2,
        wobbleAmp: 5 + Math.random() * 8,
        rotAmp: (Math.random() - 0.5) * 0.42,
      });
    }
  }

  spawnBurst(
    x: number,
    y: number,
    colors: readonly string[],
    count = 18,
    speed = 135,
    shape: 'square' | 'shard' = 'square',
  ): void {
    for (let i = 0; i < count; i++) {
      const p = this.acquireParticle();
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      const mag = speed * (0.45 + Math.random() * 0.75);
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * mag;
      p.vy = Math.sin(angle) * mag - 45;
      p.size = Math.random() > 0.45 ? 4 : 3;
      p.color = colors[i % colors.length];
      p.life = 0;
      p.maxLife = 440 + Math.random() * 400;
      p.gravity = shape === 'shard' ? 280 : 220;
      p.shape = shape;
    }
  }

  spawnFrostingTrail(x: number, y: number): void {
    const p = this.acquireParticle();
    p.active = true;
    p.x = x + (Math.random() - 0.5) * 4;
    p.y = y + (Math.random() - 0.5) * 4;
    p.vx = (Math.random() - 0.5) * 20;
    p.vy = -12 + Math.random() * 24;
    p.size = Math.random() > 0.5 ? 3 : 2;
    p.color = Math.random() > 0.35 ? '#fff5e6' : '#f28aa3';
    p.life = 0;
    p.maxLife = 220 + Math.random() * 140;
    p.gravity = 45;
    p.shape = 'square';
  }

  spawnSmokePuff(x: number, y: number, count = 10): void {
    const palette = ['#dce1e8', '#b8bec7', '#8c929c', '#eff2f5'];
    for (let i = 0; i < count; i++) {
      const p = this.acquireParticle();
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 18;
      p.y = y + (Math.random() - 0.5) * 8;
      p.vx = (Math.random() - 0.5) * 28;
      p.vy = -26 - Math.random() * 34;
      p.size = Math.random() > 0.4 ? 5 : 4;
      p.color = palette[i % palette.length];
      p.life = 0;
      p.maxLife = 720 + Math.random() * 520;
      p.gravity = -18;
      p.shape = 'square';
    }
  }

  spawnConfettiShower(width: number, count = 30): void {
    const palette = ['#f2c14e', '#e05a5a', '#4ea89b', '#b45df0', '#fff3cf', '#6db368'];
    for (let i = 0; i < count; i++) {
      const p = this.acquireParticle();
      p.active = true;
      p.x = Math.random() * width;
      p.y = 20 + Math.random() * 140;
      p.vx = (Math.random() - 0.5) * 55;
      p.vy = 30 + Math.random() * 65;
      p.size = Math.random() > 0.4 ? 5 : 4;
      p.color = palette[i % palette.length];
      p.life = 0;
      p.maxLife = 1600 + Math.random() * 1200;
      p.gravity = 38;
      p.shape = 'square';
    }
  }

  private updateParticles(dtMs: number): void {
    const dtSec = Math.min(dtMs, 50) / 1000;
    for (let i = 0; i < this.particlePool.length; i++) {
      const p = this.particlePool[i];
      if (!p.active) continue;
      p.life += dtMs;
      if (p.life >= p.maxLife) {
        p.active = false;
        continue;
      }
      p.vy += p.gravity * dtSec;
      p.x += p.vx * dtSec;
      p.y += p.vy * dtSec;
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life += dtMs;
      if (ft.life >= ft.maxLife) {
        this.floatingTexts.splice(i, 1);
      } else {
        ft.y -= dtSec * 36;
      }
    }

    for (let i = this.emojiPops.length - 1; i >= 0; i--) {
      const ep = this.emojiPops[i];
      ep.life += dtMs;
      if (ep.life >= ep.maxLife) {
        this.emojiPops.splice(i, 1);
      } else {
        ep.vx *= Math.pow(0.28, dtSec);
        ep.vy += 12 * dtSec;
        ep.x += ep.vx * dtSec;
        ep.y += ep.vy * dtSec;
      }
    }
  }

  render(
    ctx: CanvasRenderingContext2D,
    containerWidth: number,
    containerHeight: number,
    entities: readonly RenderableEntity[],
    elapsedMs: number,
    dtMs: number,
    options?: {
      paused?: boolean;
      pausedReason?: string | null;
      previewMode?: boolean;
      dynamic?: DynamicWorldRenderState;
    },
  ): void {
    this.updateParticles(dtMs);

    const dynamic = options?.dynamic;
    if (dynamic && dynamic.finaleUntil > Date.now() && Math.random() < 0.25) {
      this.spawnConfettiShower(this.world.width, 4);
    }

    const transform = this.camera.computeTransform(containerWidth, containerHeight);

    if (
      ctx.canvas.width !== transform.canvasWidth ||
      ctx.canvas.height !== transform.canvasHeight
    ) {
      ctx.canvas.width = transform.canvasWidth;
      ctx.canvas.height = transform.canvasHeight;
    }

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#1b120e';
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);

    let shakeX = 0;
    let shakeY = 0;
    const shakeNow = Date.now();
    if (shakeNow < this.shakeUntil) {
      const remaining = (this.shakeUntil - shakeNow) / this.shakeDurationMs;
      const amp = this.shakeStrength * remaining;
      shakeX = (Math.random() * 2 - 1) * amp;
      shakeY = (Math.random() * 2 - 1) * amp;
    }

    ctx.scale(transform.dpr, transform.dpr);
    ctx.translate(transform.offsetX + shakeX, transform.offsetY + shakeY);
    ctx.scale(transform.scale, transform.scale);
    ctx.imageSmoothingEnabled = false;

    // Smoothly transition lighting levels (normal <-> party <-> natural <-> complete darkness)
    const lightingMode = options?.previewMode ? 'normal' : (dynamic?.dj?.lightingMode ?? 'normal');
    const ambiance: AmbianceState | null = options?.previewMode ? null : (dynamic?.ambiance ?? null);
    const windowsClosed = ambiance?.windowsClosed ?? this.world.definition.windows.map(() => false);
    const fireplaceLit = ambiance ? ambiance.fireplaceLit : true;
    const mantleCandlesLit = ambiance ? ambiance.mantleCandlesLit : true;
    const banquetCandlesLit = ambiance ? ambiance.banquetCandlesLit : true;
    const cakeCandlesLit = ambiance ? ambiance.cakeCandlesLit : true;
    const fridgeIsOpen = Boolean(ambiance?.fridgeIsOpen);
    const chillIntensity = options?.previewMode ? 0 : (ambiance?.chillIntensity ?? 0);

    const targetDark = lightingMode === 'normal' ? 0 : 1;
    const targetParty = lightingMode === 'party' ? 1 : 0;
    const targetCompleteDark = isRoomInCompleteDarkness(
      lightingMode,
      ambiance,
      Boolean(dynamic?.cake?.isCut),
      Boolean(dynamic?.tv?.isOn),
    )
      ? 1
      : 0;
    const lerpRate = Math.min(1, Math.max(0.04, dtMs / 240));
    this.darknessAlpha += (targetDark - this.darknessAlpha) * lerpRate;
    this.partyLightsAlpha += (targetParty - this.partyLightsAlpha) * lerpRate;
    this.completeDarkBlend += (targetCompleteDark - this.completeDarkBlend) * lerpRate;
    if (Math.abs(this.darknessAlpha - targetDark) < 0.005) this.darknessAlpha = targetDark;
    if (Math.abs(this.partyLightsAlpha - targetParty) < 0.005) this.partyLightsAlpha = targetParty;
    if (Math.abs(this.completeDarkBlend - targetCompleteDark) < 0.005) {
      this.completeDarkBlend = targetCompleteDark;
    }

    // Layer 1: Pre-rendered static room
    ctx.drawImage(this.staticWorldCanvas, 0, 0);

    // Layer 1b: Night-sky moonlit windows (for open windows in dark modes) & closed wooden shutters
    if (this.darknessAlpha > 0.01) {
      this.drawNightWindows(ctx, elapsedMs, this.darknessAlpha, windowsClosed);
    }
    this.drawClosedWindowShutters(ctx, windowsClosed, this.darknessAlpha);

    // Layer 1c: Wall-mounted light switch panel beside the DJ booth
    this.drawDjLightSwitch(ctx, elapsedMs, lightingMode, false);

    // Layer 2: Sunbeams/moonbeams, lamp glows (off in dark modes), fireplace warmth, reactive DJ dance pulse
    this.drawAmbientLighting(
      ctx,
      elapsedMs,
      dynamic?.dj ?? null,
      this.darknessAlpha,
      this.partyLightsAlpha,
      windowsClosed,
      fireplaceLit,
    );

    const now = Date.now();

    // Layer 2a: Realistic illuminated LED DJ dance floor with player-weight pressure reaction
    this.drawDjDanceFloor(
      ctx,
      elapsedMs,
      dtMs,
      dynamic?.dj ?? null,
      entities,
      dynamic?.emotes ?? [],
      now,
      this.partyLightsAlpha,
      dynamic?.onDanceFloorStep,
    );

    // Layer 2b: Floor frosting / smashed cake / slice splats beneath players & furniture fronts
    if (dynamic?.floorSplats && dynamic.floorSplats.length > 0) {
      for (const splat of dynamic.floorSplats) {
        if (splat.expiresAt > now) {
          this.drawCakeFloorSplat(ctx, splat, now);
        }
      }
    }

    // Layer 3: Y-sorted furniture props, floating balloons, cake, gifts & players
    const drawQueue: DrawableItem[] = [];
    const postLightmapOverlays: Array<(targetCtx: CanvasRenderingContext2D) => void> = [];

    for (const prop of this.world.sortedFurniture) {
      drawQueue.push({
        sortY: prop.sortY,
        draw: (targetCtx) => {
          drawFurnitureProp(targetCtx, prop);
          if (prop.kind === 'floor_lamp' && this.darknessAlpha > 0.05) {
            // Subtle dimmed lampshade tint so floor lamps visually appear turned off
            targetCtx.save();
            targetCtx.fillStyle = `rgba(26, 22, 38, ${0.58 * this.darknessAlpha})`;
            targetCtx.fillRect(prop.rect.x + 4, prop.rect.y + 4, 24, 20);
            targetCtx.restore();
          } else if (prop.kind === 'fireplace') {
            this.drawFireplaceFlames(
              targetCtx,
              prop.rect.x,
              prop.rect.y,
              elapsedMs,
              fireplaceLit,
              mantleCandlesLit,
            );
          } else if (prop.kind === 'grandfather_clock') {
            this.drawClockPendulum(targetCtx, prop.rect.x, prop.rect.y, elapsedMs);
          } else if (prop.kind === 'banquet_table') {
            this.drawTableCandleFlames(
              targetCtx,
              prop.rect.x,
              prop.rect.y,
              prop.rect.width,
              elapsedMs,
              banquetCandlesLit,
            );
          } else if (prop.kind === 'dj_booth') {
            this.drawDjAnimations(targetCtx, prop.rect.x, prop.rect.y, prop.rect.width, elapsedMs, dynamic?.dj ?? null);
          } else if (prop.kind === 'speaker') {
            this.drawSpeakerPulse(targetCtx, prop.rect.x, prop.rect.y, prop.rect.width, elapsedMs, dynamic?.dj ?? null);
          } else if (prop.kind === 'cake_table') {
            this.drawCakeAssembly(
              targetCtx,
              prop.rect.x,
              prop.rect.y,
              prop.rect.width,
              elapsedMs,
              dynamic?.cake ?? null,
              dynamic?.cakeUnlockAnimUntil ?? 0,
              dynamic?.cakeCutAnimUntil ?? 0,
              cakeCandlesLit,
            );
          } else if (prop.kind === 'gift_table') {
            this.drawGiftBoxesOnTable(
              targetCtx,
              prop.rect.x,
              prop.rect.y,
              prop.rect.width,
              elapsedMs,
              dynamic?.gifts ?? [],
              dynamic?.localRole ?? null,
            );
          } else if (prop.kind === 'tv_stand') {
            this.drawSharedTvScreen(
              targetCtx,
              prop.rect.x,
              prop.rect.y,
              prop.rect.width,
              prop.rect.height,
              elapsedMs,
              dynamic?.tv ?? null,
            );
          } else if (prop.kind === 'cake_fridge') {
            this.drawFridgeOverlay(
              targetCtx,
              prop.rect.x,
              prop.rect.y,
              prop.rect.width,
              prop.rect.height,
              elapsedMs,
              fridgeIsOpen,
            );
          }
        },
      });
    }

    // Floating balloons inside Balloon Area
    if (dynamic?.balloons) {
      for (const balloon of dynamic.balloons) {
        if (balloon.popped) continue;
        drawQueue.push({
          sortY: balloon.position.y + 8,
          draw: (targetCtx) =>
            this.drawBalloon(
              targetCtx,
              balloon,
              elapsedMs,
              dynamic.highlightedBalloonId === balloon.id,
            ),
        });
      }
    }

    // Players
    const activePlayerIds = new Set<string>();
    const playerChillLerp = Math.min(1, Math.max(0.04, dtMs / 380));
    for (const entity of entities) {
      activePlayerIds.add(entity.id);
      const targetPlayerChill = getEffectiveChillIntensity(
        chillIntensity,
        entity.position,
        fireplaceLit,
      );
      const prevPlayerChill = this.playerChillById.get(entity.id) ?? targetPlayerChill;
      let playerChill = prevPlayerChill + (targetPlayerChill - prevPlayerChill) * playerChillLerp;
      if (Math.abs(playerChill - targetPlayerChill) < 0.005) {
        playerChill = targetPlayerChill;
      }
      this.playerChillById.set(entity.id, playerChill);

      const warmth = getFireplaceWarmthAt(entity.position, fireplaceLit);
      const warmingByFire = chillIntensity > 0.08 && warmth > 0.12;

      const seat = entity.isSitting && entity.seatId ? findSeatById(entity.seatId) : null;
      const seatProp = seat ? (this.furnitureById.get(seat.propId) ?? null) : null;
      const playerSortY = seatProp ? seatProp.sortY + 2 : entity.position.y;

      const bubble = dynamic?.emotes.find((e) => e.playerId === entity.id && e.expiresAt > now) ?? null;
      const throwUntil = dynamic?.throwAnimByPlayer?.get(entity.id) ?? 0;
      const flashUntil = dynamic?.hitFlashByPlayer?.get(entity.id) ?? 0;
      let activeSlapActor: ActiveSlapVisual | null = null;
      let activeSlapTarget: ActiveSlapVisual | null = null;
      if (dynamic?.activeSlaps && dynamic.activeSlaps.length > 0) {
        for (let s = dynamic.activeSlaps.length - 1; s >= 0; s--) {
          const slap = dynamic.activeSlaps[s];
          if (now >= slap.startedAt + slap.durationMs) continue;
          if (!activeSlapActor && slap.actorId === entity.id) activeSlapActor = slap;
          if (!activeSlapTarget && slap.targetId === entity.id) activeSlapTarget = slap;
        }
      }
      drawQueue.push({
        sortY: playerSortY,
        draw: (targetCtx) =>
          this.drawPlayer(
            targetCtx,
            entity,
            elapsedMs,
            bubble,
            throwUntil > now,
            flashUntil > now,
            postLightmapOverlays,
            playerChill,
            warmingByFire ? warmth : 0,
            seat,
            seatProp,
            activeSlapActor,
            activeSlapTarget,
          ),
      });
    }
    for (const playerId of this.playerChillById.keys()) {
      if (!activePlayerIds.has(playerId)) {
        this.playerChillById.delete(playerId);
      }
    }

    // 8-Member Live Rabbit Party Band + 9th Special Red Pet Rabbit Kunu!
    if (dynamic?.activeRabbitBand) {
      const serverNow = now + (dynamic.serverTimeOffsetMs ?? 0);
      const bandElapsed = serverNow - dynamic.activeRabbitBand.startedAtServerTime;
      if (bandElapsed >= 0 && bandElapsed < dynamic.activeRabbitBand.durationMs) {
        if (this.lastParadeCelebrationId !== dynamic.activeRabbitBand.celebrationId) {
          this.lastParadeCelebrationId = dynamic.activeRabbitBand.celebrationId;
          this.lastParadePopperBurstIdx = -1;
          this.emergedBunnySoundSet.clear();
          this.kunuEmergeSoundPlayed = false;
        }
        const cakeTableProp = this.world.definition.furniture.find((item) => item.kind === 'cake_table');
        const tableRect = cakeTableProp
          ? cakeTableProp.rect
          : { x: 736, y: 440, width: 128, height: 80 };
        const tableOrigin = dynamic.activeRabbitBand.tableOrigin ?? {
          x: tableRect.x + tableRect.width * 0.5,
          y: tableRect.y + tableRect.height * 0.55,
        };
        const bbEntity = entities.find(
          (e) => e.id === dynamic.activeRabbitBand!.cutById || e.role === 'birthday_boy',
        );
        const bandAnchor = bbEntity ? bbEntity.position : dynamic.activeRabbitBand.center;
        const rabbits = this.computeRabbitBandState(
          bandAnchor,
          tableOrigin,
          tableRect,
          bandElapsed,
          dynamic.activeRabbitBand.durationMs,
        );
        const levels = dynamic.bandInstrumentLevels;
        for (let i = 0; i < rabbits.length; i++) {
          const r = rabbits[i];
          if (r.alpha <= 0.02) continue;
          if (!this.emergedBunnySoundSet.has(i) && r.alpha > 0.12) {
            this.emergedBunnySoundSet.add(i);
            dynamic.onBunnyEmerge?.(i, false);
          }
          const level = levels?.[r.instrument] ?? -1;
          drawQueue.push({
            sortY: r.sortY,
            draw: (targetCtx) =>
              this.drawBandRabbit(targetCtx, r, elapsedMs, level, tableRect, postLightmapOverlays),
          });
        }

        // Kunu — the Birthday Boy's special crimson-red pet rabbit (9th rabbit, moves independently!)
        const kunu = this.computeKunuState(
          bandAnchor,
          tableOrigin,
          tableRect,
          bandElapsed,
          dynamic.activeRabbitBand.durationMs,
        );
        if (kunu.alpha > 0.02) {
          if (!this.kunuEmergeSoundPlayed && kunu.alpha > 0.12) {
            this.kunuEmergeSoundPlayed = true;
            dynamic.onBunnyEmerge?.(9, true);
          }
          drawQueue.push({
            sortY: kunu.sortY,
            draw: (targetCtx) => this.drawKunuRabbit(targetCtx, kunu, elapsedMs, tableRect, postLightmapOverlays),
          });
        }

        // Trigger staggered confetti bursts + party popper sounds synchronized with parade poppers
        const burstTimes = [600, 6200, 9800, 12800, 14100];
        for (let b = 0; b < burstTimes.length; b++) {
          if (bandElapsed >= burstTimes[b] && b > this.lastParadePopperBurstIdx) {
            this.lastParadePopperBurstIdx = b;
            const isFinale = b === burstTimes.length - 1;
            const side = b % 2 === 0 ? -1 : 1;
            const bx = clamp(bandAnchor.x + side * (isFinale ? 0 : 95), 140, this.world.width - 140);
            const by = clamp(bandAnchor.y - 45, 110, this.world.height - 140);
            this.spawnBurst(
              bx,
              by,
              ['#ff5ccf', '#ffe073', '#4ae3d4', '#ff6b6b', '#a8ff99', '#c48ad1'],
              isFinale ? 36 : 24,
              isFinale ? 190 : 160,
              'square',
            );
            dynamic.onParadePopper?.(isFinale);
          }
        }
      }
    } else {
      this.lastParadeCelebrationId = null;
      this.lastParadePopperBurstIdx = -1;
      this.emergedBunnySoundSet.clear();
      this.kunuEmergeSoundPlayed = false;
    }

    // Synchronized couple & group dance floor rings/ribbons underneath characters
    if (dynamic?.emotes && dynamic.emotes.length > 0) {
      this.drawDanceFloorLinks(ctx, entities, dynamic.emotes, now, elapsedMs, postLightmapOverlays);
    }

    drawQueue.sort((a, b) => a.sortY - b.sortY);
    for (let i = 0; i < drawQueue.length; i++) {
      drawQueue[i].draw(ctx);
    }

    // Layer 4a: Slap comic swing arcs, Cake aim dotted trajectory line & flying cake-ball projectiles
    if (dynamic?.activeSlaps && dynamic.activeSlaps.length > 0) {
      for (const slap of dynamic.activeSlaps) {
        if (now < slap.startedAt + slap.durationMs) {
          this.drawSlapImpactFx(ctx, slap, now);
        }
      }
    }
    if (dynamic?.aimPreview && !options?.previewMode && !options?.paused) {
      this.drawCakeAimLine(ctx, entities, dynamic.aimPreview, elapsedMs);
    }
    if (dynamic?.projectiles) {
      for (const ball of dynamic.projectiles) {
        this.drawCakeBall(ctx, ball, elapsedMs);
      }
    }

    // Layer 4b: Dynamic night darkness lightmap + natural candlelight/moonlight + party spotlights
    if (this.darknessAlpha > 0.01) {
      this.drawDarknessLightmap(
        ctx,
        elapsedMs,
        entities,
        dynamic?.dj ?? null,
        dynamic?.tv ?? null,
        dynamic?.cake ?? null,
        this.darknessAlpha,
        this.partyLightsAlpha,
        this.completeDarkBlend,
        windowsClosed,
        fireplaceLit,
        mantleCandlesLit,
        banquetCandlesLit,
        cakeCandlesLit,
        fridgeIsOpen,
      );
      this.drawNaturalEmissiveGlows(
        ctx,
        elapsedMs,
        dynamic?.cake ?? null,
        this.darknessAlpha,
        windowsClosed,
        fireplaceLit,
        mantleCandlesLit,
        banquetCandlesLit,
        cakeCandlesLit,
        fridgeIsOpen,
      );
    }
    if (this.partyLightsAlpha > 0.01) {
      this.drawPartySpotlights(ctx, elapsedMs, dynamic?.dj ?? null, this.partyLightsAlpha);
    }
    // Always draw subtle real overhead DJ stage beams when DJ music plays (stronger in party/dark mode)
    this.drawDjStageLights(
      ctx,
      elapsedMs,
      dynamic?.dj ?? null,
      this.darknessAlpha,
      this.partyLightsAlpha,
    );
    // Synchronized party poppers, floating parade balloons & streamers during the rabbit parade
    if (dynamic?.activeRabbitBand) {
      const serverNow = now + (dynamic.serverTimeOffsetMs ?? 0);
      const bandElapsed = serverNow - dynamic.activeRabbitBand.startedAtServerTime;
      if (bandElapsed >= 0 && bandElapsed < dynamic.activeRabbitBand.durationMs) {
        const bbEntity = entities.find(
          (e) => e.id === dynamic.activeRabbitBand!.cutById || e.role === 'birthday_boy',
        );
        const bandAnchor = bbEntity ? bbEntity.position : dynamic.activeRabbitBand.center;
        this.drawParadeCelebrationFx(
          ctx,
          bandAnchor,
          bandElapsed,
          dynamic.activeRabbitBand.durationMs,
          elapsedMs,
        );
      }
    }
    if (chillIntensity > 0.01 || fridgeIsOpen) {
      this.drawFridgeChillAtmosphere(ctx, elapsedMs, fridgeIsOpen, chillIntensity, fireplaceLit);
    }

    // Layer 5: Drifting dust motes, bunting & fairy/party lights
    this.drawSunbeamDustMotes(ctx, elapsedMs, this.darknessAlpha, windowsClosed);
    this.drawBuntingAndLights(ctx, elapsedMs, dynamic?.dj ?? null, this.darknessAlpha, this.partyLightsAlpha);

    // Layer 5b: Crisp post-lightmap particles, player name tags, popping emojis & floating impact text
    this.drawParticles(ctx);
    for (let i = 0; i < postLightmapOverlays.length; i++) {
      postLightmapOverlays[i](ctx);
    }
    this.drawEmojiPops(ctx);
    this.drawFloatingTexts(ctx);

    // Layer 7: Subtle warm vignette (deeper midnight tint when room lights are off)
    this.drawWarmVignette(ctx, this.darknessAlpha, this.completeDarkBlend);

    if (options?.paused && !options?.previewMode) {
      ctx.fillStyle = 'rgba(22, 14, 10, 0.42)';
      ctx.fillRect(0, 0, this.world.width, this.world.height);
    }

    ctx.restore();
  }

  private drawNightWindows(
    ctx: CanvasRenderingContext2D,
    elapsedMs: number,
    alpha: number,
    windowsClosed: readonly boolean[],
  ): void {
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    const windows = this.world.definition.windows;
    for (let i = 0; i < windows.length; i++) {
      if (windowsClosed[i]) continue;
      const win = windows[i];
      // Deep midnight sky gradient
      const sky = ctx.createLinearGradient(0, win.y, 0, win.y + win.height);
      sky.addColorStop(0, '#091126');
      sky.addColorStop(0.6, '#14264d');
      sky.addColorStop(1, '#223e73');
      ctx.fillStyle = sky;
      ctx.fillRect(win.x, win.y, win.width, win.height);

      // Nighttime tree/hill silhouettes
      ctx.fillStyle = '#0c1528';
      ctx.fillRect(win.x, win.y + win.height - 15, win.width, 15);
      ctx.fillRect(win.x + 14, win.y + win.height - 21, 32, 7);
      ctx.fillRect(win.x + 62, win.y + win.height - 19, 28, 5);

      // Twinkling pixel stars
      const twinkleA = 0.55 + 0.45 * Math.sin(elapsedMs * 0.0024 + i * 1.9);
      const twinkleB = 0.55 + 0.45 * Math.sin(elapsedMs * 0.0031 + i * 2.7 + 1);
      ctx.fillStyle = `rgba(225, 240, 255, ${twinkleA})`;
      ctx.fillRect(win.x + 18, win.y + 8, 2, 2);
      ctx.fillRect(win.x + 76, win.y + 18, 2, 2);
      ctx.fillStyle = `rgba(210, 230, 255, ${twinkleB})`;
      ctx.fillRect(win.x + 42, win.y + 16, 2, 2);
      ctx.fillRect(win.x + 88, win.y + 9, 2, 2);

      // Luminous pixel full moon visible in the upper-right & inner-left windows
      if (i === 1 || i === 2) {
        const mx = win.x + (i === 1 ? 74 : 28);
        const my = win.y + 15;
        const mGlow = ctx.createRadialGradient(mx + 4, my + 4, 2, mx + 4, my + 4, 22);
        mGlow.addColorStop(0, 'rgba(205, 228, 255, 0.55)');
        mGlow.addColorStop(1, 'rgba(130, 175, 255, 0)');
        ctx.fillStyle = mGlow;
        ctx.beginPath();
        ctx.arc(mx + 4, my + 4, 22, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#e7f2ff';
        ctx.fillRect(mx, my + 2, 10, 8);
        ctx.fillRect(mx + 2, my, 6, 12);
        ctx.fillStyle = '#c4daf7';
        ctx.fillRect(mx + 2, my + 4, 3, 2);
        ctx.fillRect(mx + 6, my + 7, 2, 2);
      }

      // Redraw mullions over night pane
      ctx.fillStyle = '#402619';
      ctx.fillRect(win.x + Math.floor(win.width / 2) - 2, win.y, 4, win.height);
      ctx.fillRect(win.x, win.y + Math.floor(win.height / 2) - 2, win.width, 4);

      // Moon-tinted sheer curtains
      ctx.fillStyle = 'rgba(176, 198, 232, 0.52)';
      ctx.fillRect(win.x, win.y, 13, win.height);
      ctx.fillRect(win.x + win.width - 13, win.y, 13, win.height);
      ctx.fillStyle = 'rgba(128, 152, 194, 0.44)';
      ctx.fillRect(win.x + 4, win.y, 2, win.height);
      ctx.fillRect(win.x + win.width - 7, win.y, 2, win.height);
    }
    ctx.restore();
  }

  private drawClosedWindowShutters(
    ctx: CanvasRenderingContext2D,
    windowsClosed: readonly boolean[],
    darknessAlpha: number,
  ): void {
    const windows = this.world.definition.windows;
    for (let i = 0; i < windows.length; i++) {
      if (!windowsClosed[i]) continue;
      const win = windows[i];
      ctx.save();
      // Closed wooden shutters blocking outside light completely
      ctx.fillStyle = darknessAlpha > 0.35 ? '#261812' : '#4a2d1d';
      ctx.fillRect(win.x, win.y, win.width, win.height);

      // Left and right shutter panels
      const half = Math.floor(win.width / 2);
      const panelColor = darknessAlpha > 0.35 ? '#35221a' : '#633c26';
      const slatColor = darknessAlpha > 0.35 ? '#1e120e' : '#3a2215';
      const drawPanel = (px: number, pw: number) => {
        ctx.fillStyle = panelColor;
        ctx.fillRect(px + 2, win.y + 2, pw - 4, win.height - 4);
        ctx.fillStyle = slatColor;
        for (let sy = win.y + 8; sy < win.y + win.height - 8; sy += 7) {
          ctx.fillRect(px + 6, sy, pw - 12, 3);
        }
      };
      drawPanel(win.x, half);
      drawPanel(win.x + half, win.width - half);

      // Center seam & brass latch
      ctx.fillStyle = '#1b110d';
      ctx.fillRect(win.x + half - 1, win.y, 2, win.height);
      ctx.fillStyle = '#c89b3c';
      ctx.fillRect(win.x + half - 4, win.y + Math.floor(win.height / 2) - 2, 3, 5);
      ctx.fillRect(win.x + half + 1, win.y + Math.floor(win.height / 2) - 2, 3, 5);
      ctx.restore();
    }
  }

  private drawDjLightSwitch(
    ctx: CanvasRenderingContext2D,
    elapsedMs: number,
    mode: 'normal' | 'party' | 'natural',
    _hasPrompt: boolean,
  ): void {
    // Wall-mounted party lights control panel right next to the DJ booth / right speaker
    const x = 318;
    const y = 44;
    ctx.save();
    ctx.fillStyle = '#241814';
    ctx.fillRect(x, y, 26, 30);
    ctx.fillStyle = '#4b362d';
    ctx.fillRect(x + 2, y + 2, 22, 26);

    // Switch rocker plate
    ctx.fillStyle = '#d8cbb8';
    ctx.fillRect(x + 7, y + 11, 12, 12);
    ctx.fillStyle = mode === 'normal' ? '#f5ead6' : '#8e869c';
    ctx.fillRect(x + 9, mode === 'normal' ? y + 12 : y + 17, 8, 5);

    // Mode status LED
    const pulse = Math.sin(elapsedMs * 0.008) > 0;
    const ledColor =
      mode === 'normal'
        ? '#ffd97d'
        : mode === 'party'
          ? pulse
            ? '#ff5ccf'
            : '#4ae3d4'
          : '#8fbaff';
    ctx.fillStyle = ledColor;
    ctx.fillRect(x + 10, y + 5, 6, 4);

    if (mode !== 'normal') {
      ctx.fillStyle =
        mode === 'party'
          ? pulse
            ? 'rgba(255, 92, 207, 0.35)'
            : 'rgba(74, 227, 212, 0.35)'
          : 'rgba(143, 186, 255, 0.3)';
      ctx.beginPath();
      ctx.arc(x + 13, y + 7, 10, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawAmbientLighting(
    ctx: CanvasRenderingContext2D,
    elapsedMs: number,
    dj: DjState | null,
    darknessAlpha: number,
    partyAlpha: number,
    windowsClosed: readonly boolean[],
    fireplaceLit: boolean,
  ): void {
    const wallBottom = PLAYABLE_BOUNDS.minY;
    const dayFactor = clamp(1 - darknessAlpha, 0, 1);

    // Warm sunset window beams (skip closed windows & fade out as room lights turn off into night)
    if (dayFactor > 0.01) {
      const windows = this.world.definition.windows;
      for (let i = 0; i < windows.length; i++) {
        if (windowsClosed[i]) continue;
        const win = windows[i];
        const grad = ctx.createLinearGradient(win.x, wallBottom, win.x + 34, wallBottom + 168);
        grad.addColorStop(0, `rgba(255, 214, 138, ${0.22 * dayFactor})`);
        grad.addColorStop(1, 'rgba(255, 214, 138, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(win.x + 4, wallBottom);
        ctx.lineTo(win.x + win.width - 4, wallBottom);
        ctx.lineTo(win.x + win.width + 32, wallBottom + 168);
        ctx.lineTo(win.x - 10, wallBottom + 168);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Reactive DJ booth light pools when music is playing (or when party lights are on)
    const showDjPools = Boolean(dj?.isPlaying) || partyAlpha > 0.05;
    if (showDjPools && (dayFactor > 0.2 || partyAlpha > 0.05)) {
      const bpm = DJ_TRACKS[dj?.trackIndex ?? 0]?.bpm ?? 120;
      const beat = Math.abs(Math.sin((elapsedMs / 1000) * (bpm / 60) * Math.PI));
      const poolStrength = dj?.isPlaying ? 1 : partyAlpha * 0.85;
      const poolA = ctx.createRadialGradient(170, 224, 12, 170, 224, 125 + beat * 36);
      poolA.addColorStop(0, `rgba(180, 93, 240, ${(0.24 + beat * 0.16) * poolStrength})`);
      poolA.addColorStop(1, 'rgba(180, 93, 240, 0)');
      ctx.fillStyle = poolA;
      ctx.beginPath();
      ctx.arc(170, 224, 125 + beat * 36, 0, Math.PI * 2);
      ctx.fill();

      const poolB = ctx.createRadialGradient(258, 228, 10, 258, 228, 100 + beat * 28);
      poolB.addColorStop(0, `rgba(74, 227, 212, ${(0.2 + beat * 0.14) * poolStrength})`);
      poolB.addColorStop(1, 'rgba(74, 227, 212, 0)');
      ctx.fillStyle = poolB;
      ctx.beginPath();
      ctx.arc(258, 228, 100 + beat * 28, 0, Math.PI * 2);
      ctx.fill();
    }

    // Crackling fireplace floor warmth (only when fire is lit)
    if (fireplaceLit) {
      const fireplace = this.world.definition.furniture.find((item) => item.kind === 'fireplace');
      if (fireplace) {
        const flicker = 0.9 + Math.sin(elapsedMs * 0.011) * 0.06 + Math.cos(elapsedMs * 0.019) * 0.04;
        const fx = fireplace.rect.x + fireplace.rect.width * 0.5;
        const fy = fireplace.rect.y + 106;
        const fireGlow = ctx.createRadialGradient(fx, fy, 10, fx, fy, 155 * flicker);
        fireGlow.addColorStop(0, `rgba(255, 168, 76, ${0.34 + darknessAlpha * 0.14})`);
        fireGlow.addColorStop(0.5, 'rgba(235, 118, 48, 0.16)');
        fireGlow.addColorStop(1, 'rgba(235, 118, 48, 0)');
        ctx.fillStyle = fireGlow;
        ctx.beginPath();
        ctx.arc(fx, fy, 155 * flicker, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Gentle floor lamp glow pools (shut off when room lights are down!)
    if (dayFactor > 0.01) {
      const pulse = 0.94 + Math.sin(elapsedMs * 0.0022) * 0.06;
      const lamps = this.world.definition.furniture.filter((item) => item.kind === 'floor_lamp');
      for (const lamp of lamps) {
        const cx = lamp.rect.x + lamp.rect.width * 0.5;
        const cy = lamp.rect.y + 18;
        const radius = 98 * pulse;
        const glow = ctx.createRadialGradient(cx, cy, 8, cx, cy, radius);
        glow.addColorStop(0, `rgba(255, 224, 140, ${0.32 * dayFactor})`);
        glow.addColorStop(0.55, `rgba(255, 198, 108, ${0.12 * dayFactor})`);
        glow.addColorStop(1, 'rgba(255, 198, 108, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private drawDarknessLightmap(
    ctx: CanvasRenderingContext2D,
    elapsedMs: number,
    entities: readonly RenderableEntity[],
    dj: DjState | null,
    tv: TvState | null,
    cake: CakeStateSnapshot | null,
    darknessAlpha: number,
    partyAlpha: number,
    completeDarkBlend: number,
    windowsClosed: readonly boolean[],
    fireplaceLit: boolean,
    mantleCandlesLit: boolean,
    banquetCandlesLit: boolean,
    cakeCandlesLit: boolean,
    fridgeIsOpen: boolean,
  ): void {
    const lm = this.lightmapCanvas;
    const lctx = this.lightmapCtx;
    if (!lm || !lctx) return;

    const sx = lm.width / this.world.width;
    const sy = lm.height / this.world.height;

    const punchRadial = (x: number, y: number, r: number, strength = 1) => {
      const gx = x * sx;
      const gy = y * sy;
      const gr = r * sx;
      const grad = lctx.createRadialGradient(gx, gy, gr * 0.08, gx, gy, gr);
      grad.addColorStop(0, `rgba(0, 0, 0, ${clamp(strength, 0, 1)})`);
      grad.addColorStop(0.55, `rgba(0, 0, 0, ${clamp(strength * 0.52, 0, 1)})`);
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      lctx.fillStyle = grad;
      lctx.beginPath();
      lctx.arc(gx, gy, gr, 0, Math.PI * 2);
      lctx.fill();
    };

    lctx.save();
    lctx.globalCompositeOperation = 'source-over';
    lctx.clearRect(0, 0, lm.width, lm.height);

    // Rich midnight darkness tint that reaches near-total blackness (0.985) when every natural light is off
    const baseOpacity =
      partyAlpha > 0.2 ? 0.72 : 0.8 + completeDarkBlend * 0.185;
    const fillColor =
      partyAlpha > 0.2
        ? `rgba(11, 8, 28, ${baseOpacity * darknessAlpha})`
        : completeDarkBlend > 0.5
          ? `rgba(3, 4, 9, ${baseOpacity * darknessAlpha})`
          : `rgba(8, 13, 32, ${baseOpacity * darknessAlpha})`;
    lctx.fillStyle = fillColor;
    lctx.fillRect(0, 0, lm.width, lm.height);

    // Punch out light openings so open windows, lit fire, lit candles & party beams shine through
    lctx.globalCompositeOperation = 'destination-out';

    // 1. Moonlight window panes & diagonal floor shafts (open windows only)
    const wallBottom = PLAYABLE_BOUNDS.minY;
    const windows = this.world.definition.windows;
    for (let i = 0; i < windows.length; i++) {
      if (windowsClosed[i]) continue;
      const win = windows[i];
      const winGrad = lctx.createLinearGradient(
        (win.x + win.width * 0.5) * sx,
        win.y * sy,
        (win.x + win.width * 0.5 + 24) * sx,
        (wallBottom + 235) * sy,
      );
      winGrad.addColorStop(0, 'rgba(0, 0, 0, 0.92)');
      winGrad.addColorStop(0.32, 'rgba(0, 0, 0, 0.68)');
      winGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      lctx.fillStyle = winGrad;
      lctx.beginPath();
      lctx.moveTo(win.x * sx, win.y * sy);
      lctx.lineTo((win.x + win.width) * sx, win.y * sy);
      lctx.lineTo((win.x + win.width + 64) * sx, (wallBottom + 235) * sy);
      lctx.lineTo((win.x - 18) * sx, (wallBottom + 235) * sy);
      lctx.closePath();
      lctx.fill();
    }

    // 2. Crackling fireplace hearth + mantle candles (each controlled independently)
    const flicker = 0.92 + Math.sin(elapsedMs * 0.011) * 0.05 + Math.cos(elapsedMs * 0.017) * 0.03;
    const fireplace = this.world.definition.furniture.find((item) => item.kind === 'fireplace');
    if (fireplace) {
      if (fireplaceLit) {
        const fx = fireplace.rect.x + fireplace.rect.width * 0.5;
        const fy = fireplace.rect.y + 84;
        punchRadial(fx, fy, 245 * flicker, 0.96);
        punchRadial(fx, fy + 64, 170 * flicker, 0.65);
      }
      if (mantleCandlesLit) {
        punchRadial(fireplace.rect.x + 21, fireplace.rect.y + 20, 62 * flicker, 0.72);
        punchRadial(fireplace.rect.x + 139, fireplace.rect.y + 20, 62 * flicker, 0.72);
      }
    }

    // 3. Banquet table twin brass candles
    if (banquetCandlesLit) {
      const banquet = this.world.definition.furniture.find((item) => item.kind === 'banquet_table');
      if (banquet) {
        const cFlicker = 0.93 + Math.sin(elapsedMs * 0.012) * 0.07;
        punchRadial(banquet.rect.x + 113, banquet.rect.y + 18, 138 * cFlicker, 0.88);
        punchRadial(banquet.rect.x + banquet.rect.width - 111, banquet.rect.y + 18, 138 * cFlicker, 0.88);
      }
    }

    // 4. Birthday cake candles (warm centerpiece glow while uncut and lit)
    if (!cake?.isCut && cakeCandlesLit) {
      const cakeTable = this.world.definition.furniture.find((item) => item.kind === 'cake_table');
      if (cakeTable) {
        const cx = cakeTable.rect.x + cakeTable.rect.width * 0.5;
        const cy = cakeTable.rect.y + 12;
        const kFlicker = 0.92 + Math.sin(elapsedMs * 0.015) * 0.08;
        punchRadial(cx, cy, 138 * kFlicker, 0.9);
      }
    }

    // 5. Shared TV gentle screen glow if turned on
    if (tv?.isOn) {
      const tvStand = this.world.definition.furniture.find((item) => item.kind === 'tv_stand');
      if (tvStand) {
        punchRadial(tvStand.rect.x + tvStand.rect.width * 0.5, tvStand.rect.y + 40, 148, 0.65);
      }
    }

    // 5b. Open cake fridge cool interior light spill
    if (fridgeIsOpen) {
      const fridge = this.world.definition.furniture.find((item) => item.kind === 'cake_fridge');
      if (fridge) {
        const fx = fridge.rect.x + fridge.rect.width * 0.5;
        const fy = fridge.rect.y + fridge.rect.height - 6;
        punchRadial(fx, fy - 12, 165, 0.92);
        punchRadial(fx, fy + 38, 128, 0.68);
      }
    }

    // 6. DJ booth console LEDs & illuminated dance floor cutout
    const djAuraStrength =
      partyAlpha > 0.1 ? 0.85 : (1 - completeDarkBlend) * 0.36 + completeDarkBlend * 0.12;
    punchRadial(204, 166, partyAlpha > 0.1 ? 94 : 62, djAuraStrength);
    const floorCx = DJ_DANCE_FLOOR.x + DJ_DANCE_FLOOR.width * 0.5;
    const floorCy = DJ_DANCE_FLOOR.y + DJ_DANCE_FLOOR.height * 0.5;
    const floorGlowStrength = dj?.isPlaying
      ? 0.92
      : partyAlpha > 0.1
        ? 0.72
        : 0.42;
    punchRadial(floorCx, floorCy, 168, floorGlowStrength);

    // 7. Gentle readability aura around each connected player (minimal in complete darkness)
    const playerAuraRadius = 76 - completeDarkBlend * 32;
    const playerAuraStrength = 0.28 * (1 - completeDarkBlend) + 0.06 * completeDarkBlend;
    for (let i = 0; i < entities.length; i++) {
      const e = entities[i];
      punchRadial(e.position.x, e.position.y - 16, playerAuraRadius, playerAuraStrength);
    }

    // 8. Party mode sweeping spotlight cutouts
    if (partyAlpha > 0.02) {
      const bpm = DJ_TRACKS[dj?.trackIndex ?? 0]?.bpm ?? 120;
      const speed = (dj?.isPlaying ? bpm / 60 : 0.7) * 0.9;
      const t = (elapsedMs / 1000) * speed;
      const targets = [
        { x: 460 + Math.sin(t * 1.1) * 280, y: 360 + Math.cos(t * 0.8) * 180, r: 195 },
        { x: 1120 + Math.cos(t * 0.95) * 270, y: 370 + Math.sin(t * 1.2) * 170, r: 195 },
        { x: 800 + Math.sin(t * 1.45 + 1.2) * 320, y: 560 + Math.cos(t * 0.9 + 0.6) * 160, r: 185 },
      ];
      for (const spot of targets) {
        punchRadial(spot.x, spot.y, spot.r, 0.72 * partyAlpha);
      }
    }

    lctx.restore();

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(lm, 0, 0, this.world.width, this.world.height);
    ctx.restore();
  }

  private drawNaturalEmissiveGlows(
    ctx: CanvasRenderingContext2D,
    elapsedMs: number,
    cake: CakeStateSnapshot | null,
    alpha: number,
    windowsClosed: readonly boolean[],
    fireplaceLit: boolean,
    mantleCandlesLit: boolean,
    banquetCandlesLit: boolean,
    cakeCandlesLit: boolean,
    fridgeIsOpen: boolean,
  ): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const wallBottom = PLAYABLE_BOUNDS.minY;

    // 1. Crisp silver-blue moonlight beams streaming from OPEN windows
    const windows = this.world.definition.windows;
    for (let i = 0; i < windows.length; i++) {
      if (windowsClosed[i]) continue;
      const win = windows[i];
      const grad = ctx.createLinearGradient(win.x, wallBottom - 6, win.x + 50, wallBottom + 230);
      grad.addColorStop(0, `rgba(155, 198, 255, ${0.26 * alpha})`);
      grad.addColorStop(0.5, `rgba(120, 168, 240, ${0.12 * alpha})`);
      grad.addColorStop(1, 'rgba(95, 140, 225, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(win.x + 6, wallBottom - 4);
      ctx.lineTo(win.x + win.width - 6, wallBottom - 4);
      ctx.lineTo(win.x + win.width + 64, wallBottom + 230);
      ctx.lineTo(win.x - 16, wallBottom + 230);
      ctx.closePath();
      ctx.fill();
    }

    // 2. Warm crackling fireplace light, floating embers & mantle candle halos
    const flicker = 0.92 + Math.sin(elapsedMs * 0.013) * 0.05 + Math.cos(elapsedMs * 0.021) * 0.03;
    const fireplace = this.world.definition.furniture.find((item) => item.kind === 'fireplace');
    if (fireplace) {
      if (fireplaceLit) {
        const fx = fireplace.rect.x + fireplace.rect.width * 0.5;
        const fy = fireplace.rect.y + 84;
        const fGrad = ctx.createRadialGradient(fx, fy, 8, fx, fy, 200 * flicker);
        fGrad.addColorStop(0, `rgba(255, 148, 52, ${0.38 * alpha})`);
        fGrad.addColorStop(0.45, `rgba(235, 98, 32, ${0.16 * alpha})`);
        fGrad.addColorStop(1, 'rgba(235, 80, 20, 0)');
        ctx.fillStyle = fGrad;
        ctx.beginPath();
        ctx.arc(fx, fy, 200 * flicker, 0, Math.PI * 2);
        ctx.fill();

        // Tiny rising glowing embers
        for (let i = 0; i < 6; i++) {
          const cycle = (elapsedMs * 0.0011 + i * 0.17) % 1;
          const ex = fx - 22 + ((i * 19) % 44) + Math.sin(elapsedMs * 0.004 + i) * 5;
          const ey = fy - cycle * 44;
          ctx.fillStyle = `rgba(255, 200, 95, ${(1 - cycle) * 0.85 * alpha})`;
          ctx.fillRect(Math.round(ex), Math.round(ey), 2, 2);
        }
      }

      if (mantleCandlesLit) {
        for (const mx of [fireplace.rect.x + 21, fireplace.rect.x + 139]) {
          const mc = ctx.createRadialGradient(mx, fireplace.rect.y + 20, 2, mx, fireplace.rect.y + 20, 48 * flicker);
          mc.addColorStop(0, `rgba(255, 206, 98, ${0.42 * alpha})`);
          mc.addColorStop(1, 'rgba(255, 160, 60, 0)');
          ctx.fillStyle = mc;
          ctx.beginPath();
          ctx.arc(mx, fireplace.rect.y + 20, 48 * flicker, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 3. Banquet table twin brass candlesticks
    if (banquetCandlesLit) {
      const banquet = this.world.definition.furniture.find((item) => item.kind === 'banquet_table');
      if (banquet) {
        const cFlicker = 0.92 + Math.sin(elapsedMs * 0.012 + 0.7) * 0.08;
        for (const cx of [banquet.rect.x + 113, banquet.rect.x + banquet.rect.width - 111]) {
          const cy = banquet.rect.y + 18;
          const cg = ctx.createRadialGradient(cx, cy, 3, cx, cy, 108 * cFlicker);
          cg.addColorStop(0, `rgba(255, 206, 102, ${0.42 * alpha})`);
          cg.addColorStop(0.45, `rgba(240, 142, 48, ${0.15 * alpha})`);
          cg.addColorStop(1, 'rgba(240, 110, 30, 0)');
          ctx.fillStyle = cg;
          ctx.beginPath();
          ctx.arc(cx, cy, 108 * cFlicker, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 4. Birthday cake candles halo
    if (!cake?.isCut && cakeCandlesLit) {
      const cakeTable = this.world.definition.furniture.find((item) => item.kind === 'cake_table');
      if (cakeTable) {
        const kx = cakeTable.rect.x + cakeTable.rect.width * 0.5;
        const ky = cakeTable.rect.y + 4;
        const kFlicker = 0.93 + Math.sin(elapsedMs * 0.015) * 0.07;
        const kg = ctx.createRadialGradient(kx, ky, 4, kx, ky, 108 * kFlicker);
        kg.addColorStop(0, `rgba(255, 214, 110, ${0.44 * alpha})`);
        kg.addColorStop(0.5, `rgba(240, 138, 56, ${0.14 * alpha})`);
        kg.addColorStop(1, 'rgba(240, 110, 30, 0)');
        ctx.fillStyle = kg;
        ctx.beginPath();
        ctx.arc(kx, ky, 108 * kFlicker, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 5. Open cake fridge cool blue-white interior light beam
    if (fridgeIsOpen) {
      const fridge = this.world.definition.furniture.find((item) => item.kind === 'cake_fridge');
      if (fridge) {
        const fx = fridge.rect.x + fridge.rect.width * 0.5;
        const fy = fridge.rect.y + fridge.rect.height - 10;
        const fGrad = ctx.createRadialGradient(fx, fy, 6, fx, fy + 18, 145);
        fGrad.addColorStop(0, `rgba(210, 240, 255, ${0.42 * alpha})`);
        fGrad.addColorStop(0.5, `rgba(145, 205, 255, ${0.18 * alpha})`);
        fGrad.addColorStop(1, 'rgba(110, 170, 240, 0)');
        ctx.fillStyle = fGrad;
        ctx.beginPath();
        ctx.arc(fx, fy + 18, 145, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  private drawFridgeOverlay(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    elapsedMs: number,
    isOpen: boolean,
  ): void {
    ctx.save();
    if (!isOpen) {
      // Closed state: miniature "CAKES" badge + gentle blinking mint-blue indicator LED
      ctx.fillStyle = '#2d4440';
      ctx.fillRect(x + 14, y + 18, 40, 11);
      ctx.fillStyle = '#e7f7f3';
      ctx.font = '700 8px "Silkscreen", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('CAKES', x + 34, y + 24);

      const ledPulse = 0.6 + 0.4 * Math.sin(elapsedMs * 0.004);
      ctx.fillStyle = `rgba(130, 232, 255, ${ledPulse.toFixed(2)})`;
      ctx.fillRect(x + 12, y + 42, 4, 4);
      ctx.restore();
      return;
    }

    // Open state: cool white/blue glowing interior packed with infinite frosted birthday cakes
    const innerX = x + 6;
    const innerY = y + 12;
    const innerW = width - 16;
    const innerH = height - 22;

    // Floor light spill right in front of the open door
    const spill = ctx.createRadialGradient(
      x + width * 0.5,
      y + height,
      4,
      x + width * 0.5,
      y + height + 24,
      82,
    );
    spill.addColorStop(0, 'rgba(215, 244, 255, 0.34)');
    spill.addColorStop(1, 'rgba(145, 210, 255, 0)');
    ctx.fillStyle = spill;
    ctx.beginPath();
    ctx.arc(x + width * 0.5, y + height + 24, 82, 0, Math.PI * 2);
    ctx.fill();

    // Glowing icy interior cavity
    const bg = ctx.createLinearGradient(0, innerY, 0, innerY + innerH);
    bg.addColorStop(0, '#eefaff');
    bg.addColorStop(0.55, '#c7ecfb');
    bg.addColorStop(1, '#9ad1ea');
    ctx.fillStyle = bg;
    ctx.fillRect(innerX, innerY, innerW, innerH);

    // Three glass shelves with stacked infinite mini birthday cakes
    const shelfOffsets = [18, 35, 51];
    const frostingColors = ['#ff9ebb', '#ffe082', '#a8e6cf', '#ff85a2', '#f7b267', '#b8e1ff'];
    shelfOffsets.forEach((offY, shelfIdx) => {
      const sy = innerY + offY;
      // Glass shelf rail
      ctx.fillStyle = '#5da2c2';
      ctx.fillRect(innerX + 2, sy, innerW - 4, 2);
      // Row of cute mini cakes on each shelf
      for (let i = 0; i < 3; i++) {
        const cx = innerX + 6 + i * 18;
        const cy = sy - 11;
        const frost = frostingColors[(shelfIdx * 3 + i) % frostingColors.length];
        // Cake plate
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(cx - 1, cy + 9, 14, 2);
        // Sponge base
        ctx.fillStyle = '#f3d2a8';
        ctx.fillRect(cx, cy + 4, 12, 5);
        // Frosting top + cherry/candle dot
        ctx.fillStyle = frost;
        ctx.fillRect(cx, cy + 1, 12, 4);
        ctx.fillStyle = '#ff4d6d';
        ctx.fillRect(cx + 5, cy - 1, 2, 2);
      }
    });

    // Subtle frosty mist shimmer at the top light strip
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.fillRect(innerX + 8, innerY + 1, innerW - 16, 3);

    // Swung-open retro cream-mint door angled to the right
    const doorX = x + width - 10;
    const doorY = y + 10;
    ctx.fillStyle = '#3e5c57';
    ctx.fillRect(doorX, doorY, 16, height - 16);
    ctx.fillStyle = '#b9ddd4';
    ctx.fillRect(doorX + 2, doorY + 2, 12, height - 20);
    // Inside door shelf trays
    ctx.fillStyle = '#e7f7fb';
    ctx.fillRect(doorX + 3, doorY + 14, 8, 6);
    ctx.fillRect(doorX + 3, doorY + 34, 8, 6);
    // Chrome handle lip peeking out
    ctx.fillStyle = '#eaf5f8';
    ctx.fillRect(doorX + 13, doorY + 22, 3, 14);
    ctx.restore();
  }

  private drawPartySpotlights(
    ctx: CanvasRenderingContext2D,
    elapsedMs: number,
    dj: DjState | null,
    partyAlpha: number,
  ): void {
    const bpm = DJ_TRACKS[dj?.trackIndex ?? 0]?.bpm ?? 120;
    const speed = (dj?.isPlaying ? bpm / 60 : 0.7) * 0.9;
    const t = (elapsedMs / 1000) * speed;
    const beatPulse = 0.78 + 0.22 * Math.abs(Math.sin(t * Math.PI));

    const beams: Array<{
      originX: number;
      originY: number;
      targetX: number;
      targetY: number;
      spread: number;
      rgb: string;
    }> = [
      {
        originX: 165,
        originY: 24,
        targetX: 460 + Math.sin(t * 1.1) * 280,
        targetY: 360 + Math.cos(t * 0.8) * 180,
        spread: 115,
        rgb: '214, 78, 255',
      },
      {
        originX: 280,
        originY: 24,
        targetX: 800 + Math.sin(t * 1.45 + 1.2) * 320,
        targetY: 560 + Math.cos(t * 0.9 + 0.6) * 160,
        spread: 125,
        rgb: '64, 232, 218',
      },
      {
        originX: 1320,
        originY: 24,
        targetX: 1120 + Math.cos(t * 0.95) * 270,
        targetY: 370 + Math.sin(t * 1.2) * 170,
        spread: 120,
        rgb: '255, 198, 72',
      },
      {
        originX: 800,
        originY: 16,
        targetX: 800 + Math.cos(t * 1.3) * 380,
        targetY: 640 + Math.sin(t * 1.05) * 150,
        spread: 110,
        rgb: '255, 92, 168',
      },
    ];

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (const beam of beams) {
      const grad = ctx.createLinearGradient(beam.originX, beam.originY, beam.targetX, beam.targetY);
      grad.addColorStop(0, `rgba(${beam.rgb}, ${0.26 * partyAlpha * beatPulse})`);
      grad.addColorStop(0.65, `rgba(${beam.rgb}, ${0.1 * partyAlpha * beatPulse})`);
      grad.addColorStop(1, `rgba(${beam.rgb}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(beam.originX - 8, beam.originY);
      ctx.lineTo(beam.originX + 8, beam.originY);
      ctx.lineTo(beam.targetX + beam.spread, beam.targetY + 60);
      ctx.lineTo(beam.targetX - beam.spread, beam.targetY + 60);
      ctx.closePath();
      ctx.fill();

      // Floor spot pool
      const spot = ctx.createRadialGradient(beam.targetX, beam.targetY, 10, beam.targetX, beam.targetY, beam.spread);
      spot.addColorStop(0, `rgba(${beam.rgb}, ${0.24 * partyAlpha * beatPulse})`);
      spot.addColorStop(1, `rgba(${beam.rgb}, 0)`);
      ctx.fillStyle = spot;
      ctx.beginPath();
      ctx.arc(beam.targetX, beam.targetY, beam.spread, 0, Math.PI * 2);
      ctx.fill();
    }

    // Drifting disco bokeh sparks across the dark party room
    const bokehColors = ['255, 92, 207', '74, 227, 212', '255, 214, 92', '180, 110, 255'];
    for (let i = 0; i < 16; i++) {
      const seed = i * 97 + 13;
      const bx = 64 + ((seed * 17 + elapsedMs * (0.012 + (i % 3) * 0.004)) % (this.world.width - 128));
      const by = 112 + ((seed * 23 + Math.sin(elapsedMs * 0.001 + i) * 32) % (this.world.height - 200));
      const twinkle = 0.25 + 0.75 * Math.abs(Math.sin(elapsedMs * 0.003 + i * 1.4));
      ctx.fillStyle = `rgba(${bokehColors[i % bokehColors.length]}, ${0.28 * twinkle * partyAlpha})`;
      ctx.fillRect(Math.round(bx), Math.round(by), 4, 4);
    }

    ctx.restore();
  }

  private drawDjAnimations(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    elapsedMs: number,
    dj: DjState | null,
  ): void {
    const playing = Boolean(dj?.isPlaying);
    const bpm = DJ_TRACKS[dj?.trackIndex ?? 0]?.bpm ?? 120;
    const t = (elapsedMs / 1000) * (bpm / 60);

    // Spinning vinyl highlight ticks
    if (playing) {
      const ang = t * Math.PI * 2;
      for (const cx of [x + 30, x + width - 30]) {
        const dx = Math.round(Math.cos(ang) * 4);
        const dy = Math.round(Math.sin(ang) * 2);
        ctx.fillStyle = '#e5d8ff';
        ctx.fillRect(cx + dx - 1, y + 13 + dy, 3, 2);
      }
    }

    // Animated equalizer bars on front panel of DJ booth
    const barCount = 10;
    for (let i = 0; i < barCount; i++) {
      const h = playing
        ? Math.max(3, Math.round(4 + Math.abs(Math.sin(t * 2.4 + i * 0.9)) * 14))
        : 3;
      const bx = x + 16 + i * 11;
      const by = y + 44 - h;
      ctx.fillStyle = i % 3 === 0 ? '#4ae3d4' : i % 3 === 1 ? '#b45df0' : '#f2c14e';
      ctx.fillRect(bx, by, 7, h);
    }

    // Tiny status LED
    ctx.fillStyle = playing ? '#4ae3a4' : '#d96b6b';
    ctx.fillRect(x + width - 16, y + 26, 4, 4);
  }

  private drawSpeakerPulse(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    elapsedMs: number,
    dj: DjState | null,
  ): void {
    if (!dj?.isPlaying) return;
    const bpm = DJ_TRACKS[dj.trackIndex]?.bpm ?? 120;
    const phase = (elapsedMs / 1000) * (bpm / 60) * Math.PI;
    const thump = Math.abs(Math.sin(phase));
    const cx = x + width * 0.5;
    const cy = y + 44;
    if (thump > 0.48) {
      const intensity = (thump - 0.48) / 0.52;
      ctx.fillStyle = `rgba(74, 227, 212, ${(0.28 + intensity * 0.52).toFixed(3)})`;
      ctx.fillRect(x + 12, y + 38, width - 24, 12);
      ctx.strokeStyle = `rgba(255, 92, 207, ${(intensity * 0.65).toFixed(3)})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 10 + (1 - intensity) * 18, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Small top tweeter LED ring
    ctx.fillStyle = thump > 0.72 ? '#ffe073' : '#4ae3d4';
    ctx.fillRect(Math.round(cx - 2), y + 14, 4, 4);
  }

  private drawBalloon(
    ctx: CanvasRenderingContext2D,
    balloon: BalloonPublic,
    elapsedMs: number,
    highlighted: boolean,
  ): void {
    const bob = Math.sin(elapsedMs * 0.0028 + balloon.index * 1.1) * 5;
    const sway = Math.cos(elapsedMs * 0.0019 + balloon.index * 0.7) * 2;
    const bx = Math.round(balloon.position.x + sway);
    const by = Math.round(balloon.position.y - 26 + bob);

    // Grounded contact shadow below balloon anchor
    ctx.fillStyle = 'rgba(24, 12, 8, 0.25)';
    ctx.beginPath();
    ctx.ellipse(balloon.position.x, balloon.position.y + 4, 9, 4, 0, 0, Math.PI * 2);
    ctx.fill();

    // Target proximity ring
    if (highlighted) {
      ctx.strokeStyle = 'rgba(255, 232, 138, 0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(balloon.position.x, balloon.position.y + 4, 16, 8, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // String
    ctx.strokeStyle = 'rgba(245, 235, 220, 0.72)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(bx, by + 16);
    ctx.quadraticCurveTo(bx - 3, by + 28, balloon.position.x, balloon.position.y + 2);
    ctx.stroke();

    // Pixel balloon body (outline + color + highlight sheen + knot)
    ctx.fillStyle = '#241813';
    ctx.fillRect(bx - 10, by - 12, 20, 24);
    ctx.fillRect(bx - 12, by - 8, 24, 16);
    ctx.fillRect(bx - 7, by - 14, 14, 28);

    ctx.fillStyle = balloon.color;
    ctx.fillRect(bx - 9, by - 11, 18, 22);
    ctx.fillRect(bx - 10, by - 7, 20, 14);
    ctx.fillRect(bx - 6, by - 13, 12, 26);

    // Gloss specular pixel
    ctx.fillStyle = 'rgba(255, 255, 255, 0.52)';
    ctx.fillRect(bx - 6, by - 9, 4, 6);
    ctx.fillRect(bx - 5, by - 11, 2, 2);

    // Knot
    ctx.fillStyle = '#f2e0c2';
    ctx.fillRect(bx - 2, by + 13, 4, 3);
  }

  private drawCakeAssembly(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    elapsedMs: number,
    cake: CakeStateSnapshot | null,
    unlockAnimUntil: number,
    cutAnimUntil: number,
    cakeCandlesLit = true,
  ): void {
    const cx = Math.round(x + width * 0.5);
    const baseY = y + 32;
    const isLocked = !cake || cake.lockState === 'locked';
    const isCut = Boolean(cake?.isCut);

    if (!isCut) {
      // Whole celebratory 2-tier birthday cake
      // Bottom tier
      ctx.fillStyle = '#5c3322';
      ctx.fillRect(cx - 26, baseY - 14, 52, 18);
      ctx.fillStyle = '#f7e4cf';
      ctx.fillRect(cx - 24, baseY - 12, 48, 14);
      ctx.fillStyle = '#e48d9e';
      ctx.fillRect(cx - 24, baseY - 12, 48, 5);
      // Frosting drips
      for (let dx = -20; dx <= 18; dx += 8) {
        ctx.fillRect(cx + dx, baseY - 7, 4, dx % 16 === 0 ? 5 : 3);
      }

      // Top tier
      ctx.fillStyle = '#5c3322';
      ctx.fillRect(cx - 18, baseY - 28, 36, 16);
      ctx.fillStyle = '#fff5e4';
      ctx.fillRect(cx - 16, baseY - 26, 32, 12);
      ctx.fillStyle = '#f2c14e';
      ctx.fillRect(cx - 16, baseY - 26, 32, 3);

      // Candles & flames (or tiny dark unlit wicks when blown out)
      const flicker = Math.sin(elapsedMs * 0.015) > 0 ? 1 : 0;
      for (const cdx of [-10, 0, 10]) {
        ctx.fillStyle = cdx === 0 ? '#4ea89b' : '#e05a5a';
        ctx.fillRect(cx + cdx - 2, baseY - 36, 4, 10);
        if (cakeCandlesLit) {
          ctx.fillStyle = '#f5a833';
          ctx.fillRect(cx + cdx - 2, baseY - 42 - flicker, 4, 6);
          ctx.fillStyle = '#fff7c2';
          ctx.fillRect(cx + cdx - 1, baseY - 40, 2, 3);
        } else {
          ctx.fillStyle = '#2a2626';
          ctx.fillRect(cx + cdx - 1, baseY - 39, 2, 3);
        }
      }
    } else {
      // Cut cake: small centerpiece crumb ring + 4 individually plated slices
      const slicePositions: Array<{ dx: number; dy: number }> = [
        { dx: -28, dy: -8 },
        { dx: 28, dy: -8 },
        { dx: -24, dy: 12 },
        { dx: 24, dy: 12 },
      ];
      ctx.fillStyle = 'rgba(255, 240, 214, 0.45)';
      ctx.fillRect(cx - 10, baseY - 4, 20, 8);

      for (const slice of cake!.slices) {
        if (slice.status !== 'available') continue;
        const pos = slicePositions[slice.index % slicePositions.length];
        const sx = cx + pos.dx;
        const sy = baseY + pos.dy;
        // Little porcelain plate
        ctx.fillStyle = '#e8edf2';
        ctx.fillRect(sx - 10, sy - 6, 20, 12);
        // Cake wedge
        ctx.fillStyle = '#f7e4cf';
        ctx.fillRect(sx - 7, sy - 5, 14, 8);
        ctx.fillStyle = '#e48d9e';
        ctx.fillRect(sx - 7, sy - 5, 14, 3);
        ctx.fillStyle = '#d9483b';
        ctx.fillRect(sx - 2, sy - 7, 4, 3);
      }
    }

    // Padlock badge when locked
    if (isLocked) {
      const ly = baseY - 12;
      ctx.fillStyle = '#241813';
      ctx.fillRect(cx - 9, ly - 5, 18, 16);
      ctx.fillStyle = '#c89b3c';
      ctx.fillRect(cx - 7, ly - 3, 14, 12);
      ctx.fillStyle = '#ffe073';
      ctx.fillRect(cx - 5, ly - 1, 10, 8);
      // Shackle
      ctx.strokeStyle = '#dce2ea';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, ly - 4, 5, Math.PI, 0);
      ctx.stroke();
      // Keyhole
      ctx.fillStyle = '#2b1b12';
      ctx.fillRect(cx - 1, ly + 1, 2, 4);
    } else if (!isCut) {
      // Soft golden shimmer inviting Birthday Boy to cut
      const glow = 0.25 + 0.15 * Math.sin(elapsedMs * 0.006);
      ctx.strokeStyle = `rgba(255, 224, 128, ${glow})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(cx, baseY - 10, 34, 22, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    const now = Date.now();
    if (unlockAnimUntil > now) {
      const p = 1 - (unlockAnimUntil - now) / 900;
      ctx.strokeStyle = `rgba(255, 224, 115, ${1 - p})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, baseY - 12, 20 + p * 54, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (cutAnimUntil > now) {
      const p = 1 - (cutAnimUntil - now) / 700;
      ctx.strokeStyle = `rgba(255, 255, 255, ${1 - p})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx - 32 + p * 12, baseY - 34 + p * 34);
      ctx.lineTo(cx + 32 - p * 12, baseY + 6 - p * 28);
      ctx.stroke();
    }
  }

  private drawGiftBoxesOnTable(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    _width: number,
    elapsedMs: number,
    gifts: readonly GiftSummary[],
    localRole: PlayerRole | null,
  ): void {
    const unopened = gifts.filter((g) => !g.opened);
    const displayCount = Math.min(unopened.length, 4);
    for (let i = 0; i < displayCount; i++) {
      const gx = x + 46 + i * 24;
      const gy = y + 8 + (i % 2) * 8;
      const boxColors = ['#e05a5a', '#4ea89b', '#b45df0', '#e6a83a'];
      ctx.fillStyle = boxColors[i % boxColors.length];
      ctx.fillRect(gx, gy, 18, 16);
      ctx.fillStyle = '#fff0c7';
      ctx.fillRect(gx + 7, gy, 4, 16);
      ctx.fillRect(gx, gy + 6, 18, 3);
      if (localRole === 'birthday_boy' && Math.sin(elapsedMs * 0.008 + i) > 0.25) {
        ctx.fillStyle = '#ffe588';
        ctx.fillRect(gx + 8, gy - 6, 3, 3);
      }
    }
  }

  private getOrLoadTvImage(url: string): CachedTvImage {
    const existing = this.tvImageCache.get(url);
    if (existing) {
      return existing;
    }
    const img = new Image();
    const record: CachedTvImage = { url, img, status: 'loading' };
    img.onload = () => {
      record.status = 'loaded';
    };
    img.onerror = () => {
      record.status = 'error';
    };
    img.src = url;
    this.tvImageCache.set(url, record);
    return record;
  }

  private drawSharedTvScreen(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    elapsedMs: number,
    tv: TvState | null,
  ): void {
    const sx = x + 12;
    const sy = y + 6;
    const sw = width - 24;
    const sh = height - 38;

    const isOn = Boolean(tv?.isOn);
    // Tiny power indicator LED on bezel
    ctx.fillStyle = isOn ? '#5ce082' : '#d9483b';
    ctx.fillRect(x + width - 16, y + height - 29, 4, 2);

    if (!isOn) {
      ctx.fillStyle = '#0c0e14';
      ctx.fillRect(sx, sy, sw, sh);
      // Subtle dark screen reflection diagonal
      ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
      ctx.fillRect(sx + 6, sy + 4, 18, 2);
      ctx.fillRect(sx + 10, sy + 8, 12, 2);
      return;
    }

    // Soft ambient screen glow onto wall/floor
    ctx.save();
    ctx.fillStyle = 'rgba(130, 195, 255, 0.16)';
    ctx.beginPath();
    ctx.ellipse(x + width / 2, sy + sh + 16, width * 0.62, 28, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const media = tv?.currentImageId ? getTvMediaById(tv.currentImageId) : undefined;
    const key = media ? media.id : '__empty__';
    if (this.lastTvImageKey !== key) {
      this.lastTvImageKey = key;
      this.tvFadeStartMs = elapsedMs;
    }
    const fadeAlpha = clamp((elapsedMs - this.tvFadeStartMs) / 260, 0, 1);

    ctx.fillStyle = '#182436';
    ctx.fillRect(sx, sy, sw, sh);

    if (!media) {
      // Friendly pixel fallback screen when TV library is empty
      ctx.fillStyle = '#243a56';
      ctx.fillRect(sx + 2, sy + 2, sw - 4, sh - 4);
      ctx.fillStyle = '#ffe27a';
      ctx.font = 'bold 8px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('PARTY TV', sx + sw / 2, sy + sh / 2 - 2);
      ctx.fillStyle = '#b9d6f2';
      ctx.font = '7px monospace';
      ctx.fillText('NO PHOTOS', sx + sw / 2, sy + sh / 2 + 8);
      return;
    }

    const cached = this.getOrLoadTvImage(media.url);
    if (cached.status === 'loaded' && cached.img.naturalWidth > 0) {
      // Aspect-ratio preserving object-contain fit inside the pixel TV screen
      const imgAspect = cached.img.naturalWidth / cached.img.naturalHeight;
      const boxAspect = sw / sh;
      let dw = sw;
      let dh = sh;
      if (imgAspect > boxAspect) {
        dh = sw / imgAspect;
      } else {
        dw = sh * imgAspect;
      }
      const dx = sx + (sw - dw) / 2;
      const dy = sy + (sh - dh) / 2;
      ctx.save();
      ctx.globalAlpha = fadeAlpha;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(cached.img, dx, dy, dw, dh);
      ctx.restore();
    } else if (cached.status === 'error') {
      ctx.fillStyle = '#3a222b';
      ctx.fillRect(sx + 2, sy + 2, sw - 4, sh - 4);
      ctx.fillStyle = '#f28aa3';
      ctx.font = 'bold 7px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('IMG ERROR', sx + sw / 2, sy + sh / 2 + 2);
    } else {
      ctx.fillStyle = '#2c4666';
      ctx.fillRect(sx + 2, sy + 2, sw - 4, sh - 4);
      const barW = 14 + Math.sin(elapsedMs * 0.008) * 10;
      ctx.fillStyle = '#8cc5ff';
      ctx.fillRect(sx + sw / 2 - barW / 2, sy + sh / 2 - 2, barW, 4);
    }
  }

  private drawCakeBall(ctx: CanvasRenderingContext2D, ball: CakeBallSnapshot, elapsedMs: number): void {
    const x = ball.position.x;
    const y = ball.position.y;
    const lifetimeMs = ball.lifetimeMs && ball.lifetimeMs > 0 ? ball.lifetimeMs : 1500;
    const progress = clamp((ball.ageMs ?? 0) / lifetimeMs, 0, 1);
    // Subtle vertical arc height illusion while preserving top-down floor collision shadow.
    const arcZ = Math.sin(Math.min(1, progress * 1.45) * Math.PI) * 20;
    const drawY = y - arcZ;
    const spinAngle = (elapsedMs * 0.015) + progress * 12;

    if (Math.random() < 0.55) {
      this.spawnFrostingTrail(x, drawY);
    }

    // Ground shadow stays at true collision point
    ctx.fillStyle = 'rgba(24, 12, 8, 0.25)';
    ctx.beginPath();
    ctx.ellipse(Math.round(x), Math.round(y + 10), Math.max(4, 7 - arcZ * 0.1), 3, 0, 0, Math.PI * 2);
    ctx.fill();

    // Rotating frosting cake ball, triangular cake slice, or whole frosted cake
    ctx.save();
    ctx.translate(Math.round(x), Math.round(drawY));
    ctx.rotate(spinAngle);

    if (ball.kind === 'whole_cake') {
      // Whole flying birthday cake with pink frosting drips & mini candle
      ctx.fillStyle = '#5c3322';
      ctx.fillRect(-13, -10, 26, 18);
      ctx.fillStyle = '#f7e4cf';
      ctx.fillRect(-11, -3, 22, 9);
      ctx.fillStyle = '#ff99b8';
      ctx.fillRect(-11, -8, 22, 6);
      ctx.fillStyle = '#fff5fa';
      ctx.fillRect(-9, -3, 4, 3);
      ctx.fillRect(-1, -3, 4, 3);
      ctx.fillRect(6, -3, 4, 3);
      ctx.fillStyle = '#fff2c2';
      ctx.fillRect(-1, -13, 3, 5);
      ctx.fillStyle = '#ffb84d';
      ctx.fillRect(-1, -16, 3, 3);
    } else if (ball.kind === 'cake_slice') {
      // Tumbling triangular frosting cake slice
      ctx.fillStyle = '#5c3322';
      ctx.beginPath();
      ctx.moveTo(-10, 6);
      ctx.lineTo(10, 6);
      ctx.lineTo(6, -7);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#f7e4cf';
      ctx.beginPath();
      ctx.moveTo(-8, 4);
      ctx.lineTo(8, 4);
      ctx.lineTo(5, -5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#f28aa3';
      ctx.beginPath();
      ctx.moveTo(-3, -2);
      ctx.lineTo(8, 4);
      ctx.lineTo(5, -5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#d93d4a';
      ctx.fillRect(2, -7, 3, 3);
    } else {
      ctx.fillStyle = '#5c3322';
      ctx.beginPath();
      ctx.arc(0, 0, ball.radius + 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff4e0';
      ctx.beginPath();
      ctx.arc(0, 0, ball.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f28aa3';
      ctx.beginPath();
      ctx.arc(-1, -2, ball.radius * 0.65, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d93d4a';
      ctx.fillRect(-1, -ball.radius + 1, 3, 3);
      ctx.fillStyle = '#ffe073';
      ctx.fillRect(2, 1, 2, 2);
    }
    ctx.restore();
  }

  private drawCakeFloorSplat(
    ctx: CanvasRenderingContext2D,
    splat: CakeFloorSplat,
    now: number,
  ): void {
    const remaining = Math.max(0, splat.expiresAt - now);
    const alpha = Math.min(1, remaining / 4000);
    const isWhole = splat.kind === 'whole_cake';

    ctx.save();
    ctx.globalAlpha = 0.92 * alpha;
    ctx.translate(Math.round(splat.position.x), Math.round(splat.position.y));
    ctx.rotate(splat.rotation);

    if (isWhole) {
      // Big messy smashed birthday cake puddle
      ctx.fillStyle = 'rgba(255, 244, 224, 0.95)';
      ctx.beginPath();
      ctx.ellipse(0, 0, 22, 14, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(242, 138, 163, 0.9)';
      ctx.beginPath();
      ctx.ellipse(-4, -2, 14, 9, 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f7d9b5';
      ctx.fillRect(-6, -4, 12, 7);
      ctx.fillStyle = '#d93d4a';
      ctx.fillRect(7, -6, 4, 4);
      ctx.fillStyle = '#ffe073';
      ctx.fillRect(-14, 4, 3, 3);
      ctx.fillRect(10, 5, 3, 3);
      ctx.fillStyle = '#4ea89b';
      ctx.fillRect(-2, -9, 3, 3);
    } else {
      // Cute cake slice frosting splat
      ctx.fillStyle = 'rgba(255, 244, 224, 0.92)';
      ctx.beginPath();
      ctx.ellipse(0, 0, 14, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(242, 138, 163, 0.88)';
      ctx.beginPath();
      ctx.ellipse(-2, -1, 9, 5.5, -0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d93d4a';
      ctx.fillRect(4, -3, 3, 3);
      ctx.fillStyle = '#ffe073';
      ctx.fillRect(-8, 2, 2, 2);
    }
    ctx.restore();
  }

  private drawFridgeChillAtmosphere(
    ctx: CanvasRenderingContext2D,
    elapsedMs: number,
    fridgeIsOpen: boolean,
    chillIntensity: number,
    fireplaceLit: boolean,
  ): void {
    ctx.save();
    // 1. Cold mist wafting gently outward from the open fridge door
    if (fridgeIsOpen) {
      const fridge = this.world.definition.furniture.find((item) => item.kind === 'cake_fridge');
      if (fridge) {
        const fx = fridge.rect.x + fridge.rect.width * 0.5;
        const fy = fridge.rect.y + fridge.rect.height;
        const mistAlpha = 0.14 + chillIntensity * 0.22;
        for (let i = 0; i < 4; i++) {
          const phase = ((elapsedMs * 0.00055 + i * 0.25) % 1);
          const spreadX = Math.sin(elapsedMs * 0.001 + i * 1.9) * (16 + phase * 38);
          const driftY = phase * 58;
          const radius = 14 + phase * 24;
          ctx.fillStyle = `rgba(210, 240, 255, ${(mistAlpha * (1 - phase)).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(fx + spreadX, fy + driftY, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 2. Subtle icy ambient tint + drifting pixel snowflakes once room is chilled.
    //    Around the lit fireplace, radiant heat melts the frost tint and snowflakes.
    if (chillIntensity > 0.01) {
      if (fireplaceLit) {
        const fp = getFireplaceAnchor();
        const tintAlpha = 0.1 * chillIntensity;
        const frostGrad = ctx.createRadialGradient(
          fp.x,
          fp.y,
          72,
          fp.x,
          fp.y,
          FIREPLACE_WARMTH_OUTER_RADIUS + 40,
        );
        frostGrad.addColorStop(0, 'rgba(140, 210, 255, 0)');
        frostGrad.addColorStop(0.55, `rgba(140, 210, 255, ${(tintAlpha * 0.45).toFixed(3)})`);
        frostGrad.addColorStop(1, `rgba(140, 210, 255, ${tintAlpha.toFixed(3)})`);
        ctx.fillStyle = frostGrad;
        ctx.fillRect(0, 0, this.world.width, this.world.height);

        // Cozy warm hearth aura contrasting against the chilly room
        const flicker = 0.92 + Math.sin(elapsedMs * 0.011) * 0.05 + Math.cos(elapsedMs * 0.019) * 0.03;
        const warmGrad = ctx.createRadialGradient(
          fp.x,
          fp.y - 6,
          12,
          fp.x,
          fp.y,
          (FIREPLACE_WARMTH_OUTER_RADIUS - 30) * flicker,
        );
        warmGrad.addColorStop(0, `rgba(255, 178, 86, ${(0.22 * chillIntensity).toFixed(3)})`);
        warmGrad.addColorStop(0.55, `rgba(255, 146, 60, ${(0.1 * chillIntensity).toFixed(3)})`);
        warmGrad.addColorStop(1, 'rgba(255, 130, 48, 0)');
        ctx.fillStyle = warmGrad;
        ctx.beginPath();
        ctx.arc(fp.x, fp.y, (FIREPLACE_WARMTH_OUTER_RADIUS - 30) * flicker, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = `rgba(140, 210, 255, ${(0.1 * chillIntensity).toFixed(3)})`;
        ctx.fillRect(0, 0, this.world.width, this.world.height);
      }

      const flakeCount = Math.floor(14 + chillIntensity * 22);
      const baseFlakeAlpha = 0.35 + chillIntensity * 0.45;
      for (let i = 0; i < flakeCount; i++) {
        const seedX = (i * 197.3) % this.world.width;
        const speedY = 0.018 + (i % 5) * 0.006;
        const x = (seedX + Math.sin(elapsedMs * 0.0012 + i * 1.7) * 22 + this.world.width) % this.world.width;
        const y = (elapsedMs * speedY + i * 67) % this.world.height;
        const warmth = fireplaceLit ? getFireplaceWarmthAt({ x, y }, true) : 0;
        const flakeAlpha = baseFlakeAlpha * (1 - warmth);
        if (flakeAlpha <= 0.04) continue;
        ctx.fillStyle = `rgba(235, 250, 255, ${flakeAlpha.toFixed(3)})`;
        const sz = i % 3 === 0 ? 3 : 2;
        ctx.fillRect(Math.round(x), Math.round(y), sz, sz);
      }
    }
    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < this.particlePool.length; i++) {
      const p = this.particlePool[i];
      if (!p.active) continue;
      const alpha = Math.max(0, 1 - p.life / p.maxLife);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      if (p.shape === 'shard') {
        ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size + 2, Math.max(2, p.size - 1));
      } else {
        ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawFloatingTexts(ctx: CanvasRenderingContext2D): void {
    if (this.floatingTexts.length === 0) return;
    ctx.save();
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    for (let i = 0; i < this.floatingTexts.length; i++) {
      const ft = this.floatingTexts[i];
      const alpha = Math.max(0, 1 - ft.life / ft.maxLife);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#24140e';
      ctx.fillText(ft.text, Math.round(ft.x + 1), Math.round(ft.y + 1));
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, Math.round(ft.x), Math.round(ft.y));
    }
    ctx.restore();
  }

  private drawEmojiPops(ctx: CanvasRenderingContext2D): void {
    if (this.emojiPops.length === 0) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < this.emojiPops.length; i++) {
      const ep = this.emojiPops[i];
      const p = Math.max(0, Math.min(1, ep.life / ep.maxLife));
      // Bouncy pop-in scale, steady float, smooth fade-out
      let scale = 1;
      if (p < 0.16) {
        const u = p / 0.16;
        scale = 0.25 + u * 0.95;
      } else if (p < 0.3) {
        const u = (p - 0.16) / 0.14;
        scale = 1.2 - u * 0.2;
      } else {
        scale = 1 - (p - 0.3) * 0.15;
      }
      const alpha = p > 0.65 ? Math.max(0, 1 - (p - 0.65) / 0.35) : 1;
      const swayX = Math.sin(ep.wobblePhase + p * Math.PI * 2.2) * ep.wobbleAmp * p;
      const rot = Math.sin(ep.wobblePhase + p * Math.PI * 2) * ep.rotAmp;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(ep.x + swayX, ep.y);
      ctx.rotate(rot);
      ctx.scale(scale, scale);
      ctx.font = `${Math.round(ep.size)}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
      ctx.fillText(ep.symbol, 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }

  private drawFireplaceFlames(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    elapsedMs: number,
    fireplaceLit = true,
    mantleCandlesLit = true,
  ): void {
    const t = elapsedMs * 0.008;
    const baseY = y + 84;
    const cx = x + 80;

    if (fireplaceLit) {
      const h1 = Math.round(14 + Math.sin(t * 2.1) * 4);
      const h2 = Math.round(18 + Math.cos(t * 2.9 + 1) * 5);
      const h3 = Math.round(12 + Math.sin(t * 2.5 + 2) * 3);

      ctx.fillStyle = '#e65c28';
      ctx.fillRect(cx - 26, baseY - h1, 18, h1);
      ctx.fillRect(cx - 10, baseY - h2, 22, h2);
      ctx.fillRect(cx + 10, baseY - h3, 16, h3);

      ctx.fillStyle = '#f5a833';
      ctx.fillRect(cx - 22, baseY - Math.floor(h1 * 0.7), 10, Math.floor(h1 * 0.7));
      ctx.fillRect(cx - 6, baseY - Math.floor(h2 * 0.75), 14, Math.floor(h2 * 0.75));
      ctx.fillRect(cx + 12, baseY - Math.floor(h3 * 0.65), 8, Math.floor(h3 * 0.65));

      ctx.fillStyle = '#fff0a8';
      ctx.fillRect(cx - 3, baseY - Math.floor(h2 * 0.45), 8, Math.floor(h2 * 0.45));
    } else {
      // Charred cooled oak logs when the fire is put out
      ctx.fillStyle = '#211c1a';
      ctx.fillRect(x + 46, y + 88, 68, 10);
      ctx.fillStyle = '#2e2724';
      ctx.fillRect(x + 54, y + 82, 52, 8);
      ctx.fillStyle = '#3b3533';
      ctx.fillRect(x + 62, y + 84, 18, 3);
      ctx.fillRect(x + 86, y + 90, 16, 3);
    }

    if (mantleCandlesLit) {
      const cFlicker = Math.sin(t * 1.9) > 0 ? 1 : 0;
      ctx.fillStyle = '#ffe27a';
      ctx.fillRect(x + 19, y + 18 - cFlicker, 4, 6);
      ctx.fillRect(x + 137, y + 18 + cFlicker, 4, 6);
    } else {
      // Unlit dark wicks on the mantle candlesticks
      ctx.fillStyle = '#2a2626';
      ctx.fillRect(x + 20, y + 21, 2, 3);
      ctx.fillRect(x + 138, y + 21, 2, 3);
    }
  }

  private drawClockPendulum(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    elapsedMs: number,
  ): void {
    const swing = Math.sin(elapsedMs * 0.00314) * 6;
    const pivotX = x + 23;
    const pivotY = y + 50;
    const bobX = Math.round(pivotX + swing);
    const bobY = y + 78;

    ctx.strokeStyle = '#c89a45';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(pivotX, pivotY);
    ctx.lineTo(bobX, bobY);
    ctx.stroke();

    ctx.fillStyle = '#f2c75c';
    ctx.fillRect(bobX - 4, bobY - 3, 8, 8);
  }

  private drawTableCandleFlames(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    elapsedMs: number,
    lit = true,
  ): void {
    const flicker = Math.sin(elapsedMs * 0.012);
    for (const cx of [x + 108, x + width - 116]) {
      if (lit) {
        ctx.fillStyle = 'rgba(255, 224, 128, 0.24)';
        ctx.beginPath();
        ctx.arc(cx + 5, y + 17, 15 + flicker * 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f5a833';
        ctx.fillRect(cx + 3, y + 13 - (flicker > 0.2 ? 1 : 0), 4, 7);
        ctx.fillStyle = '#fff5c2';
        ctx.fillRect(cx + 4, y + 15, 2, 4);
      } else {
        // Blown-out unlit candle wick
        ctx.fillStyle = '#2a2626';
        ctx.fillRect(cx + 4, y + 17, 2, 3);
      }
    }
  }

  private drawSunbeamDustMotes(
    ctx: CanvasRenderingContext2D,
    elapsedMs: number,
    darknessAlpha: number,
    windowsClosed: readonly boolean[],
  ): void {
    const wallBottom = PLAYABLE_BOUNDS.minY;
    ctx.fillStyle =
      darknessAlpha > 0.35 ? 'rgba(195, 220, 255, 0.58)' : 'rgba(255, 240, 198, 0.55)';
    for (let w = 0; w < this.world.definition.windows.length; w++) {
      if (windowsClosed[w]) continue;
      const win = this.world.definition.windows[w];
      for (let i = 0; i < 4; i++) {
        const seed = w * 13 + i * 7;
        const mx = win.x + 14 + ((seed * 19 + elapsedMs * 0.008) % (win.width - 10));
        const my =
          wallBottom +
          16 +
          ((seed * 23 + elapsedMs * 0.006 + Math.sin(elapsedMs * 0.001 + seed) * 14) % 130);
        ctx.fillRect(Math.round(mx), Math.round(my), 2, 2);
      }
    }
  }

  private drawDanceFloorLinks(
    ctx: CanvasRenderingContext2D,
    entities: readonly RenderableEntity[],
    emotes: readonly ActiveEmoteBubble[],
    now: number,
    elapsedMs: number,
    postLightmapOverlays: Array<(targetCtx: CanvasRenderingContext2D) => void>,
  ): void {
    const groups = new Map<string, { emote: PartyEmote; dancers: RenderableEntity[]; startedAt: number }>();
    for (const bubble of emotes) {
      if (!bubble.groupId || bubble.expiresAt <= now) continue;
      const entity = entities.find((e) => e.id === bubble.playerId);
      if (!entity) continue;
      let entry = groups.get(bubble.groupId);
      if (!entry) {
        entry = { emote: bubble.emote, dancers: [], startedAt: bubble.startedAt };
        groups.set(bubble.groupId, entry);
      }
      entry.dancers.push(entity);
    }

    for (const group of groups.values()) {
      const t = Math.max(0, now - group.startedAt);
      const pulse = 0.5 + 0.5 * Math.sin(t * 0.01);
      const isCouple = group.emote === 'couple_waltz' || group.emote === 'couple_twirl';
      const isConga = group.emote === 'group_conga';
      const isCircle = group.emote === 'group_circle';
      const isWave = group.emote === 'group_wave';

      ctx.save();
      if (group.dancers.length === 1) {
        // Open invite pulsing ring while waiting for partner/friends
        const solo = group.dancers[0];
        const r = 24 + pulse * 10;
        ctx.strokeStyle = isCouple
          ? `rgba(255, 138, 184, ${0.4 + pulse * 0.35})`
          : `rgba(110, 224, 255, ${0.4 + pulse * 0.35})`;
        ctx.lineWidth = 2.5;
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.ellipse(solo.position.x, solo.position.y + 2, r, r * 0.55, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
        continue;
      }

      if (isCouple && group.dancers.length >= 2) {
        const a = group.dancers[0];
        const b = group.dancers[1];
        const mx = (a.position.x + b.position.x) * 0.5;
        const my = (a.position.y + b.position.y) * 0.5;
        const dist = Math.hypot(b.position.x - a.position.x, b.position.y - a.position.y);
        const grad = ctx.createRadialGradient(mx, my, 4, mx, my, Math.max(36, dist * 0.65));
        grad.addColorStop(0, group.emote === 'couple_waltz' ? 'rgba(255, 128, 178, 0.28)' : 'rgba(255, 200, 110, 0.28)');
        grad.addColorStop(1, 'rgba(255, 128, 178, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(mx, my + 2, Math.max(40, dist * 0.65), Math.max(24, dist * 0.38), 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle =
          group.emote === 'couple_waltz'
            ? `rgba(255, 148, 194, ${0.55 + pulse * 0.3})`
            : `rgba(255, 214, 112, ${0.55 + pulse * 0.3})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(a.position.x, a.position.y + 2);
        ctx.lineTo(b.position.x, b.position.y + 2);
        ctx.stroke();

        // Floating heart between couple kept crisp above lightmap
        const heartY = my - 46 - Math.sin(elapsedMs * 0.008) * 6;
        postLightmapOverlays.push((targetCtx) => {
          targetCtx.save();
          targetCtx.font = '16px system-ui, sans-serif';
          targetCtx.textAlign = 'center';
          targetCtx.textBaseline = 'middle';
          targetCtx.fillText(group.emote === 'couple_waltz' ? '💖' : '✨', mx, heartY);
          targetCtx.restore();
        });
      } else if (isConga) {
        ctx.strokeStyle = `rgba(255, 210, 96, ${0.55 + pulse * 0.35})`;
        ctx.lineWidth = 3;
        ctx.setLineDash([8, 6]);
        ctx.lineDashOffset = -(t * 0.06);
        ctx.beginPath();
        group.dancers.forEach((d, idx) => {
          if (idx === 0) ctx.moveTo(d.position.x, d.position.y + 2);
          else ctx.lineTo(d.position.x, d.position.y + 2);
        });
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (isCircle) {
        let cx = 0;
        let cy = 0;
        for (const d of group.dancers) {
          cx += d.position.x;
          cy += d.position.y;
        }
        cx /= group.dancers.length;
        cy /= group.dancers.length;
        let maxR = 46;
        for (const d of group.dancers) {
          maxR = Math.max(maxR, Math.hypot(d.position.x - cx, d.position.y - cy) + 12);
        }
        ctx.strokeStyle = `hsla(${(t * 0.15) % 360}, 90%, 72%, ${0.55 + pulse * 0.25})`;
        ctx.lineWidth = 3;
        ctx.setLineDash([10, 6]);
        ctx.lineDashOffset = t * 0.05;
        ctx.beginPath();
        ctx.ellipse(cx, cy + 2, maxR, maxR * 0.62, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (isWave) {
        ctx.strokeStyle = `rgba(116, 218, 255, ${0.5 + pulse * 0.35})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        group.dancers.forEach((d, idx) => {
          const wy = d.position.y + 2 + Math.sin(t * 0.012 - idx * 0.9) * 8;
          if (idx === 0) ctx.moveTo(d.position.x, wy);
          else ctx.lineTo(d.position.x, wy);
        });
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private getSeatAnchor(
    entity: RenderableEntity,
    seatProp: FurnitureProp,
  ): { x: number; cushionY: number; showSouthBackrest: boolean } {
    const { x, y, width } = seatProp.rect;
    switch (seatProp.kind) {
      case 'chair_north':
        return { x: entity.position.x, cushionY: y + 22, showSouthBackrest: false };
      case 'chair_south':
        return { x: entity.position.x, cushionY: y + 20, showSouthBackrest: true };
      case 'chair_west':
        return { x: x + 22, cushionY: y + 22, showSouthBackrest: false };
      case 'chair_east':
        return { x: x + width - 22, cushionY: y + 22, showSouthBackrest: false };
      case 'sofa_lounge':
        return { x: entity.position.x, cushionY: y + 36, showSouthBackrest: false };
      case 'loveseat_east':
        return { x: entity.position.x, cushionY: y + 35, showSouthBackrest: false };
      case 'armchair':
        return { x: x + width * 0.5, cushionY: y + 35, showSouthBackrest: false };
      case 'bistro_chair': {
        const isLeft = seatProp.id.endsWith('_l');
        return {
          x: x + width * 0.5 + (isLeft ? 2 : -2),
          cushionY: y + 22,
          showSouthBackrest: false,
        };
      }
      case 'entry_bench':
        return { x: entity.position.x, cushionY: y + 21, showSouthBackrest: false };
      default:
        return { x: entity.position.x, cushionY: entity.position.y - 6, showSouthBackrest: false };
    }
  }

  private drawSeatedLegs(
    ctx: CanvasRenderingContext2D,
    px: number,
    hipY: number,
    facing: RenderableEntity['facing'],
    role: PlayerRole,
  ): void {
    const pants = role === 'birthday_boy' ? '#2c3d59' : '#393230';
    const pantsLight = role === 'birthday_boy' ? '#3d5478' : '#504643';
    const pantsDark = role === 'birthday_boy' ? '#1e2a3f' : '#25201f';
    const boot = '#4c2e1f';
    const bootDark = '#2d1a11';
    const outline = '#241813';

    if (facing === 'down') {
      // Two tucked bent thighs/knees resting forward across the cushion edge, shins dropping slightly down
      ctx.fillStyle = outline;
      ctx.fillRect(px - 8, hipY - 1, 7, 7);
      ctx.fillRect(px + 1, hipY - 1, 7, 7);

      ctx.fillStyle = pants;
      ctx.fillRect(px - 7, hipY, 5, 5);
      ctx.fillRect(px + 2, hipY, 5, 5);
      ctx.fillStyle = pantsLight;
      ctx.fillRect(px - 6, hipY + 1, 3, 2);
      ctx.fillRect(px + 3, hipY + 1, 3, 2);

      // Boots dangling neatly over the front edge of the cushion
      ctx.fillStyle = outline;
      ctx.fillRect(px - 8, hipY + 5, 7, 4);
      ctx.fillRect(px + 1, hipY + 5, 7, 4);
      ctx.fillStyle = boot;
      ctx.fillRect(px - 7, hipY + 6, 5, 2);
      ctx.fillStyle = bootDark;
      ctx.fillRect(px + 2, hipY + 6, 5, 2);
    } else if (facing === 'up') {
      // Seated rear/hips resting solidly on the cushion with dark heels tucked slightly underneath
      ctx.fillStyle = outline;
      ctx.fillRect(px - 8, hipY - 1, 16, 4);
      ctx.fillStyle = pantsDark;
      ctx.fillRect(px - 7, hipY, 14, 2);
      ctx.fillStyle = bootDark;
      ctx.fillRect(px - 6, hipY + 2, 4, 2);
      ctx.fillRect(px + 2, hipY + 2, 4, 2);
    } else {
      const dir = facing === 'right' ? 1 : -1;
      const thighX = dir > 0 ? px - 2 : px - 8;
      const shinX = dir > 0 ? px + 4 : px - 10;
      const bootX = dir > 0 ? px + 4 : px - 12;

      // Horizontal bent thigh across the cushion
      ctx.fillStyle = outline;
      ctx.fillRect(thighX - 1, hipY - 1, 12, 6);
      ctx.fillStyle = pants;
      ctx.fillRect(thighX, hipY, 10, 4);
      ctx.fillStyle = pantsLight;
      ctx.fillRect(thighX + (dir > 0 ? 4 : 2), hipY, 4, 2);

      // Shin dropping straight down from knee
      ctx.fillStyle = outline;
      ctx.fillRect(shinX - 1, hipY + 3, 7, 5);
      ctx.fillStyle = pantsDark;
      ctx.fillRect(shinX, hipY + 3, 5, 4);

      // Boot jutting slightly forward off the seat
      ctx.fillStyle = outline;
      ctx.fillRect(bootX - 1, hipY + 6, 9, 4);
      ctx.fillStyle = boot;
      ctx.fillRect(bootX, hipY + 7, 7, 2);
    }
  }

  private drawPlayer(
    ctx: CanvasRenderingContext2D,
    entity: RenderableEntity,
    elapsedMs: number,
    bubble: ActiveEmoteBubble | null,
    isThrowing = false,
    isHitFlashing = false,
    postLightmapOverlays?: Array<(targetCtx: CanvasRenderingContext2D) => void>,
    chillIntensity = 0,
    fireplaceWarmth = 0,
    seat: RoomSeat | null = null,
    seatProp: FurnitureProp | null = null,
    slapActor: ActiveSlapVisual | null = null,
    slapTarget: ActiveSlapVisual | null = null,
  ): void {
    const stunShakeX = entity.isStunned ? Math.sin(elapsedMs * 0.08) * 3 : 0;
    const chillShiverX =
      chillIntensity > 0.05 && entity.connectionStatus === 'connected'
        ? Math.sin(elapsedMs * 0.055 + entity.position.x * 0.13) * (1.4 * chillIntensity)
        : 0;
    const isProperlySeated = Boolean(entity.isSitting && seat && seatProp);
    const seatAnchor = isProperlySeated && seatProp ? this.getSeatAnchor(entity, seatProp) : null;
    const throwLungeX = isThrowing
      ? entity.facing === 'left'
        ? -4
        : entity.facing === 'right'
          ? 4
          : 0
      : 0;
    const throwLungeY = isThrowing
      ? entity.facing === 'up'
        ? -3
        : entity.facing === 'down'
          ? 3
          : -2
      : 0;

    // Procedural animation transforms for funny dances, clapping, jumping, couple & group dances
    const now = Date.now();
    let animOffsetX = 0;
    let animOffsetY = 0;
    let animRotate = 0;
    let animScaleX = 1;
    let animScaleY = 1;
    let overrideRow: number | null = null;
    let showWings = false;
    let showClapPulse = 0;
    let showDiscoGlow = false;
    let showWaveSpark = false;
    let wingAngle = 0;

    if (bubble && bubble.expiresAt > now) {
      const t = Math.max(0, now - bubble.startedAt);
      const groupIdx = bubble.groupIndex ?? 0;
      const groupSize = Math.max(1, bubble.groupSize ?? 1);

      switch (bubble.emote) {
        case 'dance_wiggle': {
          // 4s silly hip-wiggle & shimmy
          const sway = Math.sin(t * 0.017);
          const bounce = Math.sin(t * 0.034);
          animOffsetX = sway * 8;
          animOffsetY = -Math.abs(sway) * 4;
          animRotate = sway * 0.24;
          animScaleX = 1 + bounce * 0.14;
          animScaleY = 1 - bounce * 0.11;
          break;
        }
        case 'dance_chicken': {
          // 5s hilarious chicken dance: flap -> wiggle -> hop -> kick
          const phase = t % 1250;
          showWings = true;
          if (phase < 550) {
            wingAngle = Math.sin(t * 0.045) * 0.9;
            animOffsetY = -Math.abs(Math.sin(t * 0.02)) * 9;
            animRotate = Math.sin(t * 0.022) * 0.1;
          } else if (phase < 950) {
            wingAngle = 0.25;
            animOffsetX = Math.sin(t * 0.032) * 7;
            animRotate = Math.sin(t * 0.032) * 0.28;
            animScaleX = 1.1;
            animScaleY = 0.92;
          } else {
            wingAngle = -0.6;
            const hop = Math.sin(((phase - 950) / 300) * Math.PI);
            animOffsetY = -hop * 14;
            animScaleY = 1 + hop * 0.12;
            animScaleX = 1 - hop * 0.08;
            overrideRow = Math.floor(t / 110) % 4;
          }
          break;
        }
        case 'dance_disco': {
          // 10s epic disco fever groove
          showDiscoGlow = true;
          const move = Math.floor(t / 2500) % 4;
          if (move === 0) {
            // Point & lean
            const beat = Math.sin(t * 0.012);
            animRotate = beat * 0.26;
            animOffsetY = -Math.abs(beat) * 7;
            animScaleX = 1 + Math.cos(t * 0.024) * 0.08;
          } else if (move === 1) {
            // Moonwalk glide
            animOffsetX = Math.sin(t * 0.0065) * 14;
            animRotate = -Math.cos(t * 0.0065) * 0.18;
            animOffsetY = -Math.abs(Math.sin(t * 0.018)) * 5;
          } else if (move === 2) {
            // Disco spin-hop
            overrideRow = Math.floor(t / 140) % 4;
            animOffsetY = -Math.abs(Math.sin(t * 0.016)) * 12;
            animScaleX = 0.92 + Math.abs(Math.cos(t * 0.016)) * 0.18;
          } else {
            // Double-time groove
            const beat = Math.sin(t * 0.026);
            animOffsetX = Math.sin(t * 0.013) * 6;
            animOffsetY = -Math.abs(beat) * 8;
            animRotate = beat * 0.2;
            animScaleX = 1 + beat * 0.1;
            animScaleY = 1 - beat * 0.08;
          }
          break;
        }
        case 'clap': {
          // 6s energetic clapping with beat rings
          const beatPeriod = 380;
          const beatPhase = (t % beatPeriod) / beatPeriod;
          const impact = beatPhase < 0.28 ? 1 - beatPhase / 0.28 : 0;
          showClapPulse = impact;
          animOffsetY = -Math.abs(Math.sin((t / beatPeriod) * Math.PI)) * 5;
          animScaleX = 1 + impact * 0.1;
          animScaleY = 1 - impact * 0.08;
          break;
        }
        case 'jump': {
          // 5s high joyful jumps with gravity arc & squash-stretch
          const cycle = 625;
          const u = (t % cycle) / cycle;
          if (u < 0.14) {
            // Crouch anticipation
            const c = u / 0.14;
            animScaleX = 1 + c * 0.22;
            animScaleY = 1 - c * 0.2;
            animOffsetY = c * 2;
          } else if (u < 0.82) {
            // Airborne parabola
            const air = (u - 0.14) / 0.68;
            const height = 4 * air * (1 - air);
            animOffsetY = -height * 30;
            const stretch = Math.abs(air - 0.5) * 2;
            animScaleY = 1 + stretch * 0.14;
            animScaleX = 1 - stretch * 0.1;
          } else {
            // Landing squash
            const land = 1 - (u - 0.82) / 0.18;
            animScaleX = 1 + land * 0.24;
            animScaleY = 1 - land * 0.18;
            animOffsetY = land * 2;
          }
          break;
        }
        case 'couple_waltz': {
          const sign = groupIdx % 2 === 0 ? 1 : -1;
          const angle = t * 0.0055;
          animOffsetX = Math.sin(angle) * 10 * sign;
          animOffsetY = -Math.abs(Math.sin(angle * 2)) * 6 + Math.cos(angle) * 3 * sign;
          animRotate = Math.sin(angle) * 0.16 * sign;
          break;
        }
        case 'couple_twirl': {
          const sign = groupIdx % 2 === 0 ? 1 : -1;
          const spinCycle = t % 1500;
          if (spinCycle > 750) {
            overrideRow = Math.floor(t / 120) % 4;
            animScaleX = 0.88 + Math.abs(Math.sin(t * 0.024)) * 0.22;
          }
          animOffsetX = Math.cos(t * 0.007) * 9 * sign;
          animOffsetY = -Math.abs(Math.sin(t * 0.011)) * 11;
          animRotate = Math.sin(t * 0.0085) * 0.26 * sign;
          break;
        }
        case 'group_conga': {
          // Classic step-step-step-KICK staggered across the line!
          const shifted = t + groupIdx * 170;
          const step = Math.floor(shifted / 320) % 4;
          const sub = (shifted % 320) / 320;
          const hop = Math.sin(sub * Math.PI);
          if (step === 3) {
            const kickDir = groupIdx % 2 === 0 ? 1 : -1;
            animOffsetX = kickDir * hop * 11;
            animOffsetY = -hop * 12;
            animRotate = kickDir * hop * 0.28;
          } else {
            animOffsetX = (step % 2 === 0 ? -1 : 1) * hop * 4;
            animOffsetY = -hop * 5;
            animRotate = (step % 2 === 0 ? -1 : 1) * hop * 0.08;
          }
          break;
        }
        case 'group_circle': {
          const phaseOffset = (groupIdx / groupSize) * Math.PI * 2;
          const orbit = t * 0.006 + phaseOffset;
          animOffsetX = Math.cos(orbit) * 7;
          animOffsetY = Math.sin(orbit) * 3 - Math.abs(Math.sin(t * 0.014 + groupIdx * 0.8)) * 9;
          animRotate = Math.sin(t * 0.012 + groupIdx) * 0.16;
          if (Math.floor(t / 1200) % 2 === 1) {
            overrideRow = Math.floor(t / 160 + groupIdx) % 4;
          }
          break;
        }
        case 'group_wave': {
          const wavePeriod = 1400;
          const myCenter = (groupIdx / Math.max(1, groupSize)) * 0.65;
          const p = (t % wavePeriod) / wavePeriod;
          let delta = Math.abs(p - myCenter);
          if (delta > 0.5) delta = 1 - delta;
          if (delta < 0.2) {
            const peak = 1 - delta / 0.2;
            animOffsetY = -peak * 26;
            animScaleY = 1 + peak * 0.16;
            animScaleX = 1 - peak * 0.08;
            showWaveSpark = true;
          } else {
            animOffsetY = -Math.abs(Math.sin(t * 0.008)) * 3;
            animRotate = Math.sin(t * 0.008 + groupIdx) * 0.08;
          }
          break;
        }
        default:
          break;
      }
    }

    // Funny social slap lunge/arm-swing & comical target recoil wobble (no displacement across map)
    let slapArmSwing: { dir: FacingDirection; progress: number } | null = null;
    if (slapActor && now < slapActor.startedAt + slapActor.durationMs) {
      const p = clamp((now - slapActor.startedAt) / slapActor.durationMs, 0, 1);
      const lunge = Math.sin(p * Math.PI);
      const dirX = slapActor.direction === 'right' ? 1 : slapActor.direction === 'left' ? -1 : 0;
      const dirY = slapActor.direction === 'down' ? 1 : slapActor.direction === 'up' ? -1 : 0;
      animOffsetX += dirX * lunge * 7;
      animOffsetY += dirY * lunge * 4 - lunge * 2;
      animRotate += dirX * lunge * 0.22;
      overrideRow = FACING_TO_ROW[slapActor.direction];
      slapArmSwing = { dir: slapActor.direction, progress: p };
    }
    if (slapTarget && now < slapTarget.startedAt + slapTarget.durationMs) {
      const p = clamp((now - slapTarget.startedAt) / slapTarget.durationMs, 0, 1);
      const decay = 1 - p;
      const pushDir =
        slapTarget.direction === 'right'
          ? 1
          : slapTarget.direction === 'left'
            ? -1
            : 1;
      const recoilWave = Math.sin(p * Math.PI * 3.5) * decay;
      animRotate += pushDir * (0.34 * decay * Math.sin(p * Math.PI) + recoilWave * 0.14);
      animOffsetX += pushDir * Math.sin(p * Math.PI) * 3.5 * decay;
      animScaleX *= 1 + Math.sin(p * Math.PI) * 0.1 * decay;
      animScaleY *= 1 - Math.sin(p * Math.PI) * 0.08 * decay;
    }

    const anchorX = seatAnchor ? seatAnchor.x : entity.position.x;
    const anchorY = seatAnchor ? seatAnchor.cushionY + 7 : entity.position.y;
    const baseX = Math.round(anchorX + stunShakeX + chillShiverX + throwLungeX);
    const baseY = Math.round(anchorY + throwLungeY);
    const px = Math.round(baseX + animOffsetX);
    const py = Math.round(baseY + animOffsetY);
    const isAway = entity.connectionStatus !== 'connected';

    ctx.save();
    if (isAway) {
      ctx.globalAlpha = 0.52;
    }

    if (seatAnchor) {
      // Compact contact shadow directly on the chair/sofa cushion beneath seated hips
      ctx.fillStyle = 'rgba(20, 10, 6, 0.34)';
      ctx.beginPath();
      ctx.ellipse(px, seatAnchor.cushionY + 2, 10.5, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Dynamic shadow shrinks and fades slightly while jumping or hopping high
      const liftRatio = Math.max(0, Math.min(1, -animOffsetY / 30));
      const shadowRx = Math.max(6.5, 13 * (1 - liftRatio * 0.45));
      const shadowRy = Math.max(3, 6 * (1 - liftRatio * 0.45));
      ctx.fillStyle = `rgba(24, 12, 6, ${(0.38 * (1 - liftRatio * 0.45)).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(px, baseY + 2, shadowRx, shadowRy, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Disco floor spotlight ring under the disco dancer
    if (showDiscoGlow) {
      const hue = (elapsedMs * 0.25) % 360;
      ctx.save();
      ctx.strokeStyle = `hsla(${hue}, 95%, 68%, 0.85)`;
      ctx.fillStyle = `hsla(${(hue + 60) % 360}, 95%, 65%, 0.22)`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(px, baseY + 2, 22, 11, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    if (entity.isLocal && !isAway) {
      ctx.strokeStyle = seatAnchor ? 'rgba(255, 224, 130, 0.48)' : 'rgba(255, 224, 130, 0.65)';
      ctx.lineWidth = seatAnchor ? 1.5 : 2;
      ctx.beginPath();
      if (seatAnchor) {
        ctx.ellipse(px, seatAnchor.cushionY + 2, 14, 6.5, 0, 0, Math.PI * 2);
      } else {
        ctx.ellipse(px, baseY + 2, 16, 8, 0, 0, Math.PI * 2);
      }
      ctx.stroke();
    }

    const sheet = this.assets.getCharacterSheet(entity.color, entity.role);
    const row = overrideRow !== null ? overrideRow : FACING_TO_ROW[entity.facing];
    const col = seatAnchor ? 0 : Math.max(0, Math.min(sheet.cols - 1, entity.frameIndex));

    const drawX = Math.round(px - SPRITE_WIDTH * 0.5);
    const drawY = Math.round(py - SPRITE_HEIGHT + 6);

    // Apply pivot-at-feet rotation & squash/stretch for lively cartoon dance physics
    ctx.save();
    if (animRotate !== 0 || animScaleX !== 1 || animScaleY !== 1) {
      ctx.translate(px, py);
      if (animRotate !== 0) ctx.rotate(animRotate);
      if (animScaleX !== 1 || animScaleY !== 1) ctx.scale(animScaleX, animScaleY);
      ctx.translate(-px, -py);
    }

    // Silly flapping chicken wings
    if (showWings) {
      ctx.save();
      ctx.fillStyle = '#ffe082';
      ctx.strokeStyle = '#754e16';
      ctx.lineWidth = 1.5;
      // Left wing
      ctx.save();
      ctx.translate(px - 10, drawY + 24);
      ctx.rotate(-0.45 + wingAngle);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-11, -3);
      ctx.lineTo(-8, 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      // Right wing
      ctx.save();
      ctx.translate(px + 10, drawY + 24);
      ctx.rotate(0.45 - wingAngle);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(11, -3);
      ctx.lineTo(8, 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      ctx.restore();
    }

    // Swinging slap hand arc attached to slapper
    if (slapArmSwing) {
      const p = slapArmSwing.progress;
      const swingAngle = -1.2 + Math.min(1, p * 1.45) * 2.5;
      const faceSign = slapArmSwing.dir === 'left' ? -1 : 1;
      const handOriginX = px + faceSign * 6;
      const handOriginY = drawY + 23;
      ctx.save();
      ctx.translate(handOriginX, handOriginY);
      ctx.scale(faceSign, 1);
      ctx.rotate(swingAngle * 0.65);
      ctx.fillStyle = '#f8d2b2';
      ctx.strokeStyle = '#5c341d';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(2, -4, 14, 7, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffd59a';
      ctx.beginPath();
      ctx.arc(16, -0.5, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    if (seatAnchor) {
      // Draw upper body through the belt (36px), then crisp bent seated legs & boots on the cushion
      const upperBodyHeight = 36;
      ctx.drawImage(
        sheet.source,
        col * sheet.frameWidth,
        row * sheet.frameHeight,
        sheet.frameWidth,
        upperBodyHeight,
        drawX,
        drawY,
        SPRITE_WIDTH,
        upperBodyHeight,
      );
      this.drawSeatedLegs(ctx, px, drawY + 35, entity.facing, entity.role);

      // For south-facing dining chairs, place the low wooden backrest rail lightly in front
      // of the lower back/hips so the player feels nestled inside the chair with head & torso clear above.
      if (seatAnchor.showSouthBackrest && seatProp) {
        const rx = seatProp.rect.x;
        const ry = seatProp.rect.y + seatProp.rect.height - 13;
        const rw = seatProp.rect.width;
        ctx.fillStyle = '#3b2216';
        ctx.fillRect(rx + 2, ry - 1, rw - 4, 11);
        ctx.fillStyle = '#6c422a';
        ctx.fillRect(rx + 2, ry, rw - 4, 9);
        ctx.fillStyle = '#8b5739';
        ctx.fillRect(rx + 5, ry + 1, rw - 10, 3);
      }
    } else {
      ctx.drawImage(
        sheet.source,
        col * sheet.frameWidth,
        row * sheet.frameHeight,
        sheet.frameWidth,
        sheet.frameHeight,
        drawX,
        drawY,
        SPRITE_WIDTH,
        SPRITE_HEIGHT,
      );
    }

    if (isHitFlashing || entity.isStunned) {
      ctx.fillStyle = 'rgba(255, 250, 235, 0.55)';
      ctx.fillRect(drawX + 4, drawY + 6, SPRITE_WIDTH - 8, SPRITE_HEIGHT - 12);
    }

    // Reactive upward LED dance-floor under-glow on player feet & lower legs
    const floorGlow = this.playerFloorGlow.get(entity.id);
    if (floorGlow && floorGlow.intensity > 0.04 && !seatAnchor && !isAway) {
      const glowA = Math.min(0.42, floorGlow.intensity * 0.42);
      const underGrad = ctx.createLinearGradient(px, drawY + SPRITE_HEIGHT + 2, px, drawY + 18);
      underGrad.addColorStop(
        0,
        `rgba(${Math.round(floorGlow.r)}, ${Math.round(floorGlow.g)}, ${Math.round(floorGlow.b)}, ${glowA.toFixed(3)})`,
      );
      underGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = underGrad;
      ctx.fillRect(drawX + 4, drawY + 18, SPRITE_WIDTH - 8, SPRITE_HEIGHT - 16);
    }

    // Subtle frosty blue chill tint & rising breath vapor puff when fridge chills the room
    if (chillIntensity > 0.05 && !isAway) {
      ctx.fillStyle = `rgba(170, 225, 255, ${(0.24 * chillIntensity).toFixed(3)})`;
      ctx.fillRect(drawX + 5, drawY + 8, SPRITE_WIDTH - 10, SPRITE_HEIGHT - 14);
      const puffPhase = ((elapsedMs * 0.0011 + entity.position.x * 0.01) % 1);
      if (puffPhase < 0.72) {
        const pAlpha = (1 - puffPhase / 0.72) * 0.65 * chillIntensity;
        const puffDir = entity.facing === 'left' ? -1 : entity.facing === 'right' ? 1 : 0.4;
        const bx = px + puffDir * (5 + puffPhase * 9);
        const by = drawY + 18 - puffPhase * 7;
        ctx.fillStyle = `rgba(235, 250, 255, ${pAlpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(bx, by, 2.2 + puffPhase * 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Cozy warm amber sheen & soft rising warmth motes when warming up near the lit fireplace
    if (fireplaceWarmth > 0.12 && !isAway) {
      ctx.fillStyle = `rgba(255, 190, 95, ${(0.14 * fireplaceWarmth).toFixed(3)})`;
      ctx.fillRect(drawX + 5, drawY + 10, SPRITE_WIDTH - 10, SPRITE_HEIGHT - 18);
      for (let i = 0; i < 2; i++) {
        const wPhase = ((elapsedMs * 0.0014 + i * 0.5 + entity.position.x * 0.017) % 1);
        const wx = px + Math.sin(elapsedMs * 0.004 + i * 2.3) * 8 + (i === 0 ? -5 : 5);
        const wy = drawY + 26 - wPhase * 24;
        ctx.fillStyle = `rgba(255, 214, 128, ${((1 - wPhase) * 0.75 * fireplaceWarmth).toFixed(3)})`;
        ctx.fillRect(Math.round(wx), Math.round(wy), 2, 2);
      }
    }

    // Frosting splatter overlay when hit by a cake ball or face-smeared
    if (entity.isCakeSmeared || entity.isCakeHit) {
      ctx.fillStyle = '#fff5e6';
      ctx.fillRect(px - 6, drawY + 18, 12, 5);
      ctx.fillStyle = '#f28aa3';
      ctx.fillRect(px - 4, drawY + 19, 8, 3);
      if (entity.isCakeSmeared) {
        ctx.fillStyle = '#fff5e6';
        ctx.fillRect(px + 2, drawY + 23, 5, 4);
        ctx.fillRect(px - 7, drawY + 22, 4, 5);
      }
    }

    // Held item mini-badge beside sprite (Golden Key, Cake Slice, or Fresh Cake)
    if (entity.hasKey) {
      ctx.fillStyle = '#241813';
      ctx.fillRect(px + 11, drawY + 24, 10, 8);
      ctx.fillStyle = '#ffe073';
      ctx.fillRect(px + 12, drawY + 25, 4, 4);
      ctx.fillRect(px + 16, drawY + 26, 4, 2);
      ctx.fillRect(px + 18, drawY + 28, 2, 2);
    } else if (entity.hasSlice) {
      ctx.fillStyle = '#e8edf2';
      ctx.fillRect(px + 10, drawY + 26, 12, 6);
      ctx.fillStyle = '#f7e4cf';
      ctx.fillRect(px + 11, drawY + 23, 10, 6);
      ctx.fillStyle = '#e48d9e';
      ctx.fillRect(px + 11, drawY + 23, 10, 2);
    }

    if (entity.hasFreshCake) {
      // Whole freshly-taken frosted birthday cake carried in front with a glowing mini candle
      const cakeX = px - 9;
      const cakeY = drawY + 22;
      ctx.fillStyle = '#d7e0ea';
      ctx.fillRect(cakeX - 2, cakeY + 9, 22, 4);
      ctx.fillStyle = '#f7e4cf';
      ctx.fillRect(cakeX, cakeY + 3, 18, 7);
      ctx.fillStyle = '#ff99b8';
      ctx.fillRect(cakeX, cakeY + 1, 18, 4);
      ctx.fillStyle = '#fff5fa';
      ctx.fillRect(cakeX + 2, cakeY + 4, 3, 2);
      ctx.fillRect(cakeX + 8, cakeY + 4, 3, 2);
      ctx.fillRect(cakeX + 14, cakeY + 4, 2, 2);
      // Mini candle & gentle flickering flame
      ctx.fillStyle = '#fff2c2';
      ctx.fillRect(cakeX + 8, cakeY - 4, 2, 5);
      const flameLift = Math.sin(elapsedMs * 0.018) > 0 ? 0 : 1;
      ctx.fillStyle = '#ffb84d';
      ctx.fillRect(cakeX + 8, cakeY - 7 + flameLift, 2, 3);
      ctx.fillStyle = '#fff8cf';
      ctx.fillRect(cakeX + 8, cakeY - 6 + flameLift, 2, 1);
    }

    ctx.restore();

    if (entity.isCakeFed) {
      const floatY = Math.round(Math.sin(elapsedMs * 0.008) * 3);
      ctx.fillStyle = '#ff6b81';
      ctx.fillRect(px - 14, drawY + 6 + floatY, 4, 4);
    }

    if (entity.role === 'birthday_boy' && !isAway) {
      const shimmer = Math.sin(elapsedMs * 0.0055);
      if (shimmer > 0.35) {
        ctx.fillStyle = 'rgba(255, 244, 178, 0.9)';
        ctx.fillRect(px + 9, drawY + 2, 3, 3);
        ctx.fillRect(px - 12, drawY + 4, 2, 2);
      }
    }

    ctx.restore();

    const drawOverlay = (targetCtx: CanvasRenderingContext2D) => {
      // Rhythmic clap burst rays
      if (showClapPulse > 0.05) {
        targetCtx.save();
        targetCtx.strokeStyle = `rgba(255, 232, 138, ${showClapPulse})`;
        targetCtx.lineWidth = 2;
        const rInner = 11 + (1 - showClapPulse) * 4;
        const rOuter = 17 + (1 - showClapPulse) * 7;
        for (const a of [-0.45, 0, 0.45, Math.PI - 0.45, Math.PI, Math.PI + 0.45]) {
          targetCtx.beginPath();
          targetCtx.moveTo(px + Math.cos(a) * rInner, drawY + 24 + Math.sin(a) * rInner);
          targetCtx.lineTo(px + Math.cos(a) * rOuter, drawY + 24 + Math.sin(a) * rOuter);
          targetCtx.stroke();
        }
        targetCtx.restore();
      }

      // Party Wave peak starburst
      if (showWaveSpark) {
        targetCtx.save();
        targetCtx.font = '12px system-ui, sans-serif';
        targetCtx.textAlign = 'center';
        targetCtx.fillText('✨', px + 14, drawY + 4);
        targetCtx.fillText('✨', px - 14, drawY + 4);
        targetCtx.restore();
      }

      this.drawNameTag(targetCtx, px, drawY - 4, entity, isAway);

      if (bubble && bubble.expiresAt > now) {
        const meta = EMOTE_META[bubble.emote];
        const isTimed = meta.category !== 'quick';
        const popKey = `${entity.id}:${bubble.startedAt}`;
        const lastPopAt = this.emojiPopTimers.get(popKey);
        const intervalMs = isTimed ? 520 : 230;
        if (lastPopAt === undefined) {
          // Instant initial burst of small emojis popping out from the character
          this.spawnEmojiPop(px, drawY + 12, meta.symbol, isTimed ? 2 : 3);
          this.emojiPopTimers.set(popKey, now);
          if (this.emojiPopTimers.size > 40) {
            const firstKey = this.emojiPopTimers.keys().next().value;
            if (firstKey !== undefined) this.emojiPopTimers.delete(firstKey);
          }
        } else if (now - lastPopAt >= intervalMs) {
          const burstCount = !isTimed && Math.random() > 0.55 ? 2 : 1;
          this.spawnEmojiPop(px, drawY + 12, meta.symbol, burstCount);
          this.emojiPopTimers.set(popKey, now);
        }

        // Quick emojis use purely the popping floating emojis (no static box above head).
        // Timed dances/actions keep a compact countdown badge so players can see remaining time.
        if (isTimed) {
          const remainingSec = Math.max(1, Math.ceil((bubble.expiresAt - now) / 1000));
          const floatY = drawY - 34 + Math.round(Math.sin(elapsedMs * 0.008) * 1.5);
          const boxW = 42;
          targetCtx.save();
          targetCtx.fillStyle =
            meta.category === 'couple'
              ? 'rgba(66, 22, 46, 0.88)'
              : meta.category === 'group'
                ? 'rgba(18, 42, 58, 0.88)'
                : 'rgba(38, 24, 18, 0.85)';
          targetCtx.fillRect(px - boxW * 0.5, floatY - 10, boxW, 18);
          targetCtx.strokeStyle =
            meta.category === 'couple'
              ? 'rgba(255, 148, 194, 0.85)'
              : meta.category === 'group'
                ? 'rgba(116, 218, 255, 0.85)'
                : 'rgba(242, 193, 78, 0.78)';
          targetCtx.lineWidth = 1;
          targetCtx.strokeRect(px - boxW * 0.5 + 0.5, floatY - 9.5, boxW - 1, 17);
          targetCtx.textAlign = 'center';
          targetCtx.textBaseline = 'middle';
          targetCtx.font = '11px system-ui, sans-serif';
          targetCtx.fillText(meta.symbol, px - 9, floatY - 1);
          targetCtx.font = '700 9.5px "DM Sans", system-ui, sans-serif';
          targetCtx.fillStyle = '#fff5db';
          targetCtx.fillText(`${remainingSec}s`, px + 9, floatY - 0.5);
          targetCtx.restore();
        }
      }
    };

    if (postLightmapOverlays) {
      postLightmapOverlays.push(drawOverlay);
    } else {
      drawOverlay(ctx);
    }
  }

  private drawNameTag(
    ctx: CanvasRenderingContext2D,
    centerX: number,
    bottomY: number,
    entity: RenderableEntity,
    isAway: boolean,
  ): void {
    const label = isAway ? `${entity.name} (away)` : entity.name;
    ctx.save();
    ctx.font = '600 11px "DM Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const textWidth = ctx.measureText(label).width;
    const isBirthdayBoy = entity.role === 'birthday_boy';
    const crownSpace = isBirthdayBoy ? 12 : 0;
    const tagW = Math.ceil(textWidth + 12 + crownSpace);
    const tagH = 18;
    const tagX = Math.round(centerX - tagW * 0.5);
    const tagY = Math.round(bottomY - tagH);

    ctx.fillStyle = isBirthdayBoy ? 'rgba(64, 34, 14, 0.90)' : 'rgba(27, 18, 14, 0.84)';
    ctx.fillRect(tagX, tagY, tagW, tagH);
    ctx.strokeStyle = isBirthdayBoy
      ? 'rgba(244, 197, 66, 0.88)'
      : entity.isLocal
        ? 'rgba(255, 236, 185, 0.72)'
        : 'rgba(255, 240, 220, 0.25)';
    ctx.lineWidth = 1;
    ctx.strokeRect(tagX + 0.5, tagY + 0.5, tagW - 1, tagH - 1);

    if (isBirthdayBoy) {
      const ix = tagX + 5;
      const iy = tagY + 5;
      ctx.fillStyle = '#f4c542';
      ctx.fillRect(ix, iy + 3, 8, 4);
      ctx.fillRect(ix, iy + 1, 2, 2);
      ctx.fillRect(ix + 3, iy, 2, 3);
      ctx.fillRect(ix + 6, iy + 1, 2, 2);
    }

    ctx.fillStyle = isAway ? '#cbbab0' : isBirthdayBoy ? '#ffe49e' : '#faf2e8';
    ctx.fillText(label, centerX + crownSpace * 0.5, tagY + tagH * 0.5 + 0.5);
    ctx.restore();
  }

  private drawSlapImpactFx(
    ctx: CanvasRenderingContext2D,
    slap: ActiveSlapVisual,
    now: number,
  ): void {
    const p = clamp((now - slap.startedAt) / slap.durationMs, 0, 1);
    const alpha = Math.max(0, 1 - p * 1.04);
    if (alpha <= 0.02) return;

    const ix = Math.round(slap.impactPosition.x);
    const iy = Math.round(slap.impactPosition.y);
    const sign = slap.direction === 'left' ? -1 : 1;

    ctx.save();
    ctx.globalAlpha = alpha;

    // Expanding punch shockwave ring
    ctx.strokeStyle = 'rgba(255, 245, 214, 0.9)';
    ctx.lineWidth = Math.max(1, 3 * (1 - p));
    ctx.beginPath();
    ctx.arc(ix, iy, 8 + p * 26, 0, Math.PI * 2);
    ctx.stroke();

    // Motion arc lines sweeping in slap direction
    ctx.strokeStyle = '#fff8e2';
    ctx.lineWidth = 2.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(
      ix - sign * 8,
      iy + 2,
      16 + p * 9,
      sign > 0 ? -0.95 : Math.PI - 0.95,
      sign > 0 ? 0.6 : Math.PI + 0.6,
    );
    ctx.stroke();

    // Crisp comic starburst on impact
    const outerR = 12 + p * 14;
    const innerR = 4.5 + p * 5;
    ctx.fillStyle = '#ffe073';
    ctx.strokeStyle = '#d9483b';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5 + p * 0.45;
      const r = i % 2 === 0 ? outerR : innerR;
      const sx = ix + Math.cos(a) * r;
      const sy = iy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  private computeRabbitBandState(
    anchor: Vec2,
    tableOrigin: Vec2,
    tableRect: { x: number; y: number; width: number; height: number },
    bandElapsedMs: number,
    totalDurationMs: number,
  ): Array<{
    instrument: BandInstrument;
    side: 'left' | 'right';
    isLeader: boolean;
    x: number;
    y: number;
    sortY: number;
    facingLeft: boolean;
    phase: number;
    stage: 'emerge' | 'gather' | 'play' | 'exit';
    dancing: boolean;
    underTable: boolean;
    alpha: number;
    fur: string;
    vest: string;
    accent: string;
    accessory: 'bandana' | 'bowtie' | 'headband' | 'leader_cap' | 'sunglasses' | 'beret' | 'feather_hat' | 'star_clip';
    noteColor: string;
  }> {
    const easeOut = (t: number) => 1 - (1 - t) * (1 - t);
    const easeOutBack = (t: number) => {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
    };
    const easeIn = (t: number) => t * t;

    const exitStart = Math.max(RABBIT_BAND_ENTER_MS, totalDurationMs - RABBIT_BAND_EXIT_MS);
    const tableFrontSortY = tableRect.y + tableRect.height - 8;
    const underTableSortY = tableRect.y + tableRect.height - 26;

    // 8 distinct band members: 4 emerge from left under-table edge, 4 from right edge!
    const roster: Array<{
      instrument: BandInstrument;
      side: 'left' | 'right';
      isLeader: boolean;
      slotIndex: number;
      formOx: number;
      formOy: number;
      fur: string;
      vest: string;
      accent: string;
      accessory: 'bandana' | 'bowtie' | 'headband' | 'leader_cap' | 'sunglasses' | 'beret' | 'feather_hat' | 'star_clip';
      noteColor: string;
      phase: number;
    }> = [
      // Left 4 emerging from left skirt
      {
        instrument: 'guitar',
        side: 'left',
        isLeader: false,
        slotIndex: 0,
        formOx: -116,
        formOy: 44,
        fur: '#fff4e4',
        vest: '#2b2d38',
        accent: '#e04f47',
        accessory: 'bandana',
        noteColor: '#ff8da1',
        phase: 0.0,
      },
      {
        instrument: 'piano',
        side: 'left',
        isLeader: false,
        slotIndex: 1,
        formOx: -74,
        formOy: 66,
        fur: '#fcf5ec',
        vest: '#243c5a',
        accent: '#ffe082',
        accessory: 'bowtie',
        noteColor: '#8cd8ff',
        phase: 0.9,
      },
      {
        instrument: 'drums',
        side: 'left',
        isLeader: false,
        slotIndex: 2,
        formOx: -32,
        formOy: 76,
        fur: '#f2e4d5',
        vest: '#1f6f6d',
        accent: '#f2c14e',
        accessory: 'headband',
        noteColor: '#7ef0d6',
        phase: 1.8,
      },
      {
        instrument: 'violin',
        side: 'left',
        isLeader: false,
        slotIndex: 3,
        formOx: -124,
        formOy: -10,
        fur: '#f7e5dc',
        vest: '#7b2d43',
        accent: '#f2b880',
        accessory: 'beret',
        noteColor: '#ffd49e',
        phase: 2.7,
      },
      // Right 4 emerging from right skirt (trumpet is band leader!)
      {
        instrument: 'trumpet',
        side: 'right',
        isLeader: true,
        slotIndex: 0,
        formOx: 24,
        formOy: 76,
        fur: '#fffdf8',
        vest: '#b8322a',
        accent: '#f2c14e',
        accessory: 'leader_cap',
        noteColor: '#ffe073',
        phase: 0.4,
      },
      {
        instrument: 'saxophone',
        side: 'right',
        isLeader: false,
        slotIndex: 1,
        formOx: 72,
        formOy: 66,
        fur: '#f0e7f7',
        vest: '#5e3c7a',
        accent: '#f2c14e',
        accessory: 'sunglasses',
        noteColor: '#d2a8ff',
        phase: 1.3,
      },
      {
        instrument: 'accordion',
        side: 'right',
        isLeader: false,
        slotIndex: 2,
        formOx: 114,
        formOy: 44,
        fur: '#eaf6ee',
        vest: '#2b7a4b',
        accent: '#f2d06b',
        accessory: 'feather_hat',
        noteColor: '#a8ff99',
        phase: 2.2,
      },
      {
        instrument: 'tambourine',
        side: 'right',
        isLeader: false,
        slotIndex: 3,
        formOx: 124,
        formOy: -10,
        fur: '#fff8db',
        vest: '#c97e24',
        accent: '#ff8fb1',
        accessory: 'star_clip',
        noteColor: '#ffb3d1',
        phase: 3.1,
      },
    ];

    // Anchor band formation neatly around the cake table (and slightly biased toward BB if nearby)
    const formationCenterX = clamp(
      tableOrigin.x * 0.72 + anchor.x * 0.28,
      PLAYABLE_BOUNDS.minX + 150,
      PLAYABLE_BOUNDS.maxX - 150,
    );
    const formationCenterY = clamp(
      tableOrigin.y + 42,
      PLAYABLE_BOUNDS.minY + 120,
      PLAYABLE_BOUNDS.maxY - 120,
    );

    return roster.map((member) => {
      const sideSign = member.side === 'left' ? -1 : 1;
      const hiddenX = tableOrigin.x + sideSign * (10 + member.slotIndex * 6);
      const hiddenY = tableRect.y + tableRect.height - 6;
      const peekX =
        member.side === 'left'
          ? tableRect.x - 16 - member.slotIndex * 10
          : tableRect.x + tableRect.width + 16 + member.slotIndex * 10;
      const peekY = tableRect.y + tableRect.height + 6 + (member.slotIndex % 2) * 8;

      const targetX = clamp(
        formationCenterX + member.formOx,
        PLAYABLE_BOUNDS.minX + 32,
        PLAYABLE_BOUNDS.maxX - 32,
      );
      const targetY = clamp(
        formationCenterY + member.formOy,
        PLAYABLE_BOUNDS.minY + 42,
        PLAYABLE_BOUNDS.maxY - 26,
      );

      // Stagger each rabbit slightly so they pop out playfully one right after another!
      const staggerMs = member.slotIndex * 165 + (member.side === 'right' ? 75 : 0);
      const localElapsed = bandElapsedMs - staggerMs;

      let x = hiddenX;
      let y = hiddenY;
      let sortY = underTableSortY;
      let facingLeft = member.side === 'right';
      let stage: 'emerge' | 'gather' | 'play' | 'exit' = 'emerge';
      let dancing = false;
      let underTable = true;
      let alpha = 1;

      if (bandElapsedMs >= exitStart) {
        stage = 'exit';
        const exitDuration = Math.max(400, totalDurationMs - exitStart);
        const exitStagger = (3 - member.slotIndex) * 140;
        const localExit = clamp((bandElapsedMs - exitStart - exitStagger) / (exitDuration - 480), 0, 1);

        if (localExit < 0.25) {
          // Final joyful group jump wave before diving back under the table
          const jumpT = localExit / 0.25;
          x = targetX;
          y = targetY - Math.sin(jumpT * Math.PI) * (member.isLeader ? 18 : 11);
          sortY = Math.max(tableFrontSortY + 1, targetY);
          facingLeft = member.formOx > 0;
          dancing = true;
          underTable = false;
        } else if (localExit < 0.7) {
          // Scurry back to left/right edge of cake table
          const k = easeIn((localExit - 0.25) / 0.45);
          x = targetX + (peekX - targetX) * k;
          y = targetY + (peekY - targetY) * k - Math.abs(Math.sin(bandElapsedMs * 0.015 + member.phase)) * 6;
          sortY = Math.max(tableFrontSortY + 1, y);
          facingLeft = peekX < targetX;
          underTable = false;
        } else {
          // Duck back underneath the tablecloth and vanish cleanly
          const k = easeIn((localExit - 0.7) / 0.3);
          x = peekX + (hiddenX - peekX) * k;
          y = peekY + (hiddenY - peekY) * k;
          sortY = underTableSortY;
          facingLeft = hiddenX < peekX;
          underTable = true;
          alpha = clamp(1 - k * 1.15, 0, 1);
        }
      } else if (localElapsed < 0) {
        // Still hiding secretly underneath the cake table
        x = hiddenX;
        y = hiddenY;
        sortY = underTableSortY;
        alpha = 0;
        underTable = true;
      } else if (bandElapsedMs < RABBIT_BAND_EMERGE_MS) {
        // 0–2s: Secretly emerge from underneath the cake table left & right!
        stage = 'emerge';
        const emergeDur = Math.max(500, RABBIT_BAND_EMERGE_MS - staggerMs);
        const tE = clamp(localElapsed / emergeDur, 0, 1);
        const k = easeOutBack(tE);
        x = hiddenX + (peekX - hiddenX) * k;
        y = hiddenY + (peekY - hiddenY) * easeOut(tE);
        // Transition naturally from behind the table to foreground once past table skirt edge
        const pastSkirt = Math.abs(x - tableOrigin.x) > tableRect.width * 0.46;
        sortY = pastSkirt ? tableFrontSortY + 4 : underTableSortY;
        underTable = !pastSkirt;
        facingLeft = member.side === 'left';
        alpha = clamp(tE * 2.4, 0, 1);
        // Band leader performs an exaggerated surprise hop!
        const hopAmp = member.isLeader ? 15 : 8;
        y -= Math.abs(Math.sin(tE * Math.PI * 1.5)) * hopAmp;
      } else if (bandElapsedMs < RABBIT_BAND_ENTER_MS) {
        // 2.6–6.0s: Hop energetically from table sides into loose circular band formation
        stage = 'gather';
        const gatherT = clamp(
          (bandElapsedMs - RABBIT_BAND_EMERGE_MS) / (RABBIT_BAND_ENTER_MS - RABBIT_BAND_EMERGE_MS),
          0,
          1,
        );
        const k = easeOut(gatherT);
        x = peekX + (targetX - peekX) * k;
        y = peekY + (targetY - peekY) * k;
        const hopAmp = member.isLeader ? 18 : 10;
        y -= Math.abs(Math.sin(gatherT * Math.PI * 3 + member.phase)) * hopAmp * (1 - gatherT * 0.4);
        sortY = Math.max(tableFrontSortY + 2, targetY);
        facingLeft = targetX < peekX ? true : targetX > peekX ? false : member.formOx > 0;
        underTable = false;
        dancing = gatherT > 0.68;
      } else {
        // 6.0–14.0s: Full live birthday parade with gentle orbital sway & synchronized dancing!
        stage = 'play';
        const paradeSec = (bandElapsedMs - RABBIT_BAND_ENTER_MS) / 1000;
        const orbitAngle = Math.sin(paradeSec * 0.65) * 0.14;
        const cosA = Math.cos(orbitAngle);
        const sinA = Math.sin(orbitAngle);
        const rx = member.formOx * cosA - member.formOy * sinA;
        const ry = member.formOx * sinA + member.formOy * cosA;
        x = clamp(formationCenterX + rx, PLAYABLE_BOUNDS.minX + 32, PLAYABLE_BOUNDS.maxX - 32);
        y = clamp(formationCenterY + ry, PLAYABLE_BOUNDS.minY + 42, PLAYABLE_BOUNDS.maxY - 26);
        sortY = Math.max(tableFrontSortY + 2, y);
        facingLeft = rx > 0;
        dancing = true;
        underTable = false;
      }

      return {
        instrument: member.instrument,
        side: member.side,
        isLeader: member.isLeader,
        x: Math.round(x),
        y: Math.round(y),
        sortY,
        facingLeft,
        phase: member.phase,
        stage,
        dancing,
        underTable,
        alpha,
        fur: member.fur,
        vest: member.vest,
        accent: member.accent,
        accessory: member.accessory,
        noteColor: member.noteColor,
      };
    });
  }

  private drawBandRabbit(
    ctx: CanvasRenderingContext2D,
    rabbit: {
      instrument: BandInstrument;
      side: 'left' | 'right';
      isLeader: boolean;
      x: number;
      y: number;
      sortY: number;
      facingLeft: boolean;
      phase: number;
      stage: 'emerge' | 'gather' | 'play' | 'exit';
      dancing: boolean;
      underTable: boolean;
      alpha: number;
      fur: string;
      vest: string;
      accent: string;
      accessory: 'bandana' | 'bowtie' | 'headband' | 'leader_cap' | 'sunglasses' | 'beret' | 'feather_hat' | 'star_clip';
      noteColor: string;
    },
    elapsedMs: number,
    audioEnergy: number,
    tableRect: { x: number; y: number; width: number; height: number },
    postLightmapOverlays?: Array<(targetCtx: CanvasRenderingContext2D) => void>,
  ): void {
    const t = elapsedMs * 0.0088 + rabbit.phase;
    // Live audio stem energy drives instrument animations; fallback pulse keeps visuals lively when stems are absent.
    const drive =
      audioEnergy >= 0
        ? clamp(0.18 + audioEnergy * 0.95, 0.12, 1.15)
        : rabbit.dancing
          ? 0.55 + Math.abs(Math.sin(t * 1.4)) * 0.45
          : 0.2;

    const bouncePhase = Math.sin(t);
    const bounceAbs = Math.abs(bouncePhase);
    const bounce = rabbit.dancing
      ? bounceAbs * (rabbit.instrument === 'tambourine' || rabbit.isLeader ? 8.5 : 5.8) * (0.68 + drive * 0.36)
      : 0;
    // Elastic cartoon squash & stretch on every hop/dance beat
    const squashStretch = rabbit.dancing ? Math.sin(t * 2) * 0.08 * (0.6 + drive * 0.4) : 0;
    const scaleX = 1 - squashStretch;
    const scaleY = 1 + squashStretch;
    const sway = rabbit.dancing
      ? Math.sin(t * (rabbit.instrument === 'saxophone' ? 1.15 : 0.85)) *
        (rabbit.instrument === 'saxophone' ? 0.22 : 0.13) *
        (0.72 + drive * 0.32)
      : 0;
    const earWiggle = Math.sin(t * 2.1 - 0.5) * (rabbit.dancing ? 0.3 * (0.62 + drive * 0.42) : 0.14);
    const rx = rabbit.x;
    const ry = rabbit.y - Math.round(bounce);

    ctx.save();
    ctx.globalAlpha = rabbit.alpha;

    // While peeking/tucked underneath the cake table, clip gently so table skirt hides them seamlessly.
    if (rabbit.underTable) {
      const skirtBottom = tableRect.y + tableRect.height - 2;
      ctx.beginPath();
      ctx.rect(tableRect.x - 120, tableRect.y - 40, tableRect.width + 240, skirtBottom - (tableRect.y - 40) + 18);
      ctx.clip();
    }

    // Soft ground shadow anchored underneath hopping feet
    ctx.fillStyle = 'rgba(24, 12, 6, 0.38)';
    ctx.beginPath();
    ctx.ellipse(rabbit.x, rabbit.y + 3, Math.max(5.5, 11 - bounce * 0.35), 4.2, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(rx, ry);
    ctx.rotate(sway);
    ctx.scale(rabbit.facingLeft ? -scaleX : scaleX, scaleY);

    // Fluffy round bobtail with crisp highlight
    ctx.fillStyle = '#fff5ea';
    ctx.fillRect(-10, -10, 5, 5);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-9, -9, 2, 2);

    // Legs / feet with gentle dance tap & crisp boots outline
    const footTap = rabbit.dancing ? Math.round(Math.sin(t * 2) * 1.8) : 0;
    ctx.fillStyle = '#2d1c14';
    ctx.fillRect(-7, -3 + Math.max(0, footTap), 5, 6);
    ctx.fillRect(2, -3 + Math.max(0, -footTap), 5, 6);
    ctx.fillStyle = '#f5dfd0';
    ctx.fillRect(-6, -3 + Math.max(0, footTap), 3, 4);
    ctx.fillRect(3, -3 + Math.max(0, -footTap), 3, 4);

    // Outfit vest / jacket with darker shading & collar
    ctx.fillStyle = '#24150f';
    ctx.fillRect(-8, -15, 16, 13);
    ctx.fillStyle = rabbit.vest;
    ctx.fillRect(-7, -14, 14, 11);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(-6, -13, 5, 4);
    // Vest center accent / buttons
    ctx.fillStyle = rabbit.accent;
    ctx.fillRect(-1, -13, 2, 10);
    ctx.fillRect(-4, -11, 2, 2);
    ctx.fillRect(2, -11, 2, 2);

    // Round shaded pixel rabbit head with soft muzzle highlight
    ctx.fillStyle = '#3b2419';
    ctx.fillRect(-9, -27, 18, 14);
    ctx.fillStyle = rabbit.fur;
    ctx.fillRect(-8, -26, 16, 12);
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fillRect(-6, -25, 6, 3);
    ctx.fillStyle = 'rgba(130, 85, 65, 0.14)';
    ctx.fillRect(-8, -16, 16, 2);

    // Bouncing floppy ears with secondary lag + crisp inner blush
    ctx.save();
    ctx.translate(-4, -26);
    ctx.rotate(-0.2 + earWiggle);
    ctx.fillStyle = '#3b2419';
    ctx.fillRect(-4, -13, 7, 14);
    ctx.fillStyle = rabbit.fur;
    ctx.fillRect(-3, -12, 5, 12);
    ctx.fillStyle = '#f7a6ba';
    ctx.fillRect(-1.5, -9, 2, 8);
    ctx.restore();

    ctx.save();
    ctx.translate(4, -26);
    ctx.rotate(0.2 - earWiggle * 0.85);
    ctx.fillStyle = '#3b2419';
    ctx.fillRect(-3, -13, 7, 14);
    ctx.fillStyle = rabbit.fur;
    ctx.fillRect(-2, -12, 5, 12);
    ctx.fillStyle = '#f7a6ba';
    ctx.fillRect(-0.5, -9, 2, 8);
    ctx.restore();

    // Expressive face: occasional blinking + joyful ^ ^ eyes on upbeat moments + rosy cheeks!
    const isPuffing = (rabbit.instrument === 'trumpet' || rabbit.instrument === 'saxophone') && rabbit.dancing;
    const blinkCycle = (elapsedMs * 0.001 + rabbit.phase) % 3.8;
    const isBlinking = blinkCycle > 3.62;
    const isJoyfulEyes = rabbit.dancing && (rabbit.stage === 'exit' || drive > 0.88);
    ctx.fillStyle = '#2d1c14';
    if (isJoyfulEyes) {
      // Cute happy ^ ^ smiling eyes!
      ctx.fillRect(-5, -20, 1, 1);
      ctx.fillRect(-4, -21, 2, 1);
      ctx.fillRect(-2, -20, 1, 1);
      ctx.fillRect(2, -20, 1, 1);
      ctx.fillRect(3, -21, 2, 1);
      ctx.fillRect(5, -20, 1, 1);
    } else if (isBlinking) {
      ctx.fillRect(-5, -20, 4, 1);
      ctx.fillRect(2, -20, 4, 1);
    } else {
      ctx.fillRect(-4, -21, 2, 3);
      ctx.fillRect(3, -21, 2, 3);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-4, -21, 1, 1);
      ctx.fillRect(3, -21, 1, 1);
    }
    // Cute twitching pink nose & smile
    const noseTwitch = Math.sin(t * 3.1) > 0.85 ? -1 : 0;
    ctx.fillStyle = '#f28aa3';
    ctx.fillRect(0, -18 + noseTwitch, 2, 2);
    ctx.fillStyle = isPuffing ? 'rgba(242, 100, 140, 0.85)' : 'rgba(242, 138, 163, 0.62)';
    ctx.fillRect(-6, -18, isPuffing ? 3 : 2, isPuffing ? 3 : 2);
    ctx.fillRect(4, -18, isPuffing ? 3 : 2, isPuffing ? 3 : 2);

    // Distinct accessory per band member
    if (rabbit.accessory === 'leader_cap') {
      ctx.fillStyle = '#2a1812';
      ctx.fillRect(-6, -31, 12, 5);
      ctx.fillStyle = '#f2c14e';
      ctx.fillRect(-5, -28, 10, 2);
      ctx.fillStyle = '#ffe599';
      ctx.fillRect(-1, -33, 2, 3);
    } else if (rabbit.accessory === 'bandana') {
      ctx.fillStyle = '#e04f47';
      ctx.fillRect(-8, -26, 16, 3);
      ctx.fillRect(-11, -24, 3, 2);
    } else if (rabbit.accessory === 'bowtie') {
      ctx.fillStyle = '#e05a5a';
      ctx.fillRect(-3, -15, 6, 3);
      ctx.fillStyle = '#ffe082';
      ctx.fillRect(-1, -14, 2, 1);
    } else if (rabbit.accessory === 'headband') {
      ctx.fillStyle = '#4ab3c4';
      ctx.fillRect(-8, -25, 16, 2);
    } else if (rabbit.accessory === 'sunglasses') {
      ctx.fillStyle = '#1b1414';
      ctx.fillRect(-6, -22, 5, 3);
      ctx.fillRect(1, -22, 5, 3);
      ctx.fillRect(-1, -21, 2, 1);
      ctx.fillStyle = '#89d4ff';
      ctx.fillRect(-5, -22, 2, 1);
      ctx.fillRect(2, -22, 2, 1);
    } else if (rabbit.accessory === 'beret') {
      ctx.fillStyle = '#7b2d43';
      ctx.fillRect(-7, -30, 14, 4);
      ctx.fillRect(-1, -32, 2, 2);
    } else if (rabbit.accessory === 'feather_hat') {
      ctx.fillStyle = '#2b7a4b';
      ctx.fillRect(-7, -30, 14, 4);
      ctx.fillStyle = '#f2c14e';
      ctx.fillRect(-7, -28, 14, 1);
      ctx.fillStyle = '#ff8fb1';
      ctx.fillRect(4, -35, 3, 6);
    } else if (rabbit.accessory === 'star_clip') {
      ctx.fillStyle = '#ffe073';
      ctx.fillRect(4, -27, 4, 4);
      ctx.fillStyle = '#ff8fb1';
      ctx.fillRect(5, -26, 2, 2);
    }

    // Instrument-specific detailed pixel art + stem-energy motion
    const beatOsc = Math.sin(t * 2.2) * drive;
    if (rabbit.instrument === 'guitar') {
      // Electric guitar: coral-red angular body, dark neck, headstock, strumming paw
      ctx.save();
      ctx.translate(1, -10);
      ctx.rotate(-0.42 + beatOsc * 0.14);
      ctx.fillStyle = '#d9483b';
      ctx.fillRect(-7, -4, 11, 8);
      ctx.fillRect(-9, -2, 3, 5);
      ctx.fillStyle = '#fff5e6';
      ctx.fillRect(-2, -3, 3, 6);
      ctx.fillStyle = '#3b241c';
      ctx.fillRect(4, -1, 12, 3);
      ctx.fillStyle = '#ffe6a3';
      ctx.fillRect(15, -2, 3, 5);
      // Strumming paw
      ctx.fillStyle = rabbit.fur;
      ctx.fillRect(-2, -3 + Math.round(beatOsc * 3), 4, 3);
      ctx.restore();
    } else if (rabbit.instrument === 'piano') {
      // Mini upright keyboard stand with black & white keys + animated paws
      ctx.fillStyle = '#3b251c';
      ctx.fillRect(-10, -4, 2, 7);
      ctx.fillRect(9, -4, 2, 7);
      ctx.fillStyle = '#241812';
      ctx.fillRect(-11, -11, 23, 8);
      ctx.fillStyle = '#fffaf2';
      ctx.fillRect(-10, -10, 21, 5);
      ctx.fillStyle = '#1f1818';
      for (let kx = -8; kx <= 8; kx += 4) {
        ctx.fillRect(kx, -10, 2, 3);
      }
      // Left/right paws tapping keys
      ctx.fillStyle = rabbit.fur;
      ctx.fillRect(-7, -12 + Math.round(Math.max(0, beatOsc) * 2), 4, 3);
      ctx.fillRect(4, -12 + Math.round(Math.max(0, -beatOsc) * 2), 4, 3);
    } else if (rabbit.instrument === 'drums') {
      // Small drum kit: red bass/snare drum + brass cymbal on stand + alternating drumsticks
      ctx.fillStyle = '#9aa0a6';
      ctx.fillRect(10, -21, 2, 23);
      ctx.fillStyle = '#f2c14e';
      ctx.fillRect(5, -22 + Math.round(Math.abs(beatOsc) * 1.4), 12, 2);
      ctx.fillStyle = '#c83e3b';
      ctx.fillRect(-8, -11, 17, 9);
      ctx.fillStyle = '#fff5e0';
      ctx.fillRect(-8, -11, 17, 2);
      ctx.fillStyle = '#f2c14e';
      ctx.fillRect(-6, -9, 2, 7);
      ctx.fillRect(0, -9, 2, 7);
      ctx.fillRect(6, -9, 2, 7);
      // Alternating drumsticks
      ctx.fillStyle = '#e8c28a';
      ctx.fillRect(-4, -17 + Math.round(beatOsc * 4), 2, 7);
      ctx.fillRect(3, -17 - Math.round(beatOsc * 4), 2, 7);
    } else if (rabbit.instrument === 'trumpet') {
      // Shiny brass trumpet raised rhythmically
      ctx.save();
      ctx.translate(4, -16);
      ctx.rotate(-0.12 - Math.abs(beatOsc) * 0.14);
      ctx.fillStyle = '#f2c14e';
      ctx.fillRect(0, -1, 12, 3);
      ctx.fillStyle = '#ffd966';
      ctx.fillRect(11, -4, 4, 9);
      ctx.fillStyle = '#b57b1b';
      ctx.fillRect(4, -3, 2, 2);
      ctx.fillRect(7, -3, 2, 2);
      ctx.restore();
    } else if (rabbit.instrument === 'saxophone') {
      // Curved golden alto saxophone swinging smoothly
      ctx.save();
      ctx.translate(4, -16);
      ctx.rotate(beatOsc * 0.12);
      ctx.fillStyle = '#d99e26';
      ctx.fillRect(-1, -1, 5, 2);
      ctx.fillStyle = '#f2c14e';
      ctx.fillRect(3, 0, 3, 10);
      ctx.fillRect(4, 9, 6, 3);
      ctx.fillStyle = '#ffd966';
      ctx.fillRect(8, 5, 5, 6);
      ctx.fillStyle = '#a8741e';
      ctx.fillRect(3, 3, 1, 2);
      ctx.fillRect(3, 6, 1, 2);
      ctx.restore();
    } else if (rabbit.instrument === 'violin') {
      // Chestnut violin under chin + moving bow across strings
      ctx.fillStyle = '#9e5027';
      ctx.fillRect(-2, -16, 11, 5);
      ctx.fillStyle = '#5c2c16';
      ctx.fillRect(9, -15, 7, 2);
      ctx.fillStyle = '#f0d8c8';
      const bowY = Math.round(beatOsc * 3);
      ctx.fillRect(2, -21 + bowY, 2, 13);
      ctx.fillStyle = '#733b1d';
      ctx.fillRect(1, -21 + bowY, 1, 13);
    } else if (rabbit.instrument === 'accordion') {
      // Pleated accordion visibly expanding & squeezing with rhythm
      const squeeze = Math.round(Math.sin(t * 1.9) * 2.5 * drive);
      const halfW = 4 + Math.max(0, squeeze);
      ctx.fillStyle = '#fff5e6';
      ctx.fillRect(-halfW, -13, halfW * 2, 8);
      ctx.fillStyle = '#4a3529';
      for (let bx = -halfW + 1; bx < halfW; bx += 2) {
        ctx.fillRect(bx, -13, 1, 8);
      }
      ctx.fillStyle = '#c83e3b';
      ctx.fillRect(-halfW - 3, -14, 3, 10);
      ctx.fillRect(halfW, -14, 3, 10);
      ctx.fillStyle = '#f2c14e';
      ctx.fillRect(-halfW - 2, -12, 1, 2);
      ctx.fillRect(halfW + 1, -12, 1, 2);
    } else if (rabbit.instrument === 'tambourine') {
      // Golden tambourine ring with jingles shaken high!
      ctx.save();
      ctx.translate(8, -14 - Math.round(Math.abs(beatOsc) * 5));
      ctx.rotate(beatOsc * 0.4);
      ctx.strokeStyle = '#f2c14e';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#fff8dc';
      ctx.fillRect(-6, -1, 2, 2);
      ctx.fillRect(4, -1, 2, 2);
      ctx.fillRect(-1, -6, 2, 2);
      ctx.fillRect(-1, 4, 2, 2);
      ctx.restore();
    }

    ctx.restore();

    // Post-lightmap musical notes floating cheerfully over dancing band rabbits
    if (rabbit.dancing && postLightmapOverlays && Math.sin(t * 0.9 + rabbit.phase) > 0.05) {
      const noteY = ry - 42 - ((elapsedMs * 0.022 + rabbit.phase * 14) % 16);
      const noteX = rx + Math.sin(elapsedMs * 0.0045 + rabbit.phase) * 8;
      const glyph =
        rabbit.instrument === 'trumpet' ||
        rabbit.instrument === 'saxophone' ||
        rabbit.instrument === 'violin'
          ? '♫'
          : '♪';
      postLightmapOverlays.push((targetCtx) => {
        targetCtx.save();
        targetCtx.font = 'bold 12px "DM Sans", sans-serif';
        targetCtx.textAlign = 'center';
        targetCtx.fillStyle = rabbit.noteColor;
        targetCtx.fillText(glyph, Math.round(noteX), Math.round(noteY));
        targetCtx.restore();
      });
    }
  }

  private drawCakeAimLine(
    ctx: CanvasRenderingContext2D,
    entities: readonly RenderableEntity[],
    aim: CakeAimPreview,
    elapsedMs: number,
  ): void {
    const shooter = entities.find((e) => e.id === aim.playerId);
    if (!shooter) return;

    const mag = Math.hypot(aim.dirX, aim.dirY);
    if (mag < 0.05) return;
    const dx = aim.dirX / mag;
    const dy = aim.dirY / mag;

    const startX = shooter.position.x + dx * (PLAYER_COLLIDER_RADIUS + CAKE_BALL_RADIUS + 4);
    const startY = shooter.position.y - 6 + dy * (PLAYER_COLLIDER_RADIUS + CAKE_BALL_RADIUS + 2);
    const maxDist = 290;
    const step = 4;
    const hitDistSq = (PLAYER_COLLIDER_RADIUS + CAKE_BALL_RADIUS + 6) ** 2;

    let endDist = maxDist;
    let lockedTarget = false;

    for (let d = 0; d <= maxDist; d += step) {
      const px = startX + dx * d;
      const py = startY + dy * d;

      // Stop at room boundaries
      if (
        px - CAKE_BALL_RADIUS <= PLAYABLE_BOUNDS.minX ||
        px + CAKE_BALL_RADIUS >= PLAYABLE_BOUNDS.maxX ||
        py - CAKE_BALL_RADIUS <= PLAYABLE_BOUNDS.minY ||
        py + CAKE_BALL_RADIUS >= PLAYABLE_BOUNDS.maxY
      ) {
        endDist = d;
        break;
      }

      // Stop at furniture colliders
      let hitWall = false;
      for (let f = 0; f < WORLD_FURNITURE_COLLIDERS.length; f++) {
        const col = WORLD_FURNITURE_COLLIDERS[f];
        const cx = clamp(px, col.x, col.x + col.width);
        const cy = clamp(py, col.y, col.y + col.height);
        const rx = px - cx;
        const ry = py - cy;
        if (rx * rx + ry * ry <= (CAKE_BALL_RADIUS * 0.6) ** 2) {
          hitWall = true;
          break;
        }
      }
      if (hitWall) {
        endDist = d;
        break;
      }

      // Highlight target if line intersects another connected player
      for (let p = 0; p < entities.length; p++) {
        const target = entities[p];
        if (target.id === shooter.id || target.connectionStatus !== 'connected') continue;
        const tx = px - target.position.x;
        const ty = py - (target.position.y - 8);
        if (tx * tx + ty * ty <= hitDistSq) {
          endDist = d;
          lockedTarget = true;
          break;
        }
      }
      if (lockedTarget) break;
    }

    const endX = startX + dx * endDist;
    const endY = startY + dy * endDist;

    ctx.save();
    // Subtle translucent guide beam behind the dots
    ctx.strokeStyle = lockedTarget
      ? 'rgba(255, 118, 150, 0.25)'
      : 'rgba(255, 244, 214, 0.16)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.lineTo(endX, endY);
    ctx.stroke();

    // Animated marching frosting dots
    const dotSpacing = 18;
    const phase = (elapsedMs * 0.065) % dotSpacing;
    for (let d = phase; d < endDist - 4; d += dotSpacing) {
      const px = startX + dx * d;
      const py = startY + dy * d;
      const alpha = Math.max(0.35, 1 - (d / maxDist) * 0.45);
      const radius = d < 90 ? 3.5 : d < 190 ? 3 : 2.5;

      // Dark outline for high contrast on every floor zone
      ctx.fillStyle = `rgba(38, 18, 14, ${alpha * 0.72})`;
      ctx.beginPath();
      ctx.arc(px, py, radius + 1.2, 0, Math.PI * 2);
      ctx.fill();

      // Frosting dot core
      ctx.fillStyle = lockedTarget
        ? `rgba(255, 130, 165, ${alpha})`
        : `rgba(255, 244, 214, ${alpha})`;
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Target reticle at the end of the dotted line
    const pulse = 1 + Math.sin(elapsedMs * 0.012) * 0.12;
    const retR = (lockedTarget ? 10 : 8) * pulse;
    ctx.strokeStyle = lockedTarget ? 'rgba(255, 92, 138, 0.95)' : 'rgba(255, 224, 130, 0.92)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(endX, endY, retR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = lockedTarget ? 'rgba(255, 138, 174, 0.95)' : 'rgba(255, 244, 214, 0.95)';
    ctx.beginPath();
    ctx.arc(endX, endY, 2.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private drawBuntingAndLights(
    ctx: CanvasRenderingContext2D,
    elapsedMs: number,
    dj: DjState | null,
    darknessAlpha: number,
    partyAlpha: number,
  ): void {
    const buntings = this.world.definition.buntings;
    const dayFactor = clamp(1 - darknessAlpha, 0, 1);
    const partyColors = ['255, 92, 207', '74, 227, 212', '255, 214, 92', '165, 110, 255', '110, 245, 150'];
    const bpm = DJ_TRACKS[dj?.trackIndex ?? 0]?.bpm ?? 120;
    const partyPhase = Math.floor((elapsedMs / 1000) * (dj?.isPlaying ? bpm / 60 : 1.5) * 1.4);

    for (let b = 0; b < buntings.length; b++) {
      const garland = buntings[b];
      const segments = 12;
      const cordPoints: Array<{ x: number; y: number }> = [];

      for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        const x = garland.startX + (garland.endX - garland.startX) * t;
        const baseY = garland.startY + (garland.endY - garland.startY) * t;
        const sag = Math.sin(t * Math.PI) * garland.droop;
        cordPoints.push({ x, y: baseY + sag });
      }

      ctx.strokeStyle = darknessAlpha > 0.35 ? '#261b18' : '#5a3a26';
      ctx.lineWidth = 2;
      ctx.beginPath();
      cordPoints.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.stroke();

      for (let i = 0; i < segments; i++) {
        const p0 = cordPoints[i];
        const p1 = cordPoints[i + 1];
        const midX = (p0.x + p1.x) * 0.5;
        const midY = (p0.y + p1.y) * 0.5;
        ctx.fillStyle = BUNTING_COLORS[(i + b * 2) % BUNTING_COLORS.length];
        ctx.save();
        if (darknessAlpha > 0.05) {
          ctx.globalAlpha = clamp(1 - darknessAlpha * 0.62, 0.32, 1);
        }
        ctx.beginPath();
        ctx.moveTo(p0.x + 2, p0.y);
        ctx.lineTo(p1.x - 2, p1.y);
        ctx.lineTo(midX, midY + 18);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // Electric string bulbs: warm in normal, OFF in natural, colorful disco cycling in party mode
      for (let i = 1; i < segments; i += 2) {
        const pt = cordPoints[i];
        if (partyAlpha > 0.05) {
          const rgb = partyColors[(i + b + partyPhase) % partyColors.length];
          const twinkle = 0.6 + 0.4 * Math.sin(elapsedMs * 0.008 + i * 1.3 + b * 1.7);
          ctx.fillStyle = `rgba(${rgb}, ${twinkle * 0.55 * partyAlpha})`;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y + 3, 12, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = `rgba(${rgb}, ${0.85 * partyAlpha})`;
          ctx.fillRect(Math.round(pt.x) - 2, Math.round(pt.y) + 1, 5, 5);
          ctx.fillStyle = `rgba(255, 255, 255, ${0.8 * partyAlpha})`;
          ctx.fillRect(Math.round(pt.x) - 1, Math.round(pt.y) + 2, 2, 2);
        } else if (dayFactor > 0.05) {
          const twinkle = 0.65 + 0.35 * Math.sin(elapsedMs * 0.003 + i * 1.1 + b * 2.3);
          ctx.fillStyle = `rgba(255, 224, 138, ${twinkle * 0.4 * dayFactor})`;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y + 3, 8, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = `rgba(255, 245, 200, ${(0.75 + twinkle * 0.25) * dayFactor})`;
          ctx.fillRect(Math.round(pt.x) - 2, Math.round(pt.y) + 1, 4, 4);
        } else {
          // Unlit bulb housing in pure natural light mode
          ctx.fillStyle = 'rgba(40, 38, 52, 0.72)';
          ctx.fillRect(Math.round(pt.x) - 2, Math.round(pt.y) + 1, 4, 4);
        }
      }
    }
  }

  private drawWarmVignette(
    ctx: CanvasRenderingContext2D,
    darknessAlpha: number,
    completeDarkBlend = 0,
  ): void {
    const cx = this.world.width * 0.5;
    const cy = this.world.height * 0.5;
    const grad = ctx.createRadialGradient(
      cx,
      cy,
      this.world.height * 0.44,
      cx,
      cy,
      this.world.width * 0.65,
    );
    grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    grad.addColorStop(
      1,
      darknessAlpha > 0.3
        ? `rgba(4, 4, 12, ${0.28 + darknessAlpha * 0.22 + completeDarkBlend * 0.16})`
        : 'rgba(20, 10, 6, 0.28)',
    );
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.world.width, this.world.height);
  }

  private parseHexRgb(hex: string): { r: number; g: number; b: number } {
    const clean = hex.replace('#', '');
    if (clean.length === 6) {
      const n = parseInt(clean, 16);
      if (Number.isFinite(n)) {
        return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
      }
    }
    return { r: 255, g: 140, b: 210 };
  }

  private drawDjDanceFloor(
    ctx: CanvasRenderingContext2D,
    elapsedMs: number,
    dtMs: number,
    dj: DjState | null,
    entities: readonly RenderableEntity[],
    emotes: readonly ActiveEmoteBubble[],
    now: number,
    partyAlpha: number,
    onDanceFloorStep?: (col: number, row: number, isDancing: boolean) => void,
  ): void {
    const { x: fx, y: fy, width: fw, height: fh, cols, rows } = DJ_DANCE_FLOOR;
    const tileW = fw / cols;
    const tileH = fh / rows;
    const playing = Boolean(dj?.isPlaying);
    const bpm = DJ_TRACKS[dj?.trackIndex ?? 0]?.bpm ?? 120;
    const beatRate = bpm / 60;
    const beatTime = (elapsedMs / 1000) * beatRate;
    const beatPulse = playing ? Math.pow(Math.abs(Math.sin(beatTime * Math.PI)), 2.2) : 0;
    const idleBreath = 0.5 + 0.5 * Math.sin(elapsedMs * 0.0022);
    const patternIndex = Math.floor(beatTime / 8) % 3;

    // 1. Decay existing tile pressure smoothly (spring-like tactile release)
    const decay = Math.min(1, Math.max(0.02, dtMs / 290));
    for (let i = 0; i < this.floorTilePressure.length; i++) {
      this.floorTilePressure[i] *= 1 - decay;
      if (this.floorTilePressure[i] < 0.004) this.floorTilePressure[i] = 0;
    }

    // Prune finished ripples
    for (let i = this.floorRipples.length - 1; i >= 0; i--) {
      if (now >= this.floorRipples[i].startedAt + this.floorRipples[i].durationMs) {
        this.floorRipples.splice(i, 1);
      }
    }

    // 2. Compute player-weight contact on the LED dance floor
    this.playerFloorGlow.clear();
    const activeIds = new Set<string>();
    for (let i = 0; i < entities.length; i++) {
      const entity = entities[i];
      if (entity.connectionStatus !== 'connected' || entity.isSitting) continue;
      activeIds.add(entity.id);

      const px = entity.position.x;
      const py = entity.position.y + 2;
      const inside = px >= fx - 6 && px <= fx + fw + 6 && py >= fy - 6 && py <= fy + fh + 6;
      if (!inside) {
        this.floorPlayerLastTile.delete(entity.id);
        continue;
      }

      const col = clamp(Math.floor((px - fx) / tileW), 0, cols - 1);
      const row = clamp(Math.floor((py - fy) / tileH), 0, rows - 1);
      const tileIdx = row * cols + col;
      const rgb = this.parseHexRgb(entity.color || '#ff7cd0');

      const bubble = emotes.find((e) => e.playerId === entity.id && e.expiresAt > now) ?? null;
      const isDancing =
        bubble !== null &&
        (bubble.emote === 'dance_wiggle' ||
          bubble.emote === 'dance_chicken' ||
          bubble.emote === 'dance_disco' ||
          bubble.emote === 'jump' ||
          bubble.emote === 'clap' ||
          bubble.emote.startsWith('couple_') ||
          bubble.emote.startsWith('group_'));

      // Extra weight bounce when jumping/dancing on the tiles
      const danceBounce = isDancing
        ? 0.5 + 0.5 * Math.abs(Math.sin(elapsedMs * 0.011 + i))
        : 0;
      const moving = entity.animationState === 'walk';
      const weight = clamp(0.84 + (moving ? 0.14 : 0) + (isDancing ? 0.24 * danceBounce : 0), 0, 1);

      const prevTile = this.floorPlayerLastTile.get(entity.id);
      if (prevTile !== tileIdx) {
        this.floorPlayerLastTile.set(entity.id, tileIdx);
        // Stepping onto a tile emits an expanding light ripple wave + musical tile tap!
        this.floorRipples.push({
          cx: col + 0.5,
          cy: row + 0.5,
          startedAt: now,
          durationMs: isDancing ? 720 : 560,
          r: rgb.r,
          g: rgb.g,
          b: rgb.b,
          strength: isDancing ? 1.1 : moving ? 0.92 : 0.78,
        });
        if (this.floorRipples.length > 24) {
          this.floorRipples.shift();
        }
        const lastStepMs = this.floorPlayerLastSoundMs.get(entity.id) ?? 0;
        if (onDanceFloorStep && now - lastStepMs >= 135) {
          this.floorPlayerLastSoundMs.set(entity.id, now);
          onDanceFloorStep(col, row, isDancing);
        }
      } else if (isDancing && now - (this.floorPlayerLastSparkMs.get(entity.id) ?? 0) > 360) {
        this.floorPlayerLastSparkMs.set(entity.id, now);
        this.floorRipples.push({
          cx: col + 0.5,
          cy: row + 0.5,
          startedAt: now,
          durationMs: 650,
          r: rgb.r,
          g: rgb.g,
          b: rgb.b,
          strength: 1.0,
        });
        this.spawnBurst(px, py - 2, [entity.color || '#ffe073', '#ffffff', '#4ae3d4'], 5, 64, 'square');
        onDanceFloorStep?.(col, row, true);
      }

      // Apply strong depression right under player feet + luminous bleed into neighbor tiles
      for (let rr = Math.max(0, row - 1); rr <= Math.min(rows - 1, row + 1); rr++) {
        for (let cc = Math.max(0, col - 1); cc <= Math.min(cols - 1, col + 1); cc++) {
          const idx = rr * cols + cc;
          const tileCx = fx + (cc + 0.5) * tileW;
          const tileCy = fy + (rr + 0.5) * tileH;
          const dist = Math.hypot((px - tileCx) / tileW, (py - tileCy) / tileH);
          if (dist > 1.3) continue;
          const falloff = dist < 0.55 ? 1 : Math.max(0, 1 - (dist - 0.55) / 0.75);
          const press = weight * falloff * (idx === tileIdx ? 1 : 0.48);
          if (press > this.floorTilePressure[idx]) {
            this.floorTilePressure[idx] = press;
            this.floorTileColorR[idx] = rgb.r;
            this.floorTileColorG[idx] = rgb.g;
            this.floorTileColorB[idx] = rgb.b;
          } else {
            const blend = 0.25 * press;
            this.floorTileColorR[idx] = this.floorTileColorR[idx] * (1 - blend) + rgb.r * blend;
            this.floorTileColorG[idx] = this.floorTileColorG[idx] * (1 - blend) + rgb.g * blend;
            this.floorTileColorB[idx] = this.floorTileColorB[idx] * (1 - blend) + rgb.b * blend;
          }
        }
      }

      // Store upward colored floor light cast onto this player's legs/boots!
      const glowHue = (beatTime * 95 + col * 38 + row * 28) % 360;
      const underR = Math.min(255, rgb.r * 0.65 + (playing ? 78 : 48));
      const underG = Math.min(255, rgb.g * 0.65 + (playing ? 68 + Math.sin(glowHue * 0.017) * 28 : 42));
      const underB = Math.min(255, rgb.b * 0.65 + (playing ? 88 : 58));
      this.playerFloorGlow.set(entity.id, {
        r: underR,
        g: underG,
        b: underB,
        intensity: clamp(0.55 + weight * 0.45 + (playing ? beatPulse * 0.3 : 0), 0, 1),
      });
    }
    for (const id of this.floorPlayerLastTile.keys()) {
      if (!activeIds.has(id)) {
        this.floorPlayerLastTile.delete(id);
        this.floorPlayerLastSparkMs.delete(id);
        this.floorPlayerLastSoundMs.delete(id);
      }
    }

    // 3. Draw recessed metallic dance-floor stage frame & corner bolts
    ctx.save();
    ctx.fillStyle = 'rgba(10, 6, 18, 0.52)';
    ctx.fillRect(fx - 7, fy - 4, fw + 14, fh + 12);

    ctx.fillStyle = '#241f32';
    ctx.fillRect(fx - 6, fy - 6, fw + 12, fh + 12);
    ctx.fillStyle = '#5a5078';
    ctx.fillRect(fx - 5, fy - 5, fw + 10, 2);
    ctx.fillRect(fx - 5, fy - 5, 2, fh + 10);
    ctx.fillStyle = '#141020';
    ctx.fillRect(fx - 5, fy + fh + 3, fw + 10, 2);
    ctx.fillRect(fx + fw + 3, fy - 5, 2, fh + 10);

    // Subtle metallic corner truss bolts
    ctx.fillStyle = '#adb4cc';
    ctx.fillRect(fx - 4, fy - 4, 2, 2);
    ctx.fillRect(fx + fw + 2, fy - 4, 2, 2);
    ctx.fillRect(fx - 4, fy + fh + 2, 2, 2);
    ctx.fillRect(fx + fw + 2, fy + fh + 2, 2, 2);

    // Dark recessed substrate between LED panels
    ctx.fillStyle = '#120d1f';
    ctx.fillRect(fx, fy, fw, fh);

    // Always-on vibrant outer floor glow bloom (brighter on beats!)
    const bloomStrength = playing ? 1 : 0.62 + partyAlpha * 0.25;
    const bloom = ctx.createRadialGradient(
      fx + fw * 0.5,
      fy + fh * 0.5,
      18,
      fx + fw * 0.5,
      fy + fh * 0.5,
      178 + beatPulse * 34,
    );
    bloom.addColorStop(0, `rgba(176, 98, 255, ${((0.2 + beatPulse * 0.22) * bloomStrength).toFixed(3)})`);
    bloom.addColorStop(0.55, `rgba(64, 228, 218, ${((0.11 + beatPulse * 0.12) * bloomStrength).toFixed(3)})`);
    bloom.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = bloom;
    ctx.beginPath();
    ctx.ellipse(fx + fw * 0.5, fy + fh * 0.5, 180 + beatPulse * 28, 99 + beatPulse * 14, 0, 0, Math.PI * 2);
    ctx.fill();

    // 4. Individual ALWAYS-LIT glass LED tiles whose OPACITY surges up to 1.0 when stepped/pressed!
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        const tx = fx + c * tileW + 2;
        const ty = fy + r * tileH + 2;
        const tw = tileW - 4;
        const th = tileH - 4;
        const pressure = this.floorTilePressure[idx];

        // Compute ripple wave boost from players stepping/dancing across the floor
        let rippleEnergy = 0;
        let ripR = 0;
        let ripG = 0;
        let ripB = 0;
        for (let k = 0; k < this.floorRipples.length; k++) {
          const rip = this.floorRipples[k];
          const p = (now - rip.startedAt) / rip.durationMs;
          if (p < 0 || p >= 1) continue;
          const dist = Math.hypot(c + 0.5 - rip.cx, r + 0.5 - rip.cy);
          const waveRadius = p * 3.8;
          const band = 1 - Math.abs(dist - waveRadius) / 0.85;
          if (band > 0) {
            const contrib = band * (1 - p) * rip.strength;
            rippleEnergy = Math.min(1.2, rippleEnergy + contrib);
            ripR += rip.r * contrib;
            ripG += rip.g * contrib;
            ripB += rip.b * contrib;
          }
        }

        // Always vibrantly colored even when DJ music stops!
        let hue = (c * 32 + r * 38 + (playing ? beatTime * 68 : elapsedMs * 0.016)) % 360;
        let energy = 0.42 + idleBreath * 0.14;
        if (playing) {
          if (patternIndex === 0) {
            const checker = (c + r + Math.floor(beatTime * 2)) % 2 === 0;
            energy = checker ? 0.62 + beatPulse * 0.36 : 0.34 + (1 - beatPulse) * 0.22;
            hue = checker ? (beatTime * 55 + 310) % 360 : (beatTime * 55 + 175) % 360;
          } else if (patternIndex === 1) {
            const d = Math.abs(c - (cols - 1) * 0.5) + Math.abs(r - (rows - 1) * 0.5);
            const wave = 0.5 + 0.5 * Math.sin(beatTime * Math.PI * 2 - d * 1.1);
            energy = 0.38 + wave * 0.6;
            hue = (d * 48 + beatTime * 80) % 360;
          } else {
            const diag = (c + r) / (cols + rows);
            const wave = 0.5 + 0.5 * Math.sin((diag - beatTime * 0.5) * Math.PI * 4);
            energy = 0.4 + wave * 0.56;
            hue = (diag * 300 + beatTime * 90) % 360;
          }
        }

        // Key opacity behavior requested by user:
        // Floor is ALWAYS softly lit (~0.48–0.64), and when pressed by a player, OPACITY SURGES to 1.0!
        const tileOpacity = clamp(
          (playing ? 0.58 : 0.46) + energy * 0.14 + pressure * 0.58 + rippleEnergy * 0.36,
          0.44,
          1,
        );
        const totalLight = Math.min(1, energy + pressure * 0.8 + rippleEnergy * 0.55);
        const sat = playing ? 92 : 84;
        const lum = (playing ? 34 : 30) + totalLight * 34;

        // Physical weight depression offset (pressed tile drops down by 1px with darker top bevel!)
        const depressed = pressure > 0.2 ? 1 : 0;

        // Always-lit glowing tile body with pressure-responsive opacity!
        ctx.fillStyle = `hsla(${Math.round(hue)}, ${sat}%, ${Math.round(lum)}%, ${tileOpacity.toFixed(3)})`;
        ctx.fillRect(tx, ty + depressed, tw, th - depressed);

        // Strong player-weight color flood + incandescent white core when pressed
        if (pressure > 0.03) {
          const pR = Math.round(this.floorTileColorR[idx]);
          const pG = Math.round(this.floorTileColorG[idx]);
          const pB = Math.round(this.floorTileColorB[idx]);
          ctx.fillStyle = `rgba(${pR}, ${pG}, ${pB}, ${Math.min(0.92, pressure * 0.92).toFixed(3)})`;
          ctx.fillRect(tx, ty + depressed, tw, th - depressed);

          const coreAlpha = Math.min(0.84, pressure * pressure * 0.82);
          ctx.fillStyle = `rgba(255, 255, 255, ${coreAlpha.toFixed(3)})`;
          ctx.fillRect(tx + 3, ty + depressed + 3, tw - 6, th - depressed - 6);
        }

        // Expanding ripple glow ring overlay
        if (rippleEnergy > 0.05) {
          const norm = Math.max(0.01, rippleEnergy);
          const rr = Math.min(255, Math.round(ripR / norm));
          const rg = Math.min(255, Math.round(ripG / norm));
          const rb = Math.min(255, Math.round(ripB / norm));
          ctx.fillStyle = `rgba(${rr}, ${rg}, ${rb}, ${Math.min(0.75, rippleEnergy * 0.68).toFixed(3)})`;
          ctx.fillRect(tx, ty + depressed, tw, th - depressed);
          ctx.strokeStyle = `rgba(255, 255, 255, ${Math.min(0.88, rippleEnergy * 0.78).toFixed(3)})`;
          ctx.lineWidth = 1.2;
          ctx.strokeRect(tx + 0.5, ty + depressed + 0.5, tw - 1, th - depressed - 1);
        }

        // Inner pixel glass bevel & diagonal sheen
        if (depressed) {
          ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
          ctx.fillRect(tx, ty, tw, 2);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
          ctx.fillRect(tx + 1, ty + th - 2, tw - 2, 1.5);
        } else {
          ctx.fillStyle = `rgba(255, 255, 255, ${(0.22 + totalLight * 0.28).toFixed(3)})`;
          ctx.fillRect(tx, ty, tw, 2);
          ctx.fillRect(tx, ty, 2, th);
        }

        ctx.fillStyle = `rgba(255, 255, 255, ${(0.18 + totalLight * 0.2).toFixed(3)})`;
        ctx.fillRect(tx + 3, ty + depressed + 3, 5, 2);
        ctx.fillRect(tx + 3, ty + depressed + 5, 2, 3);
      }
    }

    // 5. Perimeter chasing RGB LED bulbs embedded in the chrome frame (always gently lit!)
    const bulbSpacing = 16;
    const bulbStep = Math.floor(playing ? beatTime * 6 : elapsedMs * 0.003);
    const drawBulb = (bx: number, by: number, bIdx: number) => {
      const active = playing ? (bIdx + bulbStep) % 2 === 0 : (bIdx + bulbStep) % 3 === 0;
      const bHue = (bIdx * 28 + (playing ? beatTime * 110 : elapsedMs * 0.03)) % 360;
      ctx.fillStyle = active
        ? `hsl(${Math.round(bHue)}, 95%, ${playing ? 78 : 66}%)`
        : 'rgba(110, 96, 145, 0.7)';
      ctx.fillRect(Math.round(bx) - 1, Math.round(by) - 1, 3, 3);
    };
    let bIdx = 0;
    for (let bx = fx + 8; bx <= fx + fw - 8; bx += bulbSpacing) {
      drawBulb(bx, fy - 3, bIdx++);
      drawBulb(bx, fy + fh + 3, bIdx++);
    }
    for (let by = fy + 10; by <= fy + fh - 10; by += bulbSpacing) {
      drawBulb(fx - 3, by, bIdx++);
      drawBulb(fx + fw + 3, by, bIdx++);
    }

    ctx.restore();
  }

  private drawDjStageLights(
    ctx: CanvasRenderingContext2D,
    elapsedMs: number,
    dj: DjState | null,
    darknessAlpha: number,
    partyAlpha: number,
  ): void {
    const playing = Boolean(dj?.isPlaying);
    if (!playing && partyAlpha < 0.05) return;

    const bpm = DJ_TRACKS[dj?.trackIndex ?? 0]?.bpm ?? 120;
    const t = (elapsedMs / 1000) * (playing ? bpm / 60 : 0.45);
    const intensity = (playing ? 1 : partyAlpha * 0.65) * (0.62 + darknessAlpha * 0.45 + partyAlpha * 0.35);
    const beatPulse = 0.72 + 0.28 * Math.abs(Math.sin(t * Math.PI));

    const { x: fx, y: fy, width: fw, height: fh } = DJ_DANCE_FLOOR;
    const cx = fx + fw * 0.5;
    const cy = fy + fh * 0.5;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Two moving-head stage lights anchored above the left and right DJ speakers
    const fixtures = [
      { ox: 105, oy: 112, tx: cx + Math.sin(t * 0.9) * 86, ty: cy + Math.cos(t * 0.7) * 34, rgb: '255, 86, 206' },
      { ox: 303, oy: 112, tx: cx + Math.cos(t * 0.85) * 86, ty: cy + Math.sin(t * 0.75) * 34, rgb: '72, 236, 224' },
    ];
    for (const f of fixtures) {
      const grad = ctx.createLinearGradient(f.ox, f.oy, f.tx, f.ty);
      grad.addColorStop(0, `rgba(${f.rgb}, ${(0.24 * intensity * beatPulse).toFixed(3)})`);
      grad.addColorStop(0.65, `rgba(${f.rgb}, ${(0.08 * intensity * beatPulse).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${f.rgb}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(f.ox - 4, f.oy);
      ctx.lineTo(f.ox + 4, f.oy);
      ctx.lineTo(f.tx + 38, f.ty + 18);
      ctx.lineTo(f.tx - 38, f.ty + 18);
      ctx.closePath();
      ctx.fill();

      // Floor spot projection on the LED tiles
      const pool = ctx.createRadialGradient(f.tx, f.ty, 4, f.tx, f.ty, 44);
      pool.addColorStop(0, `rgba(${f.rgb}, ${(0.22 * intensity * beatPulse).toFixed(3)})`);
      pool.addColorStop(1, `rgba(${f.rgb}, 0)`);
      ctx.fillStyle = pool;
      ctx.beginPath();
      ctx.ellipse(f.tx, f.ty, 44, 24, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Mini sparkling disco ball gleam above the DJ booth
    const dbx = 204;
    const dby = 104;
    ctx.fillStyle = `rgba(255, 250, 235, ${(0.55 + beatPulse * 0.35).toFixed(3)})`;
    ctx.fillRect(dbx - 5, dby - 5, 10, 10);
    ctx.fillStyle = `rgba(255, 110, 215, ${(0.45 * intensity).toFixed(3)})`;
    ctx.fillRect(dbx - 3, dby - 3, 2, 2);
    ctx.fillStyle = `rgba(80, 240, 228, ${(0.45 * intensity).toFixed(3)})`;
    ctx.fillRect(dbx + 2, dby + 1, 2, 2);
    if (playing) {
      const glintX = dbx + Math.sin(t * 2.1) * 4;
      const glintY = dby + Math.cos(t * 1.7) * 4;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.fillRect(Math.round(glintX), Math.round(glintY), 2, 2);
    }

    ctx.restore();
  }

  private computeKunuState(
    anchor: Vec2,
    tableOrigin: Vec2,
    tableRect: { x: number; y: number; width: number; height: number },
    bandElapsedMs: number,
    totalDurationMs: number,
  ): {
    x: number;
    y: number;
    sortY: number;
    facingLeft: boolean;
    alpha: number;
    underTable: boolean;
    standingUp: boolean;
    excitedBounce: number;
  } {
    const startDelay = 950;
    const exitStart = Math.max(RABBIT_BAND_ENTER_MS, totalDurationMs - RABBIT_BAND_EXIT_MS);
    const tableFrontSortY = tableRect.y + tableRect.height - 6;
    const underTableSortY = tableRect.y + tableRect.height - 24;
    const hiddenX = tableOrigin.x + 8;
    const hiddenY = tableRect.y + tableRect.height - 6;

    if (bandElapsedMs < startDelay) {
      return {
        x: hiddenX,
        y: hiddenY,
        sortY: underTableSortY,
        facingLeft: false,
        alpha: 0,
        underTable: true,
        standingUp: false,
        excitedBounce: 0,
      };
    }

    const easeOut = (t: number) => 1 - (1 - t) * (1 - t);
    const easeIn = (t: number) => t * t;

    // 1. Exit phase: big excited finale jump, then scamper back beneath the cake table
    if (bandElapsedMs >= exitStart) {
      const exitDuration = Math.max(400, totalDurationMs - exitStart);
      const u = clamp((bandElapsedMs - exitStart) / exitDuration, 0, 1);
      if (u < 0.34) {
        const jt = u / 0.34;
        const bx = clamp(anchor.x + 26, PLAYABLE_BOUNDS.minX + 36, PLAYABLE_BOUNDS.maxX - 36);
        const by = clamp(anchor.y - 24, PLAYABLE_BOUNDS.minY + 42, PLAYABLE_BOUNDS.maxY - 32);
        return {
          x: bx,
          y: by - Math.sin(jt * Math.PI) * 28,
          sortY: by,
          facingLeft: true,
          alpha: 1,
          underTable: false,
          standingUp: true,
          excitedBounce: 1,
        };
      }
      const k = easeIn((u - 0.34) / 0.66);
      const startX = clamp(anchor.x + 26, PLAYABLE_BOUNDS.minX + 36, PLAYABLE_BOUNDS.maxX - 36);
      const startY = clamp(anchor.y - 24, PLAYABLE_BOUNDS.minY + 42, PLAYABLE_BOUNDS.maxY - 32);
      const x = startX + (hiddenX - startX) * k;
      const y = startY + (hiddenY - startY) * k - Math.abs(Math.sin(bandElapsedMs * 0.018)) * 7 * (1 - k);
      const under = k > 0.72;
      return {
        x,
        y,
        sortY: under ? underTableSortY : Math.max(tableFrontSortY + 2, y),
        facingLeft: hiddenX < startX,
        alpha: under ? clamp(1 - (k - 0.72) / 0.28, 0, 1) : 1,
        underTable: under,
        standingUp: false,
        excitedBounce: 0.4,
      };
    }

    // 2. Emergence phase: Kunu pops out from underneath the cake table right after the guitarist!
    const emergeEnd = startDelay + 1150;
    if (bandElapsedMs < emergeEnd) {
      const tE = clamp((bandElapsedMs - startDelay) / 1150, 0, 1);
      const peekX = tableRect.x + tableRect.width + 22;
      const peekY = tableRect.y + tableRect.height + 4;
      const x = hiddenX + (peekX - hiddenX) * easeOut(tE);
      const y = hiddenY + (peekY - hiddenY) * easeOut(tE) - Math.abs(Math.sin(tE * Math.PI * 2)) * 12;
      const pastSkirt = x > tableRect.x + tableRect.width - 8;
      return {
        x,
        y,
        sortY: pastSkirt ? tableFrontSortY + 5 : underTableSortY,
        facingLeft: false,
        alpha: clamp(tE * 2.6, 0, 1),
        underTable: !pastSkirt,
        standingUp: false,
        excitedBounce: 0.8,
      };
    }

    // 3. Independent excited pet choreography behind & around the Birthday Boy!
    const sec = (bandElapsedMs - emergeEnd) / 1000;
    // Playful non-robotic figure-8 / darting behind BB / occasional sprint toward cake table & back
    const pauseCycle = sec % 4.4;
    const isStandingAndLooking = pauseCycle > 3.25 && pauseCycle < 4.15;
    const popperJump =
      Math.abs(bandElapsedMs - 6200) < 420 ||
      Math.abs(bandElapsedMs - 9800) < 420 ||
      Math.abs(bandElapsedMs - 12800) < 420;

    let ox: number;
    let oy: number;
    if (isStandingAndLooking) {
      // Stop playfully behind/beside Birthday Boy and stand on hind legs to cheer!
      const side = Math.floor(sec / 4.4) % 2 === 0 ? -1 : 1;
      ox = side * 34;
      oy = -28;
    } else if ((sec % 7.5) > 5.8) {
      // Excited quick dart toward cake table and back!
      const dt = ((sec % 7.5) - 5.8) / 1.7;
      const ping = Math.sin(dt * Math.PI);
      const toTableX = (tableOrigin.x - anchor.x) * 0.7;
      const toTableY = (tableRect.y + tableRect.height + 16 - anchor.y) * 0.7;
      ox = Math.sin(sec * 2.5) * 32 + toTableX * ping;
      oy = -28 + toTableY * ping;
    } else {
      // Energetic figure-8 weaving behind & around Birthday Boy
      ox = Math.sin(sec * 2.35) * 58 + Math.sin(sec * 5.1) * 10;
      oy = -28 + Math.sin(sec * 4.7) * 18;
    }

    const x = clamp(anchor.x + ox, PLAYABLE_BOUNDS.minX + 34, PLAYABLE_BOUNDS.maxX - 34);
    const y = clamp(anchor.y + oy, PLAYABLE_BOUNDS.minY + 42, PLAYABLE_BOUNDS.maxY - 28);
    const bounceAmp = popperJump ? 18 : isStandingAndLooking ? 6 : 9;
    const hopY = Math.abs(Math.sin(sec * (popperJump ? 10 : 7.8))) * bounceAmp;

    return {
      x: Math.round(x),
      y: Math.round(y - hopY),
      sortY: y,
      facingLeft: isStandingAndLooking ? x > anchor.x : Math.cos(sec * 2.35) < 0,
      alpha: 1,
      underTable: false,
      standingUp: isStandingAndLooking || popperJump,
      excitedBounce: popperJump ? 1 : isStandingAndLooking ? 0.6 : 0.4,
    };
  }

  private drawKunuRabbit(
    ctx: CanvasRenderingContext2D,
    kunu: {
      x: number;
      y: number;
      sortY: number;
      facingLeft: boolean;
      alpha: number;
      underTable: boolean;
      standingUp: boolean;
      excitedBounce: number;
    },
    elapsedMs: number,
    tableRect: { x: number; y: number; width: number; height: number },
    postLightmapOverlays?: Array<(targetCtx: CanvasRenderingContext2D) => void>,
  ): void {
    const t = elapsedMs * 0.011;
    const earWiggle = Math.sin(t * 1.9 - 0.45) * 0.32;
    const tailWag = Math.round(Math.sin(t * 2.8) * 1.8);
    const squash = Math.sin(t * 2.2) * 0.07 * kunu.excitedBounce;
    const stretchY = (kunu.standingUp ? 1.15 : 1) + squash;
    const stretchX = (kunu.standingUp ? 0.91 : 1) - squash;

    ctx.save();
    ctx.globalAlpha = kunu.alpha;
    if (kunu.underTable) {
      const skirtBottom = tableRect.y + tableRect.height - 2;
      ctx.beginPath();
      ctx.rect(tableRect.x - 120, tableRect.y - 40, tableRect.width + 240, skirtBottom - (tableRect.y - 40) + 18);
      ctx.clip();
    }

    // Grounded shadow anchored at sortY
    ctx.fillStyle = 'rgba(24, 10, 6, 0.38)';
    ctx.beginPath();
    ctx.ellipse(kunu.x, kunu.sortY + 3, 9.5, 4, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(kunu.x, kunu.y);
    ctx.scale(kunu.facingLeft ? -stretchX : stretchX, stretchY);

    // Cute fluffy cream wagging bobtail with dark outline
    ctx.fillStyle = '#5c1414';
    ctx.fillRect(-11, -11 + tailWag, 6, 6);
    ctx.fillStyle = '#ffe9db';
    ctx.fillRect(-10, -10 + tailWag, 4, 4);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-9, -9 + tailWag, 2, 2);

    // Tiny shaded paws
    ctx.fillStyle = '#4a0f0f';
    ctx.fillRect(-6, -3, 5, 5);
    ctx.fillRect(2, -3, 5, 5);
    ctx.fillStyle = '#b91c1c';
    ctx.fillRect(-5, -3, 3, 3);
    ctx.fillRect(3, -3, 3, 3);

    // Signature vibrant crimson-red fur body with dark crisp outline + cream chest patch
    ctx.fillStyle = '#5c1414';
    ctx.fillRect(-8, -14, 16, 12);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(-7, -13, 14, 10);
    ctx.fillStyle = '#ff6b6b';
    ctx.fillRect(-6, -12, 5, 4);
    ctx.fillStyle = '#fff0e6';
    ctx.fillRect(-3, -10, 6, 6);

    // Gleaming golden pet collar + swinging heart bell tag!
    const bellSwing = Math.round(Math.sin(t * 2.5) * 1);
    ctx.fillStyle = '#f2c14e';
    ctx.fillRect(-6, -14, 12, 2);
    ctx.fillStyle = '#ffea99';
    ctx.fillRect(-3, -14, 6, 1);
    ctx.fillStyle = '#ff5c9e';
    ctx.fillRect(1 + bellSwing, -12, 3, 3);

    // Cute rounded shaded crimson head
    ctx.fillStyle = '#5c1414';
    ctx.fillRect(-9, -26, 18, 13);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(-8, -25, 16, 11);
    ctx.fillStyle = '#ff7575';
    ctx.fillRect(-6, -24, 6, 2);

    // Expressive tall floppy crimson ears with outline & soft blush inner ear
    ctx.save();
    ctx.translate(-4, -25);
    ctx.rotate(-0.22 + earWiggle);
    ctx.fillStyle = '#5c1414';
    ctx.fillRect(-4, -14, 7, 15);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(-3, -13, 5, 13);
    ctx.fillStyle = '#ffb5c2';
    ctx.fillRect(-1.5, -10, 2, 9);
    ctx.restore();

    ctx.save();
    ctx.translate(4, -25);
    ctx.rotate(0.22 - earWiggle * 0.9);
    ctx.fillStyle = '#5c1414';
    ctx.fillRect(-3, -14, 7, 15);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(-2, -13, 5, 13);
    ctx.fillStyle = '#ffb5c2';
    ctx.fillRect(-0.5, -10, 2, 9);
    ctx.restore();

    // Joyful ^ ^ eyes when standing up / jumping excitedly, otherwise sparkling dark eyes!
    ctx.fillStyle = '#240f0f';
    if (kunu.standingUp) {
      ctx.fillRect(-5, -19, 1, 1);
      ctx.fillRect(-4, -20, 2, 1);
      ctx.fillRect(-2, -19, 1, 1);
      ctx.fillRect(2, -19, 1, 1);
      ctx.fillRect(3, -20, 2, 1);
      ctx.fillRect(5, -19, 1, 1);
    } else {
      ctx.fillRect(-4, -20, 2, 3);
      ctx.fillRect(3, -20, 2, 3);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-4, -20, 1, 1);
      ctx.fillRect(3, -20, 1, 1);
    }
    ctx.fillStyle = '#ffb3c6';
    ctx.fillRect(0, -17, 2, 2);
    ctx.fillStyle = 'rgba(255, 180, 200, 0.78)';
    ctx.fillRect(-6, -17, 2, 2);
    ctx.fillRect(4, -17, 2, 2);

    // Excited raised front paws when standing up!
    if (kunu.standingUp) {
      ctx.fillStyle = '#ff6b6b';
      ctx.fillRect(-8, -16, 3, 5);
      ctx.fillRect(6, -16, 3, 5);
    }

    ctx.restore();

    // Clean small "Kunu" badge + excited heart icon kept crisp above lightmap
    if (postLightmapOverlays) {
      const labelY = kunu.y - 44;
      postLightmapOverlays.push((targetCtx) => {
        targetCtx.save();
        targetCtx.font = 'bold 9px "DM Sans", sans-serif';
        targetCtx.textAlign = 'center';
        targetCtx.fillStyle = 'rgba(30, 12, 12, 0.75)';
        targetCtx.fillRect(kunu.x - 16, labelY - 9, 32, 12);
        targetCtx.fillStyle = '#ffccd5';
        targetCtx.fillText('Kunu', kunu.x, labelY);
        if (kunu.standingUp) {
          targetCtx.font = '10px system-ui, sans-serif';
          targetCtx.fillText('❤️', kunu.x, labelY - 12);
        }
        targetCtx.restore();
      });
    }
  }

  private drawParadeCelebrationFx(
    ctx: CanvasRenderingContext2D,
    center: Vec2,
    bandElapsedMs: number,
    totalDurationMs: number,
    elapsedMs: number,
  ): void {
    const progress = clamp(bandElapsedMs / totalDurationMs, 0, 1);
    const fadeOut = progress > 0.88 ? clamp((1 - progress) / 0.12, 0, 1) : 1;

    ctx.save();
    // 1. Floating colorful celebratory balloons drifting up around the parade
    const balloonColors = ['#ff5c8a', '#ffe066', '#4ae3d4', '#b478ff', '#ff9f43', '#7bed9f'];
    for (let i = 0; i < 10; i++) {
      const spawnDelay = 2400 + i * 520;
      if (bandElapsedMs < spawnDelay) continue;
      const ageSec = (bandElapsedMs - spawnDelay) / 1000;
      const side = i % 2 === 0 ? -1 : 1;
      const spreadX = side * (92 + (i % 5) * 34);
      const bx = center.x + spreadX + Math.sin(elapsedMs * 0.0022 + i * 1.7) * 14;
      const by = center.y + 42 - ageSec * (32 + (i % 3) * 8);
      if (by < PLAYABLE_BOUNDS.minY - 30) continue;

      ctx.globalAlpha = 0.88 * fadeOut;
      // Balloon string
      ctx.strokeStyle = 'rgba(255, 244, 224, 0.65)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(bx, by + 10);
      ctx.quadraticCurveTo(bx - 4, by + 20, bx + Math.sin(elapsedMs * 0.003 + i) * 3, by + 28);
      ctx.stroke();

      // Pixel-art balloon body
      ctx.fillStyle = balloonColors[i % balloonColors.length];
      ctx.beginPath();
      ctx.ellipse(Math.round(bx), Math.round(by), 8, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.fillRect(Math.round(bx - 4), Math.round(by - 5), 3, 4);
    }

    // 2. Staggered party-popper cones & crisp streamer bursts
    const popperTimes = [600, 6200, 9800, 12800, 14100];
    for (let p = 0; p < popperTimes.length; p++) {
      const dt = bandElapsedMs - popperTimes[p];
      if (dt < 0 || dt > 1200) continue;
      const k = dt / 1200;
      const side = p % 2 === 0 ? -1 : 1;
      const px = clamp(
        center.x + side * (p === popperTimes.length - 1 ? 0 : 108),
        PLAYABLE_BOUNDS.minX + 60,
        PLAYABLE_BOUNDS.maxX - 60,
      );
      const py = clamp(center.y - 36, PLAYABLE_BOUNDS.minY + 40, PLAYABLE_BOUNDS.maxY - 80);

      // Brief bright starburst flash right at pop moment
      if (k < 0.25) {
        ctx.globalAlpha = (1 - k / 0.25) * 0.9;
        ctx.fillStyle = '#fff5b8';
        const r = 10 + k * 50;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Colorful curly streamer ribbons fanning outward
      ctx.globalAlpha = (1 - k) * 0.92;
      for (let s = 0; s < 6; s++) {
        const ang = -Math.PI * 0.85 + (s / 5) * Math.PI * 0.7;
        const dist = 18 + k * 68;
        const sx = px + Math.cos(ang) * dist;
        const sy = py + Math.sin(ang) * dist + k * k * 28;
        ctx.strokeStyle = balloonColors[(s + p) % balloonColors.length];
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx - Math.cos(ang) * 10, sy - Math.sin(ang) * 10 + Math.sin(k * 16 + s) * 4);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  dispose(): void {
    for (let i = 0; i < this.particlePool.length; i++) {
      this.particlePool[i].active = false;
    }
    this.floatingTexts.length = 0;
    this.emojiPops.length = 0;
    this.emojiPopTimers.clear();
    this.tvImageCache.clear();
    this.floorPlayerLastTile.clear();
    this.floorPlayerLastSparkMs.clear();
    this.floorPlayerLastSoundMs.clear();
    this.floorRipples.length = 0;
    this.playerFloorGlow.clear();
    this.emergedBunnySoundSet.clear();
    this.kunuEmergeSoundPlayed = false;
    this.assets.clear();
  }
}
