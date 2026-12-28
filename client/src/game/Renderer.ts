import {
  CAKE_BALL_RADIUS,
  DJ_TRACKS,
  EMOTE_META,
  PLAYABLE_BOUNDS,
  PLAYER_COLLIDER_RADIUS,
  SPRITE_HEIGHT,
  SPRITE_WIDTH,
  WORLD_FURNITURE_COLLIDERS,
  clamp,
  getTvMediaById,
  type BalloonPublic,
  type CakeBallSnapshot,
  type CakeStateSnapshot,
  type DjState,
  type GiftSummary,
  type PartyEmote,
  type PlayerRole,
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
  expiresAt: number;
}

export interface WorldPromptOverlay {
  position: Vec2;
  keyLabel: string;
  actionLabel: string;
}

export interface CakeAimPreview {
  playerId: string;
  dirX: number;
  dirY: number;
}

export interface DynamicWorldRenderState {
  dj: DjState | null;
  tv: TvState | null;
  balloons: readonly BalloonPublic[];
  cake: CakeStateSnapshot | null;
  gifts: readonly GiftSummary[];
  projectiles: readonly CakeBallSnapshot[];
  highlightedBalloonId: string | null;
  emotes: readonly ActiveEmoteBubble[];
  prompt: WorldPromptOverlay | null;
  localRole: PlayerRole | null;
  cakeUnlockAnimUntil: number;
  cakeCutAnimUntil: number;
  finaleUntil: number;
  aimPreview: CakeAimPreview | null;
  throwAnimByPlayer?: ReadonlyMap<string, number>;
  hitFlashByPlayer?: ReadonlyMap<string, number>;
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
  private readonly tvImageCache = new Map<string, CachedTvImage>();
  private lastTvImageKey: string | null = null;
  private tvFadeStartMs = 0;
  private shakeUntil = 0;
  private shakeDurationMs = 1;
  private shakeStrength = 0;

