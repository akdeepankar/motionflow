import { z } from "zod";
import type { ValidationIssue } from "./codec";
import { InputNameSchema, utf8ByteLength } from "./primitives";

/** Maximum number of Components in one Layout. */
export const MAX_COMPONENTS = 16;
/** Maximum UTF-8 size of the JSON encoding of one Layout. */
export const MAX_LAYOUT_BYTES = 16384;
/** Input_Names that only the host side may emit, so a Component cannot produce them. */
export const RESERVED_INPUT_NAMES: readonly string[] = [
  "error",
  "device.connected",
  "device.disconnected",
  "mode.changed",
  "layout.rejected",
];

/** Tolerance for floating point sums in the geometry checks. */
const GEOMETRY_EPSILON = 1e-9;
/** The Component_Id of the Phase 1 Fire button. */
const FIRE_ID = "button.fire";

const componentId = z.string().min(1).max(64);
const fraction = z.number().finite().min(0).max(1);
const extent = z.number().finite().gt(0).max(1);
const boxShape = { x: fraction, y: fraction, width: extent, height: extent };

const ButtonComponentSchema = z
  .object({
    type: z.literal("button"),
    id: componentId,
    label: z.string().min(1).max(32).optional(),
    /** Optional fill colour as `#rrggbb`. */
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    /**
     * `solid` (default) is a glossy raised button. `flat` is a quiet outlined button: it has no
     * shadow, and `color`, when set, fills it to show that it is selected.
     */
    variant: z.enum(["solid", "flat"]).optional(),
    ...boxShape,
  })
  .strict();

const JoystickComponentSchema = z
  .object({
    type: z.literal("joystick"),
    id: componentId,
    deadZone: z.number().finite().min(0).max(0.9).optional(),
    /** Optional caption drawn faintly inside the ring. */
    label: z.string().min(1).max(32).optional(),
    /**
     * `stick` (default) is a thumbstick. `pull` draws a drag-back-and-release pad: an arc with a
     * string pulled to the thumb, an arrow pointing the other way and a power ring.
     */
    variant: z.enum(["stick", "pull"]).optional(),
    ...boxShape,
  })
  .strict();

const SliderComponentSchema = z
  .object({
    type: z.literal("slider"),
    id: componentId,
    min: z.number().finite(),
    max: z.number().finite(),
    step: z.number().finite().optional(),
    label: z.string().min(1).max(32).optional(),
    /**
     * `bar` (default) is a horizontal slider. `dial` is a wheel along the bottom of the box:
     * drag it sideways and let go to pick one of `labels`, which sit on the rim. `swipe` shows
     * the current label large: swipe left or right to move to the next or previous one.
     */
    variant: z.enum(["bar", "dial", "swipe"]).optional(),
    /** Names of the choices of a `dial`, from `min` upward in steps of `step`. */
    labels: z.array(z.string().min(1).max(12)).min(1).max(8).optional(),
    /** Where the control starts, from `min` to `max`. */
    value: z.number().finite().optional(),
    ...boxShape,
  })
  .strict();

const KeySchema = z
  .object({
    id: z.string().min(1).max(32),
    /** Short caption. A key with a `color` may have none. */
    label: z.string().min(1).max(8).optional(),
    /** Optional fill colour as `#rrggbb`, which turns the key into a colour swatch. */
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  })
  .strict();

const KeypadComponentSchema = z
  .object({
    type: z.literal("keypad"),
    id: componentId,
    keys: z.array(KeySchema).min(1).max(20),
    /** Number of columns in the grid. The default is the square root of the key count, rounded up. */
    columns: z.number().int().min(1).max(20).optional(),
    /** Id of the key to show as selected, with a ring. */
    selected: z.string().min(1).max(32).optional(),
    ...boxShape,
  })
  .strict();

const TextFieldComponentSchema = z
  .object({
    type: z.literal("textfield"),
    id: componentId,
    /** Hint shown while the field is empty, and its accessible name. */
    label: z.string().min(1).max(32).optional(),
    /** What the field holds to begin with. */
    value: z.string().max(64).optional(),
    /** Most characters the field takes, 1 to 64. The default is 64. */
    maxLength: z.number().int().min(1).max(64).optional(),
    ...boxShape,
  })
  .strict();

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const itemId = z.string().min(1).max(32);

const BoardItemSchema = z
  .object({
    id: itemId,
    /** What is drawn: a short text or an emoji. */
    label: z.string().min(1).max(8),
    /** Centre of the item, as fractions of the surface from its left and top edges. */
    x: fraction,
    y: fraction,
    /** Height of the item as a fraction of the surface height. */
    size: z.number().finite().gt(0).max(2),
    /** Clockwise turn in degrees. */
    rotation: z.number().finite().min(-360).max(360).optional(),
  })
  .strict();

