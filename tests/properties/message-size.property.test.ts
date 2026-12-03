import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { decode, encode, parseLayout, type Message } from "../../packages/protocol/src/index";

const LIMIT = 16384;
const KEYS_PER_PAD = 20;
const PADS = 16;
const MAX_KEY_ID = 32;

const bytes = (text: string): number => Buffer.byteLength(text, "utf8");

type TestLayout = { components: Record<string, unknown>[] };

/**
 * Builds a valid Layout of 16 keypads with 20 keys each. `extra` ASCII characters are
 * spread over the key ids (each id holds at most 32 characters), so every extra
 * character adds exactly one byte to the encoded output.
 */
function buildLayout(extra: number): TestLayout {
  let left = extra;
  const components = Array.from({ length: PADS }, (_, p) => ({
    type: "keypad",
    id: `kp${p}`,
    x: 0,
    y: 0,
    width: 1,
    height: 1,
    keys: Array.from({ length: KEYS_PER_PAD }, (_, k) => {
      const base = `k${String(k).padStart(2, "0")}`;
      const pad = Math.min(left, MAX_KEY_ID - base.length);
      left -= pad;
      return { id: base + "x".repeat(pad), label: "a" };
    }),
  }));
  return { components };
}

const layoutSet = (layout: TestLayout): Message =>
  ({ v: 1, type: "layout.set", payload: { layout } }) as unknown as Message;
const modeSet = (layout: TestLayout): Message =>
  ({ v: 1, type: "mode.set", payload: { name: "m", layout } }) as unknown as Message;

const BASE_LAYOUT_BYTES = bytes(JSON.stringify(buildLayout(0)));
const BASE_LAYOUT_SET_BYTES = bytes(encode(layoutSet(buildLayout(0))));
const BASE_MODE_SET_BYTES = bytes(encode(modeSet(buildLayout(0))));

const builders = [
  { kind: "layout.set", make: layoutSet, base: BASE_LAYOUT_SET_BYTES },
  { kind: "mode.set", make: modeSet, base: BASE_MODE_SET_BYTES },
] as const;

describe("controller-input-modes message size boundary", () => {
  // Feature: controller-input-modes, Property 4: Message size boundary
  // **Validates: Requirements 1.6, 17.3, 17.4**
  it("Property 4: decode accepts a layout.set or mode.set iff its UTF-8 size is at most 16384", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...builders),
        fc.integer({ min: -200, max: 200 }),
        (builder, offset) => {
          const text = encode(builder.make(buildLayout(LIMIT + offset - builder.base)));
          expect(bytes(text)).toBe(LIMIT + offset);
          const result = decode(text);
          expect(result.ok).toBe(offset <= 0);
          if (!result.ok) {
            expect(result.error.code).toBe("message_too_large");
          }
        },
      ),
    );
  });

  // Feature: controller-input-modes, Property 4: Message size boundary
  // **Validates: Requirements 1.6, 17.3, 17.4**
  it("Property 4: parseLayout accepts a Layout iff its JSON is at most 16384 bytes", () => {
    fc.assert(
      fc.property(fc.integer({ min: -200, max: 200 }), (offset) => {
        const layout = buildLayout(LIMIT + offset - BASE_LAYOUT_BYTES);
        expect(bytes(JSON.stringify(layout))).toBe(LIMIT + offset);
        expect(parseLayout(layout).ok).toBe(offset <= 0);
      }),
    );
  });

  // Feature: controller-input-modes, Property 4: Message size boundary
  // **Validates: Requirements 1.6, 17.3, 17.4**
  it("Property 4: a valid layout.set of exactly 16384 bytes is accepted, one byte more is not", () => {
    // Pad key ids until the encoded message is exactly 16384 bytes.
    const exact = encode(layoutSet(buildLayout(LIMIT - BASE_LAYOUT_SET_BYTES)));
    expect(bytes(exact)).toBe(LIMIT);
    const accepted = decode(exact);
    expect(accepted.ok).toBe(true);
    if (accepted.ok) expect(accepted.message.type).toBe("layout.set");

    const over = encode(layoutSet(buildLayout(LIMIT + 1 - BASE_LAYOUT_SET_BYTES)));
    expect(bytes(over)).toBe(LIMIT + 1);
    const rejected = decode(over);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.error.code).toBe("message_too_large");
  });
});
