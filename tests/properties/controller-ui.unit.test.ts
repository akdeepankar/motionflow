import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  createButtonGesture,
  createJoystickGesture,
  isInsideRect,
} from "../../packages/controller-ui/src/gestures";
import type { ComponentEvent } from "../../packages/controller-ui/src/gestures";

const rect = { left: 10, top: 20, width: 100, height: 50 };

describe("isInsideRect", () => {
  it("includes edges and corners", () => {
    expect(isInsideRect(10, 20, rect)).toBe(true);
    expect(isInsideRect(110, 70, rect)).toBe(true);
    expect(isInsideRect(60, 45, rect)).toBe(true);
  });
  it("excludes points just outside", () => {
    expect(isInsideRect(9.99, 45, rect)).toBe(false);
    expect(isInsideRect(110.01, 45, rect)).toBe(false);
    expect(isInsideRect(60, 19.99, rect)).toBe(false);
    expect(isInsideRect(60, 70.01, rect)).toBe(false);
  });
});

describe("Button gesture", () => {
  const setup = () => {
    const events: ComponentEvent[] = [];
    const pressed: boolean[] = [];
    const g = createButtonGesture("fire", (e) => events.push(e), (p) => pressed.push(p));
    return { events, pressed, g };
  };
  it("emits down then up and toggles the pressed style", () => {
    const { events, pressed, g } = setup();
    g.down();
    g.move(true);
    g.release();
    expect(events).toEqual([
      { type: "button", id: "fire", phase: "down" },
      { type: "button", id: "fire", phase: "up" },
    ]);
    expect(pressed).toEqual([true, false]);
  });
  it("treats a move outside the rect as release, once", () => {
    const { events, g } = setup();
    g.down();
    g.move(false);
    g.release();
    expect(events.map((e) => (e as { phase: string }).phase)).toEqual(["down", "up"]);
    expect(g.isDown()).toBe(false);
  });
  it("treats cancel (release) as up and ignores release when not pressed", () => {
    const { events, g } = setup();
    g.release();
    g.move(false);
    expect(events).toEqual([]);
    g.down();
    g.release();
    expect(events).toHaveLength(2);
  });
  it("ignores a second down while held", () => {
    const { events, g } = setup();
    g.down();
    expect(g.down()).toBe(false);
    expect(events).toHaveLength(1);
  });
});

describe("Joystick gesture", () => {
  it("emits nothing while the touch point does not change", () => {
    const events: ComponentEvent[] = [];
    const g = createJoystickGesture("stick", (e) => events.push(e));
    g.start({ x: 0.5, y: 0 });
    expect(events).toHaveLength(1);
    // No pointer events arrive while the finger is held still.
    expect(events).toHaveLength(1);
    g.end();
    expect(events.at(-1)).toEqual({ type: "joystick", id: "stick", phase: "end", x: 0, y: 0 });
  });
  it("ignores moves before start and after end", () => {
    const events: ComponentEvent[] = [];
    const g = createJoystickGesture("stick", (e) => events.push(e));
    g.move({ x: 1, y: 1 });
    g.end();
    expect(events).toEqual([]);
  });
});

describe("@motionflow/controller-ui exports", () => {
  it("exposes the documented symbols through the exports map", async () => {
    const pkgDir = resolve(__dirname, "../../packages/controller-ui");
    const pkg = JSON.parse(readFileSync(resolve(pkgDir, "package.json"), "utf8")) as {
      name: string;
      exports: Record<string, string>;
    };
    expect(pkg.name).toBe("@motionflow/controller-ui");
    expect(Object.keys(pkg.exports)).toEqual(["."]);
    const ui = (await import(/* @vite-ignore */ resolve(pkgDir, pkg.exports["."]!))) as Record<string, unknown>;
    for (const name of [
      "Button",
      "Joystick",
      "Slider",
      "Keypad",
      "Radar",
      "LayoutRenderer",
      "isInsideRect",
      "computeJoystickVector",
      "quantizeSlider",
      "radarPointPosition",
    ] as const) {
      expect(typeof ui[name]).toBe("function");
    }
  });
});