const BoardComponentSchema = z
  .object({
    type: z.literal("board"),
    id: componentId,
    /** Width over height of the surface, which is centred in the box. The default is 1. */
    aspect: z.number().finite().min(0.1).max(10).optional(),
    /** Surface colour as `#rrggbb`. */
    color: hexColor.optional(),
    /** Things to put on the surface, in one row above it. Tap one to add it, or drag it on. */
    palette: z
      .array(z.object({ id: itemId, label: z.string().min(1).max(8) }).strict())
      .min(1)
      .max(20)
      .optional(),
    /** What is on the surface. Drag an item to move it, tap it to select it. */
    items: z.array(BoardItemSchema).max(32),
    /** Id of the item to show as selected. */
    selected: itemId.optional(),
    ...boxShape,
  })
  .strict();

const RadarComponentSchema = z
  .object({ type: z.literal("radar"), id: componentId, ...boxShape })
  .strict();

const MotionComponentSchema = z
  .object({
    type: z.literal("motion"),
    id: componentId,
    source: z.enum(["tilt", "gyroscope"]),
    rate: z.number().int().min(1).max(30).optional(),
  })
  .strict();

const ComponentSchema = z.discriminatedUnion("type", [
  ButtonComponentSchema,
  JoystickComponentSchema,
  SliderComponentSchema,
  KeypadComponentSchema,
  RadarComponentSchema,
  MotionComponentSchema,
  BoardComponentSchema,
  TextFieldComponentSchema,
]);

export type ButtonComponent = z.infer<typeof ButtonComponentSchema>;
export type JoystickComponent = z.infer<typeof JoystickComponentSchema>;
export type SliderComponent = z.infer<typeof SliderComponentSchema>;
export type KeypadComponent = z.infer<typeof KeypadComponentSchema>;
export type BoardComponent = z.infer<typeof BoardComponentSchema>;
export type TextFieldComponent = z.infer<typeof TextFieldComponentSchema>;
export type RadarComponent = z.infer<typeof RadarComponentSchema>;
export type MotionComponent = z.infer<typeof MotionComponentSchema>;
/** One controller element of a Layout. */
export type Component = z.infer<typeof ComponentSchema>;
/** An ordered list of 1 to 16 Components. */
export type Layout = {
  components: Component[];
  /** `false` tells the controller the page sends no sound, so it hides its sound toggle. */
  sound?: boolean;
  /** Heading the controller shows in its top bar. */
  title?: string;
};

/** Input_Names a Component can produce, such as `["fire.down", "fire.up"]` or `["stick"]`. */
export function inputNamesOf(component: Component): string[] {
  if (component.type === "button" && component.id !== FIRE_ID) {
    return [`${component.id}.down`, `${component.id}.up`];
  }
  return [component.id];
}

function isInputName(name: string): boolean {
  return InputNameSchema.safeParse(name).success;
}

