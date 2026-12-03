import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Layout, RadarPoint } from "../../packages/protocol/src/index";
import {
  reduce,
  initialControllerState,
  type ControllerState,
  type Incoming,
} from "../../controller/src/controller-state";
import type { FeedbackContext } from "../../controller/src/feedback/planner";

const box = { x: 0, y: 0, width: 0.5, height: 0.5 };
const layout: Layout = {
  components: [
    { type: "radar", id: "r1", ...box },
    { type: "radar", id: "r2", ...box },
    { type: "button", id: "b1", ...box },
  ],
};
const ctx: FeedbackContext = {
  layout: null,
  feedbackEnabled: true,
  audioUnlocked: true,
  vibrationSupported: true,
};

const pointArb: fc.Arbitrary<RadarPoint> = fc.record(
  {
    angle: fc.double({ min: 0, max: 359.999, noNaN: true }),
    distance: fc.double({ min: 0, max: 1, noNaN: true }),
    label: fc.string({ minLength: 1, maxLength: 16, unit: "grapheme-ascii" }),
  },
  { requiredKeys: ["angle", "distance"] },
) as fc.Arbitrary<RadarPoint>;
const pointsArb = fc.oneof(
  fc.constant<RadarPoint[]>([]),
  fc.array(pointArb, { maxLength: 64 }),
);
// r1 and r2 are Radars in the Layout. b1 is not a Radar. "zz" is not in the Layout.
const idArb = fc.constantFrom("r1", "r2", "b1", "zz");

const feedback = (componentId: string, points: RadarPoint[]): Incoming =>
  ({
    v: 1,
    type: "feedback",
    sessionId: "s",
    payload: { kind: "radar", componentId, points },
  }) as unknown as Incoming;

const withLayout = (): ControllerState =>
  reduce(
    initialControllerState,
    { v: 1, type: "layout.set", sessionId: "s", payload: { layout } } as unknown as Incoming,
    ctx,
  ).state;

describe("radar updates", () => {
  // Feature: controller-input-modes, Property 33: Radar updates replace points
  // **Validates: Requirements 7.4, 7.5**
  it("replaces all points for a Radar in the Layout, clears on 0 points, ignores other ids", () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(idArb, pointsArb), { maxLength: 12 }), (updates) => {
        let state = withLayout();
        const model: Record<string, RadarPoint[]> = {};
        for (const [id, points] of updates) {
          const before = state;
          state = reduce(state, feedback(id, points), ctx).state;
          if (id === "r1" || id === "r2") {
            model[id] = points;
            expect(state.radar[id]).toEqual(points);
            if (points.length === 0) expect(state.radar[id]).toHaveLength(0);
          } else {
            expect(state).toEqual(before);
          }
          expect(state.radar).toEqual(model);
        }
      }),
    );
  });

  it("leaves state unchanged when there is no Layout", () => {
    const next = reduce(initialControllerState, feedback("r1", [{ angle: 1, distance: 0.5 }]), ctx);
    expect(next.state).toEqual(initialControllerState);
  });
});
