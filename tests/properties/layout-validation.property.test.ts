import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { decodeLayout, parseLayout } from "../../packages/protocol/src/index";
import { mutate, validLayoutArb, type LayoutFault, type TestLayout } from "../support/arbitraries";

// ---------------------------------------------------------------------------
// Reference model of Layout validity (written from the requirements, not from
// the implementation). It takes `unknown` and answers true or false.
// Tasks that add properties to this file can reuse `isValidLayoutModel`.
// ---------------------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isStr = (v: unknown, min: number, max: number): v is string =>
  typeof v === "string" && v.length >= min && v.length <= max;
const hasOnly = (o: Record<string, unknown>, keys: string[]): boolean =>
  Object.keys(o).every((k) => keys.includes(k));
const inRange = (v: unknown, lo: number, hi: number): boolean => isNum(v) && v >= lo && v <= hi;

const NAME_RE = /^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)*$/;
const isInputName = (s: string): boolean => s.length >= 1 && s.length <= 64 && NAME_RE.test(s);
const RESERVED = ["error", "device.connected", "device.disconnected", "mode.changed", "layout.rejected"];
const EPS = 1e-9;
const BOX = ["x", "y", "width", "height"];

function boxIsValid(c: Record<string, unknown>): boolean {
  if (!inRange(c["x"], 0, 1) || !inRange(c["y"], 0, 1)) return false;
  if (!isNum(c["width"]) || !isNum(c["height"])) return false;
  if (!(c["width"] > 0 && c["width"] <= 1 && c["height"] > 0 && c["height"] <= 1)) return false;
  return (c["x"] as number) + c["width"] <= 1 + EPS && (c["y"] as number) + c["height"] <= 1 + EPS;
}

const optLabel = (c: Record<string, unknown>): boolean =>
  c["label"] === undefined || isStr(c["label"], 1, 32);

/** Shape and per-component rules for one component. */
function componentIsValid(c: unknown): boolean {
  if (!isObj(c) || !isStr(c["id"], 1, 64)) return false;
  switch (c["type"]) {
    case "button":
      return hasOnly(c, ["type", "id", "label", ...BOX]) && optLabel(c) && boxIsValid(c);
    case "joystick":
      return (
        hasOnly(c, ["type", "id", "deadZone", ...BOX]) &&
        (c["deadZone"] === undefined || inRange(c["deadZone"], 0, 0.9)) &&
        boxIsValid(c)
      );
    case "slider": {
      if (!hasOnly(c, ["type", "id", "min", "max", "step", "label", ...BOX])) return false;
      if (!optLabel(c) || !boxIsValid(c) || !isNum(c["min"]) || !isNum(c["max"])) return false;
      if (!(c["min"] < c["max"])) return false;
      if (c["step"] === undefined) return true;
      return isNum(c["step"]) && c["step"] > 0 && c["step"] <= c["max"] - c["min"];
    }
    case "keypad": {
      if (!hasOnly(c, ["type", "id", "keys", ...BOX]) || !boxIsValid(c)) return false;
      const keys = c["keys"];
      if (!Array.isArray(keys) || keys.length < 1 || keys.length > 20) return false;
      const seen = new Set<string>();
      for (const k of keys) {
        if (!isObj(k) || !hasOnly(k, ["id", "label"])) return false;
        if (!isStr(k["id"], 1, 32) || !isStr(k["label"], 1, 8)) return false;
        if (seen.has(k["id"])) return false;
        seen.add(k["id"]);
      }
      return true;
    }
    case "radar":
      return hasOnly(c, ["type", "id", ...BOX]) && boxIsValid(c);
    case "motion":
      return (
        hasOnly(c, ["type", "id", "source", "rate"]) &&
        (c["source"] === "tilt" || c["source"] === "gyroscope") &&
        (c["rate"] === undefined ||
          (typeof c["rate"] === "number" && Number.isInteger(c["rate"]) && inRange(c["rate"], 1, 30)))
      );
    default:
      return false;
  }
}

