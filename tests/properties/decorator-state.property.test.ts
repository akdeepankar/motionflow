import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  BOX_TYPES,
  COLOR_IDS,
  FACE_IDS,
  MAX_STICKERS,
  PATTERN_IDS,
  RIBBON_IDS,
  STICKER_IDS,
  STICKER_MARGIN,
  STICKER_SIZE_MAX,
  STICKER_SIZE_MIN,
} from "../../apps/midnight-wrap/src/core/catalog";
import { TABS, defaultState, reduce, type Action, type ProductState } from "../../apps/midnight-wrap/src/core/state";

// Feature: package-decorator, State validity
// **Validates: Package Decorator state rules (no spec requirement yet)**

const color = fc.constantFrom(...COLOR_IDS);
const actionArb: fc.Arbitrary<Action> = fc.oneof(
  fc.constantFrom(...TABS).map((tab): Action => ({ type: "setTab", tab })),
  fc.integer({ min: -3, max: 12 }).map((index): Action => ({ type: "setBox", index })),
  fc.constantFrom<1 | -1>(1, -1).map((dir): Action => ({ type: "cycleBox", dir })),
  fc.constantFrom<"body" | "lid">("body", "lid").map((target): Action => ({ type: "setColorTarget", target })),
  color.map((c): Action => ({ type: "pickColor", color: c })),
  fc.integer({ min: -2, max: 12 }).map((index): Action => ({ type: "setPattern", index })),
  fc.integer({ min: -2, max: 8 }).map((index): Action => ({ type: "setRibbon", index })),
  fc.constantFrom(...FACE_IDS).map((face): Action => ({ type: "setFace", face })),
  fc.constantFrom(...STICKER_IDS).map((kind): Action => ({ type: "addSticker", kind })),
  fc
    .tuple(fc.double({ min: -3, max: 3, noNaN: true }), fc.double({ min: -3, max: 3, noNaN: true }))
    .map(([dx, dy]): Action => ({ type: "moveSticker", dx, dy })),
  fc.double({ min: -5, max: 5, noNaN: true }).map((size): Action => ({ type: "sizeSticker", size })),
  fc.constant<Action>({ type: "removeSticker" }),
  fc.constantFrom<1 | -1>(1, -1).map((dir): Action => ({ type: "rotateSticker", dir })),
  fc.option(fc.integer({ min: -1, max: 14 }), { nil: null }).map((index): Action => ({ type: "selectSticker", index })),
  fc
    .tuple(fc.integer({ min: -1, max: 14 }), fc.double({ min: -1, max: 2, noNaN: true }), fc.double({ min: -1, max: 2, noNaN: true }))
    .map(([index, x, y]): Action => ({ type: "placeSticker", index, x, y })),
  fc.constant<Action>({ type: "clearStickers" }),
  fc.constant<Action>({ type: "resetAll" }),
);

function valid(s: ProductState): void {
  const d = s.design;
  expect(Number.isInteger(d.box) && d.box >= 0 && d.box < BOX_TYPES.length).toBe(true);
  for (const c of [d.body, d.lid, d.patternColor, d.ribbonColor]) expect(COLOR_IDS).toContain(c);
  expect(PATTERN_IDS).toContain(d.pattern);
  expect(RIBBON_IDS).toContain(d.ribbon);
  expect(TABS).toContain(s.tab);
  expect(d.stickers.length).toBeLessThanOrEqual(MAX_STICKERS);
  for (const k of d.stickers) {
    expect(STICKER_IDS).toContain(k.kind);
    expect(FACE_IDS).toContain(k.face);
    expect(k.x).toBeGreaterThanOrEqual(STICKER_MARGIN);
    expect(k.x).toBeLessThanOrEqual(1 - STICKER_MARGIN);
    expect(k.y).toBeGreaterThanOrEqual(STICKER_MARGIN);
    expect(k.y).toBeLessThanOrEqual(1 - STICKER_MARGIN);
    expect(k.size).toBeGreaterThanOrEqual(STICKER_SIZE_MIN);
    expect(k.size).toBeLessThanOrEqual(STICKER_SIZE_MAX);
    expect(k.rotation % 15).toBe(0);
    expect(k.rotation).toBeGreaterThanOrEqual(0);
    expect(k.rotation).toBeLessThan(360);
  }
  if (s.selectedSticker !== null) {
    expect(d.stickers[s.selectedSticker]?.face).toBe(s.stickerFace);
  }
}

