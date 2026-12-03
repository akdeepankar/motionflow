import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createGame, fire, look, reload, setPaused, startGame, step } from "../../src/game/logic";
import type { GameEvent } from "../../src/game/logic";
import { mulberry32 } from "../../src/game/rng";

type Action =
  | { kind: "fire" }
  | { kind: "reload" }
  | { kind: "look"; dyaw: number; dpitch: number }
  | { kind: "step"; dt: number }
  | { kind: "pause"; paused: boolean };

const action: fc.Arbitrary<Action> = fc.oneof(
  { weight: 4, arbitrary: fc.constant<Action>({ kind: "fire" }) },
  { weight: 1, arbitrary: fc.constant<Action>({ kind: "reload" }) },
  {
    weight: 3,
    arbitrary: fc
      .tuple(fc.double({ min: -90, max: 90, noNaN: true }), fc.double({ min: -90, max: 90, noNaN: true }))
      .map<Action>(([dyaw, dpitch]) => ({ kind: "look", dyaw, dpitch })),
  },
  { weight: 8, arbitrary: fc.double({ min: 0, max: 0.05, noNaN: true }).map<Action>((dt) => ({ kind: "step", dt })) },
  { weight: 1, arbitrary: fc.boolean().map<Action>((paused) => ({ kind: "pause", paused })) },
);

function run(seed: number, actions: Action[]) {
  const random = mulberry32(seed);
  const state = createGame();
  const startEvents = startGame(state);
  const trace: { events: GameEvent[]; state: unknown }[] = [{ events: startEvents, state: structuredClone(state) }];
  for (const a of actions) {
    let events: GameEvent[] = [];
    if (a.kind === "fire") events = fire(state);
    else if (a.kind === "reload") events = reload(state);
    else if (a.kind === "look") look(state, a.dyaw, a.dpitch);
    else if (a.kind === "step") events = step(state, a.dt, random);
    else setPaused(state, a.paused);
    trace.push({ events, state: structuredClone(state) });
  }
  return trace;
}

// Feature: zombie-survival-game, Property 11: Determinism
// **Validates: Requirements 7.10, 18.1**
describe("Property 11: Determinism", () => {
  it("gives identical state and events on two runs with the same seed and inputs", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 2 ** 31 - 1 }), fc.array(action, { maxLength: 300 }), (seed, actions) => {
        const a = run(seed, actions);
        const b = run(seed, actions);
        expect(b).toEqual(a);
      }),
      { numRuns: 100 },
    );
  });
});
