/**
 * Phone Layouts for the package decorator. Every Layout is a registered wire mode.
 * Pure data and pure functions, no DOM or three.
 *
 * The phone shows a row of icon tabs along the top, one screen per step (Box, Color, Wrap,
 * Stickers, Ribbon), and a recenter button at the end of the row. The zoom dial stays along
 * the bottom of every screen. The phone shows no text for a choice: the choice is drawn as
 * selected, so a Layout is built from the current selection and sent again when it changes.
 * `box.touch` adds a second pad for phones that send no motion.
 */
import type { Layout, Motion } from "@motionflow/core";
import {
  BOX_TYPES,
  COLORS,
  FACE_PX,
  COLOR_IDS,
  FACE_IDS,
  FACE_KEYS,
  PATTERN_IDS,
  PATTERN_KEYS,
  RIBBON_IDS,
  RIBBON_KEYS,
  STICKERS,
  STICKER_IDS,
  FONT_IDS,
  FONT_KEYS,
  TEXT_MAX,
  stickerLabel,
  boxAt,
  faceSize,
  stickerBasePx,
  type ColorId,
} from "./catalog";
import { TABS, defaultState, reduce, selectedText, targetSticker, type ProductState, type Tab } from "./state";

type Component = Layout["components"][number];
type Box = { x: number; y: number; width: number; height: number };

const MAX_COMPONENTS = 16;
const MAX_BUTTON_LABEL = 32;
const MAX_KEY_LABEL = 8;
const EPS = 1e-9;

/** Wire mode names: one phone screen per tab, plus a touch variant of the Box tab. */
export const WIRE_MODES: readonly string[] = [...TABS, "box.touch", "sticker.text"];

/** Marks on the zoom dial's rim. The dial itself is continuous: its value runs from 0 to 7 and maps to a zoom of 0 to 100. */
export const ZOOM_LEVELS = 8;
/** Where the dial starts, matching the starting zoom of 50. */
export const ZOOM_DEFAULT_LEVEL = 3.5;

/** Dial value for a zoom of 0 to 100. */
export function zoomToLevel(zoom: number): number {
  const z = Number.isFinite(zoom) ? Math.min(100, Math.max(0, zoom)) : 50;
  return (z / 100) * (ZOOM_LEVELS - 1);
}

/** What a Layout is built from: the product state and the current zoom of the camera. */
export interface LayoutView {
  product: ProductState;
  /** 0..100. */
  zoom: number;
}

export const DEFAULT_VIEW: LayoutView = { product: defaultState, zoom: (ZOOM_DEFAULT_LEVEL / (ZOOM_LEVELS - 1)) * 100 };

/** One small icon per tab. The tabs carry no words. */
export const TAB_ICONS: Record<Tab, string> = {
  box: "▣",
  color: "◐",
  pattern: "▦",
  sticker: "☠",
  ribbon: "✚",
};

/** Marks on the sticker size dial: sizes 0.5 to 2 in quarters. */
const SIZE_MARKS = ["½", "¾", "1", "1¼", "1½", "1¾", "2"];
const SIZE_MIN = 0.5;
const SIZE_STEP = 0.25;

/** Sticker size for a value of the size dial, 0 to 6. */
export function sizeFromDial(v: number): number {
  return SIZE_MIN + Math.min(SIZE_MARKS.length - 1, Math.max(0, v)) * SIZE_STEP;
}

/** Board item id of a sticker, from its index in `design.stickers`. */
export function stickerItemId(index: number): string {
  return `s${index}`;
}

/** Index of a sticker from its board item id, or -1. */
export function stickerIndexOf(itemId: string): number {
  const m = /^s(\d{1,2})$/.exec(itemId);
  return m ? Number(m[1]) : -1;
}

/** Heading the phone shows in its top bar. */
export const PHONE_TITLE = "🎁 MidnightWrap";

/** Fill of whatever is selected on a flat button. */
const SELECTED_COLOR = "#f2761b";

function box(x: number, y: number, width: number, height: number): Box {
  return { x, y, width, height };
}

/** A quiet outlined button. Passing `selected` fills it. */
function flat(id: string, label: string, b: Box, selected = false): Component {
  return { type: "button", id, label, variant: "flat", ...(selected ? { color: SELECTED_COLOR } : {}), ...b };
}

/** A panel you swipe sideways to step through `labels`. */
function swipe(id: string, labels: string[], value: number, b: Box): Component {
  return { type: "slider", id, min: 0, max: labels.length - 1, step: 1, variant: "swipe", labels, value, ...b };
}

/** A wheel that turns freely and reports its value all the time: the labels are only marks on its rim. */
function dial(id: string, labels: string[], value: number, b: Box): Component {
  return { type: "slider", id, min: 0, max: labels.length - 1, variant: "dial", labels, value, ...b };
}

