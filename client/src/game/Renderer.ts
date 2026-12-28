import { PLAYABLE_BOUNDS, SPRITE_HEIGHT, SPRITE_WIDTH, type PlayerRole } from '@shared/index.ts';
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

interface DrawableItem {
  sortY: number;
  draw: (ctx: CanvasRenderingContext2D) => void;
}

/**
 * Pure Canvas 2D pixel-art renderer using nearest-neighbor scaling,
 * cached static world layers, Y-sorted props/characters, flickering hearth
 * fire, ticking clock pendulum, floating sunbeam dust motes, and twinkling lights.
 */
export class Renderer {
  private readonly world: World;
  private readonly camera: Camera;
  private readonly assets: AssetLoader;
  private readonly staticWorldCanvas: HTMLCanvasElement;

  constructor(world: World, camera: Camera) {
    this.world = world;
    this.camera = camera;
    this.assets = new AssetLoader((color: string, role: PlayerRole) =>
      buildCharacterSpriteSheet(color, role),
    );
    this.staticWorldCanvas = buildStaticWorldCanvas();
  }

  render(
    ctx: CanvasRenderingContext2D,
    containerWidth: number,
    containerHeight: number,
    entities: readonly RenderableEntity[],
    elapsedMs: number,
    options?: {
      paused?: boolean;
      pausedReason?: string | null;
      previewMode?: boolean;
    },
  ): void {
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

    ctx.scale(transform.dpr, transform.dpr);
    ctx.translate(transform.offsetX, transform.offsetY);
    ctx.scale(transform.scale, transform.scale);
    ctx.imageSmoothingEnabled = false;

    // Layer 1: Pre-rendered static room
    ctx.drawImage(this.staticWorldCanvas, 0, 0);

    // Layer 2: Sunbeams, lamp glows, fireplace warmth
    this.drawAmbientLighting(ctx, elapsedMs);

    // Layer 3: Y-sorted furniture props (with animated fire/pendulum/candles) & players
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
          }
        },
      });
    }

    for (const entity of entities) {
      drawQueue.push({
        sortY: entity.position.y,
        draw: (targetCtx) => this.drawPlayer(targetCtx, entity, elapsedMs),
      });
    }

    drawQueue.sort((a, b) => a.sortY - b.sortY);
    for (let i = 0; i < drawQueue.length; i++) {
      drawQueue[i].draw(ctx);
    }

    // Layer 4: Drifting sunlit dust motes, overhead bunting & twinkling fairy lights
    this.drawSunbeamDustMotes(ctx, elapsedMs);
    this.drawBuntingAndLights(ctx, elapsedMs);

    // Layer 5: Subtle warm vignette around the room perimeter
    this.drawWarmVignette(ctx);

    if (options?.paused && !options?.previewMode) {
      ctx.fillStyle = 'rgba(22, 14, 10, 0.42)';
      ctx.fillRect(0, 0, this.world.width, this.world.height);
    }

    ctx.restore();
  }

  private drawAmbientLighting(ctx: CanvasRenderingContext2D, elapsedMs: number): void {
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

  private drawFireplaceFlames(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    elapsedMs: number,
  ): void {
    const t = elapsedMs * 0.008;
    const baseY = y + 84;
    const cx = x + 80;

    // Flickering layered pixel fire inside firebox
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

    // Tiny mantle candle flames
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
      // Soft halo
      ctx.fillStyle = 'rgba(255, 224, 128, 0.24)';
      ctx.beginPath();
      ctx.arc(cx + 5, y + 17, 15 + flicker * 2, 0, Math.PI * 2);
      ctx.fill();
      // Flame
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
        const my = wallBottom + 16 + ((seed * 23 + elapsedMs * 0.006 + Math.sin(elapsedMs * 0.001 + seed) * 14) % 130);
        ctx.fillRect(Math.round(mx), Math.round(my), 2, 2);
      }
    }
  }

  private drawPlayer(
    ctx: CanvasRenderingContext2D,
    entity: RenderableEntity,
    elapsedMs: number,
  ): void {
    const px = Math.round(entity.position.x);
    const py = Math.round(entity.position.y);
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
    this.assets.clear();
  }
}
