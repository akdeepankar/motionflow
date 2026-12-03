import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createMotionSampler, normalizeTilt } from "../../packages/sensors/src/sampler";

const finite = fc.double({ noNaN: true, noDefaultInfinity: true });
const tilt = fc.record({ pitch: finite, roll: finite });

describe("sensor tilt normalization and calibration", () => {
  // Feature: controller-input-modes, Property 15: Tilt normalization and calibration
  // **Validates: Requirements 9.3, 9.7, 9.11**
  it("keeps pitch in [-90, 90] and roll in [-180, 180] for any finite input and zero reference", () => {
    fc.assert(
      fc.property(finite, finite, fc.option(tilt, { nil: undefined }), (beta, gamma, zero) => {
        const result = normalizeTilt(beta, gamma, zero);
        expect(Number.isFinite(result.pitch)).toBe(true);
        expect(Number.isFinite(result.roll)).toBe(true);
        expect(result.pitch).toBeGreaterThanOrEqual(-90);
        expect(result.pitch).toBeLessThanOrEqual(90);
        expect(result.roll).toBeGreaterThanOrEqual(-180);
        expect(result.roll).toBeLessThanOrEqual(180);
      }),
    );
  });

  // Feature: controller-input-modes, Property 15: Tilt normalization and calibration
  // **Validates: Requirements 9.3, 9.7, 9.11**
  it("returns (0, 0) when the zero reference is the normalized orientation itself", () => {
    fc.assert(
      fc.property(finite, finite, (beta, gamma) => {
        const zero = normalizeTilt(beta, gamma);
        const result = normalizeTilt(beta, gamma, zero);
        expect(result.pitch).toBe(0);
        expect(result.roll).toBe(0);
      }),
    );
  });

  // Feature: controller-input-modes, Property 15: Tilt normalization and calibration
  // **Validates: Requirements 9.7**
  it("reports (0, 0) for the calibrated orientation through the sampler", () => {
    fc.assert(
      fc.property(finite, finite, (beta, gamma) => {
        const target = new EventTarget();
        const visibility = Object.assign(new EventTarget(), { hidden: false });
        const samples: Array<Record<string, number>> = [];
        let time = 0;
        const sampler = createMotionSampler({
          source: "tilt",
          target,
          visibility,
          now: () => (time += 1000),
          onSample: (s) => samples.push(s.payload),
        });
        sampler.start();
        const fire = (): void => {
          const event = Object.assign(new Event("deviceorientation"), { beta, gamma });
          target.dispatchEvent(event);
        };
        fire();
        expect(sampler.calibrate()).toEqual({ ok: true });
        fire();
        sampler.stop();
        const last = samples[samples.length - 1];
        expect(last).toEqual({ pitch: 0, roll: 0 });
      }),
    );
  });
});
