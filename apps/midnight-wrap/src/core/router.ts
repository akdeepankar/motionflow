/**
 * Routes one raw phone input to decorator actions. Pure: no DOM, no three, no timers.
 * Every payload is untrusted and parsed with Zod. `routeInput` never throws.
 */
import type { Layout } from "@motionflow/core";
import { z } from "zod";
import {
  PATTERN_IDS,
  RIBBON_IDS,
  isColorId,
  isFaceId,
  isFontId,
  isStickerId,
  type PatternId,
  type RibbonId,
} from "./catalog";
import { ZOOM_LEVELS, inputNamesOfLayout, sizeFromDial, stickerIndexOf } from "./layouts";
import { TABS, type Action, type ProductState, type Tab } from "./state";

type Component = Layout["components"][number];

export interface RawInput {
  name: string;
  payload: unknown;
  timestamp: unknown;
  deviceId: string;
}

export interface RouteContext {
  /** Active wire mode. */
  wire: string;
  /** The Layout for `wire`. */
  layout: Layout;
  connectedDeviceId: string | null;
  /** Read-only. */
  state: ProductState;
}

export type Routed =
  | { kind: "discard" }
  | { kind: "action"; action: Action }
  | { kind: "held"; id: "orbit" | "rotate"; x: number; y: number }
  | { kind: "zoom"; value: number }
  | { kind: "gyro"; x: number; y: number; z: number; timestampMs: number | null }
  | { kind: "camera"; request: "reset" }
  | { kind: "snapshot" };

const DISCARD: Routed[] = [{ kind: "discard" }];
const discard = (): Routed[] => [{ kind: "discard" }];
const act = (action: Action): Routed[] => [{ kind: "action", action }];

const axis = z.number().finite().catch(0);
const StickSchema = z.object({ x: axis, y: axis });
/** Gyroscope rates in degrees per second: x is beta, y is gamma and z is alpha. */
const GyroSchema = z.object({ x: axis, y: axis, z: axis });
const SliderSchema = z.object({ value: z.number().finite() });
const KeypadSchema = z.object({ componentId: z.string(), keyId: z.string() });
const TextSchema = z.object({ value: z.string() });
const BoardSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("add"), key: z.string(), x: z.number().finite().optional(), y: z.number().finite().optional() }),
  z.object({ op: z.literal("move"), item: z.string(), x: z.number().finite(), y: z.number().finite() }),
  z.object({ op: z.literal("select"), item: z.string().optional() }),
]);

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function unit(v: number): number {
  return clamp(v, -1, 1);
}

/** Component that produces `name`, with button names resolved to their base id and edge. */
function findComponent(layout: Layout, name: string): { c: Component; edge: "down" | "up" | null } | null {
  for (const c of layout.components) {
    if (c.type === "button") {
      if (name === `${c.id}.down`) return { c, edge: "down" };
      if (name === `${c.id}.up`) return { c, edge: "up" };
    } else if (c.id === name) {
      return { c, edge: null };
    }
  }
  return null;
}

function routeButton(id: string, edge: "down" | "up"): Routed[] {
  if (edge === "up") return discard();
  if (id.startsWith("tab.")) {
    const tab = id.slice(4) as Tab;
    return (TABS as readonly string[]).includes(tab) ? act({ type: "setTab", tab }) : discard();
  }
  switch (id) {
    case "target.body":
      return act({ type: "setColorTarget", target: "body" });
    case "target.lid":
      return act({ type: "setColorTarget", target: "lid" });
    case "view.recenter":
      return [{ kind: "camera", request: "reset" }];
    case "view.snapshot":
      return [{ kind: "snapshot" }];
    case "all.reset":
      return act({ type: "resetAll" });
    case "sticker.remove":
      return act({ type: "removeSticker" });
    case "sticker.rotl":
      return act({ type: "rotateSticker", dir: -1 });
    case "sticker.rotr":
      return act({ type: "rotateSticker", dir: 1 });
    case "sticker.clear":
      return act({ type: "clearStickers" });
    case "text.done":
      return act({ type: "setStickerView", view: "pick" });
    default:
      return discard();
  }
}

function routeSlider(c: Extract<Component, { type: "slider" }>, payload: unknown): Routed[] {
  const parsed = SliderSchema.safeParse(payload);
  if (!parsed.success) return discard();
  const lo = Math.min(c.min, c.max);
  const hi = Math.max(c.min, c.max);
  let v = clamp(parsed.data.value, lo, hi);
  if (c.step !== undefined && c.step > 0) {
    v = lo + Math.round((v - lo) / c.step) * c.step;
    v = Number(clamp(v, lo, hi).toFixed(10));
  }
  switch (c.id) {
    case "box.pick":
      return act({ type: "setBox", index: Math.round(v) });
    case "sticker.size":
      return act({ type: "sizeSticker", size: sizeFromDial(v) });
    case "zoom.level":
      return [{ kind: "zoom", value: clamp(Math.round((v * 100) / (ZOOM_LEVELS - 1)), 0, 100) }];
    default:
      return discard();
  }
}

