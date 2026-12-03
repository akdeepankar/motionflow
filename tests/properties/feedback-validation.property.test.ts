import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FeedbackPayloadSchema } from "../../packages/protocol/src/index";

// Feature: controller-input-modes, Property 25: Feedback validation matches the reference model
// **Validates: Requirements 7.2, 7.3, 7.6, 7.7, 12.1, 13.2, 13.3, 14.3, 14.4, 14.8, 15.2, 15.3**

// ---------------------------------------------------------------------------
// Reference model, written from the requirements. Takes `unknown`, returns boolean.
// ---------------------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isInt = (v: unknown): v is number => isNum(v) && Number.isInteger(v);
const isStr = (v: unknown, min: number, max: number): boolean =>
  typeof v === "string" && v.length >= min && v.length <= max;
const only = (o: Record<string, unknown>, keys: string[]): boolean =>
  Object.keys(o).every((k) => keys.includes(k));
const intIn = (v: unknown, lo: number, hi: number): boolean => isInt(v) && v >= lo && v <= hi;
const numIn = (v: unknown, lo: number, hi: number): boolean => isNum(v) && v >= lo && v <= hi;
const isColor = (v: unknown): boolean => typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v);
const optStr = (o: Record<string, unknown>, k: string, min: number, max: number): boolean =>
  !(k in o) || o[k] === undefined || isStr(o[k], min, max);

function effectOk(e: unknown): boolean {
  if (!isObj(e)) return false;
  if (e["type"] === "flash" || e["type"] === "pulse") {
    return only(e, ["type", "color", "durationMs"]) && isColor(e["color"]) && intIn(e["durationMs"], 50, 5000);
  }
  if (e["type"] === "text") {
    return (
      only(e, ["type", "color", "durationMs", "text"]) &&
      isColor(e["color"]) &&
      intIn(e["durationMs"], 50, 5000) &&
      isStr(e["text"], 1, 64)
    );
  }
  return false;
}

function pointOk(p: unknown): boolean {
  if (!isObj(p)) return false;
  return (
    only(p, ["angle", "distance", "label"]) &&
    isNum(p["angle"]) &&
    p["angle"] >= 0 &&
    p["angle"] < 360 &&
    numIn(p["distance"], 0, 1) &&
    optStr(p, "label", 1, 16)
  );
}

function modelAccepts(m: unknown): boolean {
  if (!isObj(m)) return false;
  switch (m["kind"]) {
    case "haptic":
      return (
        only(m, ["kind", "deviceId", "pattern"]) &&
        optStr(m, "deviceId", 1, 64) &&
        Array.isArray(m["pattern"]) &&
        m["pattern"].length >= 1 &&
        m["pattern"].length <= 16 &&
        m["pattern"].every((x) => intIn(x, 1, 1000))
      );
    case "visual":
      return (
        only(m, ["kind", "deviceId", "componentId", "effect"]) &&
        optStr(m, "deviceId", 1, 64) &&
        optStr(m, "componentId", 1, 64) &&
        effectOk(m["effect"])
      );
    case "audio":
      return (
        only(m, ["kind", "deviceId", "frequency", "durationMs", "volume"]) &&
        optStr(m, "deviceId", 1, 64) &&
        numIn(m["frequency"], 50, 5000) &&
        intIn(m["durationMs"], 20, 2000) &&
        numIn(m["volume"], 0, 1)
      );
    case "radar":
      return (
        only(m, ["kind", "deviceId", "componentId", "points"]) &&
        optStr(m, "deviceId", 1, 64) &&
        isStr(m["componentId"], 1, 64) &&
        Array.isArray(m["points"]) &&
        m["points"].length <= 64 &&
        m["points"].every(pointOk)
      );
    default:
      return false;
  }
}

// ---------------------------------------------------------------------------
// Generators: values clustered around the boundaries, mixed valid and invalid.
// ---------------------------------------------------------------------------

const weirdNum = fc.constantFrom(NaN, Infinity, -Infinity, -0, 0.5, -1, 1e9);
const numNear = (lo: number, hi: number): fc.Arbitrary<unknown> =>
  fc.oneof(
    { weight: 6, arbitrary: fc.constantFrom(lo, hi, lo - 1, hi + 1, lo - 1e-9, hi + 1e-9, (lo + hi) / 2) },
    { weight: 3, arbitrary: fc.double({ min: lo - 2, max: hi + 2, noNaN: true }) },
    { weight: 1, arbitrary: weirdNum },
    { weight: 1, arbitrary: fc.constantFrom("5", null, undefined, true) },
  );
const intNear = (lo: number, hi: number): fc.Arbitrary<unknown> =>
  fc.oneof(
    { weight: 6, arbitrary: fc.constantFrom(lo, hi, lo - 1, hi + 1, Math.floor((lo + hi) / 2)) },
    { weight: 3, arbitrary: fc.integer({ min: lo - 3, max: hi + 3 }) },
    { weight: 2, arbitrary: fc.constantFrom(lo + 0.5, NaN, Infinity) },
    { weight: 1, arbitrary: fc.constantFrom("5", null, undefined) },
  );
const strLen = (min: number, max: number): fc.Arbitrary<unknown> =>
  fc.oneof(
    {
      weight: 8,
      arbitrary: fc
        .constantFrom(min - 1, min, max, max + 1, Math.floor((min + max) / 2))
        .filter((n) => n >= 0)
        .chain((n) => fc.string({ minLength: n, maxLength: n })),
    },
    { weight: 1, arbitrary: fc.constantFrom(5, null, undefined, {}) },
  );
