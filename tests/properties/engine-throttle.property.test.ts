import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { InputEngine } from "../../packages/core/src/internal/input-engine";

// Feature: controller-input-modes, Property 13: Adaptive throttling after `rate_limited`
// **Validates: Requirements 10.5, 10.6**

const THROTTLE_MS = 2000;

/**
 * Submits one continuous value per millisecond for a single name, calls
 * `onRateLimited` at the given times (before the submit of that millisecond)
 * and returns the transmit times.
 */
function run(intervalMs: number, errors: number[], duration: number): number[] {
  const sent: number[] = [];
  let clock = 0;
  const engine = new InputEngine(() => {
    sent.push(clock);
    return true;
  });
  const errorSet = new Set(errors);
  for (clock = 0; clock <= duration; clock++) {
    if (errorSet.has(clock)) engine.onRateLimited(clock);
    engine.submit(
      { name: "m", payload: {}, kind: "continuous", timestamp: clock, intervalMs },
      clock,
    );
  }
  return sent;
}

const scenarioArb = fc.record({
  // At 30 ms or more the 40 per second cap never binds, so only throttling shapes the spacing.
  intervalMs: fc.integer({ min: 30, max: 120 }),
  errors: fc.uniqueArray(fc.integer({ min: 0, max: 5000 }), { maxLength: 6 }),
  duration: fc.integer({ min: 3000, max: 9000 }),
});

describe("Property 13: adaptive throttling after rate_limited", () => {
  it("spacing is the interval outside windows, at most double inside, and restored after 2000 ms", () => {
    fc.assert(
      fc.property(scenarioArb, ({ intervalMs, errors, duration }) => {
        const sent = run(intervalMs, errors, duration);
        for (let i = 1; i < sent.length; i++) {
          const t1 = sent[i - 1] as number;
          const t2 = sent[i] as number;
          const gap = t2 - t1;
          // Never below the configured spacing, never above the halved rate.
          expect(gap).toBeGreaterThanOrEqual(intervalMs);
          expect(gap).toBeLessThanOrEqual(2 * intervalMs);
          // Inside a window started by the latest error the spacing is doubled (never more).
          const windowActive = errors.some((e) => e <= t2 && t2 < e + THROTTLE_MS);
          if (windowActive) expect(gap).toBe(2 * intervalMs);
          // No window reaching past the earliest allowed send: configured spacing is restored.
          const affected = errors.some((e) => e <= t2 && e + THROTTLE_MS > t1 + intervalMs);
          if (!affected) expect(gap).toBe(intervalMs);
        }
      }),
    );
  });

  it("a repeated error restarts the window and does not stack", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 30, max: 120 }),
        fc.integer({ min: 1, max: 1999 }),
        (intervalMs, delta) => {
          const first = 100;
          const second = first + delta;
          const sent = run(intervalMs, [first, second], second + THROTTLE_MS + 500);
          const inWindow = sent.filter((t) => t > second && t < second + THROTTLE_MS);
          for (let i = 1; i < inWindow.length; i++) {
            expect((inWindow[i] as number) - (inWindow[i - 1] as number)).toBe(2 * intervalMs);
          }
          const after = sent.filter((t) => t >= second + THROTTLE_MS + intervalMs * 2);
          for (let i = 1; i < after.length; i++) {
            expect((after[i] as number) - (after[i - 1] as number)).toBe(intervalMs);
          }
          // The window is long enough to be observed.
          expect(inWindow.length).toBeGreaterThan(1);
        },
      ),
    );
  });
});