describe("decorator state", () => {
  it("stays valid under any action sequence", () => {
    fc.assert(
      fc.property(fc.array(actionArb, { maxLength: 80 }), (actions) => {
        let s = defaultState;
        for (const a of actions) {
          s = reduce(s, a).state;
          valid(s);
        }
      }),
    );
  });

  it("rejects the 13th sticker and leaves the design unchanged", () => {
    let s = defaultState;
    for (let i = 0; i < MAX_STICKERS; i++) s = reduce(s, { type: "addSticker", kind: "bat" }).state;
    const r = reduce(s, { type: "addSticker", kind: "ghost" });
    expect(r.rejected).toBe("sticker_limit");
    expect(r.state).toBe(s);
  });

  it("paints the part the current tab is about", () => {
    let s = reduce(defaultState, { type: "setTab", tab: "pattern" }).state;
    s = reduce(s, { type: "pickColor", color: "midnight" }).state;
    expect(s.design.patternColor).toBe("midnight");
    s = reduce(s, { type: "setTab", tab: "ribbon" }).state;
    s = reduce(s, { type: "pickColor", color: "slime" }).state;
    expect(s.design.ribbonColor).toBe("slime");
    s = reduce(s, { type: "setTab", tab: "color" }).state;
    s = reduce(s, { type: "setColorTarget", target: "lid" }).state;
    s = reduce(s, { type: "pickColor", color: "plum" }).state;
    expect(s.design.lid).toBe("plum");
    expect(s.design.body).toBe(defaultState.design.body);
  });

  it("puts stickers on the chosen face and acts only on that face", () => {
    let s = reduce(defaultState, { type: "addSticker", kind: "bat" }).state;
    s = reduce(s, { type: "setFace", face: "top" }).state;
    s = reduce(s, { type: "addSticker", kind: "ghost" }).state;
    expect(s.design.stickers.map((k) => k.face)).toEqual(["front", "top"]);
    s = reduce(s, { type: "setFace", face: "front" }).state;
    s = reduce(s, { type: "sizeSticker", size: 2 }).state;
    expect(s.design.stickers[0]!.size).toBe(2);
    expect(s.design.stickers[1]!.size).toBe(1);
    s = reduce(s, { type: "clearStickers" }).state;
    expect(s.design.stickers.map((k) => k.face)).toEqual(["top"]);
    expect(reduce(s, { type: "removeSticker" }).rejected).toBe("no_sticker");
  });

  it("selects, places, rotates and removes the tapped sticker", () => {
    let s = reduce(defaultState, { type: "addSticker", kind: "bat" }).state;
    s = reduce(s, { type: "addSticker", kind: "ghost", x: 0.3, y: 0.4 }).state;
    expect(s.selectedSticker).toBe(1);
    expect(s.design.stickers[1]).toMatchObject({ x: 0.3, y: 0.4 });
    s = reduce(s, { type: "selectSticker", index: 0 }).state;
    s = reduce(s, { type: "placeSticker", index: 0, x: 0.8, y: 0.2 }).state;
    s = reduce(s, { type: "rotateSticker", dir: -1 }).state;
    s = reduce(s, { type: "sizeSticker", size: 1.7 }).state;
    expect(s.design.stickers[0]).toMatchObject({ x: 0.8, y: 0.2, rotation: 345, size: 1.7 });
    expect(s.design.stickers[1]).toMatchObject({ rotation: 0, size: 1 });
    s = reduce(s, { type: "removeSticker" }).state;
    expect(s.design.stickers.map((k) => k.kind)).toEqual(["ghost"]);
    expect(s.selectedSticker).toBeNull();
  });

  it("moves and resizes only the newest sticker", () => {
    let s = reduce(defaultState, { type: "addSticker", kind: "bat" }).state;
    s = reduce(s, { type: "addSticker", kind: "skull" }).state;
    const first = s.design.stickers[0]!;
    s = reduce(s, { type: "moveSticker", dx: 0.1, dy: 0.1 }).state;
    s = reduce(s, { type: "sizeSticker", size: 1.5 }).state;
    expect(s.design.stickers[0]).toEqual(first);
    expect(s.design.stickers[1]!.size).toBe(1.5);
  });
});
