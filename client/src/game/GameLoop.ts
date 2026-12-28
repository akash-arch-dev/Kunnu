import { SIMULATION_TICK_MS } from '@shared/index.ts';

export interface GameLoopCallbacks {
  onFixedTick: (dtSeconds: number) => void;
  onFrame: (dtMs: number, elapsedMs: number) => void;
}

/**
 * Decoupled requestAnimationFrame loop driving fixed-step input updates
 * (30 Hz) alongside full-refresh-rate rendering and interpolation.
 */
export class GameLoop {
  private rafId: number | null = null;
  private lastTimestamp = 0;
  private accumulatorMs = 0;
  private elapsedMs = 0;
  private running = false;
  private readonly fixedStepMs: number;
  private readonly callbacks: GameLoopCallbacks;

  constructor(callbacks: GameLoopCallbacks, fixedStepMs: number = SIMULATION_TICK_MS) {
    this.callbacks = callbacks;
    this.fixedStepMs = fixedStepMs;
  }

  start(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    this.lastTimestamp = performance.now();
    this.accumulatorMs = 0;
    this.rafId = requestAnimationFrame(this.frame);
  }

  stop(): void {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private readonly frame = (timestamp: number): void => {
    if (!this.running) {
      return;
    }

    const rawDt = timestamp - this.lastTimestamp;
    this.lastTimestamp = timestamp;
    const dtMs = Math.min(Math.max(rawDt, 0), 100);
    this.elapsedMs += dtMs;
    this.accumulatorMs += dtMs;

    let steps = 0;
    while (this.accumulatorMs >= this.fixedStepMs && steps < 4) {
      this.callbacks.onFixedTick(this.fixedStepMs / 1000);
      this.accumulatorMs -= this.fixedStepMs;
      steps++;
    }
    if (steps >= 4) {
      this.accumulatorMs = 0;
    }

    this.callbacks.onFrame(dtMs, this.elapsedMs);
    this.rafId = requestAnimationFrame(this.frame);
  };
}
