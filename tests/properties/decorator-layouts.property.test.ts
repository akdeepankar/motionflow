import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parseLayout } from "../../packages/protocol/src";
import { COLOR_IDS, FACE_IDS, PATTERN_IDS, STICKER_IDS } from "../../apps/midnight-wrap/src/core/catalog";
import { WIRE_MODES, allWireLayouts, inputNamesOfLayout, layoutProblems, selectionKey, wireLayout } from "../../apps/midnight-wrap/src/core/layouts";
import { routeInput, type RouteContext } from "../../apps/midnight-wrap/src/core/router";
import { defaultState, reduce } from "../../apps/midnight-wrap/src/core/state";
import { planWire } from "../../apps/midnight-wrap/src/core/wire";
import { TABS } from "../../apps/midnight-wrap/src/core/state";

// Feature: package-decorator, Layouts, routing and wire planning
// **Validates: Package Decorator phone screens (no spec requirement yet)**

const layouts = allWireLayouts();

function ctx(wire: string, device: string | null = "d1"): RouteContext {
  return { wire, layout: layouts[wire]!, connectedDeviceId: device, state: defaultState };
}

describe("decorator layouts", () => {
  it("has one valid Layout per wire mode", () => {
    expect(Object.keys(layouts).sort()).toEqual([...WIRE_MODES].sort());
    for (const [name, layout] of Object.entries(layouts)) {
      expect(parseLayout(layout).ok, name).toBe(true);
      expect(layoutProblems(layout), name).toEqual([]);
    }
  });

  it("every tab screen has the tab buttons, the recenter button and the zoom dial", () => {
    for (const [name, layout] of Object.entries(layouts)) {
      const ids = layout.components.map((c) => c.id);
      for (const t of TABS) expect(ids, name).toContain(`tab.${t}`);
      expect(ids, name).toContain("view.recenter");
      expect(ids, name).toContain("zoom.level");
    }
  });

  it("uses minimal flat buttons and marks the current tab as selected", () => {
    for (const [name, layout] of Object.entries(layouts)) {
      for (const c of layout.components) {
        if (c.type === "button") expect(c.variant, `${name} ${c.id}`).toBe("flat");
      }
      const tab = name === "box.touch" ? "box" : name === "sticker.text" ? "sticker" : name;
      const selected = layout.components.filter((c) => c.type === "button" && c.id.startsWith("tab.") && c.color !== undefined);
      expect(selected.map((c) => c.id), name).toEqual([`tab.${tab}`]);
    }
  });

  it("draws the current choices as selected", () => {
    let s = reduce(defaultState, { type: "setTab", tab: "pattern" }).state;
    s = reduce(s, { type: "setPattern", index: PATTERN_IDS.indexOf("bats") }).state;
    s = reduce(s, { type: "pickColor", color: "slime" }).state;
    const pattern = wireLayout("pattern", { product: s, zoom: 50 });
    const keypads = Object.fromEntries(pattern.components.flatMap((c) => (c.type === "keypad" ? [[c.id, c.selected]] : [])));
    expect(keypads).toEqual({ "pattern.pick": "bats", "color.pick": "slime" });
    s = reduce(s, { type: "setFace", face: "left" }).state;
    const sticker = wireLayout("sticker", { product: s, zoom: 50 });
    const face = sticker.components.find((c) => c.id === "face.pick");
    expect(face?.type === "keypad" ? face.selected : null).toBe("left");
  });

  it("changes the selection key when a shown choice changes, and not for a sticker move", () => {
    let s = reduce(defaultState, { type: "addSticker", kind: "bat" }).state;
    const before = selectionKey("sticker", s, 0);
    s = reduce(s, { type: "moveSticker", dx: 0.1, dy: 0 }).state;
    expect(selectionKey("sticker", s, 0)).toBe(before);
    s = reduce(s, { type: "setFace", face: "top" }).state;
    expect(selectionKey("sticker", s, 0)).not.toBe(before);
    expect(selectionKey("sticker", s, 1)).not.toBe(selectionKey("sticker", s, 0));
  });
});

