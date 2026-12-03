/** Product rotation accumulators. Pure math, no DOM, no timers. */
export interface Rotation {
  motionYaw: number;
  motionPitch: number;
  manualYaw: number;
  manualPitch: number;
  hasSample: boolean;
}

export const GAP_MAX_S = 0.15;
export const DEAD_ZONE = 0.6;
export const PITCH_LIMIT = 45;
export const TOUCH_DEG_PER_S = 90;

const finite = (v: number): number => (Number.isFinite(v) ? v : 0);
const dead = (v: number): number => {
  const n = finite(v);
  return Math.abs(n) < DEAD_ZONE ? 0 : n;
};
const wrap = (deg: number): number => {
  const w = ((deg % 360) + 360) % 360;
  // `-1e-20 % 360 + 360` rounds to 360; keep the range half-open.
  return w >= 360 ? 0 : w;
};
const clampPitch = (deg: number): number =>
  Math.min(PITCH_LIMIT, Math.max(-PITCH_LIMIT, finite(deg)));

/** Integrates a gyroscope rate sample into the motion accumulators. */
export function applyGyro(
  r: Rotation,
  s: { x: number; y: number; z?: number },
  gapS: number,
  sensitivity: number,
): Rotation {
  const gap = Math.min(Math.max(finite(gapS), 0), GAP_MAX_S);
  const k = gap * finite(sensitivity);
  return {
    ...r,
    // Turning about the vertical axis is the gamma rate (y) with the phone upright and the alpha
    // rate (z) with it flat in the palm; the other is near zero, so adding them works for both.
    motionYaw: wrap(r.motionYaw + -(dead(s.y) + dead(s.z ?? 0)) * k),
    motionPitch: clampPitch(r.motionPitch + -dead(s.x) * k),
    hasSample: true,
  };
}

/** Integrates a touch stick deflection into the manual accumulators. */
export function applyTouchStick(
  r: Rotation,
  stick: { x: number; y: number },
  dt: number,
  sensitivity: number,
): Rotation {
  const k = TOUCH_DEG_PER_S * finite(sensitivity) * Math.max(finite(dt), 0);
  return {
    ...r,
    manualYaw: wrap(r.manualYaw + k * finite(stick.x)),
    manualPitch: clampPitch(r.manualPitch + k * finite(stick.y)),
  };
}

/** Zeroes the motion offset. */
export function center(r: Rotation): Rotation {
  return { ...r, motionYaw: 0, motionPitch: 0 };
}

/** Zeroes all four accumulators. */
export function resetRotation(r: Rotation): Rotation {
  return { ...r, motionYaw: 0, motionPitch: 0, manualYaw: 0, manualPitch: 0 };
}

/** Combined product angles: yaw in [0, 360), pitch in [-45, 45]. */
export function productAngles(r: Rotation): { yaw: number; pitch: number } {
  return {
    yaw: wrap(finite(r.motionYaw) + finite(r.manualYaw)),
    pitch: clampPitch(finite(r.motionPitch) + finite(r.manualPitch)),
  };
}

/**
 * The turn that brings a face of the box toward the camera, which sits at an azimuth of 35
 * degrees. The sides need only a yaw. The lid cannot face the camera straight on, so it is
 * tilted as far as the pitch limit allows.
 */
export function faceView(r: Rotation, face: "front" | "right" | "back" | "left" | "top"): Rotation {
  const yaw: Record<typeof face, number> = { front: 325, right: 55, back: 145, left: 235, top: 235 };
  return {
    ...r,
    motionYaw: 0,
    motionPitch: 0,
    manualYaw: yaw[face],
    manualPitch: face === "top" ? PITCH_LIMIT : 0,
  };
}
