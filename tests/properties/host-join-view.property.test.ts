import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createMotion } from "../../packages/core/src/index";
import { decode, encode, PROTOCOL_VERSION, type Layout } from "../../packages/protocol/src";
import { deviceIdArb, validLayoutArb } from "../support/arbitraries";
import { FakeNetwork } from "../support/fake-network";

type ViewSpec = { kind: "none" } | { kind: "layout" } | { kind: "mode"; name: string };

const viewArb: fc.Arbitrary<ViewSpec> = fc.oneof(
  fc.constant<ViewSpec>({ kind: "none" }),
  fc.constant<ViewSpec>({ kind: "layout" }),
  fc.string({ minLength: 1, maxLength: 64 }).map<ViewSpec>((name) => ({ kind: "mode", name })),
);

// Feature: controller-input-modes, Property 27: Current view is delivered to joining devices
// **Validates: Requirements 2.3, 11.12**
describe("Property 27: Current view is delivered to joining devices", () => {
  it("sends the current view once with the deviceId before the host's device.connected event, and nothing without a view", async () => {
    await fc.assert(
      fc.asyncProperty(viewArb, validLayoutArb, deviceIdArb, async (spec, rawLayout, deviceId) => {
        const net = new FakeNetwork();
        const motion = createMotion({
          relayUrl: "ws://localhost:1",
          controllerUrl: "http://localhost:2/",
          webSocketFactory: net.factory,
        });
        await motion.start();
        const ws = net.sockets[0]!;
        const layout = rawLayout as unknown as Layout;

        if (spec.kind === "layout") motion.setLayout(layout);
        if (spec.kind === "mode") {
          motion.registerMode(spec.name, layout);
          motion.setMode(spec.name);
        }

        // The relay rejects views addressed to the injected (unregistered) device; ignore that reply.
        motion.on("error", () => {});
        const sentBefore = ws.sent.length;
        let sentAtEvent = -1;
        motion.on("device.connected", () => {
          sentAtEvent = ws.sent.length;
        });

        ws.onmessage?.({
          data: encode({ v: PROTOCOL_VERSION, type: "device.connected", payload: { deviceId } }),
        });

        expect(sentAtEvent).toBeGreaterThanOrEqual(0);
        const newFrames = ws.sent.slice(sentBefore).map((t) => {
          const r = decode(t);
          if (!r.ok) throw new Error("host sent an undecodable frame");
          return r.message;
        });
        // Everything sent for this join was sent before the host's own event fired.
        expect(sentAtEvent).toBe(ws.sent.length);

        if (spec.kind === "none") {
          expect(newFrames).toEqual([]);
          return;
        }
        expect(newFrames).toHaveLength(1);
        const m = newFrames[0]!;
        const broadcast = decode(ws.sent[sentBefore - 1]!);
        if (!broadcast.ok) throw new Error("undecodable broadcast");
        if (spec.kind === "layout") {
          expect(m.type).toBe("layout.set");
          if (m.type === "layout.set" && broadcast.message.type === "layout.set") {
            expect(m.payload.deviceId).toBe(deviceId);
            expect(m.payload.layout).toEqual(broadcast.message.payload.layout);
          }
        } else {
          expect(m.type).toBe("mode.set");
          if (m.type === "mode.set" && broadcast.message.type === "mode.set") {
            expect(m.payload.deviceId).toBe(deviceId);
            expect(m.payload.name).toBe(spec.name);
            expect(m.payload.layout).toEqual(broadcast.message.payload.layout);
          }
        }
        await motion.stop();
      }),
    );
  });
});
