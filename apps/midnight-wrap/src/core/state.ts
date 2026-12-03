/**
 * Decorator state and its reducer. Pure: no DOM, no three, no timers.
 * Desktop controls, the phone router and the config loader all dispatch the
 * same actions, so this is the single source of truth.
 */
import {
  BOX_TYPES,
  DEFAULT_DESIGN,
  DEFAULT_FONT,
  DEFAULT_TEXT_COLOR,
  type FontId,
  MAX_STICKERS,
  PATTERN_IDS,
  RIBBON_IDS,
  isColorId,
  isFaceId,
  isStickerId,
  isStickerKind,
  isFontId,
  cleanText,
  quantizePosition,
  quantizeRotation,
  quantizeSize,
  ROTATION_STEP,
  type ColorId,
  type Design,
  type FaceId,
  type PatternId,
  type RibbonId,
  type StickerId,
} from "./catalog";

/** The phone screens, and the desktop panels. One per step of decorating. */
export const TABS = ["box", "color", "pattern", "sticker", "ribbon"] as const;
export type Tab = (typeof TABS)[number];

export const TAB_LABELS: Record<Tab, string> = {
  box: "Box",
  color: "Color",
  pattern: "Wrap",
  sticker: "Stickers",
  ribbon: "Ribbon",
};

/** Which part of the box the color keys paint on the Color tab. */
export type ColorTarget = "body" | "lid";

export interface ProductState {
  design: Design;
  tab: Tab;
  colorTarget: ColorTarget;
  /** The face of the box that new stickers go on. */
  stickerFace: FaceId;
  /**
   * Index in `design.stickers` of the sticker that move, size, rotate and remove act on, or null.
   * It is always on `stickerFace`. With none selected they act on the newest sticker on the face.
   */
  selectedSticker: number | null;
  /** On the Stickers tab: the picture screen, or the keyboard for text stickers. */
  stickerView: "pick" | "text";
  /** Font and color the next text sticker gets. They follow the text sticker you pick. */
  textFont: FontId;
  textColor: ColorId;
}

export type Action =
  | { type: "setTab"; tab: Tab }
  | { type: "setBox"; index: number }
  | { type: "cycleBox"; dir: 1 | -1 }
  | { type: "setColorTarget"; target: ColorTarget }
  | { type: "pickColor"; color: ColorId }
  | { type: "setPattern"; index: number }
  | { type: "setRibbon"; index: number }
  | { type: "setFace"; face: FaceId }
  /** `x` and `y` place it, as fractions of the face. Without them it goes in the next free slot. */
  | { type: "addSticker"; kind: StickerId; x?: number; y?: number }
  | { type: "selectSticker"; index: number | null }
  | { type: "setStickerView"; view: "pick" | "text" }
  /** Sets the words of the selected text sticker. With none selected, non-empty text starts a new one. Empty text removes it. */
  | { type: "setText"; value: string }
  | { type: "setFont"; font: FontId }
  | { type: "setTextColor"; color: ColorId }
  /** Puts a sticker at a spot on its face. */
  | { type: "placeSticker"; index: number; x: number; y: number }
  /** Nudges the target sticker. */
  | { type: "moveSticker"; dx: number; dy: number }
  | { type: "sizeSticker"; size: number }
  | { type: "rotateSticker"; dir: 1 | -1 }
  | { type: "removeSticker" }
  | { type: "clearStickers" }
  | { type: "resetAll" }
  | { type: "load"; design: Design };

export type Rejection = "sticker_limit" | "no_sticker";

export interface Reduced {
  state: ProductState;
  rejected: Rejection | null;
}

function freshDesign(): Design {
  return { ...DEFAULT_DESIGN, stickers: [] };
}

export const defaultState: ProductState = {
  design: freshDesign(),
  tab: "box",
  colorTarget: "body",
  stickerFace: "front",
  selectedSticker: null,
  stickerView: "pick",
  textFont: DEFAULT_FONT,
  textColor: DEFAULT_TEXT_COLOR,
};

