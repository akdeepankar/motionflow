import { z } from "zod";

const deviceId = z.string().min(1).max(64);
const componentId = z.string().min(1).max(64);

/** Six-digit hexadecimal color such as `#ff00aa`. */
export const ColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);

const durationMs = z.number().int().min(50).max(5000);

/** One visual effect: `flash` and `pulse` carry a color and duration, `text` adds plain text. */
export const VisualEffectSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("flash"), color: ColorSchema, durationMs }).strict(),
  z.object({ type: z.literal("pulse"), color: ColorSchema, durationMs }).strict(),
  z
    .object({
      type: z.literal("text"),
      color: ColorSchema,
      durationMs,
      text: z.string().min(1).max(64),
    })
    .strict(),
]);
export type VisualEffect = z.infer<typeof VisualEffectSchema>;

/** One radar point. Angle 0 is the top, increasing clockwise; distance 1 is the outer edge. */
export const RadarPointSchema = z
  .object({
    angle: z.number().finite().min(0).lt(360),
    distance: z.number().finite().min(0).max(1),
    label: z.string().min(1).max(16).optional(),
  })
  .strict();
export type RadarPoint = z.infer<typeof RadarPointSchema>;

export const HapticFeedbackSchema = z
  .object({
    kind: z.literal("haptic"),
    deviceId: deviceId.optional(),
    pattern: z.array(z.number().int().min(1).max(1000)).min(1).max(16),
  })
  .strict();

export const VisualFeedbackSchema = z
  .object({
    kind: z.literal("visual"),
    deviceId: deviceId.optional(),
    componentId: componentId.optional(),
    effect: VisualEffectSchema,
  })
  .strict();

export const AudioFeedbackSchema = z
  .object({
    kind: z.literal("audio"),
    deviceId: deviceId.optional(),
    frequency: z.number().finite().min(50).max(5000),
    durationMs: z.number().int().min(20).max(2000),
    volume: z.number().finite().min(0).max(1),
  })
  .strict();

export const RadarFeedbackSchema = z
  .object({
    kind: z.literal("radar"),
    deviceId: deviceId.optional(),
    componentId,
    points: z.array(RadarPointSchema).max(64),
  })
  .strict();

export const FeedbackPayloadSchema = z.discriminatedUnion("kind", [
  HapticFeedbackSchema,
  VisualFeedbackSchema,
  AudioFeedbackSchema,
  RadarFeedbackSchema,
]);
export type FeedbackPayload = z.infer<typeof FeedbackPayloadSchema>;
