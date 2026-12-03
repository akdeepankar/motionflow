import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parseSettings, printSettings, type Settings } from "../../src/settings";

const settingsArb: fc.Arbitrary<Settings> = fc.record({
  sensitivity: fc.double({ min: 0.3, max: 3, noNaN: true }),
  invertYaw: fc.boolean(),
  invertPitch: fc.boolean(),
  sound: fc.boolean(),
  haptics: fc.boolean(),
  reducedEffects: fc.boolean(),
  best: fc.integer({ min: 0, max: 1e9 }),
});

// Feature: zombie-survival-game, Property 12: Settings round trip
// **Validates: Requirements 15.7, 15.9, 17.5, 17.6**
describe("Property 12: Settings round trip", () => {
  it("parseSettings(printSettings(s)) equals s for valid settings", () => {
    fc.assert(
      fc.property(settingsArb, (s) => {
        expect(parseSettings(printSettings(s))).toEqual(s);
      }),
      { numRuns: 200 },
    );
  });

  it("parseSettings never throws on arbitrary text and returns valid settings", () => {
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.fullUnicodeString(), fc.json(), fc.constant(null), fc.constant(undefined)), (text) => {
        const result = parseSettings(text);
        expect(result.sensitivity).toBeGreaterThanOrEqual(0.3);
        expect(result.sensitivity).toBeLessThanOrEqual(3);
        expect(Number.isInteger(result.best)).toBe(true);
      }),
      { numRuns: 200 },
    );
  });
});