/** Cross-field rules, reported in this order. */
function checkLayout(layout: { components: Component[] }, ctx: z.RefinementCtx): void {
  const { components } = layout;
  const add = (path: (string | number)[], message: string): void => {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path, message });
  };

  // 1. Unique Component_Ids.
  const ids = new Set<string>();
  components.forEach((c, i) => {
    if (ids.has(c.id)) add(["components", i, "id"], `component "${c.id}": duplicate id`);
    ids.add(c.id);
  });

  // 2. Derived names: valid for non-buttons, unique, not reserved.
  const names = new Set<string>();
  components.forEach((c, i) => {
    if (c.type !== "button" && !isInputName(c.id)) {
      add(["components", i, "id"], `component "${c.id}": id is not a valid input name`);
    }
    for (const name of inputNamesOf(c)) {
      if (RESERVED_INPUT_NAMES.includes(name)) {
        add(["components", i, "id"], `component "${c.id}": input name "${name}" is reserved`);
      } else if (names.has(name)) {
        add(["components", i, "id"], `component "${c.id}": input name "${name}" is already used`);
      }
      names.add(name);
    }
  });

  // 3. Button `.down` and `.up` names must be valid Input_Names.
  components.forEach((c, i) => {
    if (c.type !== "button") return;
    if (!inputNamesOf(c).every(isInputName)) {
      add(["components", i, "id"], `button "${c.id}": id does not form a valid input name`);
    }
  });

  // 4. Geometry.
  components.forEach((c, i) => {
    if (c.type === "motion") return;
    if (c.x + c.width > 1 + GEOMETRY_EPSILON) {
      add(["components", i, "width"], `component "${c.id}": x + width must not exceed 1`);
    }
    if (c.y + c.height > 1 + GEOMETRY_EPSILON) {
      add(["components", i, "height"], `component "${c.id}": y + height must not exceed 1`);
    }
  });

  // 5. Slider min, max and step.
  components.forEach((c, i) => {
    if (c.type !== "slider") return;
    if (!(c.min < c.max)) {
      add(["components", i, "min"], `slider "${c.id}": min must be less than max`);
    } else if (c.step !== undefined && !(c.step > 0 && c.step <= c.max - c.min)) {
      add(
        ["components", i, "step"],
        `slider "${c.id}": step must be greater than 0 and at most max - min`,
      );
    }
    if (c.value !== undefined && !(c.value >= c.min && c.value <= c.max)) {
      add(["components", i, "value"], `slider "${c.id}": value must be from min to max`);
    }
  });

  // 6. Keypad key ids.
  components.forEach((c, i) => {
    if (c.type !== "keypad") return;
    const keyIds = new Set<string>();
    c.keys.forEach((key, j) => {
      if (keyIds.has(key.id)) {
        add(["components", i, "keys", j, "id"], `keypad "${c.id}": duplicate key id "${key.id}"`);
      }
      keyIds.add(key.id);
      if (key.label === undefined && key.color === undefined) {
        add(["components", i, "keys", j], `keypad "${c.id}": key "${key.id}" needs a label or a color`);
      }
    });
    if (c.selected !== undefined && !keyIds.has(c.selected)) {
      add(["components", i, "selected"], `keypad "${c.id}": selected key "${c.selected}" is not in keys`);
    }
  });

  // 7a. Text field start value against its maxLength.
  components.forEach((c, i) => {
    if (c.type !== "textfield" || c.value === undefined) return;
    if (c.value.length > (c.maxLength ?? 64)) {
      add(["components", i, "value"], `textfield "${c.id}": value is longer than maxLength`);
    }
  });

  // 7. Board item and palette ids.
  components.forEach((c, i) => {
    if (c.type !== "board") return;
    const ids = new Set<string>();
    c.items.forEach((item, j) => {
      if (ids.has(item.id)) add(["components", i, "items", j, "id"], `board "${c.id}": duplicate item id "${item.id}"`);
      ids.add(item.id);
    });
    if (c.selected !== undefined && !ids.has(c.selected)) {
      add(["components", i, "selected"], `board "${c.id}": selected item "${c.selected}" is not in items`);
    }
    const keys = new Set<string>();
    (c.palette ?? []).forEach((key, j) => {
      if (keys.has(key.id)) add(["components", i, "palette", j, "id"], `board "${c.id}": duplicate palette id "${key.id}"`);
      keys.add(key.id);
    });
  });

  // 8. Encoded size.
  if (utf8ByteLength(JSON.stringify(layout)) > MAX_LAYOUT_BYTES) {
    add(["components"], `layout exceeds ${MAX_LAYOUT_BYTES} bytes`);
  }
}

/** Validates a Layout of 1 to 16 Components, including all cross-field rules. */
export const LayoutSchema = z
  .object({ components: z.array(ComponentSchema).min(1).max(MAX_COMPONENTS), sound: z.boolean().optional(), title: z.string().min(1).max(32).optional() })
  .strict()
  .superRefine(checkLayout);

/** Result of parsing a Layout. The first issue is the first failing field. */
export type LayoutParseResult =
  | { ok: true; layout: Layout }
  | { ok: false; issues: ValidationIssue[] };

/** Validates unknown input as a Layout. Never throws. */
export function parseLayout(input: unknown): LayoutParseResult {
  try {
    const parsed = LayoutSchema.safeParse(input);
    if (parsed.success) return { ok: true, layout: parsed.data as Layout };
    return {
      ok: false,
      issues: parsed.error.issues.map((i) => ({
        path: i.path.map(String).join("."),
        message: i.message,
      })),
    };
  } catch {
    return { ok: false, issues: [{ path: "", message: "unreadable layout" }] };
  }
}

/** Converts a valid Layout to a JSON string. */
export function encodeLayout(layout: Layout): string {
  return JSON.stringify(layout);
}

/** Converts a JSON string to a Layout. Invalid JSON gives a failure with path "". Never throws. */
export function decodeLayout(text: string): LayoutParseResult {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, issues: [{ path: "", message: "invalid JSON" }] };
  }
  return parseLayout(value);
}
