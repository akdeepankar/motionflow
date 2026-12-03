import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CONFIG, createGame, fire, startGame, type GameState, type Zombie } from "../../src/game/logic";

// Feature: zombie-survival-game, Property 3: Hit detection
// **Validates: Requirements 6.3, 6.4, 6.5**

const zombie = fc.record({
  // Offset from the aim direction in degrees. Mostly near the aim line so hits are common.
  offset: fc.oneof(fc.double({ min: -3, max: 3, noNaN: true }), fc.double({ min: -180, max: 180, noNaN: true })),
  dist: fc.double({ min: 1.6, max: 40, noNaN: true }),
  kind: fc.constantFrom("walker" as const, "brute" as const),
  hp: fc.integer({ min: 1, max: 6 }),
  dying: fc.oneof(fc.constant(null), fc.double({ min: 0.1, max: 0.9, noNaN: true })),
});

const scenario = fc.record({
  yaw: fc.double({ min: 0, max: 359.999, noNaN: true }),
  pitch: fc.double({ min: -CONFIG.maxPitch, max: CONFIG.maxPitch, noNaN: true }),
  zombies: fc.array(zombie, { minLength: 0, maxLength: 8 }),
});

const rad = (d: number) => (d * Math.PI) / 180;

/** Reference model using vector projections instead of angle arithmetic. */
function expected(state: GameState): { id: number; headshot: boolean } | null {
  const fx = Math.sin(rad(state.yaw));
  const fy = Math.cos(rad(state.yaw));
  const tanP = Math.tan(rad(state.pitch));
  let best: { id: number; forward: number; headshot: boolean } | null = null;
  for (const z of state.zombies) {
    if (z.dying !== null) continue;
    const forward = z.x * fx + z.y * fy;
    if (forward <= 0) continue; // bearing 90 degrees or more away
    const lateral = Math.abs(z.x * fy - z.y * fx);
    if (lateral > z.radius) continue;
    const height = CONFIG.eyeHeight + forward * tanP;
    if (height < 0 || height > z.height) continue;
    if (!best || forward < best.forward) {
      best = { id: z.id, forward, headshot: height >= z.height * CONFIG.headFraction };
    }
  }
  return best && { id: best.id, headshot: best.headshot };
}

describe("Property 3: Hit detection", () => {
  it("hits exactly the nearest eligible zombie with the right damage and changes nothing else", () => {
    let hits = 0;
    let misses = 0;
    fc.assert(
      fc.property(scenario, (sc) => {
        const state = createGame();
        startGame(state);
        state.yaw = sc.yaw;
        state.pitch = sc.pitch;
        const maxHp = { walker: 2, brute: 5 };
        const sizes = { walker: { radius: 0.55, height: 1.9 }, brute: { radius: 0.85, height: 2.4 } };
        state.zombies = sc.zombies.map((s, i): Zombie => {
          const bearing = rad(sc.yaw + s.offset);
          return {
            id: i + 1,
            kind: s.kind,
            x: Math.sin(bearing) * s.dist,
            y: Math.cos(bearing) * s.dist,
            hp: s.hp,
            maxHp: maxHp[s.kind],
            speed: 1,
            radius: sizes[s.kind].radius,
            height: sizes[s.kind].height,
            attackIn: 1,
            flash: 0,
            dying: s.dying,
            walk: 0,
          };
        });
        const before = structuredClone(state.zombies);
        const want = expected(state);

        fire(state);

        if (!want) {
          misses++;
          expect(state.zombies).toEqual(before);
          return;
        }
        hits++;
        const damage = want.headshot ? 2 : 1;
        state.zombies.forEach((z, i) => {
          const was = before[i]!;
          if (was.id === want.id) {
            expect(z.hp).toBe(was.hp - damage);
            expect(z.x).toBe(was.x);
            expect(z.y).toBe(was.y);
            expect(z.dying === null).toBe(z.hp > 0);
          } else {
            expect(z).toEqual(was);
          }
        });
      }),
      { numRuns: 300 },
    );
    // The generator must exercise both outcomes.
    expect(hits).toBeGreaterThan(0);
    expect(misses).toBeGreaterThan(0);
  });

  it("is a hit with 2 damage on a headshot and 1 otherwise for a known layout", () => {
    const state = createGame();
    startGame(state);
    const mk = (id: number, y: number): Zombie => ({
      id, kind: "walker", x: 0, y, hp: 5, maxHp: 5, speed: 1, radius: 0.55, height: 1.9,
      attackIn: 1, flash: 0, dying: null, walk: 0,
    });
    state.zombies = [mk(1, 10), mk(2, 5)];
    state.pitch = 0; // eye height 1.2 < 0.78 * 1.9 = 1.482, body shot
    fire(state);
    expect(state.zombies.map((z) => z.hp)).toEqual([5, 4]);
  });
});
