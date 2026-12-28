import { normalizeInputVector, type Vec2 } from '@shared/index.ts';

const MOVEMENT_KEYS = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

function isTextInputFocused(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

/**
 * Tracks desktop WASD/Arrow keys and mobile touch joystick input,
 * outputting a clean normalized movement vector.
 */
export class InputManager {
  private readonly pressed = new Set<string>();
  private touchVec: Vec2 = { x: 0, y: 0 };
  private attached = false;
  private enabled = true;

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (!this.enabled || isTextInputFocused(event.target)) {
      return;
    }
    if (MOVEMENT_KEYS.has(event.code)) {
      event.preventDefault();
      this.pressed.add(event.code);
    }
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    if (MOVEMENT_KEYS.has(event.code)) {
      this.pressed.delete(event.code);
    }
  };

  private readonly onBlur = (): void => {
    this.pressed.clear();
    this.touchVec = { x: 0, y: 0 };
  };

  private readonly onVisibilityChange = (): void => {
    if (document.hidden) {
      this.pressed.clear();
      this.touchVec = { x: 0, y: 0 };
    }
  };

  attach(): void {
    if (this.attached || typeof window === 'undefined') {
      return;
    }
    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    this.attached = true;
  }

  detach(): void {
    if (!this.attached || typeof window === 'undefined') {
      return;
    }
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.pressed.clear();
    this.touchVec = { x: 0, y: 0 };
    this.attached = false;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.pressed.clear();
      this.touchVec = { x: 0, y: 0 };
    }
  }

  setTouchVector(x: number, y: number): void {
    if (!this.enabled) {
      this.touchVec = { x: 0, y: 0 };
      return;
    }
    const mag = Math.hypot(x, y);
    if (mag < 0.12) {
      this.touchVec = { x: 0, y: 0 };
      return;
    }
    this.touchVec = normalizeInputVector(x, y);
  }

  reset(): void {
    this.pressed.clear();
    this.touchVec = { x: 0, y: 0 };
  }

  getMovementVector(): Vec2 {
    if (!this.enabled) {
      return { x: 0, y: 0 };
    }
    let rawX = this.touchVec.x;
    let rawY = this.touchVec.y;
    if (this.pressed.has('KeyA') || this.pressed.has('ArrowLeft')) rawX -= 1;
    if (this.pressed.has('KeyD') || this.pressed.has('ArrowRight')) rawX += 1;
    if (this.pressed.has('KeyW') || this.pressed.has('ArrowUp')) rawY -= 1;
    if (this.pressed.has('KeyS') || this.pressed.has('ArrowDown')) rawY += 1;
    return normalizeInputVector(rawX, rawY);
  }
}
