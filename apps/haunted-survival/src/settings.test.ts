import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  loadSettings,
  normalizeSensitivity,
  parseSettings,
  printSettings,
  saveSettings,
} from "./settings";

describe("settings defaults", () => {
  it("has the documented defaults", () => {
    expect(DEFAULT_SETTINGS).toEqual({
      sensitivity: 1,
      invertYaw: false,
      invertPitch: false,
      sound: true,
      haptics: true,
      reducedEffects: false,
      best: 0,
    });
  });

  it("returns defaults for missing, empty or corrupt text", () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("")).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("{not json")).toEqual(DEFAULT_SETTINGS);
  });

  it("keeps `best` and fills new fields for an old-format object", () => {
    const old = JSON.stringify({ sensitivity: 1.5, invertYaw: true, invertPitch: false, best: 420 });
    expect(parseSettings(old)).toEqual({
      sensitivity: 1.5,
      invertYaw: true,
      invertPitch: false,
      sound: true,
      haptics: true,
      reducedEffects: false,
      best: 420,
    });
  });

  it("round-trips through printSettings", () => {
    const s = { ...DEFAULT_SETTINGS, sound: false, best: 7 };
    expect(parseSettings(printSettings(s))).toEqual(s);
  });
});

describe("normalizeSensitivity", () => {
  it.each([
    [0.1, 1.2, 0.3],
    [0, 1.2, 0.3],
    [5, 1.2, 3],
    [1.04, 1.2, 1],
    [1.05, 1.2, 1.1],
    [Number.NaN, 1.2, 1.2],
    [Number.POSITIVE_INFINITY, 1.2, 1.2],
  ])("normalizes %s with previous %s to %s", (value, previous, expected) => {
    expect(normalizeSensitivity(value, previous)).toBe(expected);
  });
});

describe("storage failures", () => {
  it("loads defaults when storage is missing", () => {
    expect(loadSettings(undefined)).toEqual(DEFAULT_SETTINGS);
  });

  it("loads defaults when getItem throws", () => {
    const storage = {
      getItem: () => {
        throw new Error("denied");
      },
    };
    expect(loadSettings(storage)).toEqual(DEFAULT_SETTINGS);
  });

  it("does not throw when setItem throws or storage is missing", () => {
    const storage = {
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(() => saveSettings(DEFAULT_SETTINGS, storage)).not.toThrow();
    expect(() => saveSettings(DEFAULT_SETTINGS, undefined)).not.toThrow();
  });
});
