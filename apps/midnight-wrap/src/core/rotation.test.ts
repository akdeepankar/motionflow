import { describe, expect, it } from "vitest";
import {
  applyGyro,
  center,
  DEAD_ZONE,
  GAP_MAX_S,
  productAngles,
  type Rotation,
} from "./rotation";

const zero: Rotation = {
  motionYaw: 0,
  motionPitch: 0,
  manualYaw: 0,
  manualPitch: 0,
  hasSample: false,
};

describe("rotation", () => {
  // Validates: Requirements 9.2
  describe("sign table", () => {
    it("clockwise sample (negative y rate) gives positive yaw", () => {
      const r = applyGyro(zero, { x: 0, y: -10 }, 0.1, 1);
      expect(r.motionYaw).toBeCloseTo(1, 10);
      expect(r.motionPitch).toBe(0);
    });

    it("top-up sample (negative x rate) gives positive pitch", () => {
      const r = applyGyro(zero, { x: -10, y: 0 }, 0.1, 1);
      expect(r.motionPitch).toBeCloseTo(1, 10);
      expect(r.motionYaw).toBe(0);
    });

    it("opposite signs give negative yaw and pitch", () => {
      const r = applyGyro(zero, { x: 10, y: 10 }, 0.1, 1);
      expect(r.motionYaw).toBeCloseTo(359, 10);
      expect(r.motionPitch).toBeCloseTo(-1, 10);
    });
  });

  // Validates: Requirements 9.9
  describe("dead zone", () => {
    it("ignores values with magnitude below 0.6", () => {
      for (const v of [0.59, -0.59, 0]) {
        const r = applyGyro(zero, { x: v, y: v }, 0.1, 1);
        expect(r.motionYaw).toBe(0);
        expect(r.motionPitch).toBe(0);
      }
    });

    it("applies values of exactly 0.6", () => {
      expect(DEAD_ZONE).toBe(0.6);
      const r = applyGyro(zero, { x: -0.6, y: -0.6 }, 0.1, 1);
      expect(r.motionYaw).toBeCloseTo(0.06, 10);
      expect(r.motionPitch).toBeCloseTo(0.06, 10);
      const n = applyGyro(zero, { x: 0.6, y: 0.6 }, 0.1, 1);
      expect(n.motionPitch).toBeCloseTo(-0.06, 10);
    });
  });

  // Validates: Requirements 9.10
  describe("gap cap", () => {
    it("caps the integration gap at 0.15 s", () => {
      expect(GAP_MAX_S).toBe(0.15);
      const capped = applyGyro(zero, { x: 0, y: -10 }, 5, 1);
      const atCap = applyGyro(zero, { x: 0, y: -10 }, 0.15, 1);
      expect(capped.motionYaw).toBeCloseTo(1.5, 10);
      expect(capped.motionYaw).toBe(atCap.motionYaw);
    });

    it("treats a negative gap as zero", () => {
      const r = applyGyro(zero, { x: 0, y: -10 }, -1, 1);
      expect(r.motionYaw).toBe(0);
    });
  });

  // Validates: Requirements 14.7
  describe("center", () => {
    it("before any sample leaves hasSample false and zeroes motion offsets", () => {
      const r = center({ ...zero, motionYaw: 12, motionPitch: -7, manualYaw: 30 });
      expect(r.hasSample).toBe(false);
      expect(r.motionYaw).toBe(0);
      expect(r.motionPitch).toBe(0);
      expect(r.manualYaw).toBe(30);
    });

    it("after a sample keeps hasSample true", () => {
      const r = center(applyGyro(zero, { x: 0, y: -10 }, 0.1, 1));
      expect(r.hasSample).toBe(true);
      expect(r.motionYaw).toBe(0);
    });
  });

  describe("non-finite axes", () => {
    it("treats NaN and Infinity as zero", () => {
      const r = applyGyro(zero, { x: Number.NaN, y: Infinity }, 0.1, 1);
      expect(r.motionYaw).toBe(0);
      expect(r.motionPitch).toBe(0);
      expect(r.hasSample).toBe(true);
    });

    it("treats a non-finite gap or sensitivity as zero motion", () => {
      expect(applyGyro(zero, { x: -10, y: -10 }, Number.NaN, 1).motionYaw).toBe(0);
      expect(applyGyro(zero, { x: -10, y: -10 }, 0.1, Infinity).motionPitch).toBe(0);
    });

    it("productAngles stays finite for non-finite accumulators", () => {
      const a = productAngles({ ...zero, motionYaw: Number.NaN, manualPitch: Infinity });
      expect(a).toEqual({ yaw: 0, pitch: 0 });
    });
  });
});

describe("applyGyro with the phone flat in the palm", () => {
  it("turns the product from the alpha rate (z) as it does from the gamma rate (y)", () => {
    const start = { motionYaw: 0, motionPitch: 0, manualYaw: 0, manualPitch: 0, hasSample: false };
    const flat = applyGyro(start, { x: 0, y: 0, z: 20 }, 0.1, 1);
    const upright = applyGyro(start, { x: 0, y: 20, z: 0 }, 0.1, 1);
    expect(flat.motionYaw).toBeCloseTo(upright.motionYaw, 9);
    expect(flat.motionYaw).not.toBe(0);
  });
});
