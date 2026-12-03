import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CONFIG, baseSpeed, createGame, spawnDelay, startGame, step, waveSize } from "../../src/game/logic";
import { mulberry32 } from "../../src/game/rng";

// Feature: zombie-survival-game, Property 7: Wave progression
// **Validates: Requirements 10.2, 10.4, 10.5, 10.6, 10.7**
describe("Property 7: Wave progression", () => {
  it("grows each wave by 2 zombies, never slows the spawn rate or exceeds the walker speed cap", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 100000 }), (n) => {
        expect(waveSize(n + 1)).toBe(waveSize(n) + 2);
        expect(baseSpeed("walker", n + 1)).toBeGreaterThanOrEqual(baseSpeed("walker", n));
        expect(baseSpeed("walker", n + 1)).toBeLessThanOrEqual(3.2);
        expect(baseSpeed("walker", n)).toBeLessThanOrEqual(3.2);
        expect(spawnDelay(n + 1)).toBeLessThanOrEqual(spawnDelay(n));
        expect(spawnDelay(n + 1)).toBeGreaterThan(0);
        expect(spawnDelay(n)).toBeGreaterThan(0);
      }),
    );
  });

  it("heals 15 (capped at 100) on clear and starts wave n + 1 on the first step reaching 3.5 s, not earlier", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 60 }),
        fc.integer({ min: 1, max: 100 }),
        fc.integer({ min: 1, max: 2 ** 31 - 1 }),
        // Multiples of 0.125 are exact in binary, so the accumulated time has no rounding error.
        fc.array(fc.integer({ min: 1, max: 8 }).map((k) => k * 0.125), { minLength: 40, maxLength: 60 }),
        (wave, health, seed, dts) => {
          const random = mulberry32(seed);
          const state = createGame();
          startGame(state);
          // A wave with nothing left to spawn and no zombies alive.
          state.wave = wave;
          state.toSpawn = 0;
          state.zombies = [];
          state.health = health;

          const clearEvents = step(state, 0.125, random);
          expect(clearEvents).toContainEqual({ type: "cleared", wave });
          expect(state.health).toBe(Math.min(100, health + 15));
          expect(state.intermission).toBe(CONFIG.intermission);
          expect(CONFIG.intermission).toBe(3.5);
          expect(state.wave).toBe(wave);

          let since = 0;
          let started = false;
          for (const dt of dts) {
            const events = step(state, dt, random);
            since += dt;
            const next = events.some((e) => e.type === "wave");
            if (since < 3.5) {
              expect(next).toBe(false);
              expect(state.wave).toBe(wave);
            } else {
              expect(events).toContainEqual({ type: "wave", wave: wave + 1 });
              expect(state.wave).toBe(wave + 1);
              expect(state.toSpawn).toBe(waveSize(wave + 1));
              started = true;
              break;
            }
          }
          expect(started).toBe(true);
        },
      ),
    );
  });
});