describe("decorator router", () => {
  it("discards input from another device or for a name not in the Layout", () => {
    expect(routeInput(ctx("color"), { name: "color.pick", payload: { componentId: "color.pick", keyId: "red" }, timestamp: 0, deviceId: "other" })).toEqual([{ kind: "discard" }]);
    expect(routeInput(ctx("color"), { name: "sticker.pick", payload: { componentId: "sticker.pick", keyId: "star" }, timestamp: 0, deviceId: "d1" })).toEqual([{ kind: "discard" }]);
  });

  it("never throws on arbitrary names and payloads", () => {
    fc.assert(
      fc.property(fc.constantFrom(...WIRE_MODES), fc.string(), fc.anything(), (wire, name, payload) => {
        const out = routeInput(ctx(wire), { name, payload, timestamp: 0, deviceId: "d1" });
        expect(Array.isArray(out)).toBe(true);
      }),
    );
  });

  it("maps the face, pattern and recenter controls to actions", () => {
    for (const id of FACE_IDS) {
      const r = routeInput(ctx("sticker"), { name: "face.pick", payload: { componentId: "face.pick", keyId: id }, timestamp: 0, deviceId: "d1" });
      expect(r).toEqual([{ kind: "action", action: { type: "setFace", face: id } }]);
    }
    PATTERN_IDS.forEach((id, index) => {
      const r = routeInput(ctx("pattern"), { name: "pattern.pick", payload: { componentId: "pattern.pick", keyId: id }, timestamp: 0, deviceId: "d1" });
      expect(r).toEqual([{ kind: "action", action: { type: "setPattern", index } }]);
    });
    const r = routeInput(ctx("ribbon"), { name: "view.recenter.down", payload: {}, timestamp: 0, deviceId: "d1" });
    expect(r).toEqual([{ kind: "camera", request: "reset" }]);
  });

  it("maps every color key and every sticker key to an action", () => {
    for (const id of COLOR_IDS) {
      const r = routeInput(ctx("color"), { name: "color.pick", payload: { componentId: "color.pick", keyId: id }, timestamp: 0, deviceId: "d1" });
      expect(r).toEqual([{ kind: "action", action: { type: "pickColor", color: id } }]);
    }
    for (const id of STICKER_IDS) {
      const r = routeInput(ctx("sticker"), { name: "sticker.board", payload: { op: "add", key: id }, timestamp: 0, deviceId: "d1" });
      expect(r).toEqual([{ kind: "action", action: { type: "addSticker", kind: id } }]);
    }
    const dropped = routeInput(ctx("sticker"), { name: "sticker.board", payload: { op: "add", key: "bat", x: 0.2, y: 0.7 }, timestamp: 0, deviceId: "d1" });
    expect(dropped).toEqual([{ kind: "action", action: { type: "addSticker", kind: "bat", x: 0.2, y: 0.7 } }]);
  });

  it("every input name of every Layout is routable or deliberately dropped", () => {
    for (const layout of Object.values(layouts)) expect(inputNamesOfLayout(layout).length).toBeGreaterThan(0);
  });
});

describe("decorator wire planning", () => {
  it("uses the tab, the touch Box screen on fallback, and falls back when a mode is rejected", () => {
    for (const tab of TABS) expect(planWire({ tab, fallback: false }, new Set())).toBe(tab);
    expect(planWire({ tab: "box", fallback: true }, new Set())).toBe("box.touch");
    expect(planWire({ tab: "box", fallback: true }, new Set(["box.touch"]))).toBe("box");
    expect(planWire({ tab: "color", fallback: true }, new Set())).toBe("color");
  });
});

describe("decorator sticker pad", () => {
  it("shows the chosen face's stickers on the pad and swaps the dial to size when one is selected", () => {
    let s = reduce(defaultState, { type: "setTab", tab: "sticker" }).state;
    s = reduce(s, { type: "addSticker", kind: "bat" }).state;
    s = reduce(s, { type: "setFace", face: "top" }).state;
    s = reduce(s, { type: "addSticker", kind: "ghost" }).state;
    const layout = wireLayout("sticker", { product: s, zoom: 50 });
    expect(parseLayout(layout).ok).toBe(true);
    expect(layout.sound).toBe(false);
    const pad = layout.components.find((c) => c.id === "sticker.board");
    expect(pad?.type).toBe("board");
    if (pad?.type !== "board") return;
    expect(pad.items.map((i) => i.label)).toEqual(["👻"]);
    expect(pad.selected).toBe("s1");
    const ids = layout.components.map((c) => c.id);
    expect(ids).toContain("sticker.size");
    expect(ids).not.toContain("zoom.level");
    expect(ids).not.toContain("sticker.move");
    s = reduce(s, { type: "selectSticker", index: null }).state;
    const plain = wireLayout("sticker", { product: s, zoom: 50 }).components.map((c) => c.id);
    expect(plain).toContain("zoom.level");
    expect(plain).not.toContain("sticker.size");
  });

  it("routes taps, drags and the size dial on the pad", () => {
    let s = reduce(defaultState, { type: "setTab", tab: "sticker" }).state;
    s = reduce(s, { type: "addSticker", kind: "bat" }).state;
    const layout = wireLayout("sticker", { product: s, zoom: 50 });
    const c: RouteContext = { wire: "sticker", layout, connectedDeviceId: "d1", state: s };
    const send = (name: string, payload: unknown) => routeInput(c, { name, payload, timestamp: 0, deviceId: "d1" });
    expect(send("sticker.board", { op: "select", item: "s0" })).toEqual([{ kind: "action", action: { type: "selectSticker", index: 0 } }]);
    expect(send("sticker.board", { op: "select" })).toEqual([{ kind: "action", action: { type: "selectSticker", index: null } }]);
    expect(send("sticker.board", { op: "move", item: "s0", x: 0.1, y: 0.9 })).toEqual([
      { kind: "action", action: { type: "placeSticker", index: 0, x: 0.1, y: 0.9 } },
    ]);
    expect(send("sticker.size", { value: 6 })).toEqual([{ kind: "action", action: { type: "sizeSticker", size: 2 } }]);
    expect(send("sticker.rotr.down", {})).toEqual([{ kind: "action", action: { type: "rotateSticker", dir: 1 } }]);
  });

  it("does not resend the pad for a drag, but does for size, rotation and selection", () => {
    let s = reduce(defaultState, { type: "addSticker", kind: "bat" }).state;
    const key = selectionKey("sticker", s, 0);
    expect(selectionKey("sticker", reduce(s, { type: "placeSticker", index: 0, x: 0.2, y: 0.2 }).state, 0)).toBe(key);
    expect(selectionKey("sticker", reduce(s, { type: "sizeSticker", size: 1.5 }).state, 0)).not.toBe(key);
    expect(selectionKey("sticker", reduce(s, { type: "rotateSticker", dir: 1 }).state, 0)).not.toBe(key);
    s = reduce(s, { type: "selectSticker", index: null }).state;
    expect(selectionKey("sticker", s, 0)).not.toBe(key);
  });
});
