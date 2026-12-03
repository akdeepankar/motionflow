import { describe, expect, it } from "vitest";
import { allInputNames } from "../../apps/midnight-wrap/src/core/layouts";
import { routeInput } from "../../apps/midnight-wrap/src/core/router";
import { createStore } from "../../apps/midnight-wrap/src/store";

// Regression: the size dial of a selected sticker did nothing. The phone link only listened to
// the input names of the default screens, and the camera rig checked phone input against those
// default screens, which have no size dial.

function makeStore() {
  const store = createStore({ storage: null, setTimer: () => 0, clearTimer: () => {}, now: () => 0 });
  const sent: string[] = [];
  store.attach({ setWire: (wire) => sent.push(wire), sendEchoes: () => {} });
  store.setLink({ connection: "connected" });
  return { store, sent };
}

describe("sticker size dial", () => {
  it("is among the input names the phone link listens to", () => {
    expect(allInputNames()).toContain("sticker.size");
    expect(allInputNames()).toContain("sticker.board");
  });

  it("is in the Layout the phone was sent once a sticker is selected, and resizes it", () => {
    const { store } = makeStore();
    store.dispatch({ type: "setTab", tab: "sticker" });
    store.dispatch({ type: "addSticker", kind: "bat" });
    const layout = store.activeLayout();
    expect(layout.components.map((c) => c.id)).toContain("sticker.size");
    const routed = routeInput(
      { wire: "sticker", layout, connectedDeviceId: "d1", state: store.getState().product },
      { name: "sticker.size", payload: { value: 6 }, timestamp: 0, deviceId: "d1" },
    );
    for (const r of routed) store.applyRouted(r);
    expect(store.getState().product.design.stickers[0]!.size).toBe(2);
  });

  it("names the phone screen MidnightWrap and asks for no sound button", () => {
    const { store } = makeStore();
    const layout = store.activeLayout();
    expect(layout.title).toBe("🎁 MidnightWrap");
    expect(layout.sound).toBe(false);
  });
});
