import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  InputEngine,
  type InputSubmission,
} from "../../packages/core/src/internal/input-engine";

// Feature: controller-input-modes, Property 14: Timestamps keep capture time
// **Validates: Requirements 10.7**

const submissionArb = (index: number): fc.Arbitrary<InputSubmission> =>
  fc.record({
    name: fc.constantFrom("a", "b", "c").map((n) => `${n}${index % 3}`),
    payload: fc.constant({}),
    kind: fc.constantFrom<"discrete" | "continuous">("discrete", "continuous"),
    timestamp: fc.integer({ min: 0, max: 1_000_000_000 }),
  });

const stepArb = fc.record({
  /** Time elapsed since the previous call. */
  advance: fc.integer({ min: 0, max: 300 }),
  count: fc.integer({ min: 1, max: 30 }),
});

describe("InputEngine timestamps", () => {
  it("transmits every submission with its original capture timestamp", () => {
    fc.assert(
      fc.property(
        fc.array(stepArb, { minLength: 1, maxLength: 20 }),
        fc.integer({ min: 0, max: 1_000_000 }),
        fc.nat(),
        (steps, startNow, seed) => {
          const sent: InputSubmission[] = [];
          const engine = new InputEngine((s) => {
            sent.push(s);
            return true;
          });
          const captured = new Map<InputSubmission, number>();
          let now = startNow;
          let n = 0;
          let wake: number | null = null;
          for (const step of steps) {
            now += step.advance;
            for (let i = 0; i < step.count; i++) {
              const s = fc.sample(submissionArb(n + seed), 1)[0] as InputSubmission;
              const sub: InputSubmission = { ...s, name: `${s.name}-${n}`, timestamp: s.timestamp + n };
              n++;
              captured.set(sub, sub.timestamp);
              wake = engine.submit(sub, now).nextWakeMs;
            }
          }
          // Let the cap delay everything pending, then flush with ticks.
          for (let i = 0; i < 2000 && wake !== null; i++) {
            now += wake;
            wake = engine.tick(now).nextWakeMs;
          }
          for (const s of sent) {
            expect(Number.isInteger(s.timestamp)).toBe(true);
            expect(s.timestamp).toBe(captured.get(s));
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  it("keeps the timestamp of a submission delayed by the send cap", () => {
    const sent: InputSubmission[] = [];
    const engine = new InputEngine((s) => (sent.push(s), true));
    for (let i = 0; i < 60; i++) {
      engine.submit({ name: `e${i}`, payload: {}, kind: "discrete", timestamp: 5 + i }, 1000);
    }
    expect(sent).toHaveLength(40);
    engine.tick(2000);
    expect(sent.map((s) => s.timestamp)).toEqual(Array.from({ length: 60 }, (_, i) => 5 + i));
  });
});
