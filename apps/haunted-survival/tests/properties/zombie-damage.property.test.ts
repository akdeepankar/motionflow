import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CONFIG, createGame, startGame, step, type ZombieKind } from "../../src/game/logic";
import { mulberry32 } from "../../src/game/rng";

const seeds = fc.integer({ min: 1, max: 2 ** 31 - 1 });
const dts = fc.array(fc.double({ min: 0.01, max: 0.6, noNaN: true }), { minLength: 1, maxLength: 400 });

// Feature: zombie-survival-game, Property 5: Damage invariant
// **Validates: Requirements 8.5, 8.6, 8.7, 10.8**
describe("Property 5: Damage invariant", () => {
  it("keeps health in 0..100, applies hurt events of 10 or 20 and sets over exactly when health is 0", () => {
    fc.assert(
      fc.property(seeds, dts, (seed, steps) => {
        const random = mulberry32(seed);
        const state = createGame();
        startGame(state);

        for (const dt of steps) {
          const before = state.health;
          const events = step(state, dt, random);

          expect(state.health).toBeGreaterThanOrEqual(0);
          expect(state.health).toBeLessThanOrEqual(100);
          expect(state.phase === "over").toBe(state.health === 0);

          // Replay the health arithmetic from the events: heal on clear, then each hit.
          let expected = before;
          if (events.some((e) => e.type === "cleared")) expected = Math.min(100, expected + CONFIG.clearHeal);
          for (const e of events) {
            if (e.type === "hurt") {
              expect([10, 20]).toContain(e.damage);
              expected = Math.max(0, expected - e.damage);
            }
          }
          expect(state.health).toBe(expected);

          if (state.phase === "over") {
            expect(events.filter((e) => e.type === "over")).toHaveLength(1);
            break;
          }
        }
      }),
      { numRuns: 100 },
    );
  });

  it("deals 10 per walker hit and 20 per brute hit", () => {
    fc.assert(
      fc.property(fc.constantFrom<ZombieKind>("walker", "brute"), seeds, (kind, seed) => {
        const random = mulberry32(seed);
        const state = createGame();
        startGame(state);
        // Spawn exactly one zombie, then put it at the attack range.
        state.toSpawn = 1;
        state.spawnIn = 0;
        step(state, 0.01, random);
        expect(state.zombies).toHaveLength(1);
        const z = state.zombies[0]!;
        z.kind = kind;
        z.x = 0;
        z.y = CONFIG.attackRange;
        z.attackIn = 0.1;
        const before = state.health;
        const events = step(state, 0.2, random);
        const damage = kind === "walker" ? 10 : 20;
        expect(events.filter((e) => e.type === "hurt")).toEqual([{ type: "hurt", damage }]);
        expect(state.health).toBe(before - damage);
      }),
      { numRuns: 100 },
    );
  });

  it("leaves the state unchanged when stepping after the game is over", () => {
    fc.assert(
      fc.property(seeds, dts, (seed, steps) => {
        const random = mulberry32(seed);
        const state = createGame();
        startGame(state);
        state.health = 0;
        state.phase = "over";
        const snapshot = structuredClone(state);
        for (const dt of steps) {
          expect(step(state, dt, random)).toEqual([]);
          expect(state).toEqual(snapshot);
        }
      }),
      { numRuns: 100 },
    );
  });
});
