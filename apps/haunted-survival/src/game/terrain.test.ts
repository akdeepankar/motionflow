import { describe, expect, it } from "vitest";
import { BED_LEVEL, WATER_LEVEL, chunkRandom, groundHeight, groundNormal, inWater, riverCentre } from "./terrain";

describe("terrain", () => {
  it("is deterministic and finite far from the start", () => {
    for (const [x, z] of [[0, 0], [1234.5, -987.1], [-50000, 80000]] as const) {
      const h = groundHeight(x, z);
      expect(Number.isFinite(h)).toBe(true);
      expect(groundHeight(x, z)).toBe(h);
    }
  });

  it("has hills: it is not flat, and varies by several metres", () => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let x = -400; x <= 400; x += 7) {
      for (let z = -400; z <= 400; z += 7) {
        const h = groundHeight(x, z);
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
    }
    expect(hi - lo).toBeGreaterThan(8);
  });

  it("has a river that is under water along its centre and dry well away from it", () => {
    for (const z of [-900, -300, 0, 250, 1200]) {
      const c = riverCentre(z);
      expect(groundHeight(c, z)).toBeLessThan(WATER_LEVEL);
      expect(groundHeight(c, z)).toBeGreaterThanOrEqual(BED_LEVEL - 0.4);
      expect(inWater(c, z)).toBe(true);
      expect(inWater(c + 40, z)).toBe(false);
    }
  });

  it("has unit normals", () => {
    const [x, y, z] = groundNormal(12, -30);
    expect(Math.hypot(x, y, z)).toBeCloseTo(1, 6);
    expect(y).toBeGreaterThan(0);
  });

  it("gives the same random numbers for the same chunk", () => {
    const a = chunkRandom(3, -4, 1);
    const b = chunkRandom(3, -4, 1);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(chunkRandom(3, -4, 2)()).not.toBe(chunkRandom(3, -4, 1)());
  });
});
