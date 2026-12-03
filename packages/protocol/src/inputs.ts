import { z } from "zod";
import { inputNamesOf } from "./layout";
import type { Layout, SliderComponent } from "./layout";
import type { JsonValue } from "./schemas";

/** Payload of a Joystick `input.event`: x and y each in -1 to 1. */
export const JoystickPayloadSchema = z
  .object({
    x: z.number().finite().min(-1).max(1),
    y: z.number().finite().min(-1).max(1),
  })
  .strict();

/** Payload of a Keypad `input.event`: the Keypad's Component_Id and the pressed key id. */
export const KeypadPayloadSchema = z
  .object({ componentId: z.string().min(1).max(64), keyId: z.string().min(1).max(32) })
  .strict();

const boardId = z.string().min(1).max(32);
const boardFraction = z.number().finite().min(0).max(1);

/**
 * Payload of a Board `input.event`. `add` puts a palette entry on the surface, at `x` and `y`
 * when it was dragged there and wherever the page likes when it was tapped. `move` reports where
 * an item is being dragged. `select` reports a tap on an item, or on the empty surface when
 * `item` is missing.
 */
export const BoardPayloadSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("add"), key: boardId, x: boardFraction.optional(), y: boardFraction.optional() }).strict(),
  z.object({ op: z.literal("move"), item: boardId, x: boardFraction, y: boardFraction }).strict(),
  z.object({ op: z.literal("select"), item: boardId.optional() }).strict(),
]);

/** Payload of a text field `input.event`: everything the field holds now, at most 64 characters. */
export const TextPayloadSchema = z.object({ value: z.string().max(64) }).strict();

/** Payload of a tilt Motion_Source `input.event`, in degrees. */
export const TiltPayloadSchema = z
  .object({
    pitch: z.number().finite().min(-90).max(90),
    roll: z.number().finite().min(-180).max(180),
    /** Optional absolute heading (DeviceOrientation `alpha`), 0 to 360. */
    heading: z.number().finite().min(0).max(360).optional(),
  })
  .strict();

/** Payload of a gyroscope Motion_Source `input.event`, in degrees per second. */
export const GyroPayloadSchema = z
  .object({ x: z.number().finite(), y: z.number().finite(), z: z.number().finite() })
  .strict();

/** Builds the payload schema for one Slider: a finite value from its min to its max. */
export function sliderPayloadSchema(c: SliderComponent) {
  return z.object({ value: z.number().finite().min(c.min).max(c.max) }).strict();
}

/** Result of checking an input against a Layout. */
export type InputCheck = { ok: true } | { ok: false; reason: string };

function fromParse(result: { success: boolean }, reason: string): InputCheck {
  return result.success ? { ok: true } : { ok: false, reason };
}

/**
 * Checks an `input.event` against the active Layout. A name the Layout does not define passes.
 * Button names and Radar Components carry no payload rules.
 */
export function checkInputAgainstLayout(
  layout: Layout,
  name: string,
  payload: Record<string, JsonValue>,
): InputCheck {
  const component = layout.components.find((c) => inputNamesOf(c).includes(name));
  if (!component) return { ok: true };
  switch (component.type) {
    case "joystick":
      return fromParse(JoystickPayloadSchema.safeParse(payload), `invalid joystick payload for "${name}"`);
    case "slider":
      return fromParse(sliderPayloadSchema(component).safeParse(payload), `invalid slider payload for "${name}"`);
    case "keypad": {
      const parsed = KeypadPayloadSchema.safeParse(payload);
      if (!parsed.success) return { ok: false, reason: `invalid keypad payload for "${name}"` };
      if (parsed.data.componentId !== component.id) {
        return { ok: false, reason: `keypad "${name}": componentId does not match` };
      }
      if (!component.keys.some((k) => k.id === parsed.data.keyId)) {
        return { ok: false, reason: `keypad "${name}": unknown key id` };
      }
      return { ok: true };
    }
    case "board": {
      const parsed = BoardPayloadSchema.safeParse(payload);
      if (!parsed.success) return { ok: false, reason: `invalid board payload for "${name}"` };
      const p = parsed.data;
      if (p.op === "add") {
        return (component.palette ?? []).some((k) => k.id === p.key)
          ? { ok: true }
          : { ok: false, reason: `board "${name}": unknown palette id` };
      }
      if (p.item !== undefined && !component.items.some((it) => it.id === p.item)) {
        return { ok: false, reason: `board "${name}": unknown item id` };
      }
      return { ok: true };
    }
    case "textfield": {
      const parsed = TextPayloadSchema.safeParse(payload);
      if (!parsed.success) return { ok: false, reason: `invalid text payload for "${name}"` };
      if (parsed.data.value.length > (component.maxLength ?? 64)) {
        return { ok: false, reason: `textfield "${name}": value is longer than maxLength` };
      }
      return { ok: true };
    }
    case "motion": {
      const schema = component.source === "tilt" ? TiltPayloadSchema : GyroPayloadSchema;
      return fromParse(schema.safeParse(payload), `invalid ${component.source} payload for "${name}"`);
    }
    default:
      return { ok: true };
  }
}
