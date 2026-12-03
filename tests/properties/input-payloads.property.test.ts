import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  checkInputAgainstLayout,
  inputNamesOf,
  type Component,
  type JsonValue,
  type Layout,
} from "../../packages/protocol/src/index";
import { inputPayloadArb, numberInArb, validLayoutArb } from "../support/arbitraries";

type Payload = Record<string, JsonValue>;

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const inRange = (v: unknown, lo: number, hi: number): boolean => isNum(v) && v >= lo && v <= hi;
const hasExactly = (p: Payload, keys: string[]): boolean =>
  Object.keys(p).length === keys.length && keys.every((k) => k in p);

/** Reference model of the payload rules, written from the requirements. */
function modelAccepts(c: Component, p: Payload): boolean {
  switch (c.type) {
    case "joystick":
      return hasExactly(p, ["x", "y"]) && inRange(p["x"], -1, 1) && inRange(p["y"], -1, 1);
    case "slider":
      return hasExactly(p, ["value"]) && inRange(p["value"], c.min, c.max);
    case "keypad":
      return (
        hasExactly(p, ["componentId", "keyId"]) &&
        p["componentId"] === c.id &&
        typeof p["keyId"] === "string" &&
        c.keys.some((k) => k.id === p["keyId"])
      );
    case "motion":
      return c.source === "tilt"
        ? hasExactly(p, ["pitch", "roll"]) && inRange(p["pitch"], -90, 90) && inRange(p["roll"], -180, 180)
        : hasExactly(p, ["x", "y", "z"]) && isNum(p["x"]) && isNum(p["y"]) && isNum(p["z"]);
    default:
      return true;
  }
}

/** A number mostly near or just outside [lo, hi], sometimes a non-number. */
const valueArb = (lo: number, hi: number): fc.Arbitrary<JsonValue> =>
  fc.oneof(
    { weight: 4, arbitrary: numberInArb(lo, hi) },
    { weight: 2, arbitrary: fc.constantFrom(lo, hi) },
    { weight: 2, arbitrary: numberInArb(lo - 10, hi + 10) },
    { weight: 1, arbitrary: fc.constantFrom<JsonValue>("0", null, true) },
  );

function shaped(c: Component): fc.Arbitrary<Payload> {
  switch (c.type) {
    case "joystick":
      return fc.record({ x: valueArb(-1, 1), y: valueArb(-1, 1) });
    case "slider":
      return fc.record({ value: valueArb(c.min, c.max) });
    case "keypad":
      return fc.record({
        componentId: fc.oneof(fc.constant(c.id), fc.constant(`${c.id}x`)),
        keyId: fc.oneof(fc.constantFrom(...c.keys.map((k) => k.id)), fc.constant("nokey")),
      });
    case "motion":
      return c.source === "tilt"
        ? fc.record({ pitch: valueArb(-90, 90), roll: valueArb(-180, 180) })
        : fc.record({ x: valueArb(-2000, 2000), y: valueArb(-2000, 2000), z: valueArb(-2000, 2000) });
    default:
      return inputPayloadArb;
  }
}

/** Occasionally drops a key, adds an extra key, or replaces the payload with arbitrary JSON. */
function payloadFor(c: Component): fc.Arbitrary<Payload> {
  return fc.oneof(
    { weight: 6, arbitrary: shaped(c) },
    {
      weight: 1,
      arbitrary: shaped(c).map((p) => {
        const copy = { ...p };
        const first = Object.keys(copy)[0];
        if (first !== undefined) delete copy[first];
        return copy;
      }),
    },
    { weight: 1, arbitrary: shaped(c).map((p) => ({ ...p, extra: 1 })) },
    { weight: 1, arbitrary: inputPayloadArb },
  );
}

const caseArb = validLayoutArb.chain((tl) => {
  const layout = tl as unknown as Layout;
  return fc
    .integer({ min: 0, max: layout.components.length - 1 })
    .chain((i) => {
      const component = layout.components[i] as Component;
      return fc.tuple(fc.constantFrom(...inputNamesOf(component)), payloadFor(component)).map(
        ([name, payload]) => ({ layout, component, name, payload }),
      );
    });
});

describe("input payload validation against the Layout", () => {
  // Feature: controller-input-modes, Property 6: Input payload validation against the Layout
  // **Validates: Requirements 4.1, 4.11, 5.1, 6.4**
  it("accepts a payload for a defined name if and only if it matches the component's schema", () => {
    fc.assert(
      fc.property(caseArb, ({ layout, component, name, payload }) => {
        const result = checkInputAgainstLayout(layout, name, payload);
        expect(result.ok).toBe(modelAccepts(component, payload));
        if (!result.ok) expect(result.reason.length).toBeGreaterThan(0);
      }),
    );
  });

  // Feature: controller-input-modes, Property 6: Input payload validation against the Layout
  // **Validates: Requirements 4.1, 4.11, 5.1, 6.4**
  it("accepts any payload for a name the Layout does not define", () => {
    fc.assert(
      fc.property(validLayoutArb, fc.string({ maxLength: 20 }), inputPayloadArb, (tl, name, payload) => {
        const layout = tl as unknown as Layout;
        const defined = layout.components.some((c) => inputNamesOf(c).includes(name));
        fc.pre(!defined);
        expect(checkInputAgainstLayout(layout, name, payload)).toEqual({ ok: true });
      }),
    );
  });
});
