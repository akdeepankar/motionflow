import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  createMotionSampler,
  normalizeTilt,
  type MotionSample,
  type Tilt,
} from "../../packages/sensors/src/sampler";

// Feature: controller-input-modes, Property 18: Sampler visibility and calibration lifecycle
// **Validates: Requirements 9.8, 9.9, 9.10**

type Action =
  | { kind: "fire"; beta: number; gamma: number; valid: boolean }
  | { kind: "hide" }
  | { kind: "show" }
  | { kind: "calibrate" };

const angle = fc.double({ min: -720, max: 720, noNaN: true });
const action: fc.Arbitrary<Action> = fc.oneof(
  { weight: 4, arbitrary: fc.record({ kind: fc.constant("fire" as const), beta: angle, gamma: angle, valid: fc.boolean() }) },
  { weight: 1, arbitrary: fc.constant<Action>({ kind: "hide" }) },
  { weight: 1, arbitrary: fc.constant<Action>({ kind: "show" }) },
  { weight: 2, arbitrary: fc.constant<Action>({ kind: "calibrate" }) },
);

describe("Property 18: Sampler visibility and calibration lifecycle", () => {
  it("matches a reference model across visibility changes and calibration", () => {
    fc.assert(
      fc.property(fc.array(action, { maxLength: 60 }), (actions) => {
        const target = new EventTarget();
        const visibility = Object.assign(new EventTarget(), { hidden: false });
        const samples: MotionSample[] = [];
        let time = 0;
        const sampler = createMotionSampler({
          source: "tilt",
          rate: 1,
          target,
          visibility,
          now: () => time,
          onSample: (s) => samples.push(s),
        });
        sampler.start();

        let hidden = false;
        let last: Tilt | undefined;
        let zero: Tilt | undefined;
        const expected: Tilt[] = [];

        for (const a of actions) {
          if (a.kind === "hide" || a.kind === "show") {
            hidden = a.kind === "hide";
            visibility.hidden = hidden;
            visibility.dispatchEvent(new Event("visibilitychange"));
          } else if (a.kind === "calibrate") {
            const result = sampler.calibrate();
            if (last === undefined) {
              expect(result).toEqual({ ok: false, reason: "no_sample" });
            } else {
              expect(result).toEqual({ ok: true });
              zero = last;
            }
          } else {
            time += 1000; // spacing at the rate limit, so gating never hides a sample
            const event = Object.assign(new Event("deviceorientation"), {
              beta: a.valid ? a.beta : Number.NaN,
              gamma: a.gamma,
            });
            target.dispatchEvent(event);
            if (!hidden && a.valid) {
              last = normalizeTilt(a.beta, a.gamma);
              expected.push(normalizeTilt(a.beta, a.gamma, zero));
            }
          }
        }

        expect(samples.map((s) => s.payload)).toEqual(expected);
      }),
    );
  });

  it("emits nothing while hidden and resumes at once on visible, for both sources", () => {
    fc.assert(
      fc.property(fc.constantFrom("tilt" as const, "gyroscope" as const), (source) => {
        const target = new EventTarget();
        const visibility = Object.assign(new EventTarget(), { hidden: false });
        let count = 0;
        const sampler = createMotionSampler({
          source,
          target,
          visibility,
          now: () => 0,
          onSample: () => count++,
        });
        sampler.start();
        const name = source === "tilt" ? "deviceorientation" : "devicemotion";
        const fire = (): void => {
          target.dispatchEvent(
            source === "tilt"
              ? Object.assign(new Event(name), { beta: 1, gamma: 2 })
              : Object.assign(new Event(name), { rotationRate: { alpha: 1, beta: 2, gamma: 3 } }),
          );
        };

        visibility.hidden = true;
        visibility.dispatchEvent(new Event("visibilitychange"));
        fire();
        expect(count).toBe(0);

        visibility.hidden = false;
        visibility.dispatchEvent(new Event("visibilitychange"));
        fire();
        expect(count).toBe(1);
      }),
    );
  });
});
