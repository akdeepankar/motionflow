import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  ZOMBIE_KINDS,
  RADAR_LABEL,
  createGame,
  radarTargets,
  speedCap,
  startGame,
  step,
  type ZombieKind,
} from "../../src/game/logic";

// Feature: zombie-survival-game, Property 15: Zombie variety
// **Validates: every wave mixes grey and red zombie kinds, and each kind keeps its own stats**
const STATS: Record<ZombieKind, { hp: number; radius: number; height: number }> = {
  walker: { hp: 2, radius: 0.55, height: 1.9 },
  brute: { hp: 5, radius: 0.85, height: 2.4 },
  soldier: { hp: 4, radius: 0.6, height: 2.0 },
  runner: { hp: 1, radius: 0.5, height: 1.78 },
  stalker: { hp: 3, radius: 0.6, height: 2.1 },
  bloater: { hp: 8, radius: 1.0, height: 2.75 },
};
const RED: readonly ZombieKind[] = ["runner", "stalker", "bloater"];

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Spawns a whole wave with a player who cannot die, and returns every zombie that appeared, in order. */
function spawnWave(wave: number, seed: number) {
  const s = createGame();
  startGame(s);
  s.health = 1e9;
  s.wave = wave;
  s.toSpawn = 4 + 2 * wave;
  s.spawnIn = 0;
  const random = seeded(seed);
  const seen = new Map<number, ReturnType<typeof createGame>["zombies"][number]>();
  for (let i = 0; i < 3000 && s.toSpawn > 0; i++) {
    step(s, 0.05, random);
    for (const z of s.zombies) if (!seen.has(z.id)) seen.set(z.id, { ...z });
    // Take them off the field as they appear, so the 12-alive cap never holds a wave back.
    s.zombies = [];
  }
  return [...seen.values()];
}

describe("Property 15: Zombie variety", () => {
  it("every wave opens with a grey walker and then a red zombie, so kinds are always mixed", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 12 }), fc.integer({ min: 0, max: 2 ** 31 }), (wave, seed) => {
        const zombies = spawnWave(wave, seed);
        expect(zombies.length).toBe(4 + 2 * wave);
        expect(zombies[0]!.kind).toBe("walker");
        expect(RED).toContain(zombies[1]!.kind);
        expect(new Set(zombies.map((z) => z.kind)).size).toBeGreaterThanOrEqual(2);
      }),
      { numRuns: 100 },
    );
  });

  it("gives each kind its own health and size, and keeps its speed under its cap", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 30 }), fc.integer({ min: 0, max: 2 ** 31 }), (wave, seed) => {
        for (const z of spawnWave(wave, seed)) {
          expect(ZOMBIE_KINDS).toContain(z.kind);
          expect({ hp: z.maxHp, radius: z.radius, height: z.height }).toEqual(STATS[z.kind]);
          expect(z.speed).toBeGreaterThan(0);
          expect(z.speed).toBeLessThanOrEqual(speedCap(z.kind) + 1e-9);
        }
      }),
      { numRuns: 100 },
    );
  });

  it("shows the bloaters only from wave 2 and the brutes only from wave 3", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 31 }), (seed) => {
        const first = spawnWave(1, seed).map((z) => z.kind);
        expect(first).not.toContain("bloater");
        expect(first).not.toContain("brute");
        expect(spawnWave(2, seed).map((z) => z.kind)).not.toContain("brute");
      }),
      { numRuns: 100 },
    );
  });

  it("shows the soldiers only from wave 2, and every wave from 2 can have one", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 31 }), (seed) => {
        expect(spawnWave(1, seed).map((z) => z.kind)).not.toContain("soldier");
      }),
      { numRuns: 100 },
    );
    const seen = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) for (const z of spawnWave(8, seed)) seen.add(z.kind);
    expect(seen.has("soldier")).toBe(true);
  });
  it("labels the radar blip of every kind except the walker", () => {
    const s = createGame();
    startGame(s);
    s.zombies = ZOMBIE_KINDS.map((kind, i) => ({
      id: i,
      kind,
      x: i + 1,
      y: 1,
      hp: 1,
      maxHp: 1,
      speed: 1,
      radius: 0.5,
      height: 1.8,
      attackIn: 0,
      flash: 0,
      dying: null,
      walk: 0,
    }));
    const labels = radarTargets(s).map((t) => t.label);
    expect(labels).toEqual(ZOMBIE_KINDS.map((k) => RADAR_LABEL[k]));
    expect(new Set(labels.filter(Boolean)).size).toBe(ZOMBIE_KINDS.length - 1);
  });
});
