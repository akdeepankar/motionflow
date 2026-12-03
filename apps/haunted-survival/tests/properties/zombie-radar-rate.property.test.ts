import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createRadarTimer } from "../../src/radar";

// Feature: zombie-survival-game, Property 9: Radar rate
// **Validates: Requirements 11.1, 11.8**

const DT_CAP = 0.05;
const EPS = 1e-9;

interface Frame {
  rawDt: number;
  playing: boolean;
}

const frameArb: fc.Arbitrary<Frame> = fc.record({
  // Raw dt can exceed the cap (GameSession clamps it to [0, 0.05]).
  rawDt: fc.double({ min: 0, max: 0.2, noNaN: true }),
  // Phase leaves "playing" in runs, so a weighted boolean is enough.
  playing: fc.boolean(),
});

describe("Property 9: Radar rate", () => {
  it("keeps 0.1 s <= gap < 0.15 s, at most 10 per second, and nothing after the Phase leaves playing", () => {
    fc.assert(
      fc.property(fc.array(frameArb, { minLength: 1, maxLength: 400 }), (frames) => {
        const timer = createRadarTimer();
        let now = 0;
        let lastTickAt: number | null = null; // within the current playing stretch
        let sinceReset = 0; // time accumulated since the last reset or tick
        const ticks: number[] = [];

        for (const frame of frames) {
          const dt = Math.min(Math.max(frame.rawDt, 0), DT_CAP);
          now += dt;
          if (!frame.playing) {
            timer.reset();
            lastTickAt = null;
            sinceReset = 0;
            // No update is produced while the Phase is not playing.
            continue;
          }
          sinceReset += dt;
          const fired = timer.tick(dt);
          if (fired) {
            // Nothing fires before enough time has accumulated (also after a reset).
            expect(sinceReset).toBeGreaterThanOrEqual(0.1 - EPS);
            if (lastTickAt !== null) {
              const gap = now - lastTickAt;
              expect(gap).toBeGreaterThanOrEqual(0.1 - EPS);
              expect(gap).toBeLessThan(0.15 + EPS);
            }
            lastTickAt = now;
            sinceReset = 0;
            ticks.push(now);
          } else {
            // Not firing means less than one period has accumulated.
            expect(sinceReset).toBeLessThan(0.1 + EPS);
          }
        }

        // At most 10 updates in any window of 1 second.
        for (let i = 0; i < ticks.length; i++) {
          let count = 0;
          for (let j = i; j < ticks.length && ticks[j]! < ticks[i]! + 1 - EPS; j++) count++;
          expect(count).toBeLessThanOrEqual(10);
        }
      }),
      { numRuns: 200 },
    );
  });

  it("does not fire right after reset until 0.1 s has accumulated", () => {
    const timer = createRadarTimer();
    expect(timer.tick(0.05)).toBe(false);
    timer.reset();
    expect(timer.tick(0.05)).toBe(false);
    expect(timer.tick(0.05)).toBe(true);
  });
});
