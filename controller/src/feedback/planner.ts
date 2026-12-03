import type { FeedbackPayload, Layout, RadarPoint, VisualEffect } from "@motionflow/protocol";

/** Duration of the screen flash that replaces vibration on devices without it. */
export const HAPTIC_FLASH_MS = 150;

export interface FeedbackContext {
  layout: Layout | null;
  feedbackEnabled: boolean;
  audioUnlocked: boolean;
  vibrationSupported: boolean;
}

/** Where a visual effect is drawn: one Component or the whole screen. */
export type VisualTarget = { kind: "screen" } | { kind: "component"; componentId: string };

export type FeedbackAction =
  | { kind: "none" }
  | { kind: "vibrate"; pattern: number[] }
  | { kind: "flash"; durationMs: number }
  | { kind: "tone"; frequency: number; durationMs: number; volume: number }
  | { kind: "visual"; target: VisualTarget; effect: VisualEffect }
  | { kind: "radar"; componentId: string; points: RadarPoint[] };

const NONE: FeedbackAction = { kind: "none" };

/** Decides what the controller should do for one validated feedback message. Pure. */
export function planFeedback(msg: FeedbackPayload, ctx: FeedbackContext): FeedbackAction {
  switch (msg.kind) {
    case "haptic":
      if (!ctx.feedbackEnabled) return NONE;
      return ctx.vibrationSupported
        ? { kind: "vibrate", pattern: [...msg.pattern] }
        : { kind: "flash", durationMs: HAPTIC_FLASH_MS };
    case "audio":
      if (!ctx.feedbackEnabled || !ctx.audioUnlocked) return NONE;
      return { kind: "tone", frequency: msg.frequency, durationMs: msg.durationMs, volume: msg.volume };
    case "visual": {
      if (msg.componentId === undefined) {
        return { kind: "visual", target: { kind: "screen" }, effect: msg.effect };
      }
      const target = ctx.layout?.components.find((c) => c.id === msg.componentId);
      // Motion Components have no on-screen area, so they cannot show an effect.
      if (!target || target.type === "motion") return NONE;
      return {
        kind: "visual",
        target: { kind: "component", componentId: target.id },
        effect: msg.effect,
      };
    }
    case "radar": {
      const target = ctx.layout?.components.find((c) => c.id === msg.componentId);
      if (!target || target.type !== "radar") return NONE;
      return { kind: "radar", componentId: target.id, points: msg.points.map((p) => ({ ...p })) };
    }
  }
}
