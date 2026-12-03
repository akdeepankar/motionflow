import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { coalesceFrame } from "../../apps/midnight-wrap/src/core/coalesce";

interface Entry {
  name: string;
  id: number;
}
const CONTINUOUS = new Set(["c1", "c2", "c3"]);
const isContinuous = (name: string): boolean => CONTINUOUS.has(name);

const batchArb = fc
  .array(fc.constantFrom("c1", "c2", "c3", "d1", "d2", "d3"), { maxLength: 40 })
  .map((names): Entry[] => names.map((name, id) => ({ name, id })));

// Feature: product-viewer-configurator, Property 16: Frame coalescing
// **Validates: Requirements 14.8**
describe("Property 16: Frame coalescing", () => {
  it("keeps only the last entry of each continuous name", () => {
    fc.assert(
      fc.property(batchArb, (batch) => {
        const out = coalesceFrame(batch, isContinuous);
        for (const name of CONTINUOUS) {
          const kept = out.filter((e) => e.name === name);
          const all = batch.filter((e) => e.name === name);
          expect(kept).toEqual(all.length ? [all[all.length - 1]] : []);
        }
      }),
    );
  });

  it("keeps every discrete entry exactly once in arrival order", () => {
    fc.assert(
      fc.property(batchArb, (batch) => {
        const out = coalesceFrame(batch, isContinuous);
        expect(out.filter((e) => !isContinuous(e.name))).toEqual(
          batch.filter((e) => !isContinuous(e.name)),
        );
      }),
    );
  });

  it("never invents entries and never grows the batch", () => {
    fc.assert(
      fc.property(batchArb, (batch) => {
        const out = coalesceFrame(batch, isContinuous);
        expect(out.length).toBeLessThanOrEqual(batch.length);
        for (const e of out) expect(batch).toContain(e);
      }),
    );
  });

  it("is idempotent", () => {
    fc.assert(
      fc.property(batchArb, (batch) => {
        const once = coalesceFrame(batch, isContinuous);
        expect(coalesceFrame(once, isContinuous)).toEqual(once);
      }),
    );
  });
});