function routeKeypad(c: Extract<Component, { type: "keypad" }>, payload: unknown): Routed[] {
  const parsed = KeypadSchema.safeParse(payload);
  if (!parsed.success) return discard();
  const { componentId, keyId } = parsed.data;
  if (componentId !== c.id || !c.keys.some((k) => k.id === keyId)) return discard();
  switch (c.id) {
    case "color.pick":
      return isColorId(keyId) ? act({ type: "pickColor", color: keyId }) : discard();
    case "sticker.pick":
      return isStickerId(keyId) ? act({ type: "addSticker", kind: keyId }) : discard();
    case "text.font":
      return isFontId(keyId) ? act({ type: "setFont", font: keyId }) : discard();
    case "text.color":
      return isColorId(keyId) ? act({ type: "setTextColor", color: keyId }) : discard();
    case "face.pick":
      return isFaceId(keyId) ? act({ type: "setFace", face: keyId }) : discard();
    case "pattern.pick":
      return (PATTERN_IDS as readonly string[]).includes(keyId)
        ? act({ type: "setPattern", index: PATTERN_IDS.indexOf(keyId as PatternId) })
        : discard();
    case "ribbon.pick":
      return (RIBBON_IDS as readonly string[]).includes(keyId)
        ? act({ type: "setRibbon", index: RIBBON_IDS.indexOf(keyId as RibbonId) })
        : discard();
    default:
      return discard();
  }
}

function timestampOf(t: unknown): number | null {
  return typeof t === "number" && Number.isFinite(t) && t >= 0 ? t : null;
}

function route(ctx: RouteContext, input: RawInput): Routed[] {
  // 1. Device check.
  if (ctx.connectedDeviceId === null || input.deviceId !== ctx.connectedDeviceId) return discard();
  // 2. Input name check against the active Layout.
  if (typeof input.name !== "string" || !inputNamesOfLayout(ctx.layout).includes(input.name)) {
    return discard();
  }
  const found = findComponent(ctx.layout, input.name);
  if (found === null) return discard();
  const { c, edge } = found;
  switch (c.type) {
    case "button":
      return routeButton(c.id, edge ?? "up");
    case "slider":
      return routeSlider(c, input.payload);
    case "keypad":
      return routeKeypad(c, input.payload);
    case "joystick": {
      const parsed = StickSchema.safeParse(input.payload);
      if (!parsed.success) return discard();
      if (c.id === "orbit" || c.id === "rotate") {
        return [{ kind: "held", id: c.id, x: unit(parsed.data.x), y: unit(parsed.data.y) }];
      }
      return discard();
    }
    case "textfield": {
      const parsed = TextSchema.safeParse(input.payload);
      if (!parsed.success || c.id !== "text.input") return discard();
      return act({ type: "setText", value: parsed.data.value });
    }
    case "board": {
      const parsed = BoardSchema.safeParse(input.payload);
      if (!parsed.success || c.id !== "sticker.board") return discard();
      const p = parsed.data;
      if (p.op === "add") {
        // The "Aa" key in the palette opens the keyboard screen instead of adding a picture.
        if (p.key === "text") return act({ type: "setStickerView", view: "text" });
        if (!isStickerId(p.key)) return discard();
        return p.x !== undefined && p.y !== undefined
          ? act({ type: "addSticker", kind: p.key, x: clamp(p.x, 0, 1), y: clamp(p.y, 0, 1) })
          : act({ type: "addSticker", kind: p.key });
      }
      if (p.op === "select") {
        if (p.item === undefined) return act({ type: "selectSticker", index: null });
        const index = stickerIndexOf(p.item);
        return index < 0 ? discard() : act({ type: "selectSticker", index });
      }
      const index = stickerIndexOf(p.item);
      return index < 0 ? discard() : act({ type: "placeSticker", index, x: clamp(p.x, 0, 1), y: clamp(p.y, 0, 1) });
    }
    case "motion": {
      if (c.source !== "gyroscope") return discard();
      const parsed = GyroSchema.safeParse(input.payload);
      if (!parsed.success) return discard();
      return [
        { kind: "gyro", x: parsed.data.x, y: parsed.data.y, z: parsed.data.z, timestampMs: timestampOf(input.timestamp) },
      ];
    }
    default:
      return discard();
  }
}

/** Maps one raw input to a list of results. Never throws. */
export function routeInput(ctx: RouteContext, input: RawInput): Routed[] {
  try {
    return route(ctx, input);
  } catch {
    return DISCARD.slice();
  }
}
