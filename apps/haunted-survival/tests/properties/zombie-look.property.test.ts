import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createGame, look } from "../../src/game/logic";

const delta = fc.oneof(
  fc.double({ noNaN: false, noDefaultInfinity: false }),
  fc.double({ min: -1e6, max: 1e6, noNaN: true }),
  fc.constantFrom(NaN, Infinity, -Infinity, 1e308, -1e308, Number.MAX_VALUE, -Number.MAX_VALUE, -1e-20, 0),
);

// Feature: zombie-survival-game, Property 2: Look bounds
// **Validates: Requirements 3.5, 3.6, 3.7, 17.2**
describe("Property 2: Look bounds", () => {
  it("keeps yaw in [0, 360) and pitch in [-35, 35], ignoring non-finite values per axis", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 360, noNaN: true, maxExcluded: true }),
        fc.double({ min: -35, max: 35, noNaN: true }),
        fc.array(fc.tuple(delta, delta), { maxLength: 40 }),
        (yaw0, pitch0, moves) => {
          const state = createGame();
          state.yaw = yaw0;
          state.pitch = pitch0;
          for (const [dyaw, dpitch] of moves) {
            const before = { yaw: state.yaw, pitch: state.pitch };
            look(state, dyaw, dpitch);
            expect(Number.isFinite(state.yaw)).toBe(true);
            expect(Number.isFinite(state.pitch)).toBe(true);
            expect(state.yaw).toBeGreaterThanOrEqual(0);
            expect(state.yaw).toBeLessThan(360);
            expect(state.pitch).toBeGreaterThanOrEqual(-35);
            expect(state.pitch).toBeLessThanOrEqual(35);
            if (!Number.isFinite(dyaw)) expect(state.yaw).toBe(before.yaw);
            if (!Number.isFinite(dpitch)) expect(state.pitch).toBe(before.pitch);
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});
