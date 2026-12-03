import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  HAPTIC_PATTERNS,
  HAPTIC_PRIORITY,
  planFeedback,
  type FeedbackSettings,
} from "../../src/feedback";
import type { GameEvent } from "../../src/game/logic";

const eventArb: fc.Arbitrary<GameEvent> = fc.oneof(
  fc.constant<GameEvent>({ type: "start" }),
  fc.constant<GameEvent>({ type: "shot" }),
  fc.constant<GameEvent>({ type: "dry" }),
  fc.constant<GameEvent>({ type: "reload" }),
  fc.constant<GameEvent>({ type: "reloaded" }),
  fc.record({ type: fc.constant("hit" as const), id: fc.nat(), headshot: fc.boolean() }),
  fc.record({
    type: fc.constant("kill" as const),
    id: fc.nat(),
    headshot: fc.boolean(),
    points: fc.nat(1000),
  }),
  fc.record({ type: fc.constant("hurt" as const), damage: fc.integer({ min: 1, max: 100 }) }),
  fc.record({ type: fc.constant("wave" as const), wave: fc.integer({ min: 1, max: 99 }) }),
  fc.record({ type: fc.constant("cleared" as const), wave: fc.integer({ min: 1, max: 99 }) }),
  fc.record({
    type: fc.constant("over" as const),
    score: fc.nat(100000),
    wave: fc.integer({ min: 1, max: 99 }),
  }),
);

const settingsArb: fc.Arbitrary<FeedbackSettings> = fc.record({
  haptics: fc.boolean(),
  sound: fc.boolean(),
  reducedEffects: fc.boolean(),
});

describe("zombie feedback properties", () => {
  // Feature: zombie-survival-game, Property 10: Haptic priority
  it("sends at most one haptic, of the highest-priority kind, and none when haptics are off", () => {
    // **Validates: Requirements 12.6, 12.7**
    fc.assert(
      fc.property(fc.array(eventArb, { maxLength: 12 }), settingsArb, (events, settings) => {
        const haptics = planFeedback(events, settings).filter((m) => m.kind === "haptic");
        expect(haptics.length).toBeLessThanOrEqual(1);

        const present = HAPTIC_PRIORITY.find((k) => events.some((e) => e.type === k));
        if (!settings.haptics || !present) {
          expect(haptics).toEqual([]);
        } else {
          expect(haptics).toEqual([{ kind: "haptic", pattern: HAPTIC_PATTERNS[present] }]);
        }
      }),
      { numRuns: 200 },
    );
  });
});