/** Input_Names a valid-shaped component emits. The Fire button emits only `button.fire`. */
function emittedNames(c: Record<string, unknown>): string[] {
  const id = c["id"] as string;
  if (c["type"] === "button" && id !== "button.fire") return [`${id}.down`, `${id}.up`];
  return [id];
}

/** The reference model: true when `input` is a valid Layout. */
export function isValidLayoutModel(input: unknown): boolean {
  if (!isObj(input) || !hasOnly(input, ["components"])) return false;
  const list = input["components"];
  if (!Array.isArray(list) || list.length < 1 || list.length > 16) return false;
  if (!list.every(componentIsValid)) return false;
  const comps = list as Record<string, unknown>[];

  const ids = comps.map((c) => c["id"] as string);
  if (new Set(ids).size !== ids.length) return false;

  const names = comps.flatMap(emittedNames);
  if (new Set(names).size !== names.length) return false;
  if (!names.every(isInputName)) return false;
  if (names.some((n) => RESERVED.includes(n))) return false;

  return Buffer.byteLength(JSON.stringify(input), "utf8") <= 16384;
}

// ---------------------------------------------------------------------------
// Property 2
// ---------------------------------------------------------------------------

/** A valid Layout whose ids are replaced by short strings from a tricky alphabet. */
const wildIdLayoutArb: fc.Arbitrary<TestLayout> = validLayoutArb.chain((layout) =>
  fc
    .array(fc.string({ unit: fc.constantFrom(..."ab.A_1 "), minLength: 1, maxLength: 5 }), {
      minLength: layout.components.length,
      maxLength: layout.components.length,
    })
    .map((ids) => ({
      components: layout.components.map((c, i) => ({ ...c, id: ids[i] as string })),
    })),
);

/** Valid layouts with some ids replaced by reserved names or `button.fire`. */
const specialIdLayoutArb: fc.Arbitrary<TestLayout> = fc
  .tuple(
    validLayoutArb,
    fc.constantFrom("error", "device.connected", "mode.changed", "layout.rejected", "button.fire", "a", "a.down"),
  )
  .map(([layout, id]) => ({
    components: layout.components.map((c, i) => (i === 0 ? { ...c, id } : c)),
  }));

