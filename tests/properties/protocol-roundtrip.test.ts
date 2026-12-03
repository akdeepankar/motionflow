import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MESSAGE_KINDS, PROTOCOL_VERSION, decode, encode } from "../../packages/protocol/src/index";
import { messageArb, messageOfKindArb } from "../support/arbitraries";

describe("protocol round trip and totality", () => {
  // Feature: motionflow-core-session-pairing, Property 1: Protocol round trip
  // **Validates: Requirements 2.1, 2.2, 2.4, 2.10**
  it("Property 1: decode(encode(m)) returns an equal message", () => {
    fc.assert(
      fc.property(messageArb, (message) => {
        expect(message.v).toBe(PROTOCOL_VERSION);
        expect(MESSAGE_KINDS).toContain(message.type);
        const result = decode(encode(message));
        expect(result.ok).toBe(true);
        if (result.ok) expect(result.message).toEqual(message);
      }),
      { numRuns: 200 },
    );
  });

  it("Property 1: every kind is individually round-trippable", () => {
    for (const kind of MESSAGE_KINDS) {
      fc.assert(
        fc.property(messageOfKindArb(kind), (message) => {
          const result = decode(encode(message));
          expect(result.ok).toBe(true);
          if (result.ok) expect(result.message).toEqual(message);
        }),
        { numRuns: 100 },
      );
    }
  });

  // Feature: motionflow-core-session-pairing, Property 2: Decode totality
  // **Validates: Requirements 2.11**
  it("Property 2: decode never throws and always returns a result object", () => {
    const inputs = fc.oneof(
      fc.string(),
      fc.string({ unit: "binary" }),
      fc.string({ unit: "grapheme" }),
      fc.string({ minLength: 16000, maxLength: 40000 }),
      fc.constant(""),
      fc.json(),
      fc.jsonValue().map((v) => JSON.stringify(v)),
      messageArb.map((m) => encode(m).slice(0, 20)),
    );
    fc.assert(
      fc.property(inputs, (input) => {
        let result: ReturnType<typeof decode> | undefined;
        expect(() => {
          result = decode(input);
        }).not.toThrow();
        expect(typeof result).toBe("object");
        expect(typeof result?.ok).toBe("boolean");
      }),
      { numRuns: 200 },
    );
  });
});
