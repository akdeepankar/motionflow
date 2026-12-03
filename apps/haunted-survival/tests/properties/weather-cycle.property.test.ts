import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { LOOKS, WEATHER_CYCLE, weatherForWave } from "../../src/game/weather";

// Feature: zombie-survival-game, Property 14: Weather cycle by wave
// **Validates: the wave weather cycle (day, rain, night, repeat)**
describe("Property 14: Weather cycle by wave", () => {
  it("starts with day, then rain, then night", () => {
    expect([1, 2, 3].map(weatherForWave)).toEqual(["day", "rain", "night"]);
  });

  it("treats the lobby and bad values as a clear day", () => {
    for (const w of [0, -3, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(weatherForWave(w)).toBe("day");
    }
  });

  it("repeats every three waves and always gives a known weather", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 100000 }), (wave) => {
        expect(weatherForWave(wave + 3)).toBe(weatherForWave(wave));
        expect(WEATHER_CYCLE).toContain(weatherForWave(wave));
        expect(LOOKS[weatherForWave(wave)]).toBeDefined();
      }),
    );
  });

  it("only rain has rain, only night has a moon and stars", () => {
    expect(LOOKS.rain.rain).toBeGreaterThan(0);
    expect(LOOKS.day.rain).toBe(0);
    expect(LOOKS.night.rain).toBe(0);
    expect(LOOKS.night.moonVis).toBe(1);
    expect(LOOKS.night.stars).toBe(1);
    expect(LOOKS.day.moonVis + LOOKS.rain.moonVis).toBe(0);
    expect(LOOKS.day.stars + LOOKS.rain.stars).toBe(0);
  });
});
