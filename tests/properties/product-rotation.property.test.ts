import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  DEAD_ZONE,
  GAP_MAX_S,
  applyGyro,
  applyTouchStick,
  center,
  productAngles,
  resetRotation,
  type Rotation,
} from "../../apps/midnight-wrap/src/core/rotation";

const ZERO: Rotation = { motionYaw: 0, motionPitch: 0, manualYaw: 0, manualPitch: 0, hasSample: false };

const num = fc.oneof(
  fc.double({ noNaN: false }),
  fc.double({ min: -1000, max: 1000, noNaN: true }),
  fc.constantFrom(NaN, Infinity, -Infinity, 0, -0),
);

type Op =
  | { t: "gyro"; x: number; y: number; gap: number; sens: number }
  | { t: "touch"; x: number; y: number; dt: number; sens: number }
  | { t: "center" }
  | { t: "reset" };

const op: fc.Arbitrary<Op> = fc.oneof(
  fc.record({ t: fc.constant("gyro" as const), x: num, y: num, gap: num, sens: num }),
  fc.record({ t: fc.constant("touch" as const), x: num, y: num, dt: num, sens: num }),
  fc.constant({ t: "center" as const }),
  fc.constant({ t: "reset" as const }),
);

const step = (r: Rotation, o: Op): Rotation => {
  switch (o.t) {
    case "gyro":
      return applyGyro(r, { x: o.x, y: o.y }, o.gap, o.sens);
    case "touch":
      return applyTouchStick(r, { x: o.x, y: o.y }, o.dt, o.sens);
    case "center":
      return center(r);
    case "reset":
      return resetRotation(r);
  }
};

// Feature: product-viewer-configurator, Property 7: Product rotation
// **Validates: Requirements 9.2, 9.3, 9.9, 9.10, 13.4, 13.7, 14.7**
describe("Property 7: Product rotation", () => {
  it("keeps yaw in [0, 360) and pitch in [-45, 45] after any sequence", () => {
    fc.assert(
      fc.property(fc.array(op, { maxLength: 30 }), (ops) => {
        let r = ZERO;
        for (const o of ops) {
          r = step(r, o);
          const { yaw, pitch } = productAngles(r);
          expect(Number.isFinite(yaw)).toBe(true);
          expect(yaw).toBeGreaterThanOrEqual(0);
          expect(yaw).toBeLessThan(360);
          expect(Number.isFinite(pitch)).toBe(true);
          expect(pitch).toBeGreaterThanOrEqual(-45);
          expect(pitch).toBeLessThanOrEqual(45);
        }
      }),
    );
  });

  it("center removes the motion contribution and keeps the manual one", () => {
    fc.assert(
      fc.property(fc.array(op, { maxLength: 30 }), (ops) => {
        let r = ZERO;
        for (const o of ops) r = step(r, o);
        const c = center(r);
        expect(c.motionYaw).toBe(0);
        expect(c.motionPitch).toBe(0);
        const manualOnly = productAngles({ ...r, motionYaw: 0, motionPitch: 0 });
        expect(productAngles(c)).toEqual(manualOnly);
      }),
    );
  });

  it("resetRotation gives yaw 0 and pitch 0", () => {
    fc.assert(
      fc.property(fc.array(op, { maxLength: 30 }), (ops) => {
        let r = ZERO;
        for (const o of ops) r = step(r, o);
        expect(productAngles(resetRotation(r))).toEqual({ yaw: 0, pitch: 0 });
      }),
    );
  });

  it("gyro samples below the dead zone never change the angles", () => {
    const small = fc.double({ min: -DEAD_ZONE, max: DEAD_ZONE, noNaN: true }).filter((v) => Math.abs(v) < DEAD_ZONE);
    fc.assert(
      fc.property(fc.array(op, { maxLength: 15 }), small, small, num, num, (ops, x, y, gap, sens) => {
        let r = ZERO;
        for (const o of ops) r = step(r, o);
        const next = applyGyro(r, { x, y }, gap, sens);
        expect(productAngles(next)).toEqual(productAngles(r));
        expect(next.motionYaw).toBe(r.motionYaw);
        expect(next.motionPitch).toBe(r.motionPitch);
      }),
    );
  });

  it("caps the gyro gap at 0.15 s", () => {
    fc.assert(
      fc.property(
        fc.double({ min: -50, max: 50, noNaN: true }),
        fc.double({ min: -50, max: 50, noNaN: true }),
        fc.double({ min: GAP_MAX_S, max: 1e6, noNaN: true }),
        fc.double({ min: -10, max: 10, noNaN: true }),
        (x, y, gap, sens) => {
          expect(applyGyro(ZERO, { x, y }, gap, sens)).toEqual(applyGyro(ZERO, { x, y }, GAP_MAX_S, sens));
        },
      ),
    );
  });
});
