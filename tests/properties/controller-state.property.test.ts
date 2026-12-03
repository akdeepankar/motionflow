import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { RadarPoint } from "../../packages/protocol/src/index";
import {
  initialControllerState,
  reduce,
  type ControllerState,
  type Incoming,
} from "../../controller/src/controller-state";
import type { FeedbackContext } from "../../controller/src/feedback/planner";
import { messageOfKindArb } from "../support/arbitraries";

// Feature: controller-input-modes, Property 29: Controller reducer transitions
// **Validates: Requirements 2.4, 2.5, 2.7, 11.7, 11.8, 11.10, 11.11, 12.8, 12.9, 19.2**

const ctx: FeedbackContext = {
  layout: null,
  feedbackEnabled: true,
  audioUnlocked: true,
  vibrationSupported: true,
};

const incomingArb = fc.oneof(
  messageOfKindArb("layout.set") as fc.Arbitrary<Incoming>,
  messageOfKindArb("mode.set") as fc.Arbitrary<Incoming>,
);

const points: RadarPoint[] = [{ x: 0.5, y: 0.5 } as RadarPoint];

const stateArb: fc.Arbitrary<ControllerState> = fc.record({
  layout: fc.constant(null),
  mode: fc.option(fc.string({ minLength: 1, maxLength: 8 }), { nil: null }),
  radar: fc.constant({ r: points } as Record<string, RadarPoint[]>),
});

describe("Property 29: Controller reducer transitions", () => {
  it("starts with no layout, so only the Fire button renders", () => {
    expect(initialControllerState.layout).toBeNull();
    expect(initialControllerState.mode).toBeNull();
    expect(initialControllerState.radar).toEqual({});
  });

  it("each change releases the previous mode, then syncs sampling, with no join and radar cleared", () => {
    fc.assert(
      fc.property(stateArb, incomingArb, (state, msg) => {
        const out = reduce(state, msg, ctx);
        expect(out.commands).toEqual([{ kind: "releaseAll", mode: state.mode }, { kind: "syncSampling" }]);
        expect(out.commands.some((c) => (c.kind as string) === "join")).toBe(false);
        expect(out.state.radar).toEqual({});
        expect(out.state.layout).toEqual(msg.payload.layout);
        expect(out.state.mode).toBe(msg.type === "mode.set" ? msg.payload.name : null);
      }),
    );
  });

  it("after any sequence the state equals the last message, and each step releases the prior mode", () => {
    fc.assert(
      fc.property(fc.array(incomingArb, { minLength: 1, maxLength: 10 }), (msgs) => {
        let state = initialControllerState;
        for (const msg of msgs) {
          const out = reduce(state, msg, ctx);
          expect(out.commands[0]).toEqual({ kind: "releaseAll", mode: state.mode });
          expect(out.commands[1]).toEqual({ kind: "syncSampling" });
          expect(out.commands).toHaveLength(2);
          state = out.state;
        }
        const last = msgs[msgs.length - 1]!;
        expect(state.layout).toEqual(last.payload.layout);
        expect(state.mode).toBe(last.type === "mode.set" ? last.payload.name : null);
      }),
    );
  });
});
