/**
 * Saved configuration: schema, defaults, tolerant parser and printer.
 * Pure: no DOM, no three, no timers, no storage access.
 */
import { z } from "zod";
import {
  BOX_TYPES,
  isFaceId,
  DEFAULT_DESIGN,
  MAX_STICKERS,
  isColorId,
  isPatternId,
  isRibbonId,
  isStickerKind,
  isFontId,
  cleanText,
  DEFAULT_FONT,
  DEFAULT_TEXT_COLOR,
  quantizePosition,
  quantizeRotation,
  quantizeSize,
  type Design,
} from "./catalog";

export interface SavedConfig {
  version: 2;
  design: Design;
  /** 0.25..2 step 0.25, default 1. */
  motionSensitivity: number;
  tips: { enabled: boolean; dismissed: boolean };
}

export const CONFIG_KEY = "package-decorator.config.v2";

function makeDefault(): SavedConfig {
  return {
    version: 2,
    design: { ...DEFAULT_DESIGN, stickers: [] },
    motionSensitivity: 1,
    tips: { enabled: true, dismissed: false },
  };
}

export const defaultConfig: SavedConfig = makeDefault();

const TipsSchema = z.object({ enabled: z.boolean(), dismissed: z.boolean() });
const StickerShape = z.object({
  kind: z.string(),
  face: z.string().optional(),
  x: z.number(),
  y: z.number(),
  size: z.number(),
  rotation: z.number().optional(),
  text: z.string().optional(),
  font: z.string().optional(),
  color: z.string().optional(),
});
const TopSchema = z.object({
  version: z.literal(2).catch(2),
  design: z.unknown(),
  motionSensitivity: z.unknown(),
  tips: z.unknown(),
});

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function quantizeSensitivity(v: number): number {
  return clamp(Math.round(clamp(v, 0.25, 2) * 4) / 4, 0.25, 2);
}

/** Reads a design from untrusted data, field by field. Anything invalid keeps its default. */
function parseDesign(raw: unknown): Design {
  const out: Design = { ...DEFAULT_DESIGN, stickers: [] };
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return out;
  const r = raw as Record<string, unknown>;
  if (typeof r.box === "number" && Number.isInteger(r.box) && r.box >= 0 && r.box < BOX_TYPES.length) out.box = r.box;
  if (isColorId(r.body)) out.body = r.body;
  if (isColorId(r.lid)) out.lid = r.lid;
  if (isPatternId(r.pattern)) out.pattern = r.pattern;
  if (isColorId(r.patternColor)) out.patternColor = r.patternColor;
  if (isRibbonId(r.ribbon)) out.ribbon = r.ribbon;
  if (isColorId(r.ribbonColor)) out.ribbonColor = r.ribbonColor;
  if (Array.isArray(r.stickers)) {
    for (const item of r.stickers) {
      if (out.stickers.length >= MAX_STICKERS) break;
      const s = StickerShape.safeParse(item);
      if (!s.success || !isStickerKind(s.data.kind)) continue;
      const text = cleanText(s.data.text);
      if (s.data.kind === "text" && text === "") continue;
      out.stickers.push({
        kind: s.data.kind,
        face: isFaceId(s.data.face) ? s.data.face : "front",
        x: quantizePosition(s.data.x),
        y: quantizePosition(s.data.y),
        size: quantizeSize(s.data.size),
        rotation: quantizeRotation(s.data.rotation ?? 0),
        ...(s.data.kind === "text"
          ? {
              text,
              font: isFontId(s.data.font) ? s.data.font : DEFAULT_FONT,
              color: isColorId(s.data.color) ? s.data.color : DEFAULT_TEXT_COLOR,
            }
          : {}),
      });
    }
  }
  return out;
}

/** Parses stored text into a valid configuration. Never throws. */
export function parseConfig(text: string | null | undefined): SavedConfig {
  const out = makeDefault();
  try {
    if (typeof text !== "string") return out;
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return out;
    }
    const top = TopSchema.safeParse(raw);
    if (!top.success) return out;
    out.design = parseDesign(top.data.design);
    const sens = z.number().finite().safeParse(top.data.motionSensitivity);
    if (sens.success) out.motionSensitivity = quantizeSensitivity(sens.data);
    const tips = TipsSchema.safeParse(top.data.tips);
    if (tips.success) out.tips = { enabled: tips.data.enabled, dismissed: tips.data.dismissed };
    return out;
  } catch {
    return makeDefault();
  }
}

/** Serializes the schema fields only. */
export function printConfig(config: SavedConfig): string {
  const d = config.design;
  return JSON.stringify({
    version: 2,
    design: {
      box: d.box,
      body: d.body,
      lid: d.lid,
      pattern: d.pattern,
      patternColor: d.patternColor,
      ribbon: d.ribbon,
      ribbonColor: d.ribbonColor,
      stickers: d.stickers.map((s) => ({
        kind: s.kind,
        face: s.face,
        x: s.x,
        y: s.y,
        size: s.size,
        rotation: s.rotation,
        ...(s.kind === "text" ? { text: s.text, font: s.font, color: s.color } : {}),
      })),
    },
    motionSensitivity: config.motionSensitivity,
    tips: { enabled: config.tips.enabled, dismissed: config.tips.dismissed },
  });
}
