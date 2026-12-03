/**
 * The weather of each wave, as pure data. Wave 1 is a clear day, wave 2 is rain, wave 3 is night
 * with a moon, and then the cycle starts again. Nothing here touches three.js or the DOM.
 */

export type Weather = "day" | "rain" | "night";

/** The order the weather follows, one step per wave. */
export const WEATHER_CYCLE: readonly Weather[] = ["day", "rain", "night"];

/** Weather for a wave number. The lobby (wave 0) and anything that is not a wave number is a clear day. */
export function weatherForWave(wave: number): Weather {
  if (!Number.isFinite(wave) || wave < 1) return "day";
  return WEATHER_CYCLE[(Math.floor(wave) - 1) % WEATHER_CYCLE.length]!;
}

/** Short line for the wave banner. */
export const WEATHER_TEXT: Record<Weather, string> = {
  day: "Clear skies",
  rain: "The rain begins",
  night: "Night falls",
};

/** Everything the scene needs to draw one kind of weather. Colors are `#rrggbb`. */
export interface Look {
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  fog: string;
  fogNear: number;
  fogFar: number;
  /** Sunlight color and strength. */
  sunColor: string;
  sun: number;
  /** Moonlight strength. */
  moon: number;
  hemiSky: string;
  hemiGround: string;
  hemi: number;
  ambientColor: string;
  ambient: number;
  /** Strength of the lamp that follows the player. */
  player: number;
  /** 0 to 1: how heavy the rain is. */
  rain: number;
  /** 0 to 1: how bright the stars are. */
  stars: number;
  /** 0 to 1: how visible the sun and the moon are. */
  sunVis: number;
  moonVis: number;
  /** Cloud tint, and how solid the clouds are. */
  cloud: string;
  cloudOpacity: number;
  /** Color of the bats, chosen to show against the sky. */
  bat: string;
  /** 0 to 1: how bright the world is, used to dim glints such as the water. */
  light: number;
}

export const LOOKS: Record<Weather, Look> = {
  day: {
    skyTop: "#2f86e0",
    skyMid: "#79bdf2",
    skyHorizon: "#d6efff",
    fog: "#cfe9fb",
    fogNear: 70,
    fogFar: 300,
    sunColor: "#fff1d6",
    sun: 3,
    moon: 0,
    hemiSky: "#bfe3ff",
    hemiGround: "#6a9a45",
    hemi: 1.15,
    ambientColor: "#ffffff",
    ambient: 0.35,
    player: 0,
    rain: 0,
    stars: 0,
    sunVis: 1,
    moonVis: 0,
    cloud: "#ffffff",
    cloudOpacity: 1,
    bat: "#1d1426",
    light: 1,
  },
  rain: {
    skyTop: "#4b5663",
    skyMid: "#6c7884",
    skyHorizon: "#98a3ad",
    fog: "#8895a0",
    fogNear: 20,
    fogFar: 170,
    sunColor: "#c9d2da",
    sun: 0.7,
    moon: 0,
    hemiSky: "#9fb0bf",
    hemiGround: "#53624a",
    hemi: 0.95,
    ambientColor: "#b8c2cc",
    ambient: 0.3,
    player: 0.8,
    rain: 1,
    stars: 0,
    sunVis: 0.1,
    moonVis: 0,
    cloud: "#7f8a96",
    cloudOpacity: 1,
    bat: "#262030",
    light: 0.55,
  },
  night: {
    skyTop: "#050816",
    skyMid: "#0c1530",
    skyHorizon: "#1f2c58",
    fog: "#0f1733",
    fogNear: 25,
    fogFar: 210,
    sunColor: "#000000",
    sun: 0,
    moon: 1.7,
    hemiSky: "#3c4d8c",
    hemiGround: "#0f1a1c",
    hemi: 0.8,
    ambientColor: "#3a4a8a",
    ambient: 0.3,
    player: 5,
    rain: 0,
    stars: 1,
    sunVis: 0,
    moonVis: 1,
    cloud: "#3b4668",
    cloudOpacity: 0.85,
    bat: "#6a5a8e",
    light: 0.15,
  },
};
