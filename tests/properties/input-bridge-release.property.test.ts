import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { ComponentEvent } from "../../packages/controller-ui/src/index";
import { createInputBridge } from "../../controller/src/input-bridge";

// Feature: controller-input-modes, Property 9: Release completeness on cancel and Mode change
// **Validates: Requirements 3.5, 11.9**

type Kind = "button" | "joystick" | "slider";

const modeName = fc.option(fc.stringMatching(/^[a-z][a-z0-9_-]{0,11}$/), { nil: null });

const component = fc.record({
  kind: fc.constantFrom<Kind>("button", "joystick", "slider"),
  value: fc.double({ min: 0, max: 1, noNaN: true }),
  ended: fc.boolean(),
});

const components = fc.uniqueArray(
  fc.record({ id: fc.stringMatching(/^c[a-z0-9]{1,8}$/), c: component }),
  { selector: (r) => r.id, maxLength: 12 },
);

function pressEvent(id: string, kind: Kind, value: number): ComponentEvent {
  if (kind === "button") return { type: "button", id, phase: "down" } as ComponentEvent;
  if (kind === "joystick") return { type: "joystick", id, phase: "move", x: 0.5, y: -0.5 } as ComponentEvent;
  return { type: "slider", id, phase: "move", value } as ComponentEvent;
}

function endEvent(id: string, kind: Kind, value: number): ComponentEvent {
  if (kind === "button") return { type: "button", id, phase: "up" } as ComponentEvent;
  if (kind === "joystick") return { type: "joystick", id, phase: "end", x: 0, y: 0 } as ComponentEvent;
  return { type: "slider", id, phase: "end", value } as ComponentEvent;
}

describe("Property 9: release completeness", () => {
  it("emits one release per held component, stamped with the previous mode, then clears the held set", () => {
    fc.assert(
      fc.property(components, modeName, modeName, (items, currentMode, previousMode) => {
        const bridge = createInputBridge({ now: () => 1000, getMode: () => currentMode });
        for (const { id, c } of items) bridge.handle(pressEvent(id, c.kind, c.value));
        for (const { id, c } of items) if (c.ended) bridge.handle(endEvent(id, c.kind, c.value));

        const held = items.filter((i) => !i.c.ended);
        const out = bridge.releaseAll(previousMode);

        expect(out).toHaveLength(held.length);
        for (const { id, c } of held) {
          const expectedName = c.kind === "button" ? `${id}.up` : id;
          const matches = out.filter((s) => s.name === expectedName);
          expect(matches).toHaveLength(1);
          const s = matches[0]!;
          if (c.kind === "joystick") expect(s.payload).toEqual({ x: 0, y: 0 });
          if (c.kind === "slider") expect(s.payload).toEqual({ value: c.value });
          if (c.kind === "button") expect(s.payload).toEqual({});
        }
        for (const s of out) {
          if (previousMode === null) expect("mode" in s ? s.mode : undefined).toBeUndefined();
          else expect(s.mode).toBe(previousMode);
        }

        expect(bridge.heldIds()).toEqual([]);
        expect(bridge.releaseAll(previousMode)).toEqual([]);
      }),
      { numRuns: 100 },
    );
  });
});
