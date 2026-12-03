/**
 * Catalog for the package decorator: box types, Halloween colors, wrapping paper, ribbons, box
 * faces and stickers.
 * Pure data and pure functions, no DOM or three.
 */

export interface BoxType {
  id: string;
  /** Name shown on the phone swipe panel, at most 12 characters. */
  name: string;
  shape: "box" | "cylinder";
  /** Width and depth for a box; the diameter is `width` for a cylinder. */
  width: number;
  height: number;
  depth: number;
  /** Height of the lid, which sits on top of the body. */
  lidHeight: number;
}

export const BOX_TYPES: readonly BoxType[] = [
  { id: "gift", name: "Gift box", shape: "box", width: 2.2, height: 1.6, depth: 2.2, lidHeight: 0.38 },
  { id: "tall", name: "Tall box", shape: "box", width: 1.5, height: 2.5, depth: 1.5, lidHeight: 0.38 },
  { id: "flat", name: "Flat box", shape: "box", width: 3, height: 0.9, depth: 2.4, lidHeight: 0.26 },
  { id: "tube", name: "Tube", shape: "cylinder", width: 1.7, height: 2.4, depth: 1.7, lidHeight: 0.34 },
  { id: "round", name: "Round box", shape: "cylinder", width: 2.8, height: 1.1, depth: 2.8, lidHeight: 0.3 },
];

export const COLOR_IDS = [
  "black",
  "bone",
  "orange",
  "blood",
  "purple",
  "plum",
  "slime",
  "moss",
  "midnight",
  "gold",
  "ash",
  "rust",
] as const;
export type ColorId = (typeof COLOR_IDS)[number];

/** A Halloween palette: pumpkin orange, witch purple, slime green, blood red and bone white. */
export const COLORS: Record<ColorId, { name: string; hex: string }> = {
  black: { name: "Black", hex: "#17141c" },
  bone: { name: "Bone", hex: "#f1ead8" },
  orange: { name: "Pumpkin", hex: "#f2761b" },
  blood: { name: "Blood", hex: "#a3151c" },
  purple: { name: "Witch", hex: "#6a3fb0" },
  plum: { name: "Plum", hex: "#3d1a55" },
  slime: { name: "Slime", hex: "#7bd33c" },
  moss: { name: "Moss", hex: "#2f5d34" },
  midnight: { name: "Midnight", hex: "#1a2350" },
  gold: { name: "Candle", hex: "#e0b030" },
  ash: { name: "Ash", hex: "#8d8a96" },
  rust: { name: "Rust", hex: "#8a3b12" },
};

/**
 * Halloween wrapping paper. The first four are plain designs drawn in the pattern color. The
 * rest tile a Halloween picture, with the pattern color as a glow around each one.
 */
export const PATTERN_IDS = [
  "plain",
  "stripes",
  "dots",
  "checks",
  "bats",
  "pumpkins",
  "ghosts",
  "skulls",
  "webs",
  "spiders",
  "moons",
  "candy",
] as const;
export type PatternId = (typeof PATTERN_IDS)[number];

/** Names shown on the desktop. */
export const PATTERN_NAMES: Record<PatternId, string> = {
  plain: "Plain",
  stripes: "Stripes",
  dots: "Polka dots",
  checks: "Checks",
  bats: "Bats",
  pumpkins: "Pumpkins",
  ghosts: "Ghosts",
  skulls: "Skulls",
  webs: "Cobwebs",
  spiders: "Spiders",
  moons: "Moons",
  candy: "Candy",
};

/** Key captions on the phone, at most 8 characters. A picture is shown as itself. */
export const PATTERN_KEYS: Record<PatternId, string> = {
  plain: "PLAIN",
  stripes: "STRIPES",
  dots: "DOTS",
  checks: "CHECKS",
  bats: "🦇",
  pumpkins: "🎃",
  ghosts: "👻",
  skulls: "💀",
  webs: "🕸️",
  spiders: "🕷️",
  moons: "🌙",
  candy: "🍬",
};

/** The picture tiled by a picture pattern. */
export const PATTERN_GLYPH: Partial<Record<PatternId, string>> = {
  bats: "🦇",
  pumpkins: "🎃",
  ghosts: "👻",
  skulls: "💀",
  webs: "🕸️",
  spiders: "🕷️",
  moons: "🌙",
  candy: "🍬",
};

export const RIBBON_IDS = ["none", "cross", "band", "bow"] as const;
export type RibbonId = (typeof RIBBON_IDS)[number];

export const RIBBON_NAMES: Record<RibbonId, string> = {
  none: "No ribbon",
  cross: "Cross",
  band: "Belt",
  bow: "Cross + bow",
};

