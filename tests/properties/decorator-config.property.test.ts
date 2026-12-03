import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { COLOR_IDS, FACE_IDS, MAX_STICKERS, PATTERN_IDS, RIBBON_IDS, STICKER_IDS } from "../../apps/midnight-wrap/src/core/catalog";
import { defaultConfig, parseConfig, printConfig, type SavedConfig } from "../../apps/midnight-wrap/src/core/config";
import { normalizeDesign } from "../../apps/midnight-wrap/src/core/state";

// Feature: package-decorator, Config round trip and tolerant parsing
// **Validates: Package Decorator saved design (no spec requirement yet)**

const sticker = fc.record({
  kind: fc.constantFrom(...STICKER_IDS),
  face: fc.constantFrom(...FACE_IDS),
  x: fc.integer({ min: 8, max: 92 }).map((n) => n / 100),
  y: fc.integer({ min: 8, max: 92 }).map((n) => n / 100),
  size: fc.integer({ min: 5, max: 20 }).map((n) => n / 10),
  rotation: fc.integer({ min: 0, max: 23 }).map((n) => n * 15),
});

const configArb: fc.Arbitrary<SavedConfig> = fc.record({
  version: fc.constant<2>(2),
  design: fc.record({
    box: fc.integer({ min: 0, max: 4 }),
    body: fc.constantFrom(...COLOR_IDS),
    lid: fc.constantFrom(...COLOR_IDS),
    pattern: fc.constantFrom(...PATTERN_IDS),
    patternColor: fc.constantFrom(...COLOR_IDS),
    ribbon: fc.constantFrom(...RIBBON_IDS),
    ribbonColor: fc.constantFrom(...COLOR_IDS),
    stickers: fc.array(sticker, { maxLength: MAX_STICKERS }),
  }),
  motionSensitivity: fc.integer({ min: 1, max: 8 }).map((n) => n / 4),
  tips: fc.record({ enabled: fc.boolean(), dismissed: fc.boolean() }),
});

describe("decorator config", () => {
  it("round trips through print and parse", () => {
    fc.assert(fc.property(configArb, (c) => {
        expect(parseConfig(printConfig(c))).toEqual(c);
      }));
  });

  it("never throws and always yields a normalized design for any text", () => {
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.json(), fc.constant(null)), (text) => {
        const c = parseConfig(text);
        expect(normalizeDesign(c.design)).toEqual(c.design);
      }),
    );
  });

  it("falls back to defaults for bad fields and keeps good ones", () => {
    const c = parseConfig(JSON.stringify({ version: 2, design: { body: "nope", lid: "gold", box: 99, stickers: [{ kind: "x", face: "front", x: 0.5, y: 0.5, size: 1 }, { kind: "bat", face: "nope", x: 0.5, y: 0.5, size: 1 }] } }));
    expect(c.design.body).toBe(defaultConfig.design.body);
    expect(c.design.lid).toBe("gold");
    expect(c.design.box).toBe(defaultConfig.design.box);
    expect(c.design.stickers).toEqual([{ kind: "bat", face: "front", x: 0.5, y: 0.5, size: 1, rotation: 0 }]);
  });
});