const TAB_ROW_Y = 0.02;
const TAB_ROW_H = 0.09;

/** The tabs, the recenter button and the snapshot button, one row. */
function topRow(current: Tab): Component[] {
  const width = 0.125;
  const gap = 0.012;
  const at = (i: number): Box => box(0.02 + i * (width + gap), TAB_ROW_Y, width, TAB_ROW_H);
  return [
    ...TABS.map((t, i) => flat(`tab.${t}`, TAB_ICONS[t], at(i), t === current)),
    flat("view.recenter", "↺", at(TABS.length)),
    flat("view.snapshot", "◉", at(TABS.length + 1)),
  ];
}

function zoomDial(zoom: number): Component {
  const labels = Array.from({ length: ZOOM_LEVELS }, (_, i) => String(i + 1));
  return dial("zoom.level", labels, zoomToLevel(zoom), box(0.02, 0.78, 0.96, 0.2));
}

/** A grid of color swatches. The selected one has a ring. */
function colorKeypad(selected: ColorId, b: Box): Component {
  return {
    type: "keypad",
    id: "color.pick",
    keys: COLOR_IDS.map((id) => ({ id, color: COLORS[id].hex })),
    columns: 6,
    selected,
    ...b,
  };
}

/** The color the Color keypad shows as selected on the current tab. */
export function shownColor(p: ProductState): ColorId {
  const d = p.design;
  if (p.tab === "pattern") return d.patternColor;
  if (p.tab === "ribbon") return d.ribbonColor;
  return p.colorTarget === "lid" ? d.lid : d.body;
}

/** The Layout of one tab, drawn with the current selection. `touch` only matters for the Box tab. */
export function buildTab(tab: Tab, view: LayoutView = DEFAULT_VIEW, touch = false): Layout {
  const p = { ...view.product, tab };
  const d = p.design;
  const components: Component[] = [{ type: "motion", id: "motion", source: "gyroscope", rate: 25 }, ...topRow(tab)];
  switch (tab) {
    case "box": {
      components.push(swipe("box.pick", BOX_TYPES.map((b) => b.name), d.box, box(0.02, 0.14, 0.96, 0.17)));
      if (touch) {
        components.push(
          { type: "joystick", id: "orbit", label: "ORBIT", ...box(0.02, 0.34, 0.31, 0.42) },
          { type: "joystick", id: "rotate", label: "SPIN", ...box(0.34, 0.34, 0.31, 0.42) },
          flat("all.reset", "START OVER", box(0.68, 0.34, 0.3, 0.14)),
        );
      } else {
        components.push(
          { type: "joystick", id: "orbit", label: "ORBIT", ...box(0.02, 0.34, 0.46, 0.42) },
          flat("all.reset", "START OVER", box(0.52, 0.34, 0.46, 0.14)),
        );
      }
      break;
    }
    case "color": {
      components.push(
        flat("target.body", "BOX", box(0.02, 0.14, 0.47, 0.09), p.colorTarget === "body"),
        flat("target.lid", "LID", box(0.51, 0.14, 0.47, 0.09), p.colorTarget === "lid"),
        colorKeypad(shownColor(p), box(0.02, 0.26, 0.96, 0.5)),
      );
      break;
    }
    case "pattern": {
      components.push(
        {
          type: "keypad",
          id: "pattern.pick",
          keys: PATTERN_IDS.map((id) => ({ id, label: PATTERN_KEYS[id] })),
          columns: 4,
          selected: d.pattern,
          ...box(0.02, 0.14, 0.96, 0.33),
        },
        colorKeypad(shownColor(p), box(0.02, 0.5, 0.96, 0.26)),
      );
      break;
    }
    case "sticker": {
      const face = p.stickerFace;
      const size = faceSize(boxAt(d.box), face);
      const wPx = size.w * FACE_PX;
      const hPx = size.h * FACE_PX;
      const base = stickerBasePx(wPx, hPx);
      const items = d.stickers.flatMap((s, i) =>
        s.face === face
          ? [
              {
                id: stickerItemId(i),
                label: stickerLabel(s),
                x: s.x,
                y: s.y,
                size: Math.min(2, (base * s.size) / hPx),
                rotation: s.rotation,
              },
            ]
          : [],
      );
      const selected = p.selectedSticker !== null && d.stickers[p.selectedSticker]?.face === face ? p.selectedSticker : null;
      components.push(
        {
          type: "keypad",
          id: "face.pick",
          keys: FACE_IDS.map((id) => ({ id, label: FACE_KEYS[id] })),
          columns: 5,
          selected: face,
          ...box(0.02, 0.13, 0.96, 0.07),
        },
        {
          type: "board",
          id: "sticker.board",
          aspect: size.w / size.h,
          color: COLORS[face === "top" ? d.lid : d.body].hex,
          palette: [...STICKER_IDS.map((id) => ({ id, label: STICKERS[id].glyph })), { id: "text", label: "Aa" }],
          items,
          ...(selected !== null ? { selected: stickerItemId(selected) } : {}),
          ...box(0.02, 0.215, 0.96, 0.49),
        },
        flat("sticker.rotl", "⟲", box(0.02, 0.715, 0.225, 0.055)),
        flat("sticker.rotr", "⟳", box(0.265, 0.715, 0.225, 0.055)),
        flat("sticker.remove", "✕", box(0.51, 0.715, 0.225, 0.055)),
        flat("sticker.clear", "CLEAR", box(0.755, 0.715, 0.225, 0.055)),
      );
      // With a sticker selected, the dial along the bottom sizes it instead of zooming.
      if (selected !== null) {
        const v = (d.stickers[selected]!.size - SIZE_MIN) / SIZE_STEP;
        components.push(dial("sticker.size", SIZE_MARKS, Math.min(SIZE_MARKS.length - 1, Math.max(0, v)), box(0.02, 0.78, 0.96, 0.2)));
        return { components, sound: false, title: PHONE_TITLE };
      }
      break;
    }
    case "ribbon": {
      components.push(
        {
          type: "keypad",
          id: "ribbon.pick",
          keys: RIBBON_IDS.map((id) => ({ id, label: RIBBON_KEYS[id] })),
          columns: 4,
          selected: d.ribbon,
          ...box(0.02, 0.14, 0.96, 0.12),
        },
        colorKeypad(shownColor(p), box(0.02, 0.3, 0.96, 0.46)),
      );
      break;
    }
  }
  components.push(zoomDial(view.zoom));
  return { components, sound: false, title: PHONE_TITLE };
}

