import type { FeedbackPayload } from "@motionflow/protocol";
import { MotionError } from "./types.js";

/** A position on a flat plane. `y` is "north"; `x` is "east". */
export interface RadarPosition {
  x: number;
  y: number;
}

/** Something to show on the radar, such as an enemy or a pickup. */
export interface RadarTarget extends RadarPosition {
  /** Short text shown next to the point. Truncated to 16 characters; empty text is dropped. */
  label?: string;
}

export interface RadarPointsOptions {
  /** Distance from `origin` that maps to the outer edge of the radar. Must be above 0. */
  range: number;
  /**
   * Direction the player faces, in degrees clockwise from the +y axis. Targets straight
   * ahead appear at the top of the radar. Default 0.
   */
  heading?: number;
  /** Most points to return, nearest first. Default and maximum 64. */
  maxPoints?: number;
}

export type RadarPoint = Extract<FeedbackPayload, { kind: "radar" }>["points"][number];

const MAX_POINTS = 64;
const MAX_LABEL = 16;

/**
 * Convert target positions into radar points relative to `origin` and `heading`.
 *
 * Targets farther than `range` and targets with a non-finite position are left out.
 * The nearest targets come first and are capped at `maxPoints`. The result can be passed
 * as `points` in `motion.feedback({ kind: "radar", componentId, points })`.
 *
 * For a 3D scene, map the ground plane onto `x` and `y`, for example `y = -z` when
 * forward is -z.
 *
 * @throws MotionError with code `invalid_radar_options` when `range`, `heading` or
 * `maxPoints` is not valid, or when `origin` is not finite.
 */
export function radarPoints(
  origin: RadarPosition,
  targets: readonly RadarTarget[],
  options: RadarPointsOptions,
): RadarPoint[] {
  const { range, heading = 0, maxPoints = MAX_POINTS } = options;
  if (!Number.isFinite(range) || range <= 0) {
    throw new MotionError("invalid_radar_options", "range must be a finite number above 0");
  }
  if (!Number.isFinite(heading)) {
    throw new MotionError("invalid_radar_options", "heading must be a finite number");
  }
  if (!Number.isInteger(maxPoints) || maxPoints < 0 || maxPoints > MAX_POINTS) {
    throw new MotionError(
      "invalid_radar_options",
      `maxPoints must be an integer from 0 to ${MAX_POINTS}`,
    );
  }
  if (!Number.isFinite(origin.x) || !Number.isFinite(origin.y)) {
    throw new MotionError("invalid_radar_options", "origin must have finite x and y");
  }

  const found: { point: RadarPoint; dist: number }[] = [];
  for (const t of targets) {
    const dx = t.x - origin.x;
    const dy = t.y - origin.y;
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) continue;
    const dist = Math.hypot(dx, dy);
    if (dist > range) continue;

    const bearing = (Math.atan2(dx, dy) * 180) / Math.PI;
    let angle = (((bearing - heading) % 360) + 360) % 360;
    if (!(angle < 360)) angle = 0;

    const point: RadarPoint = { angle: angle + 0, distance: Math.min(dist / range, 1) };
    const label = t.label?.slice(0, MAX_LABEL);
    if (label) point.label = label;
    found.push({ point, dist });
  }

  found.sort((a, b) => a.dist - b.dist);
  return found.slice(0, maxPoints).map((f) => f.point);
}
