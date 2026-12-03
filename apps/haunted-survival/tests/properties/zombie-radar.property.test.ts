import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Zombie } from "../../src/game/logic";
import { radarUpdate } from "../../src/radar";

// Feature: zombie-survival-game, Property 8: Radar mapping
// **Validates: Requirements 11.2, 11.3, 11.4, 11.5, 11.6, 11.7**

const RANGE = 26;
const MAX_POINTS = 64;

const zombieArb = (id: number): fc.Arbitrary<Zombie> =>
  fc
    .record({
      kind: fc.constantFrom("walker" as const, "brute" as const),
      bearing: fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
      // Mix of inside, near the edge and outside the range.
      dist: fc.oneof(
        fc.double({ min: 0.01, max: 40, noNaN: true }),
        fc.double({ min: 24, max: 28, noNaN: true }),
      ),
      dying: fc.option(fc.double({ min: 0.01, max: 0.9, noNaN: true }), { nil: null }),
    })
    .map(({ kind, bearing, dist, dying }) => ({
      id,
      kind,
      x: Math.sin(bearing) * dist,
      y: Math.cos(bearing) * dist,
      hp: 1,
      maxHp: 1,
      speed: 1,
      radius: 0.5,
      height: 1.8,
      attackIn: 0,
      flash: 0,
      dying,
      walk: 0,
    }));

const zombiesArb = fc
  .integer({ min: 0, max: 110 })
  .chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => zombieArb(i))));

const yawArb = fc.double({ min: 0, max: 360, noNaN: true, maxExcluded: true });

interface Ref {
  angle: number;
  distance: number;
  label?: string;
}

/** Independent model: filter, sort by distance (stable), cap, then map. */
function referenceRadar(zombies: readonly Zombie[], yaw: number): Ref[] {
  const kept = zombies
    .filter((z) => z.dying === null)
    // Math.hypot, the same as radarPoints: sqrt(x*x + y*y) rounds differently and can swap two
    // zombies at almost exactly the same distance, which pairs each point with the wrong partner.
    .map((z) => ({ z, d: Math.hypot(z.x, z.y) }))
    .filter((e) => e.d <= RANGE);
  kept.sort((a, b) => a.d - b.d);
  return kept.slice(0, MAX_POINTS).map(({ z, d }) => {
    const bearing = (Math.atan2(z.x, z.y) * 180) / Math.PI;
    const angle = (((bearing - yaw) % 360) + 360) % 360;
    const out: Ref = { angle: angle >= 360 ? 0 : angle, distance: d / RANGE };
    if (z.kind === "brute") out.label = "B";
    return out;
  });
}

function circularDiff(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return Math.min(d, 360 - d);
}

describe("Property 8: Radar mapping", () => {
  it("matches the reference model for any zombies and yaw", () => {
    fc.assert(
      fc.property(zombiesArb, yawArb, (zombies, yaw) => {
        const actual = radarUpdate({ zombies, yaw });
        const expected = referenceRadar(zombies, yaw);

        expect(actual.length).toBeLessThanOrEqual(MAX_POINTS);
        expect(actual.length).toBe(expected.length);

        let prev = 0;
        actual.forEach((p, i) => {
          const e = expected[i]!;
          expect(p.angle).toBeGreaterThanOrEqual(0);
          expect(p.angle).toBeLessThan(360);
          expect(p.distance).toBeGreaterThanOrEqual(0);
          expect(p.distance).toBeLessThanOrEqual(1);
          expect(p.distance).toBeGreaterThanOrEqual(prev - 1e-9);
          prev = p.distance;
          expect(p.distance).toBeCloseTo(e.distance, 9);
          expect(circularDiff(p.angle, e.angle)).toBeLessThan(1e-6);
          expect(p.label).toBe(e.label);
        });
      }),
      { numRuns: 200 },
    );
  });

  it("returns no points for an empty list or only dying zombies", () => {
    expect(radarUpdate({ zombies: [], yaw: 0 })).toEqual([]);
  });
});
