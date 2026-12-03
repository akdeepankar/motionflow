import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { FeedbackPayload, Layout } from "../../packages/protocol/src/index";
import {
  HAPTIC_FLASH_MS,
  planFeedback,
  type FeedbackAction,
  type FeedbackContext,
} from "../../controller/src/feedback/planner";

// Feature: controller-input-modes, Property 31: Feedback planner
// **Validates: Requirements 7.8, 13.1, 13.4, 13.5, 14.1, 14.2, 14.7, 15.1, 15.5, 15.7**

const NONE: FeedbackAction = { kind: "none" };
const box = { x: 0, y: 0, width: 0.5, height: 0.5 };

type Comp = Layout["components"][number];

const componentOfType = (type: Comp["type"], id: string): Comp => {
  switch (type) {
    case "button":
      return { type, id, ...box };
    case "joystick":
      return { type, id, ...box };
    case "slider":
      return { type, id, min: 0, max: 1, ...box };
    case "keypad":
      return { type, id, keys: [{ id: "k", label: "K" }], ...box };
    case "radar":
      return { type, id, ...box };
    case "motion":
      return { type, id, source: "tilt" };
  }
};

const typeArb = fc.constantFrom<Comp["type"]>("button", "joystick", "slider", "keypad", "radar", "motion");
const idArb = fc.constantFrom("a", "b", "c", "d", "e", "f");

const layoutArb: fc.Arbitrary<Layout | null> = fc.oneof(
  { weight: 1, arbitrary: fc.constant(null) },
  {
    weight: 6,
    arbitrary: fc
      .uniqueArray(fc.tuple(idArb, typeArb), { selector: ([id]) => id, minLength: 1, maxLength: 6 })
      .map((cs) => ({ components: cs.map(([id, t]) => componentOfType(t, id)) })),
  },
);

const ctxArb: fc.Arbitrary<FeedbackContext> = fc.record({
  layout: layoutArb,
  feedbackEnabled: fc.boolean(),
  audioUnlocked: fc.boolean(),
  vibrationSupported: fc.boolean(),
});

const effectArb = fc.oneof(
  fc.record({
    type: fc.constantFrom("flash" as const, "pulse" as const),
    color: fc.constantFrom("#ff0000", "#00ff00", "#123abc"),
    durationMs: fc.integer({ min: 50, max: 5000 }),
  }),
  fc.record({
    type: fc.constant("text" as const),
    color: fc.constant("#ffffff"),
    durationMs: fc.integer({ min: 50, max: 5000 }),
    text: fc.string({ minLength: 1, maxLength: 10 }),
  }),
);

const targetIdArb = fc.constantFrom("a", "b", "c", "d", "e", "f", "unknown");

const messageArb: fc.Arbitrary<FeedbackPayload> = fc.oneof(
  fc.record({
    kind: fc.constant("haptic" as const),
    pattern: fc.array(fc.integer({ min: 1, max: 1000 }), { minLength: 1, maxLength: 16 }),
  }),
  fc.record({
    kind: fc.constant("audio" as const),
    frequency: fc.double({ min: 50, max: 5000, noNaN: true }),
    durationMs: fc.integer({ min: 20, max: 2000 }),
    volume: fc.double({ min: 0, max: 1, noNaN: true }),
  }),
  fc
    .record(
      { kind: fc.constant("visual" as const), componentId: targetIdArb, effect: effectArb },
      { requiredKeys: ["kind", "effect"] },
    ),
  fc.record({
    kind: fc.constant("radar" as const),
    componentId: targetIdArb,
    points: fc.array(
      fc.record({
        angle: fc.double({ min: 0, max: 359.9, noNaN: true }),
        distance: fc.double({ min: 0, max: 1, noNaN: true }),
      }),
      { maxLength: 8 },
    ),
  }),
) as fc.Arbitrary<FeedbackPayload>;

/** Reference model written from the requirements. */
function expected(msg: FeedbackPayload, ctx: FeedbackContext): FeedbackAction {
  const find = (id: string): Comp | undefined => ctx.layout?.components.find((c) => c.id === id);
  switch (msg.kind) {
    case "haptic":
      if (!ctx.feedbackEnabled) return NONE;
      return ctx.vibrationSupported
        ? { kind: "vibrate", pattern: msg.pattern }
        : { kind: "flash", durationMs: 150 };
    case "audio":
      return ctx.feedbackEnabled && ctx.audioUnlocked
        ? { kind: "tone", frequency: msg.frequency, durationMs: msg.durationMs, volume: msg.volume }
        : NONE;
    case "visual": {
      if (msg.componentId === undefined) {
        return { kind: "visual", target: { kind: "screen" }, effect: msg.effect };
      }
      const c = find(msg.componentId);
      if (!c || c.type === "motion") return NONE;
      return { kind: "visual", target: { kind: "component", componentId: c.id }, effect: msg.effect };
    }
    case "radar": {
      const c = find(msg.componentId);
      return c && c.type === "radar"
        ? { kind: "radar", componentId: c.id, points: msg.points }
        : NONE;
    }
  }
}

describe("Property 31: Feedback planner", () => {
  it("matches the reference model for every message and context", () => {
    fc.assert(
      fc.property(messageArb, ctxArb, (msg, ctx) => {
        expect(planFeedback(msg, ctx)).toEqual(expected(msg, ctx));
      }),
      { numRuns: 500 },
    );
  });

  it("does not alias the message's pattern or points arrays", () => {
    const pattern = [10, 20];
    const ctx: FeedbackContext = { layout: null, feedbackEnabled: true, audioUnlocked: true, vibrationSupported: true };
    const out = planFeedback({ kind: "haptic", pattern }, ctx);
    expect(out).toEqual({ kind: "vibrate", pattern: [10, 20] });
    if (out.kind === "vibrate") expect(out.pattern).not.toBe(pattern);
  });

  it("uses a 150 ms flash when vibration is unsupported", () => {
    expect(HAPTIC_FLASH_MS).toBe(150);
    const ctx: FeedbackContext = { layout: null, feedbackEnabled: true, audioUnlocked: false, vibrationSupported: false };
    expect(planFeedback({ kind: "haptic", pattern: [5] }, ctx)).toEqual({ kind: "flash", durationMs: 150 });
  });
});
