import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  decode,
  decodeLayout,
  encode,
  encodeLayout,
  type Layout,
  type Message,
} from "../../packages/protocol/src/index";
import { messageOfKindArb, validLayoutArb } from "../support/arbitraries";

const KINDS = ["layout.set", "mode.set", "feedback", "layout.rejected", "input.event"] as const;

describe("controller-input-modes protocol round trip", () => {
  // Feature: controller-input-modes, Property 1: Protocol round trip
  // **Validates: Requirements 1.9, 1.10, 12.1**
  it("Property 1: decodeLayout(encodeLayout(layout)) equals the layout", () => {
    fc.assert(
      fc.property(validLayoutArb, (layout) => {
        const result = decodeLayout(encodeLayout(layout as Layout));
        expect(result.ok).toBe(true);
        if (result.ok) expect(result.layout).toEqual(layout);
      }),
    );
  });

  for (const kind of KINDS) {
    // Feature: controller-input-modes, Property 1: Protocol round trip
    // **Validates: Requirements 1.9, 1.10, 12.1**
    it(`Property 1: decode(encode(m)) returns the same ${kind} message`, () => {
      fc.assert(
        fc.property(messageOfKindArb(kind) as fc.Arbitrary<Message>, (message) => {
          const result = decode(encode(message));
          expect(result.ok).toBe(true);
          if (result.ok) expect(result.message).toEqual(message);
        }),
      );
    });
  }
});
