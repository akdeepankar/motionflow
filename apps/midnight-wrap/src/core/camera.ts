/** Camera pose and orbit math. Pure: no DOM, no three.js, no timers. Angles are in degrees. */

export interface CameraPose {
  azimuth: number;
  polar: number;
  distance: number;
  target: readonly [number, number, number];
}

export const POLAR_MIN = 10;
export const POLAR_MAX = 100;
export const DIST_MIN = 2;
export const DIST_MAX = 8;
export const ORBIT_DEG_PER_S = 90;
export const FOCUS_DISTANCE = 3;

export const DEFAULT_POSE: CameraPose = {
  azimuth: 35,
  polar: 70,
  distance: 5,
  target: [0, 0.95, 0],
};

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Non-finite counts as 0. */
function finiteOr0(v: number): number {
  return Number.isFinite(v) ? v : 0;
}

function wrapDegrees(a: number): number {
  const m = finiteOr0(a) % 360;
  if (m >= 0) return m === 0 ? 0 : m;
  const w = m + 360;
  return w >= 360 ? 0 : w;
}

function clampZoom(zoom: number): number {
  return clamp(finiteOr0(zoom), 0, 100);
}

/** Polar 10..100, distance 2..8, azimuth wrapped to [0, 360). */
export function clampPose(p: CameraPose): CameraPose {
  return {
    azimuth: wrapDegrees(p.azimuth),
    polar: clamp(Number.isFinite(p.polar) ? p.polar : DEFAULT_POSE.polar, POLAR_MIN, POLAR_MAX),
    distance: clamp(
      Number.isFinite(p.distance) ? p.distance : DEFAULT_POSE.distance,
      DIST_MIN,
      DIST_MAX,
    ),
    target: p.target,
  };
}

/** Zoom 0 is the farthest distance (8), zoom 100 the nearest (2). */
export function zoomToDistance(zoom: number): number {
  return DIST_MAX - (6 * clampZoom(zoom)) / 100;
}

/** Returns a whole number 0..100 for any real input. */
export function distanceToZoom(distance: number): number {
  const d = clamp(Number.isNaN(distance) ? DIST_MAX : distance, DIST_MIN, DIST_MAX);
  return clamp(Math.round((100 * (DIST_MAX - d)) / 6), 0, 100);
}

export function stepOrbit(
  p: CameraPose,
  stick: { x: number; y: number },
  dt: number,
): CameraPose {
  const x = clamp(finiteOr0(stick.x), -1, 1);
  const y = clamp(finiteOr0(stick.y), -1, 1);
  const step = Math.max(0, finiteOr0(dt));
  return clampPose({
    ...p,
    azimuth: p.azimuth + ORBIT_DEG_PER_S * x * step,
    polar: p.polar - ORBIT_DEG_PER_S * y * step,
  });
}

/** Keeps the default angles, aims at the part center from distance 3. */
export function focusPose(partCenter: readonly [number, number, number]): CameraPose {
  return clampPose({
    azimuth: DEFAULT_POSE.azimuth,
    polar: DEFAULT_POSE.polar,
    distance: FOCUS_DISTANCE,
    target: [partCenter[0], partCenter[1], partCenter[2]],
  });
}

/** Smoothstep-eased interpolation. Azimuth follows the shortest arc. */
export function tweenPose(a: CameraPose, b: CameraPose, t: number): CameraPose {
  const tt = clamp(finiteOr0(t), 0, 1);
  const e = tt * tt * (3 - 2 * tt);
  const lerp = (u: number, v: number): number => u + (v - u) * e;
  const from = wrapDegrees(a.azimuth);
  const delta = ((wrapDegrees(b.azimuth) - from + 540) % 360) - 180;
  return clampPose({
    azimuth: from + delta * e,
    polar: lerp(a.polar, b.polar),
    distance: lerp(a.distance, b.distance),
    target: [
      lerp(a.target[0], b.target[0]),
      lerp(a.target[1], b.target[1]),
      lerp(a.target[2], b.target[2]),
    ],
  });
}
