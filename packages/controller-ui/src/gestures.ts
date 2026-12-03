import type { RadarPoint, VisualEffect } from "@motionflow/protocol";

/** Default joystick dead zone, as a fraction of the radius. */
export const DEFAULT_DEAD_ZONE = 0.1;

/**
 * Converts a pointer offset from the joystick center into a normalized vector.
 * `dx` is positive to the right and `dy` is positive up. The result has x and y in
 * [-1, 1] and a length of at most 1. Inside the dead zone it is `{ x: 0, y: 0 }`.
 */
export function computeJoystickVector(
  dx: number,
  dy: number,
  radius: number,
  deadZone: number = DEFAULT_DEAD_ZONE,
): { x: number; y: number } {
  if (!(radius > 0) || !Number.isFinite(dx) || !Number.isFinite(dy)) {
    return { x: 0, y: 0 };
  }
  const rawLen = Math.hypot(dx, dy) / radius;
  if (rawLen === 0) return { x: 0, y: 0 };
  const len = Math.min(rawLen, 1);
  if (len < deadZone) return { x: 0, y: 0 };
  const scale = len / rawLen;
  return { x: (dx / radius) * scale, y: (dy / radius) * scale };
}

/**
 * Maps a position in [0, 1] along the slider track to a value in [min, max].
 * With a step the value is snapped to `min + k * step` (ties round up) and never exceeds `max`.
 */
export function quantizeSlider(
  position: number,
  c: { min: number; max: number; step?: number },
): number {
  const p = Number.isFinite(position) ? Math.min(Math.max(position, 0), 1) : 0;
  const raw = c.min + p * (c.max - c.min);
  const step = c.step;
  if (step === undefined || !(step > 0)) return Math.min(Math.max(raw, c.min), c.max);
  let k = Math.floor((raw - c.min) / step + 0.5);
  while (k > 0 && c.min + k * step > c.max) k -= 1;
  return Math.min(Math.max(c.min + k * step, c.min), c.max);
}

/**
 * Position of a radar point relative to the radar center, in pixels.
 * Angle 0 is straight up and angles grow clockwise. The result `y` is positive down
 * (screen coordinates), and the point is `distance * radius` from the center.
 */
export function radarPointPosition(
  p: RadarPoint,
  radius: number,
): { x: number; y: number } {
  const rad = (p.angle * Math.PI) / 180;
  const r = p.distance * radius;
  return { x: r * Math.sin(rad), y: -r * Math.cos(rad) };
}

/** True when the point lies inside the rectangle, edges included. */
export function isInsideRect(
  x: number,
  y: number,
  r: { left: number; top: number; width: number; height: number },
): boolean {
  return x >= r.left && x <= r.left + r.width && y >= r.top && y <= r.top + r.height;
}

/** Event a component emits. The app maps these to input submissions. */
export type ComponentEvent =
  | { type: "button"; id: string; phase: "down" | "up" }
  | { type: "joystick"; id: string; phase: "move" | "end"; x: number; y: number }
  | { type: "slider"; id: string; phase: "move" | "end"; value: number }
  | { type: "keypad"; id: string; keyId: string }
  /** The text field now holds `value`. */
  | { type: "text"; id: string; value: string }
  | {
      type: "board";
      id: string;
      op: "add" | "move" | "select";
      /** Palette id, for `add`. */
      key?: string;
      /** Item id, for `move` and `select`. */
      item?: string;
      x?: number;
      y?: number;
      /** For `move`: `move` while dragging, `end` when the finger lifts. */
      phase?: "move" | "end";
    };

/** A visual feedback effect plus a sequence number so a repeated effect restarts. */
export type ViewEffect = VisualEffect & { seq: number };

/** Press state machine for a Button. Move-out and cancel both count as release. */
export function createButtonGesture(
  id: string,
  emit: (e: ComponentEvent) => void,
  onPressedChange: (pressed: boolean) => void = () => {},
): {
  down: () => boolean;
  move: (inside: boolean) => void;
  release: () => void;
  isDown: () => boolean;
} {
  let isDown = false;
  const release = (): void => {
    if (!isDown) return;
    isDown = false;
    onPressedChange(false);
    emit({ type: "button", id, phase: "up" });
  };
  return {
    down: () => {
      if (isDown) return false;
      isDown = true;
      onPressedChange(true);
      emit({ type: "button", id, phase: "down" });
      return true;
    },
    move: (inside) => {
      if (isDown && !inside) release();
    },
    release,
    isDown: () => isDown,
  };
}

/** Drag state machine for a Joystick. Emits only on pointer events, so a still touch emits nothing. */
export function createJoystickGesture(
  id: string,
  emit: (e: ComponentEvent) => void,
  onVector: (v: { x: number; y: number }) => void = () => {},
): {
  start: (v: { x: number; y: number }) => boolean;
  move: (v: { x: number; y: number }) => void;
  end: () => void;
  isActive: () => boolean;
} {
  let active = false;
  const send = (v: { x: number; y: number }): void => {
    onVector(v);
    emit({ type: "joystick", id, phase: "move", x: v.x, y: v.y });
  };
  return {
    start: (v) => {
      if (active) return false;
      active = true;
      send(v);
      return true;
    },
    move: (v) => {
      if (active) send(v);
    },
    end: () => {
      if (!active) return;
      active = false;
      onVector({ x: 0, y: 0 });
      emit({ type: "joystick", id, phase: "end", x: 0, y: 0 });
    },
    isActive: () => active,
  };
}

/** CSS percentage placement of a Component inside the Layout area. */
export function placementStyle(c: { x: number; y: number; width: number; height: number }): {
  position: "absolute";
  left: string;
  top: string;
  width: string;
  height: string;
} {
  return {
    position: "absolute",
    left: `${c.x * 100}%`,
    top: `${c.y * 100}%`,
    width: `${c.width * 100}%`,
    height: `${c.height * 100}%`,
  };
}
