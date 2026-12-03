import { describe, expect, it } from "vitest";

import { HAPTIC_PATTERNS, planFeedback, type FeedbackSettings, type HapticKind } from "./feedback";
import type { GameEvent } from "./game/logic";

const ON: FeedbackSettings = { haptics: true, sound: true, reducedEffects: false };
const total = (p: readonly number[]) => p.reduce((a, b) => a + b, 0);

describe("haptic pattern totals", () => {
  it("shot and hit total 1 to 50 ms", () => {
    for (const k of ["shot", "hit"] as HapticKind[]) {
      expect(total(HAPTIC_PATTERNS[k])).toBeGreaterThanOrEqual(1);
      expect(total(HAPTIC_PATTERNS[k])).toBeLessThanOrEqual(50);
    }
  });

  it("kill, hurt and wave total 51 to 200 ms", () => {
    for (const k of ["kill", "hurt", "wave"] as HapticKind[]) {
      expect(total(HAPTIC_PATTERNS[k])).toBeGreaterThanOrEqual(51);
      expect(total(HAPTIC_PATTERNS[k])).toBeLessThanOrEqual(200);
    }
  });

  it("over totals 500 to 1000 ms", () => {
    expect(total(HAPTIC_PATTERNS.over)).toBeGreaterThanOrEqual(500);
    expect(total(HAPTIC_PATTERNS.over)).toBeLessThanOrEqual(1000);
  });

  it("planFeedback emits the pattern for a single event", () => {
    const out = planFeedback([{ type: "shot", gun: "pistol" }], ON);
    expect(out).toEqual([{ kind: "haptic", pattern: HAPTIC_PATTERNS.shot }]);
  });
});

describe("hurt flash", () => {
  const hurt: GameEvent[] = [{ type: "hurt", damage: 10 }];

  it("is a red flash of 100 to 500 ms", () => {
    const flash = planFeedback(hurt, ON).find((m) => m.kind === "visual");
    expect(flash).toBeDefined();
    if (flash?.kind !== "visual") throw new Error("expected visual");
    expect(flash.effect.type).toBe("flash");
    expect(flash.effect.durationMs).toBeGreaterThanOrEqual(100);
    expect(flash.effect.durationMs).toBeLessThanOrEqual(500);
  });

  it("is omitted under Reduced_Effects but the haptic remains", () => {
    const out = planFeedback(hurt, { ...ON, reducedEffects: true });
    expect(out.some((m) => m.kind === "visual")).toBe(false);
    expect(out.some((m) => m.kind === "haptic")).toBe(true);
  });
});

describe("wave and game-over messages", () => {
  it("wave gives a haptic, text with the wave number and an audio cue", () => {
    const out = planFeedback([{ type: "wave", wave: 3 }], ON);
    expect(out.map((m) => m.kind).sort()).toEqual(["audio", "haptic", "visual"]);
    const text = out.find((m) => m.kind === "visual");
    if (text?.kind !== "visual") throw new Error("expected visual");
    if (text.effect.type !== "text") throw new Error("expected text effect");
    expect(text.effect.text).toBe("WAVE 3");
  });

  it("game over gives a haptic, GAME OVER text and an audio cue", () => {
    const out = planFeedback([{ type: "over", score: 10, wave: 2 }], ON);
    expect(out.map((m) => m.kind).sort()).toEqual(["audio", "haptic", "visual"]);
    const text = out.find((m) => m.kind === "visual");
    if (text?.kind !== "visual") throw new Error("expected visual");
    if (text.effect.type !== "text") throw new Error("expected text effect");
    expect(text.effect.text).toBe("GAME OVER");
  });

  it("Reduced_Effects does not remove wave or game-over text", () => {
    const out = planFeedback(
      [{ type: "wave", wave: 2 }, { type: "over", score: 0, wave: 2 }],
      { ...ON, reducedEffects: true },
    );
    expect(out.filter((m) => m.kind === "visual")).toHaveLength(2);
  });
});

describe("sound and haptics off", () => {
  it("sound off omits audio and keeps haptic and text", () => {
    const out = planFeedback(
      [{ type: "wave", wave: 1 }, { type: "over", score: 0, wave: 1 }],
      { ...ON, sound: false },
    );
    expect(out.some((m) => m.kind === "audio")).toBe(false);
    expect(out.some((m) => m.kind === "haptic")).toBe(true);
    expect(out.filter((m) => m.kind === "visual")).toHaveLength(2);
  });

  it("haptics off omits haptic messages", () => {
    const out = planFeedback(
      [{ type: "shot", gun: "pistol" }, { type: "hurt", damage: 5 }],
      { ...ON, haptics: false },
    );
    expect(out.some((m) => m.kind === "haptic")).toBe(false);
  });

  it("no events gives no messages", () => {
    expect(planFeedback([], ON)).toEqual([]);
  });
});