  constructor(world: World, camera: Camera) {
    this.world = world;
    this.camera = camera;
    this.assets = new AssetLoader((color: string, role: PlayerRole) =>
      buildCharacterSpriteSheet(color, role),
    );
    this.staticWorldCanvas = buildStaticWorldCanvas();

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

    // Layer 1: Pre-rendered static room
    ctx.drawImage(this.staticWorldCanvas, 0, 0);

    // Layer 2: Sunbeams, lamp glows, fireplace warmth, reactive DJ dance pulse
    this.drawAmbientLighting(ctx, elapsedMs, dynamic?.dj ?? null);

    // Layer 3: Y-sorted furniture props, floating balloons, cake, gifts & players
    const drawQueue: DrawableItem[] = [];

    for (const prop of this.world.sortedFurniture) {
      drawQueue.push({
        sortY: prop.sortY,
        draw: (targetCtx) => {
          drawFurnitureProp(targetCtx, prop);
          if (prop.kind === 'fireplace') {
            this.drawFireplaceFlames(targetCtx, prop.rect.x, prop.rect.y, elapsedMs);
          } else if (prop.kind === 'grandfather_clock') {
            this.drawClockPendulum(targetCtx, prop.rect.x, prop.rect.y, elapsedMs);
          } else if (prop.kind === 'banquet_table') {
            this.drawTableCandleFlames(targetCtx, prop.rect.x, prop.rect.y, prop.rect.width, elapsedMs);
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
    const now = Date.now();
    for (const entity of entities) {
      const bubble = dynamic?.emotes.find((e) => e.playerId === entity.id && e.expiresAt > now) ?? null;
      const throwUntil = dynamic?.throwAnimByPlayer?.get(entity.id) ?? 0;
      const flashUntil = dynamic?.hitFlashByPlayer?.get(entity.id) ?? 0;
      drawQueue.push({
        sortY: entity.position.y,
        draw: (targetCtx) =>
          this.drawPlayer(targetCtx, entity, elapsedMs, bubble, throwUntil > now, flashUntil > now),
      });
    }

    drawQueue.sort((a, b) => a.sortY - b.sortY);
    for (let i = 0; i < drawQueue.length; i++) {
      drawQueue[i].draw(ctx);
    }

    // Layer 4: Cake aim dotted trajectory line, flying cake-ball projectiles & particles
    if (dynamic?.aimPreview && !options?.previewMode && !options?.paused) {
      this.drawCakeAimLine(ctx, entities, dynamic.aimPreview, elapsedMs);
    }
    if (dynamic?.projectiles) {
      for (const ball of dynamic.projectiles) {
        this.drawCakeBall(ctx, ball, elapsedMs);
      }
    }
    this.drawParticles(ctx);
    this.drawFloatingTexts(ctx);

    // Layer 5: Drifting dust motes, bunting & fairy lights
    this.drawSunbeamDustMotes(ctx, elapsedMs);
    this.drawBuntingAndLights(ctx, elapsedMs);

    // Layer 6: Contextual world-space prompt pill (for desktop `[E] ...`)
    if (dynamic?.prompt && !options?.previewMode && !options?.paused) {
      this.drawWorldPrompt(ctx, dynamic.prompt, elapsedMs);
    }

    // Layer 7: Subtle warm vignette
    this.drawWarmVignette(ctx);

    if (options?.paused && !options?.previewMode) {
      ctx.fillStyle = 'rgba(22, 14, 10, 0.42)';
      ctx.fillRect(0, 0, this.world.width, this.world.height);
    }

    ctx.restore();
  }

  private drawAmbientLighting(
    ctx: CanvasRenderingContext2D,
    elapsedMs: number,
    dj: DjState | null,
  ): void {
    const wallBottom = PLAYABLE_BOUNDS.minY;

    // Warm sunset window beams
    for (const win of this.world.definition.windows) {
      const grad = ctx.createLinearGradient(win.x, wallBottom, win.x + 34, wallBottom + 168);
      grad.addColorStop(0, 'rgba(255, 214, 138, 0.22)');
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

    // Reactive DJ booth light pools when music is playing
    if (dj?.isPlaying) {
      const bpm = DJ_TRACKS[dj.trackIndex]?.bpm ?? 120;
      const beat = Math.abs(Math.sin((elapsedMs / 1000) * (bpm / 60) * Math.PI));
      const poolA = ctx.createRadialGradient(170, 224, 12, 170, 224, 125 + beat * 36);
      poolA.addColorStop(0, `rgba(180, 93, 240, ${0.24 + beat * 0.16})`);
      poolA.addColorStop(1, 'rgba(180, 93, 240, 0)');
      ctx.fillStyle = poolA;
      ctx.beginPath();
      ctx.arc(170, 224, 125 + beat * 36, 0, Math.PI * 2);
      ctx.fill();

      const poolB = ctx.createRadialGradient(258, 228, 10, 258, 228, 100 + beat * 28);
      poolB.addColorStop(0, `rgba(74, 227, 212, ${0.20 + beat * 0.14})`);
      poolB.addColorStop(1, 'rgba(74, 227, 212, 0)');
      ctx.fillStyle = poolB;
      ctx.beginPath();
      ctx.arc(258, 228, 100 + beat * 28, 0, Math.PI * 2);
      ctx.fill();
    }

    // Crackling fireplace floor warmth
    const fireplace = this.world.definition.furniture.find((item) => item.kind === 'fireplace');
    if (fireplace) {
      const flicker = 0.9 + Math.sin(elapsedMs * 0.011) * 0.06 + Math.cos(elapsedMs * 0.019) * 0.04;
      const fx = fireplace.rect.x + fireplace.rect.width * 0.5;
      const fy = fireplace.rect.y + 106;
      const fireGlow = ctx.createRadialGradient(fx, fy, 10, fx, fy, 155 * flicker);
      fireGlow.addColorStop(0, 'rgba(255, 168, 76, 0.34)');
      fireGlow.addColorStop(0.5, 'rgba(235, 118, 48, 0.14)');
      fireGlow.addColorStop(1, 'rgba(235, 118, 48, 0)');
      ctx.fillStyle = fireGlow;
      ctx.beginPath();
      ctx.arc(fx, fy, 155 * flicker, 0, Math.PI * 2);
      ctx.fill();
    }

    // Gentle floor lamp glow pools
    const pulse = 0.94 + Math.sin(elapsedMs * 0.0022) * 0.06;
    const lamps = this.world.definition.furniture.filter((item) => item.kind === 'floor_lamp');
    for (const lamp of lamps) {
      const cx = lamp.rect.x + lamp.rect.width * 0.5;
      const cy = lamp.rect.y + 18;
      const radius = 98 * pulse;
      const glow = ctx.createRadialGradient(cx, cy, 8, cx, cy, radius);
      glow.addColorStop(0, 'rgba(255, 224, 140, 0.32)');
      glow.addColorStop(0.55, 'rgba(255, 198, 108, 0.12)');
      glow.addColorStop(1, 'rgba(255, 198, 108, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();
    }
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
    const thump = Math.abs(Math.sin((elapsedMs / 1000) * (bpm / 60) * Math.PI));
    if (thump > 0.55) {
      ctx.fillStyle = 'rgba(74, 227, 212, 0.55)';
      ctx.fillRect(x + 12, y + 38, width - 24, 12);
    }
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

      // Candles & flames
      const flicker = Math.sin(elapsedMs * 0.015) > 0 ? 1 : 0;
      for (const cdx of [-10, 0, 10]) {
        ctx.fillStyle = cdx === 0 ? '#4ea89b' : '#e05a5a';
        ctx.fillRect(cx + cdx - 2, baseY - 36, 4, 10);
        ctx.fillStyle = '#f5a833';
        ctx.fillRect(cx + cdx - 2, baseY - 42 - flicker, 4, 6);
        ctx.fillStyle = '#fff7c2';
        ctx.fillRect(cx + cdx - 1, baseY - 40, 2, 3);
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

    // Rotating frosting cake ball
    ctx.save();
    ctx.translate(Math.round(x), Math.round(drawY));
    ctx.rotate(spinAngle);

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

  private drawFireplaceFlames(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    elapsedMs: number,
  ): void {
    const t = elapsedMs * 0.008;
    const baseY = y + 84;
    const cx = x + 80;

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

    const cFlicker = Math.sin(t * 1.9) > 0 ? 1 : 0;
    ctx.fillStyle = '#ffe27a';
    ctx.fillRect(x + 19, y + 18 - cFlicker, 4, 6);
    ctx.fillRect(x + 137, y + 18 + cFlicker, 4, 6);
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
  ): void {
    const flicker = Math.sin(elapsedMs * 0.012);
    for (const cx of [x + 108, x + width - 116]) {
      ctx.fillStyle = 'rgba(255, 224, 128, 0.24)';
      ctx.beginPath();
      ctx.arc(cx + 5, y + 17, 15 + flicker * 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f5a833';
      ctx.fillRect(cx + 3, y + 13 - (flicker > 0.2 ? 1 : 0), 4, 7);
      ctx.fillStyle = '#fff5c2';
      ctx.fillRect(cx + 4, y + 15, 2, 4);
    }
  }

  private drawSunbeamDustMotes(ctx: CanvasRenderingContext2D, elapsedMs: number): void {
    const wallBottom = PLAYABLE_BOUNDS.minY;
    ctx.fillStyle = 'rgba(255, 240, 198, 0.55)';
    for (let w = 0; w < this.world.definition.windows.length; w++) {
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

  private drawPlayer(
    ctx: CanvasRenderingContext2D,
    entity: RenderableEntity,
    elapsedMs: number,
    bubble: ActiveEmoteBubble | null,
    isThrowing = false,
    isHitFlashing = false,
  ): void {
    const stunShakeX = entity.isStunned ? Math.sin(elapsedMs * 0.08) * 3 : 0;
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
    const px = Math.round(entity.position.x + stunShakeX + throwLungeX);
    const py = Math.round(entity.position.y + throwLungeY);
    const isAway = entity.connectionStatus !== 'connected';

    ctx.save();
    if (isAway) {
      ctx.globalAlpha = 0.52;
    }

    ctx.fillStyle = 'rgba(24, 12, 6, 0.38)';
    ctx.beginPath();
    ctx.ellipse(px, py + 2, 13, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    if (entity.isLocal && !isAway) {
      ctx.strokeStyle = 'rgba(255, 224, 130, 0.65)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(px, py + 2, 16, 8, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    const sheet = this.assets.getCharacterSheet(entity.color, entity.role);
    const row = FACING_TO_ROW[entity.facing];
    const col = Math.max(0, Math.min(sheet.cols - 1, entity.frameIndex));

    const drawX = Math.round(px - SPRITE_WIDTH * 0.5);
    const drawY = Math.round(py - SPRITE_HEIGHT + 6);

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

    if (isHitFlashing || entity.isStunned) {
      ctx.fillStyle = 'rgba(255, 250, 235, 0.55)';
      ctx.fillRect(drawX + 4, drawY + 6, SPRITE_WIDTH - 8, SPRITE_HEIGHT - 12);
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

    // Held item mini-badge beside sprite (Golden Key or Cake Slice)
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

    this.drawNameTag(ctx, px, drawY - 4, entity, isAway);

    if (bubble) {
      const floatY = drawY - 36 + Math.round(Math.sin(elapsedMs * 0.008) * 2);
      ctx.save();
      ctx.fillStyle = 'rgba(38, 24, 18, 0.92)';
      ctx.fillRect(px - 13, floatY - 12, 26, 22);
      ctx.strokeStyle = 'rgba(242, 193, 78, 0.85)';
      ctx.lineWidth = 1;
      ctx.strokeRect(px - 12.5, floatY - 11.5, 25, 21);
      ctx.font = '14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(EMOTE_META[bubble.emote].symbol, px, floatY - 1);
      ctx.restore();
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

  private drawWorldPrompt(
    ctx: CanvasRenderingContext2D,
    prompt: WorldPromptOverlay,
    elapsedMs: number,
  ): void {
    const bob = Math.sin(elapsedMs * 0.005) * 2;
    const cx = Math.round(prompt.position.x);
    const cy = Math.round(prompt.position.y - 36 + bob);
    const fullText = `[${prompt.keyLabel}] ${prompt.actionLabel}`;

    ctx.save();
    ctx.font = '600 11px "DM Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = Math.ceil(ctx.measureText(fullText).width + 16);
    const h = 22;
    const x = Math.round(cx - w * 0.5);
    const y = Math.round(cy - h * 0.5);

    ctx.fillStyle = 'rgba(26, 16, 11, 0.92)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(242, 193, 78, 0.88)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

    ctx.fillStyle = '#ffe6a3';
    ctx.fillText(fullText, cx, cy + 0.5);
    ctx.restore();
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

  private drawBuntingAndLights(ctx: CanvasRenderingContext2D, elapsedMs: number): void {
    const buntings = this.world.definition.buntings;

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

      ctx.strokeStyle = '#5a3a26';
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
        ctx.beginPath();
        ctx.moveTo(p0.x + 2, p0.y);
        ctx.lineTo(p1.x - 2, p1.y);
        ctx.lineTo(midX, midY + 18);
        ctx.closePath();
        ctx.fill();
      }

      for (let i = 1; i < segments; i += 2) {
        const pt = cordPoints[i];
        const twinkle = 0.65 + 0.35 * Math.sin(elapsedMs * 0.003 + i * 1.1 + b * 2.3);
        ctx.fillStyle = `rgba(255, 224, 138, ${twinkle * 0.40})`;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y + 3, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(255, 245, 200, ${0.75 + twinkle * 0.25})`;
        ctx.fillRect(Math.round(pt.x) - 2, Math.round(pt.y) + 1, 4, 4);
      }
    }
  }

  private drawWarmVignette(ctx: CanvasRenderingContext2D): void {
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
    grad.addColorStop(1, 'rgba(20, 10, 6, 0.28)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.world.width, this.world.height);
  }

  dispose(): void {
    for (let i = 0; i < this.particlePool.length; i++) {
      this.particlePool[i].active = false;
    }
    this.floatingTexts.length = 0;
    this.tvImageCache.clear();
    this.assets.clear();
  }
}
