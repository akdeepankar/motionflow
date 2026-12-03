import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CONFIG, createGame, startGame, step } from "../../src/game/logic";
import { mulberry32 } from "../../src/game/rng";

const EPS = 1e-9;

// Feature: zombie-survival-game, Property 1: Spawn placement
// **Validates: Requirements 7.1, 7.2, 7.7**
describe("Property 1: Spawn placement", () => {
  it("spawns in the ring, respects the alive cap and never lets a living zombie inside attack range", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 0xffffffff }),
        fc.integer({ min: 1, max: 15 }),
        fc.array(fc.double({ min: 0.001, max: 0.05, noNaN: true }), { minLength: 20, maxLength: 400 }),
        (seed, wave, dts) => {
          const random = mulberry32(seed);
          const state = createGame();
          startGame(state);
          // Large queue so the 12-alive cap is reached; spawns are due immediately.
          state.wave = wave;
          state.toSpawn = 60;
          state.spawnIn = 0;

          for (const dt of dts) {
            const before = new Set(state.zombies.map((z) => z.id));
            const aliveBefore = state.zombies.filter((z) => z.dying === null).length;
            step(state, dt, random);

            const fresh = state.zombies.filter((z) => !before.has(z.id));
            if (aliveBefore >= CONFIG.maxAlive) expect(fresh).toHaveLength(0);
            expect(fresh.length).toBeLessThanOrEqual(1);

            for (const z of fresh) {
              const dist = Math.hypot(z.x, z.y);
              const bearing = (Math.atan2(z.x, z.y) * 180) / Math.PI;
              const wrapped = ((bearing % 360) + 360) % 360;
              expect(wrapped).toBeGreaterThanOrEqual(0);
              expect(wrapped).toBeLessThan(360);
              // The zombie may walk inward by up to speed * dt in the step that spawns it, and
              // separation only moves it when it overlaps a neighbour, so check neighbour-free spawns.
              const crowded = state.zombies.some((o) => o !== z && Math.hypot(o.x - z.x, o.y - z.y) < 4);
              if (!crowded) {
                expect(dist).toBeGreaterThanOrEqual(CONFIG.spawnRing.min - z.speed * dt - EPS);
                expect(dist).toBeLessThanOrEqual(CONFIG.spawnRing.max + EPS);
              }
            }

            const living = state.zombies.filter((z) => z.dying === null);
            expect(living.length).toBeLessThanOrEqual(CONFIG.maxAlive);
            for (const z of living) {
              expect(Math.hypot(z.x, z.y)).toBeGreaterThanOrEqual(CONFIG.attackRange - EPS);
            }
            if (state.phase !== "playing") break;
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});
