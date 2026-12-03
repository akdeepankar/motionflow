import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { InputEngine, type InputSubmission } from "../../packages/core/src/internal/input-engine";

// Feature: controller-input-modes, Property 10: Send rate cap
// **Validates: Requirements 4.6, 10.1, 10.8**

type Op =
  | { op: "submit"; kind: "discrete" | "continuous"; name: string; final: boolean; interval: number; dt: number }
  | { op: "tick"; dt: number }
  | { op: "limited"; dt: number };

const dtArb = fc.oneof(fc.constant(0), fc.integer({ min: 0, max: 60 }), fc.integer({ min: 0, max: 1500 }));

const opArb: fc.Arbitrary<Op> = fc.oneof(
  { weight: 6, arbitrary: fc.record({
    op: fc.constant("submit" as const),
    kind: fc.constantFrom("discrete" as const, "continuous" as const),
    name: fc.constantFrom("a", "b", "c", "d"),
    final: fc.boolean(),
    interval: fc.integer({ min: 1, max: 50 }),
    dt: dtArb,
  }) },
  { weight: 2, arbitrary: fc.record({ op: fc.constant("tick" as const), dt: dtArb }) },
  { weight: 1, arbitrary: fc.record({ op: fc.constant("limited" as const), dt: dtArb }) },
);

describe("Property 10: send rate cap", () => {
  it("never transmits more than 40 messages in any 1000 ms window", () => {
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 400 }), (ops) => {
        let now = 0;
        const times: number[] = [];
        const engine = new InputEngine(() => {
          times.push(now);
          return true;
        });

        let wake: number | null = null;
        const advance = (to: number): void => {
          while (wake !== null && now + wake <= to) {
            now += wake;
            wake = engine.tick(now).nextWakeMs;
          }
          now = to;
        };

        for (const o of ops) {
          advance(now + o.dt);
          if (o.op === "submit") {
            const discrete = o.kind === "discrete";
            const s: InputSubmission = {
              name: o.name,
              payload: {},
              kind: o.kind,
              timestamp: now,
              intervalMs: o.interval,
              ...(discrete && o.final ? { final: true } : {}),
            };
            wake = engine.submit(s, now).nextWakeMs;
          } else if (o.op === "tick") {
            wake = engine.tick(now).nextWakeMs;
          } else {
            engine.onRateLimited(now);
          }
        }
        for (let i = 0; i < 10_000 && wake !== null; i++) {
          now += wake;
          wake = engine.tick(now).nextWakeMs;
        }

        for (let i = 0; i + 40 < times.length; i++) {
          expect((times[i + 40] as number) - (times[i] as number)).toBeGreaterThanOrEqual(1000);
        }
      }),
    );
  });

  it("caps a same-instant burst of 100 discrete events at 40 per window", () => {
    const times: number[] = [];
    let now = 0;
    const engine = new InputEngine(() => {
      times.push(now);
      return true;
    });
    let wake = null as number | null;
    for (let i = 0; i < 100; i++) {
      wake = engine.submit({ name: "x", payload: {}, kind: "discrete", timestamp: 0 }, 0).nextWakeMs;
    }
    expect(times.length).toBe(40);
    while (wake !== null) {
      now += wake;
      wake = engine.tick(now).nextWakeMs;
    }
    expect(times.length).toBe(100);
    for (let i = 0; i + 40 < times.length; i++) {
      expect((times[i + 40] as number) - (times[i] as number)).toBeGreaterThanOrEqual(1000);
    }
  });
});