describe("layout validation", () => {
  // Feature: controller-input-modes, Property 2: Layout validation matches the reference model
  // **Validates: Requirements 1.1, 1.2, 1.3, 1.4, 1.5, 3.6, 4.4, 5.3, 5.4, 5.5, 6.1, 6.2, 6.3**
  describe("Property 2: Layout validation matches the reference model", () => {
    it("accepts every generated valid Layout, as the model does", () => {
      fc.assert(
        fc.property(validLayoutArb, (layout) => {
          expect(isValidLayoutModel(layout)).toBe(true);
          const result = parseLayout(layout);
          expect(result.ok).toBe(true);
          if (result.ok) expect(result.layout).toEqual(layout);
        }),
      );
    });

    it("rejects every mutated Layout, as the model does", () => {
      fc.assert(
        fc.property(mutate(), ({ layout }) => {
          expect(isValidLayoutModel(layout)).toBe(false);
          const result = parseLayout(layout);
          expect(result.ok).toBe(false);
          if (!result.ok) expect(result.issues.length).toBeGreaterThan(0);
        }),
      );
    });

    it("agrees with the model on ids with dots, uppercase, spaces and reserved names", () => {
      fc.assert(
        fc.property(fc.oneof(wildIdLayoutArb, specialIdLayoutArb), (layout) => {
          expect(parseLayout(layout).ok).toBe(isValidLayoutModel(layout));
        }),
      );
    });

    it("agrees with the model on non-object input and unknown extra keys", () => {
      fc.assert(
        fc.property(
          fc.oneof(
            fc.anything(),
            validLayoutArb.map((l) => ({ ...l, extra: 1 })),
            validLayoutArb.map((l) => ({
              components: l.components.map((c, i) => (i === 0 ? { ...c, extra: 1 } : c)),
            })),
          ),
          (input) => {
            expect(parseLayout(input).ok).toBe(isValidLayoutModel(input));
          },
        ),
      );
    });

    it("never throws", () => {
      fc.assert(fc.property(fc.anything(), (input) => void parseLayout(input)));
    });
  });

  // Feature: controller-input-modes, Property 3: Validation failures name the first failing field
  // **Validates: Requirements 1.8, 1.9, 2.2, 3.6, 5.3, 5.4, 5.5, 6.2, 6.3**
  describe("Property 3: Validation failures name the first failing field", () => {
    /** Expected first-issue path and whether the message must name the Component_Id. */
    function expectedFirstIssue(
      fault: LayoutFault,
      layout: { components: Record<string, unknown>[] },
    ): { path: string; namesComponent: boolean; index: number } {
      const comps = layout.components;
      const firstOf = (type: string): number => comps.findIndex((c) => c["type"] === type);
      const at = (i: number, field: string, namesComponent: boolean) => ({
        path: `components.${i}.${field}`,
        namesComponent,
        index: i,
      });
      switch (fault) {
        case "count-zero":
        case "count-17":
          return { path: "components", namesComponent: false, index: -1 };
        case "duplicate-id": {
          const last = comps.length - 1;
          // A copy of a motion Component with x/y/width/height has unknown keys.
          return comps[last]?.["type"] === "motion"
            ? { path: `components.${last}`, namesComponent: false, index: last }
            : at(last, "id", true);
        }
        case "empty-id":
        case "id-65-chars":
          return at(0, "id", false);
        case "unknown-type":
          return at(0, "type", false);
        case "button-id-60-chars":
          return at(firstOf("button"), "id", true);
        case "x-plus-width-over-1":
          return at(firstOf("button"), "width", true);
        case "y-plus-height-over-1":
          return at(firstOf("radar"), "height", true);
        case "zero-width":
          return at(firstOf("joystick"), "width", false);
        case "slider-min-equals-max":
          return at(firstOf("slider"), "min", true);
        case "slider-step-zero":
        case "slider-step-over-range":
          return at(firstOf("slider"), "step", true);
        case "keypad-21-keys":
        case "keypad-0-keys":
          return at(firstOf("keypad"), "keys", false);
        case "keypad-duplicate-key-id":
          return at(firstOf("keypad"), "keys.1.id", true);
        case "keypad-label-9-chars":
          return at(firstOf("keypad"), "keys.0.label", false);
        case "joystick-dead-zone-0.91":
          return at(firstOf("joystick"), "deadZone", false);
        case "motion-rate-0":
        case "motion-rate-31":
        case "motion-rate-fractional":
          return at(firstOf("motion"), "rate", false);
      }
    }

    it("reports the failing field first, and names the Component_Id for cross-field rules", () => {
      fc.assert(
        fc.property(mutate(), ({ fault, layout }) => {
          const result = parseLayout(layout);
          expect(result.ok).toBe(false);
          if (result.ok) return;
          const first = result.issues[0];
          expect(first).toBeDefined();
          const list = (layout as { components: Record<string, unknown>[] }).components;
          const expected = expectedFirstIssue(fault, { components: list });
          expect(first?.path).toBe(expected.path);
          expect(first?.message.length).toBeGreaterThan(0);
          if (expected.namesComponent) {
            const id = list[expected.index]?.["id"] as string;
            expect(first?.message).toContain(`"${id}"`);
            if (fault === "keypad-duplicate-key-id") expect(first?.message).toContain(`"k"`);
          }
        }),
      );
    });

    it("gives path \"\" for text that is not JSON", () => {
      const notJson = fc.string().filter((s) => {
        try {
          JSON.parse(s);
          return false;
        } catch {
          return true;
        }
      });
      const truncated = validLayoutArb.map((l) => JSON.stringify(l).slice(0, -1));
      fc.assert(
        fc.property(fc.oneof(notJson, truncated), (text) => {
          const result = decodeLayout(text);
          expect(result.ok).toBe(false);
          if (!result.ok) expect(result.issues[0]?.path).toBe("");
        }),
      );
    });
  });
});
