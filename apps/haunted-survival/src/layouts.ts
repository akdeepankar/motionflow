import { MotionError, type Layout, type Motion } from "@motionflow/core";

type Component = Layout["components"][number];

/** Component id of the gyroscope source. Its samples arrive as the input name `look`. */
export const LOOK_ID = "look";
/** Component id of the tilt source (lobby only). */
export const TILT_ID = "tilt";
/** Component id of the movement joystick. Its samples arrive as the input name `move`. */
export const MOVE_ID = "move";
/** Component id of the bow's draw pad. Drag back and let go to loose an arrow. */
export const DRAW_ID = "draw";
/** The weapons, in tab order. Each is also the id of its tab (`pistol.down`, ...) and its screen. */
export const WEAPONS = ["pistol", "shotgun", "rifle", "bow"] as const;
export type Weapon = (typeof WEAPONS)[number];
const WEAPON_LABELS: Record<Weapon, string> = { pistol: "PISTOL", shotgun: "SHOTGUN", rifle: "RIFLE", bow: "BOW" };
/** Component id of the phone radar. */
export const RADAR_ID = "radar";
/** Gyroscope samples per second. */
export const LOOK_RATE = 25;
/** Tilt samples per second. */
export const TILT_RATE = 5;

/** Maximum number of Components in one Layout. */
const MAX_COMPONENTS = 16;
/** Tolerance for floating point comparisons in the geometry checks. */
const EPSILON = 1e-9;

export const MODE_NAMES = ["lobby", ...WEAPONS, "over"] as const;
export type ModeName = (typeof MODE_NAMES)[number];

const look: Component = { type: "motion", id: LOOK_ID, source: "gyroscope", rate: LOOK_RATE };
const tilt: Component = { type: "motion", id: TILT_ID, source: "tilt", rate: TILT_RATE };

function button(
  id: string,
  label: string,
  x: number,
  y: number,
  width: number,
  height: number,
  color?: string,
): Component {
  return color ? { type: "button", id, label, x, y, width, height, color } : { type: "button", id, label, x, y, width, height };
}

/** Blood red for the Fire button. */
const FIRE_RED = "#c0392b";

/** Tilt during play, at the highest rate, so the view follows the phone's alpha angle smoothly. */
const playTilt: Component = { type: "motion", id: TILT_ID, source: "tilt", rate: 30 };

const lobby: Layout = { components: [look, tilt, button("start", "START", 0.06, 0.1, 0.88, 0.8, FIRE_RED)] };

/** Component id of the weapon dial. Its choice arrives as the input name `weapon`, value 0 to 3. */
export const WEAPON_ID = "weapon";

/**
 * The weapon dial along the bottom of every play screen: only the top of the wheel shows. Drag
 * it sideways and let go to pick a weapon; the screen then changes to that weapon's controls.
 */
function tabs(active: Weapon): Component[] {
  return [
    {
      type: "slider",
      id: WEAPON_ID,
      variant: "dial",
      labels: WEAPONS.map((w) => WEAPON_LABELS[w]),
      min: 0,
      max: WEAPONS.length - 1,
      step: 1,
      value: WEAPONS.indexOf(active),
      x: 0.02,
      y: 0.8,
      width: 0.96,
      height: 0.19,
    },
  ];
}

/** Gun screen: radar, Recenter and Reload, the walking stick and a red Fire button. */
function gunLayout(gun: Weapon): Layout {
  return {
    components: [
      look,
      playTilt,
      { type: "radar", id: RADAR_ID, x: 0.3, y: 0.01, width: 0.4, height: 0.27 },
      button("recenter", "RECENTER", 0.04, 0.29, 0.44, 0.1),
      button("reload", "RELOAD", 0.52, 0.29, 0.44, 0.1),
      { type: "joystick", id: MOVE_ID, x: 0.04, y: 0.42, width: 0.44, height: 0.36 },
      button("button.fire", "FIRE", 0.54, 0.44, 0.42, 0.32, FIRE_RED),
      ...tabs(gun),
    ],
  };
}

/**
 * Bow screen: one big pad does both jobs. Drag it back (down) and let go to loose an arrow;
 * push it forward or sideways to walk.
 */
