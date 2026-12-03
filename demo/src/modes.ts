import type { Layout, Motion } from "@motionflow/core";

export const MODE_NAMES = ["joystick", "motion", "slider", "keypad-radar", "fire"] as const;
export type ModeName = (typeof MODE_NAMES)[number];

/** Component id of the Radar in the `keypad-radar` Mode. */
export const RADAR_ID = "radar";

export const MODES: Record<ModeName, Layout> = {
  joystick: {
    components: [{ type: "joystick", id: "stick", x: 0.1, y: 0.1, width: 0.8, height: 0.8 }],
  },
  motion: {
    components: [
      { type: "motion", id: "tilt", source: "tilt", rate: 20 },
      { type: "motion", id: "gyro", source: "gyroscope", rate: 20 },
    ],
  },
  slider: {
    components: [
      { type: "slider", id: "level", min: 0, max: 100, step: 1, x: 0.1, y: 0.4, width: 0.8, height: 0.2 },
    ],
  },
  "keypad-radar": {
    components: [
      {
        type: "keypad",
        id: "keys",
        keys: [
          { id: "a", label: "A" },
          { id: "b", label: "B" },
          { id: "c", label: "C" },
          { id: "d", label: "D" },
        ],
        x: 0,
        y: 0.5,
        width: 1,
        height: 0.5,
      },
      { type: "radar", id: RADAR_ID, x: 0.1, y: 0, width: 0.8, height: 0.5 },
    ],
  },
  fire: {
    components: [{ type: "button", id: "button.fire", label: "Fire", x: 0.1, y: 0.1, width: 0.8, height: 0.8 }],
  },
};

/** Input names each Mode can produce, used to subscribe once per name. */
export const INPUT_NAMES: readonly string[] = [
  "stick",
  "tilt",
  "gyro",
  "level",
  "keys",
  "button.fire",
];

/** Registers the five Modes on a host. */
export function registerModes(host: Pick<Motion, "registerMode">): void {
  for (const name of MODE_NAMES) host.registerMode(name, MODES[name]);
}