function same(state: ProductState): Reduced {
  return { state, rejected: null };
}

function reject(state: ProductState, rejected: Rejection): Reduced {
  return { state, rejected };
}

function withDesign(state: ProductState, patch: Partial<Design>): Reduced {
  return same({ ...state, design: { ...state.design, ...patch } });
}

/** New stickers fan out from the middle of a face and keep clear of the ribbon, which runs down the middle. */
const SLOTS: readonly (readonly [number, number])[] = [
  [0.27, 0.5],
  [0.73, 0.5],
  [0.27, 0.25],
  [0.73, 0.25],
  [0.27, 0.75],
  [0.73, 0.75],
  [0.5, 0.2],
  [0.5, 0.8],
  [0.15, 0.5],
  [0.85, 0.5],
  [0.15, 0.15],
  [0.85, 0.85],
];

/** Index in `design.stickers` of the newest sticker on `face`, or -1. */
export function newestOnFace(d: Design, face: FaceId): number {
  for (let i = d.stickers.length - 1; i >= 0; i--) if (d.stickers[i]!.face === face) return i;
  return -1;
}

/** Index of the selected sticker when it is a text sticker on the current face, or -1. */
export function selectedText(state: ProductState): number {
  const sel = state.selectedSticker;
  const s = sel === null ? undefined : state.design.stickers[sel];
  return sel !== null && s !== undefined && s.kind === "text" && s.face === state.stickerFace ? sel : -1;
}

/** Index of the sticker that edits act on: the selected one, or the newest on the face. -1 when the face has none. */
export function targetSticker(state: ProductState): number {
  const sel = state.selectedSticker;
  if (sel !== null && state.design.stickers[sel]?.face === state.stickerFace) return sel;
  return newestOnFace(state.design, state.stickerFace);
}

function replaceAt<T>(list: readonly T[], index: number, item: T): T[] {
  return list.map((x, i) => (i === index ? item : x));
}

/** Returns a design in which every field is valid. Used for loaded data. */
export function normalizeDesign(d: Design): Design {
  const stickers = d.stickers
    .filter((s) => isStickerKind(s.kind) && (s.kind !== "text" || cleanText(s.text) !== ""))
    .slice(0, MAX_STICKERS)
    .map((s) => ({
      kind: s.kind,
      face: isFaceId(s.face) ? s.face : ("front" as FaceId),
      x: quantizePosition(s.x),
      y: quantizePosition(s.y),
      size: quantizeSize(s.size),
      rotation: quantizeRotation(s.rotation),
      ...(s.kind === "text"
        ? {
            text: cleanText(s.text),
            font: isFontId(s.font) ? s.font : DEFAULT_FONT,
            color: isColorId(s.color) ? s.color : DEFAULT_TEXT_COLOR,
          }
        : {}),
    }));
  const f = DEFAULT_DESIGN;
  return {
    box: Number.isInteger(d.box) && d.box >= 0 && d.box < BOX_TYPES.length ? d.box : f.box,
    body: isColorId(d.body) ? d.body : f.body,
    lid: isColorId(d.lid) ? d.lid : f.lid,
    pattern: (PATTERN_IDS as readonly string[]).includes(d.pattern) ? d.pattern : f.pattern,
    patternColor: isColorId(d.patternColor) ? d.patternColor : f.patternColor,
    ribbon: (RIBBON_IDS as readonly string[]).includes(d.ribbon) ? d.ribbon : f.ribbon,
    ribbonColor: isColorId(d.ribbonColor) ? d.ribbonColor : f.ribbonColor,
    stickers,
  };
}

