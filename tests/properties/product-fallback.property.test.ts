import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  stepFallback,
  motionLabel,
  type FallbackEvent,
  type FallbackState,
} from "../../apps/midnight-wrap/src/core/fallback";

// Feature: package-decorator, Touch fallback
// **Validates: Package Decorator touch fallback (no spec requirement yet)**

type Raw = { type: "connected" } | { type: "disconnected" } | { type: "sample" } | { type: "tick" };

const rawEvent: fc.Arbitrary<{ dt: number; e: Raw }> = fc.record({
  // Mix of small steps and steps around the 5000 ms threshold.
  dt: fc.oneof(fc.integer({ min: 0, max: 1000 }), fc.constantFrom(0, 4999, 5000, 5001)),
  e: fc.oneof(
    fc.constant<Raw>({ type: "connected" }),
    fc.constant<Raw>({ type: "disconnected" }),
    fc.constant<Raw>({ type: "sample" }),
    fc.constant<Raw>({ type: "tick" }),
    fc.constant<Raw>({ type: "tick" }),
  ),
});

function toEvents(raws: { dt: number; e: Raw }[]): FallbackEvent[] {
  let t = 1000;
  return raws.map(({ dt, e }) => {
    t += dt;
    return e.type === "disconnected" ? { type: "disconnected" } : { type: e.type, at: t };
  });
}

/** Reference model: the phone falls back after 5 s without a motion sample. */
interface Model {
  connected: boolean;
  windowStart: number | null;
  sampled: boolean;
  fallback: boolean;
}

function stepModel(m: Model, e: FallbackEvent): Model {
  switch (e.type) {
    case "connected":
      return { connected: true, windowStart: e.at, sampled: false, fallback: false };
    case "disconnected":
      return { connected: false, windowStart: null, sampled: false, fallback: false };
    case "sample":
      return m.connected ? { ...m, sampled: true, windowStart: e.at, fallback: false } : m;
    case "tick":
      return !m.fallback && m.connected && m.windowStart !== null && e.at - m.windowStart >= 5000
        ? { ...m, fallback: true }
        : m;
  }
}

const labelOf = (m: Model) => (m.fallback ? "Touch fallback" : m.sampled ? "Motion active" : "Waiting for motion");

describe("Touch fallback", () => {
  it("matches the reference model and keeps the label consistent", () => {
    fc.assert(
      fc.property(fc.array(rawEvent, { maxLength: 60 }), (raws) => {
        let s: FallbackState = { connected: false, since: null, hasSample: false, active: false };
        let m: Model = { connected: false, windowStart: null, sampled: false, fallback: false };
        for (const e of toEvents(raws)) {
          s = stepFallback(s, e);
          m = stepModel(m, e);
          expect(s.active).toBe(m.fallback);
          expect(s.hasSample).toBe(m.sampled);
          expect(motionLabel(s)).toBe(labelOf(m));
        }
      }),
    );
  });
});
