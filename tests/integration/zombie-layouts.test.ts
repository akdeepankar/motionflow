import { describe, expect, it } from "vitest";
import type { Motion } from "../../packages/core/src/index";
import { inputNamesOf, parseLayout, type Layout } from "../../packages/protocol/src";
import { MODES, PLAY_LOOK, PLAY_LOOK_BOW } from "../../apps/haunted-survival/src/layouts";
import { createPhoneLink, type PhoneHandlers } from "../../apps/haunted-survival/src/phone";

/** Records every name the phone link subscribes to on the host. */
function subscribedNames(): Set<string> {
  const names = new Set<string>();
  const host = {
    on: (name: string) => void names.add(name),
    registerMode: () => undefined,
    setMode: () => undefined,
    setLayout: () => undefined,
    start: () => new Promise<string>(() => undefined),
    stop: async () => undefined,
    pairing: null,
  } as unknown as Motion;
  const noop = () => undefined;
  const handlers: PhoneHandlers = {
    onChange: noop,
    onLook: noop,
    onTilt: noop,
    onStick: noop,
    onMove: noop,
    onDraw: noop,
    onWeapon: noop,
    onFire: noop,
    onStart: noop,
    onAgain: noop,
    onReload: noop,
    onRecenter: noop,
  };
  const link = createPhoneLink(
    { createHost: () => host, qrSvg: () => "", now: () => 0 },
    handlers,
  );
  link.start();
  link.stop();
  return names;
}

const layouts: [string, Layout][] = [
  ["lobby", MODES.lobby],
  ["pistol", MODES.pistol],
  ["shotgun", MODES.shotgun],
  ["rifle", MODES.rifle],
  ["over", MODES.over],
  ["bow", MODES.bow],
  ["PLAY_LOOK", PLAY_LOOK],
  ["PLAY_LOOK_BOW", PLAY_LOOK_BOW],
];

describe("zombie survival layouts", () => {
  const subscribed = subscribedNames();

  it.each(layouts)("%s passes parseLayout and has at most 16 Components", (_name, layout) => {
    const result = parseLayout(layout);
    expect(result.ok).toBe(true);
    expect(layout.components.length).toBeLessThanOrEqual(16);
  });

  it.each(layouts)("%s: every input name has a handler in phone.ts", (_name, layout) => {
    for (const component of layout.components) {
      // A radar only displays feedback and sends no input.
      if (component.type === "radar") continue;
      for (const inputName of inputNamesOf(component)) {
        // phone.ts acts on presses only, so button `.up` events are deliberately unhandled.
        if (inputName.endsWith(".up")) continue;
        expect(subscribed.has(inputName), inputName).toBe(true);
      }
    }
  });
});
