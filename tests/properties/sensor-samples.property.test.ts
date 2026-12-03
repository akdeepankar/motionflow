import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createMotionSampler, type MotionSample } from "../../packages/sensors/src/sampler";

// Feature: controller-input-modes, Property 16: Sample validity and shape
// **Validates: Requirements 9.1, 9.2, 9.6**

const rawValue: fc.Arbitrary<unknown> = fc.oneof(
  { weight: 4, arbitrary: fc.double({ noNaN: true, noDefaultInfinity: true, min: -1e6, max: 1e6 }) },
  fc.constantFrom(NaN, Infinity, -Infinity, null, undefined, "12", true, {}),
);

const isFinite_ = (v: unknown): boolean => typeof v === "number" && Number.isFinite(v);

type Raw =
  | { kind: "tilt"; beta: unknown; gamma: unknown }
  | { kind: "gyro"; rotation: "missing" | "null" | { alpha: unknown; beta: unknown; gamma: unknown } };

const rawTilt: fc.Arbitrary<Raw> = fc.record({ kind: fc.constant("tilt" as const), beta: rawValue, gamma: rawValue });
const rawGyro: fc.Arbitrary<Raw> = fc.record({
  kind: fc.constant("gyro" as const),
  rotation: fc.oneof(
    { weight: 1, arbitrary: fc.constantFrom("missing" as const, "null" as const) },
    { weight: 6, arbitrary: fc.record({ alpha: rawValue, beta: rawValue, gamma: rawValue }) },
  ),
});

function makeEvent(name: string, raw: Raw): Event {
  const event = new Event(name) as Event & Record<string, unknown>;
  if (raw.kind === "tilt") {
    event.beta = raw.beta;
    event.gamma = raw.gamma;
  } else if (raw.rotation === "null") {
    event.rotationRate = null;
  } else if (raw.rotation !== "missing") {
    event.rotationRate = raw.rotation;
  }
  return event;
}

function run(source: "tilt" | "gyroscope", events: Raw[]): Array<MotionSample | null> {
  const target = new EventTarget();
  const visibility = Object.assign(new EventTarget(), { hidden: false });
  let time = 0;
  const samples: MotionSample[] = [];
  const sampler = createMotionSampler({
    source,
    rate: 30,
    target,
    visibility,
    now: () => time,
    onSample: (s) => samples.push(s),
  });
  sampler.start();
  const name = source === "tilt" ? "deviceorientation" : "devicemotion";
  return events.map((raw) => {
    time += 1000; // well above the minimum interval at 30 Hz
    const before = samples.length;
    target.dispatchEvent(makeEvent(name, raw));
    return samples.length > before ? samples[samples.length - 1]! : null;
  });
}

describe("Property 16: Sample validity and shape", () => {
  it("tilt: emits iff beta and gamma are finite, with finite pitch and roll", () => {
    fc.assert(
      fc.property(fc.array(rawTilt, { maxLength: 30 }), (events) => {
        const out = run("tilt", events);
        events.forEach((raw, i) => {
          const r = raw as Extract<Raw, { kind: "tilt" }>;
          const valid = isFinite_(r.beta) && isFinite_(r.gamma);
          const sample = out[i];
          expect(sample !== null).toBe(valid);
          if (sample) {
            expect(Object.keys(sample.payload).sort()).toEqual(["pitch", "roll"]);
            expect(Number.isFinite(sample.payload.pitch)).toBe(true);
            expect(Number.isFinite(sample.payload.roll)).toBe(true);
          }
        });
      }),
    );
  });

  it("gyroscope: emits iff x, y and z are finite, with finite x, y and z", () => {
    fc.assert(
      fc.property(fc.array(rawGyro, { maxLength: 30 }), (events) => {
        const out = run("gyroscope", events);
        events.forEach((raw, i) => {
          const r = raw as Extract<Raw, { kind: "gyro" }>;
          const rot = typeof r.rotation === "object" ? r.rotation : undefined;
          const valid = rot !== undefined && isFinite_(rot.alpha) && isFinite_(rot.beta) && isFinite_(rot.gamma);
          const sample = out[i];
          expect(sample !== null).toBe(valid);
          if (sample && rot) {
            expect(Object.keys(sample.payload).sort()).toEqual(["x", "y", "z"]);
            expect(sample.payload).toEqual({ x: rot.beta, y: rot.gamma, z: rot.alpha });
          }
        });
      }),
    );
  });

  it("a dropped sample does not stop later valid samples", () => {
    fc.assert(
      fc.property(fc.array(rawTilt, { maxLength: 20 }), (invalidish) => {
        const bad = invalidish.filter((r) => r.kind === "tilt" && !(isFinite_(r.beta) && isFinite_(r.gamma)));
        const good: Raw = { kind: "tilt", beta: 10, gamma: 20 };
        const out = run("tilt", [...bad, good]);
        expect(out[out.length - 1]).not.toBeNull();
      }),
    );
  });
});
