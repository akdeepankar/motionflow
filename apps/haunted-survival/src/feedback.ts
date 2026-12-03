import type { FeedbackPayload } from "@motionflow/core";

import type { GameEvent } from "./game/logic";

export type HapticKind = "over" | "hurt" | "kill" | "hit" | "shot" | "wave";

/** Highest priority first. `wave` is last so a frame never gets more than one haptic. */
export const HAPTIC_PRIORITY: readonly HapticKind[] = ["over", "hurt", "kill", "hit", "shot", "wave"];

/** Vibration patterns in milliseconds. Totals: shot 18, hit 35, kill 90, hurt 150, wave 80, over 700. */
export const HAPTIC_PATTERNS: Record<HapticKind, number[]> = {
  shot: [18],
  hit: [35],
  kill: [25, 40, 25],
  hurt: [150],
  wave: [80],
  over: [300, 100, 300],
};

export interface FeedbackSettings {
  haptics: boolean;
  sound: boolean;
  reducedEffects: boolean;
}

const HURT_FLASH_MS = 250;

/** Messages for one frame. At most one haptic message. The Phone_Link adds the `deviceId`. */
export function planFeedback(
  events: readonly GameEvent[],
  settings: FeedbackSettings,
): FeedbackPayload[] {
  const out: FeedbackPayload[] = [];

  if (settings.haptics) {
    const kind = HAPTIC_PRIORITY.find((k) => events.some((e) => e.type === k));
    if (kind) out.push({ kind: "haptic", pattern: [...HAPTIC_PATTERNS[kind]] });
  }

  if (!settings.reducedEffects && events.some((e) => e.type === "hurt")) {
    out.push({
      kind: "visual",
      effect: { type: "flash", color: "#ff0000", durationMs: HURT_FLASH_MS },
    });
  }

  for (const e of events) {
    if (e.type === "wave") {
      out.push({
        kind: "visual",
        effect: { type: "text", color: "#ffffff", durationMs: 1200, text: `WAVE ${e.wave}` },
      });
      if (settings.sound) out.push({ kind: "audio", frequency: 660, durationMs: 200, volume: 0.4 });
    } else if (e.type === "over") {
      out.push({
        kind: "visual",
        effect: { type: "text", color: "#ff0000", durationMs: 1500, text: "GAME OVER" },
      });
      if (settings.sound) out.push({ kind: "audio", frequency: 110, durationMs: 800, volume: 0.5 });
    }
  }

  return out;
}
