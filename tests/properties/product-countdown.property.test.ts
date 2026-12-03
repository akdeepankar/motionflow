import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { secondsLeft } from "../../apps/midnight-wrap/src/core/countdown";
// Feature: product-viewer-configurator, Property 19: Pairing countdown
// **Validates: Requirements 1.2**
const time = fc.integer({ min: 0, max: 2_000_000_000_000 });
describe("Property 19: Pairing countdown", () => {
  it("equals max(0, ceil((expiresAt - now) / 1000)) and is a non-negative integer", () => {
    fc.assert(
      fc.property(time, time, (expiresAt, now) => {
        const s = secondsLeft(expiresAt, now);
        expect(s).toBe(Math.max(0, Math.ceil((expiresAt - now) / 1000)));
        expect(Number.isInteger(s)).toBe(true);
        expect(s).toBeGreaterThanOrEqual(0);
      }),
    );
  });
  it("is 0 when now >= expiresAt", () => {
    fc.assert(
      fc.property(time, fc.nat({ max: 1_000_000 }), (expiresAt, extra) => {
        expect(secondsLeft(expiresAt, expiresAt + extra)).toBe(0);
      }),
    );
  });
  it("never increases as now increases", () => {
    fc.assert(
      fc.property(time, time, fc.nat({ max: 1_000_000 }), (expiresAt, now, delta) => {
        expect(secondsLeft(expiresAt, now + delta)).toBeLessThanOrEqual(secondsLeft(expiresAt, now));
      }),
    );
  });
});
