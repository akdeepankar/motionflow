import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { InputEngine, type InputSubmission } from "../../packages/core/src/internal/input-engine";

// Feature: controller-input-modes, Property 12: Continuous values are coalesced and finals supersede
// **Validates: Requirements 4.5, 4.7, 5.6, 10.2, 10.4**

const NAMES = ["a", "b", "c"] as const;

type Op =
  | { type: "continuous"; name: string; dt: number }
  | { type: "discrete"; name: string; dt: number; final: boolean }
  | { type: "tick"; dt: number };

const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({
    type: fc.constant("continuous" as const),
    name: fc.constantFrom(...NAMES),
    dt: fc.integer({ min: 0, max: 60 }),
  }),
  fc.record({
    type: fc.constant("discrete" as const),
    name: fc.constantFrom(...NAMES),
    dt: fc.integer({ min: 0, max: 60 }),
    final: fc.boolean(),
  }),
  fc.record({ type: fc.constant("tick" as const), dt: fc.integer({ min: 0, max: 60 }) }),
);

const intervalsArb = fc.record({
  a: fc.integer({ min: 1, max: 100 }),
  b: fc.integer({ min: 1, max: 100 }),
  c: fc.integer({ min: 1, max: 100 }),
});

interface Sent {
  seq: number;
  name: string;
  kind: "discrete" | "continuous";
  at: number;
  step: number;
}

describe("Property 12: continuous coalescing and finals", () => {
  it("coalesces to the last value, spaces by intervalMs, and finals supersede", () => {
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 80 }), intervalsArb, (ops, intervals) => {
        const sent: Sent[] = [];
        let now = 0;
        let step = 0;
        const engine = new InputEngine((s: InputSubmission) => {
          sent.push({
            seq: s.payload["seq"] as number,
            name: s.name,
            kind: s.kind,
            at: now,
            step,
          });
          return true;
        });

        let seq = 0;
        const lastContinuous = new Map<string, number>();
        const finals: { name: string; seq: number; step: number }[] = [];
        let wake: number | null = null;

        ops.forEach((op, i) => {
          step = i;
          now += op.dt;
          if (op.type === "tick") {
            wake = engine.tick(now).nextWakeMs;
            return;
          }
          seq += 1;
          const base = {
            name: op.name,
            payload: { seq },
            timestamp: now,
            intervalMs: intervals[op.name as keyof typeof intervals],
          };
          if (op.type === "continuous") {
            lastContinuous.set(op.name, seq);
            wake = engine.submit({ ...base, kind: "continuous" }, now).nextWakeMs;
          } else {
            if (op.final) finals.push({ name: op.name, seq, step });
            wake = engine.submit({ ...base, kind: "discrete", final: op.final }, now).nextWakeMs;
          }
        });

        // Drain by following the wake hints.
        step = ops.length;
        for (let guard = 0; wake !== null && guard < 10000; guard++) {
          now += wake;
          wake = engine.tick(now).nextWakeMs;
        }
        expect(wake).toBeNull();

        for (const name of NAMES) {
          const cont = sent.filter((s) => s.kind === "continuous" && s.name === name);

          // Minimum spacing between transmissions of the same name.
          for (let i = 1; i < cont.length; i++) {
            expect((cont[i] as Sent).at - (cont[i - 1] as Sent).at).toBeGreaterThanOrEqual(
              intervals[name],
            );
          }

          // No continuous value is sent after a later final was submitted.
          const nameFinals = finals.filter((f) => f.name === name);
          for (const c of cont) {
            for (const f of nameFinals) {
              expect(f.seq > c.seq && f.step <= c.step).toBe(false);
            }
          }

          // The last transmitted value is the last submitted, unless a final came later.
          const lastSub = lastContinuous.get(name);
          if (lastSub === undefined) {
            expect(cont).toHaveLength(0);
            continue;
          }
          const superseded = nameFinals.some((f) => f.seq > lastSub);
          if (!superseded) {
            expect((cont[cont.length - 1] as Sent).seq).toBe(lastSub);
          }
        }
      }),
    );
  });

  it("a final discrete event drops the pending continuous value for its name", () => {
    const sent: number[] = [];
    const engine = new InputEngine((s) => {
      sent.push(s.payload["seq"] as number);
      return true;
    });
    const mk = (seq: number, kind: "continuous" | "discrete", final?: boolean): InputSubmission => ({
      name: "stick",
      payload: { seq },
      kind,
      timestamp: 0,
      ...(final === undefined ? {} : { final }),
    });
    engine.submit(mk(1, "continuous"), 0); // sent immediately
    engine.submit(mk(2, "continuous"), 1); // pending
    engine.submit(mk(3, "discrete", true), 2); // final: drops 2
    engine.tick(1000);
    expect(sent).toEqual([1, 3]);
  });
});