/** Key captions on the phone. */
export const RIBBON_KEYS: Record<RibbonId, string> = {
  none: "NONE",
  cross: "CROSS",
  band: "BELT",
  bow: "BOW",
};

/** The faces of the box a sticker can go on. `top` is the lid. */
export const FACE_IDS = ["front", "right", "back", "left", "top"] as const;
export type FaceId = (typeof FACE_IDS)[number];

export const FACE_NAMES: Record<FaceId, string> = {
  front: "Front",
  right: "Right",
  back: "Back",
  left: "Left",
  top: "Top",
};

/** Key captions on the phone, at most 8 characters. */
export const FACE_KEYS: Record<FaceId, string> = {
  front: "FRONT",
  right: "RIGHT",
  back: "BACK",
  left: "LEFT",
  top: "TOP",
};

export function isFaceId(v: unknown): v is FaceId {
  return typeof v === "string" && (FACE_IDS as readonly string[]).includes(v);
}

export const STICKER_IDS = [
  "pumpkin",
  "ghost",
  "bat",
  "skull",
  "spider",
  "web",
  "witch",
  "candy",
  "moon",
  "cat",
  "zombie",
  "coffin",
] as const;
export type StickerId = (typeof STICKER_IDS)[number];

/** `glyph` is drawn on the box and used as the key label on the phone (at most 8 characters). Halloween only. */
export const STICKERS: Record<StickerId, { name: string; glyph: string }> = {
  pumpkin: { name: "Pumpkin", glyph: "🎃" },
  ghost: { name: "Ghost", glyph: "👻" },
  bat: { name: "Bat", glyph: "🦇" },
  skull: { name: "Skull", glyph: "💀" },
  spider: { name: "Spider", glyph: "🕷️" },
  web: { name: "Cobweb", glyph: "🕸️" },
  witch: { name: "Witch", glyph: "🧙" },
  candy: { name: "Candy", glyph: "🍬" },
  moon: { name: "Moon", glyph: "🌙" },
  cat: { name: "Black cat", glyph: "🐈‍⬛" },
  zombie: { name: "Zombie", glyph: "🧟" },
  coffin: { name: "Coffin", glyph: "⚰️" },
};

/** A sticker is a picture from `STICKERS` or a short piece of text. */
export type StickerKind = StickerId | "text";

export function isStickerKind(v: unknown): v is StickerKind {
  return v === "text" || isStickerId(v);
}

/** Fonts for text stickers. `style` and `family` make up the canvas font: `${style} ${px}px ${family}`. */
export const FONT_IDS = ["sans", "serif", "mono", "script", "block"] as const;
export type FontId = (typeof FONT_IDS)[number];

export const FONTS: Record<FontId, { name: string; style: string; family: string }> = {
  sans: { name: "Sans", style: "bold", family: "'Trebuchet MS', 'Helvetica Neue', Arial, sans-serif" },
  serif: { name: "Serif", style: "bold", family: "Georgia, 'Times New Roman', serif" },
  mono: { name: "Mono", style: "bold", family: "'Courier New', Courier, monospace" },
  script: { name: "Script", style: "italic bold", family: "'Brush Script MT', 'Snell Roundhand', 'Apple Chancery', cursive" },
  block: { name: "Block", style: "normal", family: "Impact, 'Arial Narrow Bold', 'Haettenschweiler', sans-serif" },
};

/** Key captions on the phone, at most 8 characters. */
export const FONT_KEYS: Record<FontId, string> = {
  sans: "SANS",
  serif: "SERIF",
  mono: "MONO",
  script: "SCRIPT",
  block: "BLOCK",
};

export function isFontId(v: unknown): v is FontId {
  return typeof v === "string" && (FONT_IDS as readonly string[]).includes(v);
}

export const DEFAULT_FONT: FontId = "sans";
export const DEFAULT_TEXT_COLOR: ColorId = "bone";

/** Longest text on a sticker, in UTF-16 units: the same unit the phone's text field counts. */
export const TEXT_MAX = 12;

/** Text from untrusted data: no control characters, edges trimmed, at most `TEXT_MAX`. Empty when nothing is left. */
export function cleanText(v: unknown): string {
  if (typeof v !== "string") return "";
  let out = "";
  for (const ch of v.replace(/[\u0000-\u001f\u007f-\u009f]/g, "")) {
    if (out.length + ch.length > TEXT_MAX) break;
    out += ch;
  }
  return out.trim();
}

/** The first `units` UTF-16 units of `text`, without cutting a character in two. */
export function clipText(text: string, units: number): string {
  let out = "";
  for (const ch of text) {
    if (out.length + ch.length > units) break;
    out += ch;
  }
  return out;
}

