import type { Motion } from "@motionflow/core";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDemo } from "../../demo/src/demo-logic";
import { INPUT_NAMES } from "../../demo/src/modes";

class FakeHost {
  state = "idle";
  pairing: { url: string; expiresAt: number } | null = null;
  activeMode = null;
  handlers = new Map<string, ((e: any) => void)[]>();
  async start() {
    this.pairing = { url: "https://ctl/#s=a&t=1", expiresAt: Date.now() + 60_000 };
    return this.pairing.url;
  }
  async refreshPairing() {
    return this.pairing!.url;
  }
  setLayout() {}
  registerMode() {}
  setMode() {}
  feedback() {}
  async stop() {
    this.state = "closed";
  }
  on(name: string, handler: (e: any) => void) {
    const list = this.handlers.get(name) ?? [];
    list.push(handler);
    this.handlers.set(name, list);
    return () => {};
  }
  emit(name: string, e: unknown) {
    for (const h of this.handlers.get(name) ?? []) h(e);
  }
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const payload = fc.dictionary(
  fc.string({ maxLength: 8 }).filter((k) => k !== "__proto__"),
  fc.oneof(fc.double({ noNaN: true }), fc.string({ maxLength: 8 }), fc.boolean()),
  { maxKeys: 4 },
);
const events = fc.array(
  fc.record({ name: fc.constantFrom(...INPUT_NAMES), payload }),
  { maxLength: 40 },
);

describe("demo value display", () => {
  // Feature: controller-input-modes, Property 36: Demo shows the latest value per input name
  // **Validates: Requirements 18.5**
  it("state.values holds the latest payload per input name", () => {
    fc.assert(
      fc.property(events, (sequence) => {
        const host = new FakeHost();
        const demo = createDemo({
          createHost: () => host as unknown as Motion,
          qrSvg: (t) => `<svg>${t}</svg>`,
          onChange: () => {},
        });
        demo.start();
        const expected: Record<string, unknown> = {};
        sequence.forEach((ev, i) => {
          host.emit(ev.name, { name: ev.name, payload: ev.payload, timestamp: i, deviceId: "d" });
          expected[ev.name] = ev.payload;
          expect(demo.state.values).toEqual(expected);
        });
        expect(demo.state.values).toEqual(expected);
        demo.stop();
      }),
    );
  });

  it("starts empty before any input", () => {
    const host = new FakeHost();
    const demo = createDemo({
      createHost: () => host as unknown as Motion,
      qrSvg: () => "",
      onChange: () => {},
    });
    demo.start();
    expect(demo.state.values).toEqual({});
    demo.stop();
  });
});