/**
 * The text screen of the Stickers tab. The text field opens the phone's own keyboard: what is
 * typed sets the words of the selected text sticker, or starts a new one on the current face.
 * The font and color keys change the selected text, and set the font and color of the next one.
 */
export function buildTextScreen(view: LayoutView = DEFAULT_VIEW): Layout {
  const p = { ...view.product, tab: "sticker" as const };
  const i = selectedText(p);
  const current = i < 0 ? null : p.design.stickers[i]!;
  const components: Component[] = [
    { type: "motion", id: "motion", source: "gyroscope", rate: 25 },
    ...topRow("sticker"),
    {
      type: "textfield",
      id: "text.input",
      label: "Tap to type",
      value: current?.text ?? "",
      maxLength: TEXT_MAX,
      ...box(0.02, 0.14, 0.72, 0.1),
    },
    flat("text.done", "✓", box(0.76, 0.14, 0.22, 0.1)),
    {
      type: "keypad",
      id: "text.font",
      keys: FONT_IDS.map((id) => ({ id, label: FONT_KEYS[id] })),
      columns: FONT_IDS.length,
      selected: current?.font ?? p.textFont,
      ...box(0.02, 0.28, 0.96, 0.1),
    },
    {
      type: "keypad",
      id: "text.color",
      keys: COLOR_IDS.map((id) => ({ id, color: COLORS[id].hex })),
      columns: 6,
      selected: current?.color ?? p.textColor,
      ...box(0.02, 0.42, 0.96, 0.3),
    },
    zoomDial(view.zoom),
  ];
  return { components, sound: false, title: PHONE_TITLE };
}

/** The Layout of a wire mode. An unknown name gives the Box screen. */
export function wireLayout(wire: string, view: LayoutView = DEFAULT_VIEW): Layout {
  if (wire === "box.touch") return buildTab("box", view, true);
  if (wire === "sticker.text") return buildTextScreen(view);
  const tab = (TABS as readonly string[]).includes(wire) ? (wire as Tab) : "box";
  return buildTab(tab, view, false);
}

/**
 * What the phone shows for a wire mode apart from the zoom dial. When this changes the Layout
 * is sent again, and when it does not the phone is left alone, so a finger on a dial or a
 * slider is never interrupted.
 */
