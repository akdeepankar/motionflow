import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  clampPose,
  DIST_MAX,
  DIST_MIN,
  ORBIT_DEG_PER_S,
  POLAR_MAX,
  POLAR_MIN,
  stepOrbit,
  type CameraPose,
} from "../../apps/midnight-wrap/src/core/camera";

// Any double, including NaN, Infinity and huge magnitudes.
const anyNumber = fc.double({ noDefaultInfinity: false, noNaN: false });
const target = fc.tuple(
  fc.double({ min: -10, max: 10, noNaN: true }),
  fc.double({ min: -10, max: 10, noNaN: true }),
  fc.double({ min: -10, max: 10, noNaN: true }),
);
const anyPose: fc.Arbitrary<CameraPose> = fc.record({
  azimuth: anyNumber,
  polar: anyNumber,
  distance: anyNumber,
  target,
});
const validPose: fc.Arbitrary<CameraPose> = fc.record({
  azimuth: fc.double({ min: 0, max: 360, noNaN: true, maxExcluded: true }),
  polar: fc.double({ min: POLAR_MIN, max: POLAR_MAX, noNaN: true }),
  distance: fc.double({ min: DIST_MIN, max: DIST_MAX, noNaN: true }),
  target,
});
const stick = fc.record({ x: anyNumber, y: anyNumber });
const dtArb = fc.double({ min: 0, max: 0.1, noNaN: true });

function inRange(p: CameraPose): void {
  expect(p.polar).toBeGreaterThanOrEqual(POLAR_MIN);
  expect(p.polar).toBeLessThanOrEqual(POLAR_MAX);
  expect(p.distance).toBeGreaterThanOrEqual(DIST_MIN);
  expect(p.distance).toBeLessThanOrEqual(DIST_MAX);
  expect(p.azimuth).toBeGreaterThanOrEqual(0);
  expect(p.azimuth).toBeLessThan(360);
}

describe("camera and held-stick invariants", () => {
  // Feature: product-viewer-configurator, Property 6: Camera and held-stick invariants
  // **Validates: Requirements 4.2, 4.3, 8.7, 9.5, 9.11, 15.2**
  it("clampPose keeps every pose inside the camera limits", () => {
    fc.assert(
      fc.property(anyPose, (p) => {
        inRange(clampPose(p));
      }),
    );
  });

  // Feature: product-viewer-configurator, Property 6: Camera and held-stick invariants
  // **Validates: Requirements 4.2, 4.3, 8.7, 9.5, 9.11, 15.2**
  it("stepOrbit keeps limits for any pose, any stick (including non-finite) and any dt", () => {
    fc.assert(
      fc.property(anyPose, stick, fc.oneof(dtArb, anyNumber), (p, s, dt) => {
        inRange(stepOrbit(p, s, dt));
      }),
    );
  });

  // Feature: product-viewer-configurator, Property 6: Camera and held-stick invariants
  // **Validates: Requirements 4.2, 4.3, 8.7, 9.5, 9.11, 15.2**
  it("stepOrbit changes azimuth by at most 90 * dt degrees", () => {
    fc.assert(
      fc.property(validPose, stick, dtArb, (p, s, dt) => {
        const next = stepOrbit(p, s, dt);
        const raw = Math.abs(next.azimuth - p.azimuth);
        const change = Math.min(raw, 360 - raw);
        expect(change).toBeLessThanOrEqual(ORBIT_DEG_PER_S * dt + 1e-9);
      }),
    );
  });

  // Feature: product-viewer-configurator, Property 6: Camera and held-stick invariants
  // **Validates: Requirements 4.2, 4.3, 8.7, 9.5, 9.11, 15.2**
  it("a stick at (0, 0) leaves a valid pose unchanged", () => {
    fc.assert(
      fc.property(validPose, fc.oneof(dtArb, anyNumber), (p, dt) => {
        expect(stepOrbit(p, { x: 0, y: 0 }, dt)).toEqual(p);
      }),
    );
  });
});
