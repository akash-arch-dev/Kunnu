import { useCallback, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

interface VirtualJoystickProps {
  onChange: (x: number, y: number) => void;
  disabled?: boolean;
}

const MAX_RADIUS = 42;

/**
 * Tactile analog virtual joystick using Pointer Capture so dragging
 * works reliably on Android phones and tablets without scrolling the page.
 */
export function VirtualJoystick({ onChange, disabled = false }: VirtualJoystickProps) {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [knobOffset, setKnobOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [active, setActive] = useState(false);

  const updateFromClientPoint = useCallback(
    (clientX: number, clientY: number) => {
      const base = baseRef.current;
      if (!base) return;
      const rect = base.getBoundingClientRect();
      const centerX = rect.left + rect.width * 0.5;
      const centerY = rect.top + rect.height * 0.5;
      const dx = clientX - centerX;
      const dy = clientY - centerY;
      const dist = Math.hypot(dx, dy);
      const clampedDist = Math.min(dist, MAX_RADIUS);
      const angle = dist > 0.001 ? Math.atan2(dy, dx) : 0;
      const offsetX = dist > 0.001 ? Math.cos(angle) * clampedDist : 0;
      const offsetY = dist > 0.001 ? Math.sin(angle) * clampedDist : 0;

      setKnobOffset({ x: offsetX, y: offsetY });
      onChange(offsetX / MAX_RADIUS, offsetY / MAX_RADIUS);
    },
    [onChange],
  );

  const resetStick = useCallback(() => {
    pointerIdRef.current = null;
    setActive(false);
    setKnobOffset({ x: 0, y: 0 });
    onChange(0, 0);
  }, [onChange]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled || pointerIdRef.current !== null) return;
    event.preventDefault();
    event.stopPropagation();
    pointerIdRef.current = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    setActive(true);
    updateFromClientPoint(event.clientX, event.clientY);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    updateFromClientPoint(event.clientX, event.clientY);
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore release errors if pointer was already lost.
    }
    resetStick();
  };

  return (
    <div
      className="touch-control pointer-events-auto flex flex-col items-center gap-1.5 select-none"
      data-testid="mobile-joystick"
    >
      <div
        ref={baseRef}
        role="application"
        aria-label="Movement joystick"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className={`touch-control relative flex h-28 w-28 items-center justify-center rounded-full border-2 transition-colors ${
          active
            ? 'border-[#f2c14e]/85 bg-[#241610]/70'
            : 'border-[#c89854]/55 bg-[#1f130d]/55'
        } backdrop-blur-[2px] ${disabled ? 'opacity-40' : ''}`}
      >
        {/* Subtle cardinal direction markers */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-2 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rotate-45 border-t-2 border-l-2 border-[#f2d699]/55"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-2 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rotate-45 border-r-2 border-b-2 border-[#f2d699]/55"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-2 h-1.5 w-1.5 -translate-y-1/2 rotate-45 border-b-2 border-l-2 border-[#f2d699]/55"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-2 h-1.5 w-1.5 -translate-y-1/2 rotate-45 border-t-2 border-r-2 border-[#f2d699]/55"
        />

        {/* Inner guide ring */}
        <span
          aria-hidden="true"
          className="pointer-events-none h-11 w-11 rounded-full border border-[#e6be78]/25"
        />

        {/* Draggable thumb knob */}
        <div
          aria-hidden="true"
          style={{
            transform: `translate3d(${knobOffset.x}px, ${knobOffset.y}px, 0)`,
          }}
          className={`pointer-events-none absolute h-12 w-12 rounded-full border-2 shadow-lg transition-colors ${
            active
              ? 'border-[#ffe5a3] bg-[#d98c37]'
              : 'border-[#e6be78]/90 bg-[#8d522f]/90'
          }`}
        />
      </div>
    </div>
  );
}