export function selectionKey(wire: string, p: ProductState, epoch: number | string): string {
  const d = p.design;
  const parts: unknown[] = [wire, epoch];
  switch (wire) {
    case "box":
    case "box.touch":
      parts.push(d.box);
      break;
    case "color":
      parts.push(p.colorTarget, shownColor({ ...p, tab: "color" }));
      break;
    case "pattern":
      parts.push(d.pattern, d.patternColor);
      break;
    case "sticker": {
      // Positions are left out: the phone already shows where it dragged a sticker, and a resend
      // while a finger is down would only get in the way. Moves made elsewhere bump the epoch.
      const onFace = d.stickers.flatMap((s, i) => (s.face === p.stickerFace ? [[i, s.kind, s.size, s.rotation, s.text]] : []));
      parts.push(p.stickerFace, p.selectedSticker, targetSticker(p), onFace, p.design.lid, p.design.body);
      break;
    }
    case "ribbon":
      parts.push(d.ribbon, d.ribbonColor);
      break;
    case "sticker.text": {
      const i = selectedText(p);
      const s = i < 0 ? null : d.stickers[i]!;
      // The text itself is left out: the phone's field already shows what was typed, and a resend while typing would only get in the way.
      parts.push(p.textFont, p.textColor, i, s?.font ?? null, s?.color ?? null);
      break;
    }
  }
  return JSON.stringify(parts);
}

/**
 * Every input name any phone screen can send. Some controls show only for a selection (the
 * size dial needs a selected sticker), so screens are built with and without one.
 */
export function allInputNames(): string[] {
  const names = new Set<string>();
  const withSticker = reduce(defaultState, { type: "addSticker", kind: "pumpkin" }).state;
  for (const product of [defaultState, withSticker]) {
    for (const layout of Object.values(allWireLayouts({ product, zoom: 50 }))) {
      for (const n of inputNamesOfLayout(layout)) names.add(n);
    }
  }
  return [...names];
}

/** Every wire mode name mapped to its Layout. */
export function allWireLayouts(view: LayoutView = DEFAULT_VIEW): Record<string, Layout> {
  const out: Record<string, Layout> = {};
  for (const name of WIRE_MODES) out[name] = wireLayout(name, view);
  return out;
}

/** Input_Names a Layout can produce: buttons give `id.down` and `id.up`, others give `id`. */
export function inputNamesOfLayout(layout: Layout): string[] {
  const names: string[] = [];
  for (const c of layout.components) {
    if (c.type === "button" && c.id !== "button.fire") names.push(`${c.id}.down`, `${c.id}.up`);
    else names.push(c.id);
  }
  return names;
}

/** Problems the protocol schema does not report. An empty list means the Layout is valid. */
export function layoutProblems(layout: Layout): string[] {
  const problems: string[] = [];
  const comps = layout.components;
  if (comps.length > MAX_COMPONENTS) {
    problems.push(`too many components: ${comps.length} (max ${MAX_COMPONENTS})`);
  }
  const boxed: { id: string; b: Box }[] = [];
  for (const c of comps) {
    if (c.type !== "motion") {
      const { x, y, width, height } = c;
      const inside =
        x >= 0 && y >= 0 && width > 0 && height > 0 && x + width <= 1 + EPS && y + height <= 1 + EPS;
      if (!inside) problems.push(`component "${c.id}": rectangle outside 0..1`);
      boxed.push({ id: c.id, b: { x, y, width, height } });
    }
    if (c.type === "button" && c.label !== undefined && c.label.length > MAX_BUTTON_LABEL) {
      problems.push(`button "${c.id}": label longer than ${MAX_BUTTON_LABEL}`);
    }
    if (c.type === "keypad") {
      for (const k of c.keys) {
        if (k.label !== undefined && k.label.length > MAX_KEY_LABEL) {
          problems.push(`keypad "${c.id}": key "${k.id}" label longer than ${MAX_KEY_LABEL}`);
        }
      }
    }
  }
  for (let i = 0; i < boxed.length; i++) {
    for (let j = i + 1; j < boxed.length; j++) {
      const a = boxed[i]!;
      const b = boxed[j]!;
      const w = Math.min(a.b.x + a.b.width, b.b.x + b.b.width) - Math.max(a.b.x, b.b.x);
      const h = Math.min(a.b.y + a.b.height, b.b.y + b.b.height) - Math.max(a.b.y, b.b.y);
      if (w > EPS && h > EPS) problems.push(`components "${a.id}" and "${b.id}" overlap`);
    }
  }
  return problems;
}

/** Registers every valid Layout. Invalid Layouts and SDK errors are reported in `rejected`. */
export function registerAll(host: Pick<Motion, "registerMode">, view: LayoutView = DEFAULT_VIEW): { rejected: string[] } {
  const rejected: string[] = [];
  for (const [name, layout] of Object.entries(allWireLayouts(view))) {
    if (layoutProblems(layout).length > 0) {
      rejected.push(name);
      continue;
    }
    try {
      host.registerMode(name, layout);
    } catch {
      rejected.push(name);
    }
  }
  return { rejected };
}