const color: fc.Arbitrary<unknown> = fc.oneof(
  { weight: 5, arbitrary: fc.stringMatching(/^#[0-9a-fA-F]{6}$/) },
  { weight: 4, arbitrary: fc.constantFrom("#fff", "#ggggggg", "#12345g", "ff00aa", "#ff00aa0", "#FF00AA", "", "red") },
  { weight: 1, arbitrary: fc.constantFrom(1, null, undefined) },
);
const optional = <T>(a: fc.Arbitrary<T>): fc.Arbitrary<T | undefined> =>
  fc.oneof({ weight: 2, arbitrary: a }, { weight: 1, arbitrary: fc.constant(undefined) });

const withExtra = (base: Record<string, unknown>): fc.Arbitrary<Record<string, unknown>> =>
  fc.oneof(
    { weight: 9, arbitrary: fc.constant(base) },
    { weight: 1, arbitrary: fc.constant({ ...base, extra: 1 }) },
  );

const deviceIdArb = strLen(1, 64);
const effectArb: fc.Arbitrary<unknown> = fc.oneof(
  fc
    .record({
      type: fc.constantFrom("flash", "pulse", "text", "bogus", undefined),
      color,
      durationMs: intNear(50, 5000),
      text: strLen(1, 64),
    })
    .chain((e) =>
      e.type === "text" ? withExtra(e) : fc.constantFrom(false, true).map((x) => {
        const { text, ...rest } = e;
        return x ? { ...rest, text } : rest;
      }),
    ),
  fc.constantFrom(null, 5, "flash", []),
);
const pointArb: fc.Arbitrary<unknown> = fc.oneof(
  { weight: 9, arbitrary: fc.record({ angle: numNear(0, 360), distance: numNear(0, 1), label: optional(strLen(1, 16)) }, { requiredKeys: ["angle", "distance"] }) },
  { weight: 1, arbitrary: fc.constantFrom(null, 5, [], { angle: 1, distance: 1, extra: 0 }) },
);
const pointsArb: fc.Arbitrary<unknown> = fc.oneof(
  { weight: 4, arbitrary: fc.array(pointArb, { maxLength: 6 }) },
  { weight: 3, arbitrary: fc.constantFrom(63, 64, 65).chain((n) => fc.array(fc.record({ angle: fc.double({ min: 0, max: 359.99, noNaN: true }), distance: fc.double({ min: 0, max: 1, noNaN: true }) }), { minLength: n, maxLength: n })) },
  { weight: 1, arbitrary: fc.constantFrom(null, "x", {}) },
);
const patternArb: fc.Arbitrary<unknown> = fc.oneof(
  { weight: 4, arbitrary: fc.array(intNear(1, 1000), { maxLength: 4 }) },
  { weight: 3, arbitrary: fc.constantFrom(0, 1, 15, 16, 17).chain((n) => fc.array(fc.integer({ min: 1, max: 1000 }), { minLength: n, maxLength: n })) },
  { weight: 1, arbitrary: fc.constantFrom(null, 5, "x", {}) },
);

const strip = (o: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

const messageArb: fc.Arbitrary<unknown> = fc.oneof(
  fc.record({ kind: fc.constant("haptic"), deviceId: optional(deviceIdArb), pattern: patternArb }).chain((o) => withExtra(strip(o))),
  fc
    .record({ kind: fc.constant("visual"), deviceId: optional(deviceIdArb), componentId: optional(strLen(1, 64)), effect: effectArb })
    .chain((o) => withExtra(strip(o))),
  fc
    .record({ kind: fc.constant("audio"), deviceId: optional(deviceIdArb), frequency: numNear(50, 5000), durationMs: intNear(20, 2000), volume: numNear(0, 1) }, { requiredKeys: ["kind"] })
    .chain((o) => withExtra(strip(o))),
  fc
    .record({ kind: fc.constant("radar"), deviceId: optional(deviceIdArb), componentId: strLen(1, 64), points: pointsArb })
    .chain((o) => withExtra(strip(o))),
  fc.record({ kind: fc.constantFrom("haptic", "bogus", undefined, 5) }).map(strip),
  fc.constantFrom(null, 5, "x", [], undefined),
);

describe("Property 25: Feedback validation matches the reference model", () => {
  it("accepts exactly the payloads the reference model accepts", () => {
    fc.assert(
      fc.property(messageArb, (m) => {
        expect(FeedbackPayloadSchema.safeParse(m).success).toBe(modelAccepts(m));
      }),
      { numRuns: 1000 },
    );
  });

  it("agrees with the model on documented boundary examples", () => {
    const ok = (m: unknown): boolean => FeedbackPayloadSchema.safeParse(m).success;
    expect(ok({ kind: "audio", frequency: 50, durationMs: 20, volume: 0 })).toBe(true);
    expect(ok({ kind: "audio", frequency: 5000, durationMs: 2000, volume: 1 })).toBe(true);
    expect(ok({ kind: "audio", frequency: 5001, durationMs: 2000, volume: 1 })).toBe(false);
    expect(ok({ kind: "radar", componentId: "r", points: [{ angle: 360, distance: 0 }] })).toBe(false);
    expect(ok({ kind: "radar", componentId: "r", points: [] })).toBe(true);
    expect(ok({ kind: "haptic", pattern: [] })).toBe(false);
  });
});
