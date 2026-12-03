import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { RadarPoint } from "@motionflow/protocol";
import { radarPointPosition } from "../../packages/controller-ui/src/gestures";

const angle = fc.double({ min: 0, max: 360, noNaN: true, maxExcluded: true });
const distance = fc.double({ min: 0, max: 1, noNaN: true });
const radius = fc.double({ min: 1e-3, max: 1e4, noNaN: true });

const point = (a: number, d: number): RadarPoint => ({ angle: a, distance: d }) as RadarPoint;

describe("radar point placement", () => {
  // Feature: controller-input-modes, Property 32: Radar point placement
  // **Validates: Requirements 7.1**
  it("places the point at distance * radius, clockwise from the top, inside the circle", () => {
    fc.assert(
      fc.property(angle, distance, radius, (a, d, r) => {
        const pos = radarPointPosition(point(a, d), r);
        const len = Math.hypot(pos.x, pos.y);
        const tol = 1e-9 * Math.max(1, r);
        expect(len).toBeCloseTo(d * r, 6);
        expect(len).toBeLessThanOrEqual(r + tol);
        if (len > 1e-6) {
          // Clockwise from the top, with y positive down: atan2(x, -y).
          let measured = (Math.atan2(pos.x, -pos.y) * 180) / Math.PI;
          if (measured < 0) measured += 360;
          const diff = Math.abs(measured - a);
          expect(Math.min(diff, 360 - diff)).toBeLessThan(1e-4);
        }
      }),
    );
  });

  it("places cardinal angles and the center correctly", () => {
    const r = 100;
    const top = radarPointPosition(point(0, 1), r);
    expect(top.x).toBeCloseTo(0);
    expect(top.y).toBeCloseTo(-r);
    const right = radarPointPosition(point(90, 1), r);
    expect(right.x).toBeCloseTo(r);
    expect(right.y).toBeCloseTo(0);
    const bottom = radarPointPosition(point(180, 1), r);
    expect(bottom.x).toBeCloseTo(0);
    expect(bottom.y).toBeCloseTo(r);
    const left = radarPointPosition(point(270, 1), r);
    expect(left.x).toBeCloseTo(-r);
    expect(left.y).toBeCloseTo(0);
    const center = radarPointPosition(point(123, 0), r);
    expect(Math.abs(center.x)).toBeCloseTo(0);
    expect(Math.abs(center.y)).toBeCloseTo(0);
  });
});
