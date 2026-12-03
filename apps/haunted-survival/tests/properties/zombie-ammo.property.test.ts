import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CONFIG, createGame, fire, reload, setPaused, startGame, step } from "../../src/game/logic";
import { mulberry32 } from "../../src/game/rng";

type Action =
  | { kind: "fire" }
  | { kind: "reload" }
  | { kind: "step"; dt: number }
  | { kind: "pause"; paused: boolean };

const action: fc.Arbitrary<Action> = fc.oneof(
  { weight: 5, arbitrary: fc.constant<Action>({ kind: "fire" }) },
  { weight: 1, arbitrary: fc.constant<Action>({ kind: "reload" }) },
  { weight: 4, arbitrary: fc.double({ min: 0, max: 0.6, noNaN: true }).map<Action>((dt) => ({ kind: "step", dt })) },
  { weight: 1, arbitrary: fc.boolean().map<Action>((paused) => ({ kind: "pause", paused })) },
);

// Feature: zombie-survival-game, Property 4: Ammo invariant
// **Validates: Requirements 6.1, 6.9, 6.10, 6.11, 6.12**
describe("Property 4: Ammo invariant", () => {
  it("keeps the magazine in 0..8, charges one round per shot and completes reloads at 1.3 s", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 2 ** 31 - 1 }), fc.array(action, { maxLength: 150 }), (seed, actions) => {
        const random = mulberry32(seed);
        const state = createGame();
        startGame(state);
        // Seconds of stepped time since the current reload began, or null when not reloading.
        let elapsed: number | null = null;

        for (const a of actions) {
          const ammoBefore = state.ammo;
          const reloadingBefore = state.reloadLeft > 0;
          let events;
          let stepped = 0;
          if (a.kind === "fire") events = fire(state);
          else if (a.kind === "reload") events = reload(state);
          else if (a.kind === "step") {
            events = step(state, a.dt, random);
            if (!state.paused && a.dt > 0 && (state.phase === "playing" || events.length > 0 || reloadingBefore)) {
              stepped = a.dt;
            }
          } else {
            setPaused(state, a.paused);
            events = [];
          }

          expect(Number.isInteger(state.ammo)).toBe(true);
          expect(state.ammo).toBeGreaterThanOrEqual(0);
          expect(state.ammo).toBeLessThanOrEqual(CONFIG.magazine);

          const shots = events.filter((e) => e.type === "shot").length;
          expect(shots).toBeLessThanOrEqual(1);
          if (shots === 1) {
            expect(state.ammo).toBe(ammoBefore - 1);
            expect(ammoBefore).toBeGreaterThan(0);
          } else if (a.kind === "fire" || a.kind === "reload" || a.kind === "pause") {
            expect(state.ammo).toBe(ammoBefore);
          }

          // An empty magazine always has a reload running.
          if (state.ammo === 0) expect(state.reloadLeft).toBeGreaterThan(0);

          // Reload timing, measured in stepped time.
          if (!reloadingBefore && state.reloadLeft > 0) elapsed = 0;
          if (elapsed !== null && reloadingBefore) elapsed += stepped;
          if (elapsed !== null) {
            if (state.reloadLeft > 0) {
              expect(elapsed).toBeLessThan(CONFIG.reloadTime + 1e-9);
            } else {
              expect(state.ammo).toBe(CONFIG.magazine);
              elapsed = null;
            }
          }
        }
      }),
      { numRuns: 200 },
    );
  });
});
