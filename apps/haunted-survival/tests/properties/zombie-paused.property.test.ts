import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createGame, fire, look, reload, setPaused, startGame, step } from "../../src/game/logic";
import { mulberry32 } from "../../src/game/rng";

type Op =
  | { kind: "look"; dyaw: number; dpitch: number }
  | { kind: "fire" }
  | { kind: "reload" }
  | { kind: "step"; dt: number };

const anyNumber = fc.oneof(
  fc.double({ min: -720, max: 720, noNaN: true }),
  fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
);

const op: fc.Arbitrary<Op> = fc.oneof(
  fc.tuple(anyNumber, anyNumber).map<Op>(([dyaw, dpitch]) => ({ kind: "look", dyaw, dpitch })),
  fc.constant<Op>({ kind: "fire" }),
  fc.constant<Op>({ kind: "reload" }),
  fc.double({ min: 0, max: 1, noNaN: true }).map<Op>((dt) => ({ kind: "step", dt })),
);

function apply(state: ReturnType<typeof createGame>, o: Op, random: () => number) {
  switch (o.kind) {
    case "look":
      look(state, o.dyaw, o.dpitch);
      return [];
    case "fire":
      return fire(state);
    case "reload":
      return reload(state);
    case "step":
      return step(state, o.dt, random);
  }
}

// Feature: zombie-survival-game, Property 13: Paused invariance
// **Validates: Requirements 14.3**
describe("Property 13: Paused invariance", () => {
  it("leaves the state deep-equal and emits no events while paused, and behaves normally after unpausing", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 2 ** 31 - 1 }),
        fc.array(op, { maxLength: 60 }),
        fc.array(op, { minLength: 1, maxLength: 40 }),
        (seed, warmup, pausedOps) => {
          const random = mulberry32(seed);
          const state = createGame();
          startGame(state);
          for (const o of warmup) apply(state, o, random);

          setPaused(state, true);
          const before = structuredClone(state);
          for (const o of pausedOps) {
            const events = apply(state, o, random);
            expect(events).toEqual([]);
            expect(state).toEqual(before);
          }

          // Unpausing restores behavior.
          setPaused(state, false);
          expect(state.paused).toBe(false);
          const yaw = state.yaw;
          look(state, 1, 0);
          expect(state.yaw).not.toBe(yaw);
          if (state.phase === "playing") {
            const time = state.time;
            step(state, 0.05, random);
            expect(state.time).toBeGreaterThan(time);
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});
