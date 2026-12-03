import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { quantizeSlider } from "../../packages/controller-ui/src/gestures";

const position = fc.double({ min: 0, max: 1, noNaN: true });
const range = fc
  .tuple(fc.integer({ min: -1000, max: 1000 }), fc.integer({ min: 1, max: 2000 }))
  .map(([min, span]) => ({ min, max: min + span }));
const step = fc.integer({ min: 1, max: 500 }).map((n) => n / 4);

describe("slider quantization", () => {
  // Feature: controller-input-modes, Property 7: Slider quantization
  // **Validates: Requirements 5.1, 5.2, 5.7**
  it("stays within [min, max] with or without a step", () => {
    fc.assert(
      fc.property(position, range, fc.option(step, { nil: undefined }), (p, r, s) => {
        const v = quantizeSlider(p, { ...r, step: s });
        expect(v).toBeGreaterThanOrEqual(r.min);
        expect(v).toBeLessThanOrEqual(r.max);
      }),
    );
  });

  // Feature: controller-input-modes, Property 7: Slider quantization
  // **Validates: Requirements 5.1, 5.2, 5.7**
  it("returns min + k*step for the nearest k, never above max", () => {
    fc.assert(
      fc.property(position, range, step, (p, r, s) => {
        const v = quantizeSlider(p, { ...r, step: s });
        const k = (v - r.min) / s;
        expect(Number.isInteger(k)).toBe(true);
        expect(k).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(r.max);
        const raw = r.min + p * (r.max - r.min);
        const maxK = Math.floor((r.max - r.min) / s);
        const nearest = Math.min(Math.floor((raw - r.min) / s + 0.5), maxK);
        // Allow one step of disagreement only at floating-point rounding boundaries.
        expect(Math.abs(k - nearest)).toBeLessThanOrEqual(
          Math.abs((raw - r.min) / s - Math.round((raw - r.min) / s)) > 0.5 - 1e-9 ? 1 : 0,
        );
      }),
    );
  });

  // Feature: controller-input-modes, Property 7: Slider quantization
  // **Validates: Requirements 5.1, 5.2, 5.7**
  it("rounds exact ties up", () => {
    // raw = 1 sits halfway between 0 and 2.
    expect(quantizeSlider(0.1, { min: 0, max: 10, step: 2 })).toBe(2);
    expect(quantizeSlider(0.5, { min: 0, max: 10, step: 10 })).toBe(10);
    expect(quantizeSlider(1, { min: 0, max: 10, step: 4 })).toBe(8);
  });
});