export const MAX_STICKERS = 12;
export const STICKER_SIZE_MIN = 0.5;
export const STICKER_SIZE_MAX = 2;
/** Stickers stay this far from the edge of the face, as a fraction of the face. */
export const STICKER_MARGIN = 0.08;

export interface Sticker {
  kind: StickerKind;
  /** The face of the box it sits on. */
  face: FaceId;
  /** Position on its face, 0..1 from the left as seen from outside the box. */
  x: number;
  /** Position on its face, 0..1 from the top. On the lid, the top edge is the back of the box. */
  y: number;
  /** 0.5..2, step 0.1. */
  size: number;
  /** Clockwise turn in degrees: 0..345, step 15. */
  rotation: number;
  /** The words of a text sticker. */
  text?: string;
  /** The font of a text sticker. */
  font?: FontId;
  /** The color of a text sticker. */
  color?: ColorId;
}

/** What a sticker shows on the phone board: its picture, or the start of its text (a board label holds 8 characters). */
export function stickerLabel(s: Sticker): string {
  return s.kind === "text" ? clipText(s.text ?? "", 8) || "?" : STICKERS[s.kind].glyph;
}

/** The whole look of one package. */
export interface Design {
  /** Index into `BOX_TYPES`. */
  box: number;
  body: ColorId;
  lid: ColorId;
  pattern: PatternId;
  patternColor: ColorId;
  ribbon: RibbonId;
  ribbonColor: ColorId;
  stickers: Sticker[];
}

export const DEFAULT_DESIGN: Design = {
  box: 0,
  body: "black",
  lid: "orange",
  pattern: "plain",
  patternColor: "orange",
  ribbon: "cross",
  ribbonColor: "purple",
  stickers: [],
};

export function boxAt(index: number): BoxType {
  return BOX_TYPES[index] ?? BOX_TYPES[0]!;
}

export function isColorId(v: unknown): v is ColorId {
  return typeof v === "string" && (COLOR_IDS as readonly string[]).includes(v);
}
export function isPatternId(v: unknown): v is PatternId {
  return typeof v === "string" && (PATTERN_IDS as readonly string[]).includes(v);
}
export function isRibbonId(v: unknown): v is RibbonId {
  return typeof v === "string" && (RIBBON_IDS as readonly string[]).includes(v);
}
export function isStickerId(v: unknown): v is StickerId {
  return typeof v === "string" && (STICKER_IDS as readonly string[]).includes(v);
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** Rounds to two decimals, so positions stay stable when saved and loaded. */
export function quantizePosition(v: number): number {
  return Math.round(clamp(Number.isFinite(v) ? v : 0.5, STICKER_MARGIN, 1 - STICKER_MARGIN) * 100) / 100;
}

/** Turn step for the rotate buttons, in degrees. */
export const ROTATION_STEP = 15;

/** Wraps to 0..345 and snaps to the rotation step. */
export function quantizeRotation(v: number): number {
  if (!Number.isFinite(v)) return 0;
  const snapped = Math.round(v / ROTATION_STEP) * ROTATION_STEP;
  return ((snapped % 360) + 360) % 360;
}

/** Pixels per scene unit on the face textures. The scene and the phone pad share it. */
export const FACE_PX = 170;
const LID_OVERHANG = 0.07;

/**
 * Size of one face of a box, in scene units, as the stickers see it. On a tube each side is a
 * quarter of the way round. The top is the lid.
 */
export function faceSize(type: BoxType, face: FaceId): { w: number; h: number } {
  const round = type.shape === "cylinder";
  const bodyH = type.height - type.lidHeight;
  const depth = round ? type.width : type.depth;
  if (face === "top") return { w: type.width + LID_OVERHANG * 2, h: depth + LID_OVERHANG * 2 };
  if (round) return { w: (Math.PI * type.width) / 4, h: bodyH };
  return { w: face === "front" || face === "back" ? type.width : depth, h: bodyH };
}

/** Font size in texture pixels for a sticker of size 1 on a face of `w` by `h` pixels. */
export function stickerBasePx(wPx: number, hPx: number): number {
  return Math.min(FACE_PX * 0.5, Math.min(wPx, hPx) * 0.42);
}

/** Rounds to one decimal inside the allowed range. */
export function quantizeSize(v: number): number {
  return Math.round(clamp(Number.isFinite(v) ? v : 1, STICKER_SIZE_MIN, STICKER_SIZE_MAX) * 10) / 10;
}

/** Key of the parts of a design that change the shape and the colors, so the scene can tell a sticker move from a rebuild. */
export function structureKey(d: Design): string {
  return [d.box, d.body, d.lid, d.pattern, d.patternColor, d.ribbon, d.ribbonColor].join("|");
}