export function reduce(state: ProductState, action: Action): Reduced {
  const d = state.design;
  switch (action.type) {
    case "setTab": {
      if (!TABS.includes(action.tab)) return same(state);
      if (action.tab === state.tab) {
        // Tapping the Stickers tab again on the keyboard screen goes back to the pictures.
        return state.tab === "sticker" && state.stickerView === "text" ? same({ ...state, stickerView: "pick" }) : same(state);
      }
      return same({ ...state, tab: action.tab, stickerView: "pick" });
    }
    case "setBox": {
      if (!Number.isInteger(action.index) || action.index < 0 || action.index >= BOX_TYPES.length) return same(state);
      if (action.index === d.box) return same(state);
      return withDesign(state, { box: action.index });
    }
    case "cycleBox": {
      const n = BOX_TYPES.length;
      return withDesign(state, { box: (d.box + action.dir + n) % n });
    }
    case "setColorTarget": {
      if (action.target !== "body" && action.target !== "lid") return same(state);
      if (action.target === state.colorTarget) return same(state);
      return same({ ...state, colorTarget: action.target });
    }
    case "pickColor": {
      if (!isColorId(action.color)) return same(state);
      // The color keys paint what the current tab is about.
      let patch: Partial<Design>;
      if (state.tab === "pattern") patch = { patternColor: action.color };
      else if (state.tab === "ribbon") patch = { ribbonColor: action.color };
      else patch = state.colorTarget === "lid" ? { lid: action.color } : { body: action.color };
      const key = Object.keys(patch)[0] as keyof Design;
      if (d[key] === patch[key]) return same(state);
      return withDesign(state, patch);
    }
    case "setPattern": {
      const id = PATTERN_IDS[action.index] as PatternId | undefined;
      if (!Number.isInteger(action.index) || id === undefined || id === d.pattern) return same(state);
      return withDesign(state, { pattern: id });
    }
    case "setRibbon": {
      const id = RIBBON_IDS[action.index] as RibbonId | undefined;
      if (!Number.isInteger(action.index) || id === undefined || id === d.ribbon) return same(state);
      return withDesign(state, { ribbon: id });
    }
    case "setFace": {
      if (!isFaceId(action.face) || action.face === state.stickerFace) return same(state);
      return same({ ...state, stickerFace: action.face, selectedSticker: null });
    }
    case "addSticker": {
      if (!isStickerId(action.kind)) return same(state);
      if (d.stickers.length >= MAX_STICKERS) return reject(state, "sticker_limit");
      const onFace = d.stickers.filter((k) => k.face === state.stickerFace).length;
      const [sx, sy] = SLOTS[onFace % SLOTS.length]!;
      const placed = action.x !== undefined && action.y !== undefined && Number.isFinite(action.x) && Number.isFinite(action.y);
      const sticker = {
        kind: action.kind,
        face: state.stickerFace,
        x: quantizePosition(placed ? action.x! : sx),
        y: quantizePosition(placed ? action.y! : sy),
        size: 1,
        rotation: 0,
      };
      return same({
        ...state,
        design: { ...d, stickers: [...d.stickers, sticker] },
        selectedSticker: d.stickers.length,
      });
    }
    case "selectSticker": {
      const i = action.index;
      if (i === null) return state.selectedSticker === null ? same(state) : same({ ...state, selectedSticker: null });
      if (!Number.isInteger(i) || d.stickers[i]?.face !== state.stickerFace || i === state.selectedSticker) return same(state);
      return same({ ...state, selectedSticker: i });
    }
    case "setStickerView": {
      if (action.view !== "pick" && action.view !== "text") return same(state);
      if (action.view === state.stickerView) return same(state);
      return same({ ...state, stickerView: action.view });
    }
    case "setFont": {
      if (!isFontId(action.font)) return same(state);
      const i = selectedText(state);
      const next = { ...state, textFont: action.font };
      if (i < 0) return same(action.font === state.textFont ? state : next);
      const cur = d.stickers[i]!;
      if (cur.font === action.font && state.textFont === action.font) return same(state);
      return same({ ...next, design: { ...d, stickers: replaceAt(d.stickers, i, { ...cur, font: action.font }) } });
    }
    case "setTextColor": {
      if (!isColorId(action.color)) return same(state);
      const i = selectedText(state);
      const next = { ...state, textColor: action.color };
      if (i < 0) return same(action.color === state.textColor ? state : next);
      const cur = d.stickers[i]!;
      if (cur.color === action.color && state.textColor === action.color) return same(state);
      return same({ ...next, design: { ...d, stickers: replaceAt(d.stickers, i, { ...cur, color: action.color }) } });
    }
    case "setText": {
      if (typeof action.value !== "string") return same(state);
      const text = cleanText(action.value);
      const i = selectedText(state);
      if (i < 0) {
        if (text === "") return same(state);
        if (d.stickers.length >= MAX_STICKERS) return reject(state, "sticker_limit");
        const onFace = d.stickers.filter((k) => k.face === state.stickerFace).length;
        const [sx, sy] = SLOTS[onFace % SLOTS.length]!;
        const sticker = {
          kind: "text" as const,
          face: state.stickerFace,
          x: quantizePosition(sx),
          y: quantizePosition(sy),
          size: 1,
          rotation: 0,
          text,
          font: state.textFont,
          color: state.textColor,
        };
        return same({ ...state, design: { ...d, stickers: [...d.stickers, sticker] }, selectedSticker: d.stickers.length });
      }
      const cur = d.stickers[i]!;
      if (text === "") {
        return same({ ...state, design: { ...d, stickers: d.stickers.filter((_, k) => k !== i) }, selectedSticker: null });
      }
      if (text === cur.text) return same(state);
      return withDesign(state, { stickers: replaceAt(d.stickers, i, { ...cur, text }) });
    }
    case "placeSticker": {
      const cur = d.stickers[action.index];
      if (cur === undefined || cur.face !== state.stickerFace) return same(state);
      if (!Number.isFinite(action.x) || !Number.isFinite(action.y)) return same(state);
      const x = quantizePosition(action.x);
      const y = quantizePosition(action.y);
      if (x === cur.x && y === cur.y) return same(state);
      return withDesign(state, { stickers: replaceAt(d.stickers, action.index, { ...cur, x, y }) });
    }
    case "moveSticker": {
      const i = targetSticker(state);
      if (i < 0) return reject(state, "no_sticker");
      if (!Number.isFinite(action.dx) || !Number.isFinite(action.dy)) return same(state);
      const cur = d.stickers[i]!;
      const x = quantizePosition(cur.x + action.dx);
      const y = quantizePosition(cur.y + action.dy);
      if (x === cur.x && y === cur.y) return same(state);
      return withDesign(state, { stickers: replaceAt(d.stickers, i, { ...cur, x, y }) });
    }
    case "sizeSticker": {
      const i = targetSticker(state);
      if (i < 0) return reject(state, "no_sticker");
      if (!Number.isFinite(action.size)) return same(state);
      const cur = d.stickers[i]!;
      const size = quantizeSize(action.size);
      if (size === cur.size) return same(state);
      return withDesign(state, { stickers: replaceAt(d.stickers, i, { ...cur, size }) });
    }
    case "rotateSticker": {
      const i = targetSticker(state);
      if (i < 0) return reject(state, "no_sticker");
      const cur = d.stickers[i]!;
      const rotation = quantizeRotation(cur.rotation + action.dir * ROTATION_STEP);
      return withDesign(state, { stickers: replaceAt(d.stickers, i, { ...cur, rotation }) });
    }
    case "removeSticker": {
      const i = targetSticker(state);
      if (i < 0) return reject(state, "no_sticker");
      return same({ ...state, design: { ...d, stickers: d.stickers.filter((_, k) => k !== i) }, selectedSticker: null });
    }
    case "clearStickers": {
      if (newestOnFace(d, state.stickerFace) < 0) return same(state);
      return same({
        ...state,
        design: { ...d, stickers: d.stickers.filter((k) => k.face !== state.stickerFace) },
        selectedSticker: null,
      });
    }
    case "resetAll":
      return same({
        ...state,
        design: freshDesign(),
        colorTarget: "body",
        stickerFace: "front",
        selectedSticker: null,
        stickerView: "pick",
        textFont: DEFAULT_FONT,
        textColor: DEFAULT_TEXT_COLOR,
      });
    case "load":
      return same({ ...state, design: normalizeDesign(action.design), selectedSticker: null });
  }
}