const bow: Layout = {
  components: [
    look,
    playTilt,
    { type: "radar", id: RADAR_ID, x: 0.04, y: 0.01, width: 0.44, height: 0.25 },
    button("recenter", "RECENTER", 0.52, 0.08, 0.44, 0.11),
    { type: "joystick", id: DRAW_ID, label: "PULL", variant: "pull", x: 0.02, y: 0.28, width: 0.96, height: 0.5 },
    ...tabs("bow"),
  ],
};

const over: Layout = { components: [look, button("again", "PLAY AGAIN", 0.06, 0.1, 0.88, 0.8)] };

/** The Look_Joystick variant of a gun screen, sent with `setLayout` when the phone has no gyroscope. */
function gunLookLayout(gun: Weapon): Layout {
  return {
    components: [
      look,
      playTilt,
      { type: "radar", id: RADAR_ID, x: 0.04, y: 0.01, width: 0.44, height: 0.25 },
      button("recenter", "RECENTER", 0.56, 0.03, 0.4, 0.1),
      button("reload", "RELOAD", 0.56, 0.15, 0.4, 0.1),
      { type: "joystick", id: "stick", x: 0.02, y: 0.28, width: 0.46, height: 0.24 },
      { type: "joystick", id: MOVE_ID, x: 0.02, y: 0.54, width: 0.46, height: 0.24 },
      button("button.fire", "FIRE", 0.54, 0.38, 0.42, 0.38, FIRE_RED),
      ...tabs(gun),
    ],
  };
}

/** The Look_Joystick variant of the bow screen: a look stick and the big bow pad. */
const bowLook: Layout = {
  components: [
    look,
    playTilt,
    { type: "radar", id: RADAR_ID, x: 0.04, y: 0.01, width: 0.44, height: 0.25 },
    button("recenter", "RECENTER", 0.56, 0.08, 0.4, 0.11),
    { type: "joystick", id: "stick", x: 0.02, y: 0.3, width: 0.4, height: 0.46 },
    { type: "joystick", id: DRAW_ID, label: "PULL", variant: "pull", x: 0.44, y: 0.28, width: 0.54, height: 0.5 },
    ...tabs("bow"),
  ],
};

/** The Look_Joystick screen for each weapon. */
export const LOOK_LAYOUTS: Record<Weapon, Layout> = {
  pistol: gunLookLayout("pistol"),
  shotgun: gunLookLayout("shotgun"),
  rifle: gunLookLayout("rifle"),
  bow: bowLook,
};
export const PLAY_LOOK = LOOK_LAYOUTS.pistol;
export const PLAY_LOOK_BOW = LOOK_LAYOUTS.bow;

export const MODES: Record<ModeName, Layout> = {
  lobby,
  pistol: gunLayout("pistol"),
  shotgun: gunLayout("shotgun"),
  rifle: gunLayout("rifle"),
  bow,
  over,
};

/** Lists what `LayoutSchema` does not check. Returns `[]` when the Layout is acceptable. */
export function layoutProblems(layout: Layout): string[] {
  const problems: string[] = [];
  const { components } = layout;
  if (components.length > MAX_COMPONENTS) {
    problems.push(`${components.length} Components, at most ${MAX_COMPONENTS} allowed`);
  }
  const boxes: { id: string; x: number; y: number; width: number; height: number }[] = [];
  for (const c of components) {
    if (c.type === "motion") continue;
    const { id, x, y, width, height } = c;
    boxes.push({ id, x, y, width, height });
    if (x < -EPSILON || y < -EPSILON || x + width > 1 + EPSILON || y + height > 1 + EPSILON) {
      problems.push(`${id} is outside the Layout`);
    }
  }
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!;
      const b = boxes[j]!;
      const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
      const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
      if (w > EPSILON && h > EPSILON) problems.push(`${a.id} overlaps ${b.id}`);
    }
  }
  return problems;
}

/**
 * Registers the three screens on a host. A mode is registered only when it has no problems.
 * Modes that are invalid or refused by the SDK are returned in `rejected`.
 */
export function registerModes(host: Pick<Motion, "registerMode">): { rejected: ModeName[] } {
  const rejected: ModeName[] = [];
  for (const name of MODE_NAMES) {
    const layout = MODES[name];
    if (layoutProblems(layout).length > 0) {
      rejected.push(name);
      continue;
    }
    try {
      host.registerMode(name, layout);
    } catch (error) {
      if (!(error instanceof MotionError)) throw error;
      rejected.push(name);
    }
  }
  return { rejected };
}
