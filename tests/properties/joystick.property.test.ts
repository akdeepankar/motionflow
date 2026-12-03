import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { computeJoystickVector } from "../../packages/controller-ui/src/gestures";

const offset = fc.double({ min: -1e4, max: 1e4, noNaN: true });
const radius = fc.double({ min: 1e-3, max: 1e4, noNaN: true });
const deadZone = fc.double({ min: 0, max: 0.9, noNaN: true });

describe("joystick vector invariants", () => {
  // Feature: controller-input-modes, Property 5: Joystick vector invariants
  // **Validates: Requirements 4.1, 4.2, 4.3, 4.8**
  it("returns a finite vector of length at most 1", () => {
    fc.assert(
      fc.property(offset, offset, radius, deadZone, (dx, dy, r, dz) => {
        const v = computeJoystickVector(dx, dy, r, dz);
        expect(Number.isFinite(v.x)).toBe(true);
        expect(Number.isFinite(v.y)).toBe(true);
        expect(Math.hypot(v.x, v.y)).toBeLessThanOrEqual(1 + 1e-9);
      }),
    );
  });

  // Feature: controller-input-modes, Property 5: Joystick vector invariants
  // **Validates: Requirements 4.1, 4.2, 4.3, 4.8**
  it("preserves direction within 0.001 rad when the offset exceeds the radius", () => {
    fc.assert(
      fc.property(offset, offset, radius, deadZone, (dx, dy, r, dz) => {
        fc.pre(Math.hypot(dx, dy) > r * 1.0001);
        const v = computeJoystickVector(dx, dy, r, dz);
        const diff = Math.abs(Math.atan2(v.y, v.x) - Math.atan2(dy, dx));
        const wrapped = Math.min(diff, 2 * Math.PI - diff);
        expect(wrapped).toBeLessThanOrEqual(0.001);
      }),
    );
  });

  // Feature: controller-input-modes, Property 5: Joystick vector invariants
  // **Validates: Requirements 4.1, 4.2, 4.3, 4.8**
  it("returns (0, 0) when the clamped length is below the dead zone", () => {
    fc.assert(
      fc.property(offset, offset, radius, deadZone, (dx, dy, r, dz) => {
        const len = Math.min(Math.hypot(dx, dy) / r, 1);
        fc.pre(len < dz);
        const v = computeJoystickVector(dx, dy, r, dz);
        expect(v.x === 0 && v.y === 0).toBe(true);
      }),
    );
  });
});
