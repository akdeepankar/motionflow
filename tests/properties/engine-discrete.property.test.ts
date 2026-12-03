import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { InputEngine, type InputSubmission } from "../../packages/core/src/internal/input-engine";

// Feature: controller-input-modes, Property 11: Discrete events are preserved and ordered
// **Validates: Requirements 6.6, 10.3, 10.4, 10.8**

type Op = { kind: "discrete" | "continuous"; name: string; final: boolean; dt: number };

const opArb: fc.Arbitrary<Op> = fc.record({
  kind: fc.constantFrom("discrete" as const, "continuous" as const),
  name: fc.constantFrom("a", "b", "c"),
  final: fc.boolean(),
  dt: fc.integer({ min: 0, max: 40 }),
});

describe("Property 11: discrete events are preserved and ordered", () => {
  it("transmits every discrete event once, in order, ahead of continuous values", () => {
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 200 }), (ops) => {
        let submittedDiscrete = 0;
        let sentDiscrete = 0;
        const sent: { id: number; kind: string; at: number }[] = [];
        let now = 0;
        let violation: string | null = null;

        const engine = new InputEngine((s: InputSubmission) => {
          if (s.kind === "discrete") {
            sentDiscrete += 1;
            sent.push({ id: s.payload.id as number, kind: "discrete", at: now });
          } else {
            // A continuous value may only go out when no discrete event is pending.
            if (sentDiscrete !== submittedDiscrete) violation = "continuous before discrete";
            sent.push({ id: s.payload.id as number, kind: "continuous", at: now });
          }
          return true;
        });

        let wake: number | null = null;
        let id = 0;
        const advance = (to: number): void => {
          // Run scheduled ticks that fall before `to`.
          while (wake !== null && now + wake <= to) {
            now += wake;
            wake = engine.tick(now).nextWakeMs;
          }
          now = to;
        };

        for (const op of ops) {
          advance(now + op.dt);
          const isDiscrete = op.kind === "discrete";
          if (isDiscrete) submittedDiscrete += 1;
          wake = engine.submit(
            {
              name: op.name,
              payload: { id: id++ },
              kind: op.kind,
              timestamp: now,
              ...(isDiscrete && op.final ? { final: true } : {}),
            },
            now,
          ).nextWakeMs;
        }
        // Drain whatever remains.
        for (let i = 0; i < 10_000 && wake !== null; i++) {
          now += wake;
          wake = engine.tick(now).nextWakeMs;
        }

        expect(violation).toBeNull();
        expect(sentDiscrete).toBe(submittedDiscrete);
        const discreteIds = sent.filter((s) => s.kind === "discrete").map((s) => s.id);
        const expected = ops
          .map((o, i) => ({ o, i }))
          .filter(({ o }) => o.kind === "discrete")
          .map(({ i }) => i);
        expect(discreteIds).toEqual(expected);
        // Send_Rate_Cap: never more than 40 transmissions in any 1000 ms window.
        for (let i = 0; i + 40 < sent.length; i++) {
          expect((sent[i + 40] as { at: number }).at - (sent[i] as { at: number }).at).toBeGreaterThanOrEqual(1000);
        }
      }),
      { numRuns: 200 },
    );
  });

  it("keeps a discrete event pending while disconnected and sends it once on recovery", () => {
    let connected = false;
    const out: number[] = [];
    const engine = new InputEngine((s) => {
      if (!connected) return false;
      out.push(s.payload.id as number);
      return true;
    });
    const mk = (id: number): InputSubmission => ({
      name: "x",
      payload: { id },
      kind: "discrete",
      timestamp: 0,
    });
    engine.submit(mk(1), 0);
    engine.submit(mk(2), 1);
    connected = true;
    engine.tick(2);
    engine.tick(3);
    expect(out).toEqual([1, 2]);
  });
});
