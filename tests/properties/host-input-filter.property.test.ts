import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createMotion } from "../../packages/core/src/index";
import {
  checkInputAgainstLayout,
  encode,
  PROTOCOL_VERSION,
  type JsonValue,
  type Layout,
} from "../../packages/protocol/src";
import { FakeNetwork } from "../support/fake-network";

const LAYOUT: Layout = {
  components: [
    { type: "joystick", id: "stick", x: 0, y: 0, width: 0.4, height: 0.4 },
    { type: "slider", id: "vol", min: 0, max: 10, x: 0.5, y: 0, width: 0.4, height: 0.2 },
    { type: "button", id: "jump", x: 0.5, y: 0.5, width: 0.2, height: 0.2 },
    {
      type: "keypad",
      id: "pad",
      keys: [
        { id: "a", label: "A" },
        { id: "b", label: "B" },
      ],
      x: 0,
      y: 0.5,
      width: 0.4,
      height: 0.4,
    },
  ],
};

const LIFECYCLE = ["error", "device.connected", "device.disconnected", "mode.changed", "layout.rejected"];
const NAMES = ["stick", "vol", "jump.down", "jump.up", "pad", "other.name", "button.fire", ...LIFECYCLE];
const PAYLOADS: Record<string, JsonValue>[] = [
  {},
  { x: 0.5, y: -0.5 },
  { x: 2, y: 0 },
  { value: 5 },
  { value: 99 },
  { componentId: "pad", keyId: "a" },
  { componentId: "pad", keyId: "zz" },
  { componentId: "other", keyId: "a" },
];

type View = { kind: "none" } | { kind: "layout" } | { kind: "mode"; name: string };
const viewArb: fc.Arbitrary<View> = fc.oneof(
  fc.constant<View>({ kind: "none" }),
  fc.constant<View>({ kind: "layout" }),
  fc.constantFrom("m1", "m2").map<View>((name) => ({ kind: "mode", name })),
);
const tagArb = fc.constantFrom<string | undefined>(undefined, "m1", "m2", "m3");

async function setup(view: View) {
  const net = new FakeNetwork();
  const motion = createMotion({
    relayUrl: "ws://localhost:1",
    controllerUrl: "http://localhost:2/",
    webSocketFactory: net.factory,
  });
  await motion.start();
  const ws = net.sockets[0]!;
  if (view.kind === "layout") motion.setLayout(LAYOUT);
  if (view.kind === "mode") {
    motion.registerMode(view.name, LAYOUT);
    motion.setMode(view.name);
  }
  const inject = (name: string, payload: Record<string, JsonValue>, mode?: string): void => {
    ws.onmessage?.({
      data: encode({
        v: PROTOCOL_VERSION,
        type: "input.event",
        payload: { name, payload, timestamp: 1, deviceId: "d1", ...(mode === undefined ? {} : { mode }) },
      }),
    });
  };
  return { motion, inject };
}

// Feature: controller-input-modes, Property 28: Host input filtering
// **Validates: Requirements 4.10, 4.11, 11.15, 19.1**
describe("Property 28: Host input filtering", () => {
  it("invokes handlers in registration order iff the mode tag matches and the payload passes the Layout", async () => {
    await fc.assert(
      fc.asyncProperty(
        viewArb,
        fc.constantFrom(...NAMES),
        fc.constantFrom(...PAYLOADS),
        tagArb,
        async (view, name, payload, tag) => {
          const { motion, inject } = await setup(view);
          const calls: number[] = [];
          const unrelated: number[] = [];
          for (let i = 0; i < 3; i++) motion.on(name, () => void calls.push(i));
          motion.on("unrelated.name", () => void unrelated.push(1));

          inject(name, payload, tag);

          const active = view.kind === "mode" ? view.name : undefined;
          const accepted =
            !LIFECYCLE.includes(name) &&
            tag === active &&
            (view.kind === "none" || checkInputAgainstLayout(LAYOUT, name, payload).ok);

          expect(calls).toEqual(accepted ? [0, 1, 2] : []);
          expect(unrelated).toEqual([]);
          expect(["waiting_for_device", "active"]).toContain(motion.state);
          await motion.stop();
        },
      ),
    );
  });

  it("keeps Phase 1 button.fire working with no Layout and no Mode", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 5 }), fc.integer({ min: 1, max: 4 }), async (handlers, events) => {
        const { motion, inject } = await setup({ kind: "none" });
        const calls: number[] = [];
        for (let i = 0; i < handlers; i++) motion.on("button.fire", () => void calls.push(i));
        for (let e = 0; e < events; e++) inject("button.fire", {});
        const once = Array.from({ length: handlers }, (_, i) => i);
        expect(calls).toEqual(Array.from({ length: events }, () => once).flat());
        expect(motion.state).toBe("waiting_for_device");
        await motion.stop();
      }),
    );
  });
});
