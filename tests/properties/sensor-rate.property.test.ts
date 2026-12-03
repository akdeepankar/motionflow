import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  createMotionSampler,
  SensorConfigError,
  type MotionSample,
  type MotionSampler,
} from "../../packages/sensors/src/sampler";

// Feature: controller-input-modes, Property 17: Sampler rate configuration and gating
// **Validates: Requirements 9.4, 9.5**

type Source = "tilt" | "gyroscope";

interface Harness {
  sampler: MotionSampler;
  samples: MotionSample[];
  /** Dispatches one valid sensor event at the given time. */
  fire(time: number): void;
}

function harness(source: Source, rate?: unknown): Harness {
  const target = new EventTarget();
  const visibility = Object.assign(new EventTarget(), { hidden: false });
  const samples: MotionSample[] = [];
  let time = 0;
  const sampler = createMotionSampler({
    source,
    ...(rate === undefined ? {} : { rate: rate as number }),
    target,
    visibility,
    now: () => time,
    onSample: (s) => samples.push(s),
  });
  sampler.start();
  return {
    sampler,
    samples,
    fire(t) {
      time = t;
      const name = source === "tilt" ? "deviceorientation" : "devicemotion";
      const event =
        source === "tilt"
          ? Object.assign(new Event(name), { beta: 10, gamma: 20, alpha: 0 })
          : Object.assign(new Event(name), { rotationRate: { alpha: 1, beta: 2, gamma: 3 } });
      target.dispatchEvent(event);
    },
  };
}

const source = fc.constantFrom<Source>("tilt", "gyroscope");
const validRate = fc.integer({ min: 1, max: 30 });
const invalidRate = fc.oneof(
  fc.integer({ min: -1000, max: 0 }),
  fc.integer({ min: 31, max: 100000 }),
  fc.double({ noNaN: false }).filter((n) => !Number.isInteger(n)),
  fc.constantFrom(NaN, Infinity, -Infinity),
  fc.string(),
  fc.constantFrom(null, true, false, {}, []),
);
const anyRate = fc.oneof(validRate, invalidRate);

/** Whether the rate in force emits at exactly the given spacing, and not at slightly less. */
function effectiveRateIs(h: Harness, rate: number): boolean {
  const gap = 1000 / rate;
  // Start at 0 so `gap` is exact in floating point.
  h.fire(0);
  h.fire(gap);
  const spacedOk = h.samples.length === 2;
  h.fire(gap + gap - 0.01);
  return spacedOk && h.samples.length === 2;
}

describe("Property 17: Sampler rate configuration and gating", () => {
  it("accepts a rate in the constructor if and only if it is an integer from 1 to 30", () => {
    fc.assert(
      fc.property(source, anyRate, (src, rate) => {
        const valid = typeof rate === "number" && Number.isInteger(rate) && rate >= 1 && rate <= 30;
        if (valid) {
          expect(() => harness(src, rate)).not.toThrow();
        } else {
          try {
            harness(src, rate);
            expect.unreachable("expected SensorConfigError");
          } catch (e) {
            expect(e).toBeInstanceOf(SensorConfigError);
            expect((e as SensorConfigError).field).toBe("rate");
          }
        }
      }),
    );
  });

  it("setRate accepts valid rates and rejects others while keeping the previous rate", () => {
    fc.assert(
      fc.property(source, fc.option(validRate, { nil: undefined }), anyRate, (src, initial, next) => {
        const h = harness(src, initial);
        const previous = initial ?? 20;
        const valid = typeof next === "number" && Number.isInteger(next) && next >= 1 && next <= 30;
        if (valid) {
          h.sampler.setRate(next);
          expect(effectiveRateIs(h, next)).toBe(true);
        } else {
          try {
            h.sampler.setRate(next as number);
            expect.unreachable("expected SensorConfigError");
          } catch (e) {
            expect(e).toBeInstanceOf(SensorConfigError);
            expect((e as SensorConfigError).field).toBe("rate");
          }
          expect(effectiveRateIs(h, previous)).toBe(true);
        }
      }),
    );
  });

  it("emits at most rate + 1 samples in any 1000 ms window", () => {
    fc.assert(
      fc.property(
        source,
        validRate,
        fc.array(fc.integer({ min: 0, max: 300 }), { minLength: 1, maxLength: 200 }),
        (src, rate, deltas) => {
          const h = harness(src, rate);
          let t = 0;
          for (const d of deltas) {
            t += d;
            h.fire(t);
          }
          const times = h.samples.map((s) => s.timestamp);
          for (let i = 0; i < times.length; i++) {
            const start = times[i]!;
            const inWindow = times.filter((x) => x >= start && x <= start + 1000).length;
            expect(inWindow).toBeLessThanOrEqual(rate + 1);
          }
        },
      ),
    );
  });
});
