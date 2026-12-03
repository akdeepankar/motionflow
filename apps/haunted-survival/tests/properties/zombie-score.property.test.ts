import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CONFIG, createGame, fire, startGame, type Zombie } from "../../src/game/logic";

// Feature: zombie-survival-game, Property 6: Scoring monotonicity
// **Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.5, 9.6**

const SPECS = {
  walker: { hp: 2, radius: 0.55, height: 1.9, points: 100 },
  brute: { hp: 5, radius: 0.85, height: 2.4, points: 300 },
};

const scenario = fc.record({
  yaw: fc.double({ min: 0, max: 359.999, noNaN: true }),
  zombies: fc.array(
    fc.record({
      kind: fc.constantFrom("walker" as const, "brute" as const),
      dist: fc.double({ min: 2, max: 30, noNaN: true }),
      hp: fc.integer({ min: 1, max: 5 }),
    }),
    { minLength: 1, maxLength: 6 },
  ),
  // One pitch per shot, so the hit height (head or body) varies.
  // Either a random pitch, or a pitch aimed at a fraction of one zombie's height (head or body).
  shots: fc.array(
    fc.oneof(
      fc.record({ pitch: fc.double({ min: -CONFIG.maxPitch, max: CONFIG.maxPitch, noNaN: true }) }),
      fc.record({
        aimAt: fc.nat({ max: 5 }),
        frac: fc.double({ min: 0.3, max: 0.99, noNaN: true }),
      }),
    ),
    { minLength: 1, maxLength: 30 },
  ),
});

describe("Property 6: Scoring monotonicity", () => {
  it("score, kills and headshots never decrease and change by exactly the Requirement 9 amounts", () => {
    let nonLethal = 0;
    let kills = 0;
    let headKills = 0;
    fc.assert(
      fc.property(scenario, (sc) => {
        const state = createGame();
        startGame(state);
        state.yaw = sc.yaw;
        const bearing = (sc.yaw * Math.PI) / 180;
        state.zombies = sc.zombies.map((s, i): Zombie => {
          const spec = SPECS[s.kind];
          return {
            id: i + 1,
            kind: s.kind,
            x: Math.sin(bearing) * s.dist,
            y: Math.cos(bearing) * s.dist,
            hp: Math.min(s.hp, spec.hp),
            maxHp: spec.hp,
            speed: 1,
            radius: spec.radius,
            height: spec.height,
            attackIn: 1,
            flash: 0,
            dying: null,
            walk: 0,
          };
        });
        const killedIds = new Set<number>();

        for (const shot of sc.shots) {
          let pitch: number;
          if ("pitch" in shot) {
            pitch = shot.pitch;
          } else {
            const z = state.zombies[shot.aimAt % state.zombies.length]!;
            const rise = shot.frac * z.height - CONFIG.eyeHeight;
            pitch = Math.max(
              -CONFIG.maxPitch,
              Math.min(CONFIG.maxPitch, (Math.atan2(rise, Math.hypot(z.x, z.y)) * 180) / Math.PI),
            );
          }
          // Make each shot independent of weapon state; only scoring is under test.
          state.cooldown = 0;
          state.reloadLeft = 0;
          state.ammo = CONFIG.magazine;
          state.pitch = pitch;

          // Reference: nearest living zombie on the aim line, hit at the pitch-dependent height.
          const tanP = Math.tan((pitch * Math.PI) / 180);
          let target: { z: Zombie; forward: number; headshot: boolean } | null = null;
          for (const z of state.zombies) {
            if (z.dying !== null) continue;
            const forward = Math.hypot(z.x, z.y);
            const height = CONFIG.eyeHeight + forward * tanP;
            if (height < 0 || height > z.height) continue;
            if (!target || forward < target.forward) {
              target = { z, forward, headshot: height >= z.height * CONFIG.headFraction };
            }
          }

          const before = { score: state.score, kills: state.kills, headshots: state.headshots };
          const hpBefore = target?.z.hp ?? 0;
          fire(state);

          expect(state.score).toBeGreaterThanOrEqual(before.score);
          expect(state.kills).toBeGreaterThanOrEqual(before.kills);
          expect(state.headshots).toBeGreaterThanOrEqual(before.headshots);

          if (!target) {
            expect(state.score).toBe(before.score);
            expect(state.kills).toBe(before.kills);
            expect(state.headshots).toBe(before.headshots);
            continue;
          }
          const lethal = hpBefore - (target.headshot ? 2 : 1) <= 0;
          if (!lethal) {
            nonLethal++;
            expect(state.score - before.score).toBe(10);
            expect(state.kills).toBe(before.kills);
            expect(state.headshots).toBe(before.headshots);
          } else {
            kills++;
            const id = target.z.id;
            expect(killedIds.has(id)).toBe(false); // a zombie is killed once
            killedIds.add(id);
            const points = SPECS[target.z.kind].points + (target.headshot ? 50 : 0);
            expect(state.score - before.score).toBe(points);
            expect(state.kills - before.kills).toBe(1);
            expect(state.headshots - before.headshots).toBe(target.headshot ? 1 : 0);
            if (target.headshot) headKills++;
          }
        }
        expect(state.kills).toBe(killedIds.size);
      }),
      { numRuns: 200 },
    );
    // The generator must exercise each outcome.
    expect(nonLethal).toBeGreaterThan(0);
    expect(kills).toBeGreaterThan(0);
    expect(headKills).toBeGreaterThan(0);
  });
});
