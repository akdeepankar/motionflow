import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { EchoOut } from "../../apps/midnight-wrap/src/core/echo";
import { Throttle } from "../../apps/midnight-wrap/src/core/throttle";

type Kind = "color" | "haptic" | "notice";
const KINDS: Kind[] = ["color", "haptic", "notice"];
const gapOf = (k: Kind): number => (k === "haptic" ? 100 : 250);

interface Op {
  dt: number;
  kind: Kind;
  poll: boolean;
}
const opsArb = fc.array(
  fc.record({
    dt: fc.integer({ min: 0, max: 400 }),
    kind: fc.constantFrom(...KINDS),
    poll: fc.boolean(),
  }),
  { maxLength: 60 },
);

interface Emission {
  kind: Kind;
  at: number;
  item: EchoOut;
}

// Feature: product-viewer-configurator, Property 12: Echo throttle
// **Validates: Requirements 12.1, 12.2, 12.4, 14.9**
describe("Property 12: Echo throttle", () => {
  it("spaces emissions, keeps the latest offer and drains to the last value", () => {
    fc.assert(
      fc.property(opsArb, (ops: Op[]) => {
        const throttle = new Throttle<Kind>({ haptic: 100 }, 250);
        const offered = new Map<Kind, EchoOut[]>();
        const emitted: Emission[] = [];
        let now = 0;
        let id = 0;

        const collect = (items: EchoOut[], at: number): void => {
          for (const item of items) emitted.push({ kind: item.kind as Kind, at, item });
        };

        for (const op of ops) {
          now += op.dt;
          if (op.poll) collect(throttle.due(now), now);
          const item = { kind: op.kind, messages: [], id: id++ } as unknown as EchoOut;
          offered.set(op.kind, [...(offered.get(op.kind) ?? []), item]);
          const out = throttle.offer(op.kind, item, now);
          if (out !== null) collect([out], now);
        }
        // Drain via nextDueAt.
        for (let guard = 0; guard < 1000; guard++) {
          const next = throttle.nextDueAt();
          if (next === null) break;
          // An overdue item reports a past time; the host polls at the later of the two.
          now = Math.max(now, next);
          const released = throttle.due(now);
          expect(released.length).toBeGreaterThan(0);
          collect(released, now);
        }
        expect(throttle.nextDueAt()).toBeNull();
        expect(throttle.due(now + 10_000)).toEqual([]);

        // Nothing invented or emitted twice.
        const items = emitted.map((e) => e.item);
        expect(new Set(items).size).toBe(items.length);
        for (const e of emitted) expect(offered.get(e.kind)).toContain(e.item);

        for (const kind of KINDS) {
          const mine = emitted.filter((e) => e.kind === kind);
          // Minimum spacing.
          for (let i = 1; i < mine.length; i++) {
            expect(mine[i].at - mine[i - 1].at).toBeGreaterThanOrEqual(gapOf(kind));
          }
          // Emission order follows offer order.
          const order = offered.get(kind) ?? [];
          const idx = mine.map((e) => order.indexOf(e.item));
          expect(idx).toEqual([...idx].sort((a, b) => a - b));
          // The last offered value is eventually emitted.
          if (order.length > 0) {
            expect(mine[mine.length - 1].item).toBe(order[order.length - 1]);
          } else {
            expect(mine).toEqual([]);
          }
        }
      }),
    );
  });

  it("replaces a pending item with the latest offer", () => {
    const t = new Throttle<Kind>({ haptic: 100 }, 250);
    const mk = (n: number): EchoOut => ({ kind: "color", messages: [], n }) as unknown as EchoOut;
    const a = mk(1);
    const b = mk(2);
    const c = mk(3);
    expect(t.offer("color", a, 0)).toBe(a);
    expect(t.offer("color", b, 10)).toBeNull();
    expect(t.offer("color", c, 20)).toBeNull();
    expect(t.nextDueAt()).toBe(250);
    expect(t.due(249)).toEqual([]);
    expect(t.due(250)).toEqual([c]);
  });
});
