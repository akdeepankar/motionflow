import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createControllerClient } from "../../packages/core/src/controller";
import { createMotion } from "../../packages/core/src/index";
import { decode, encode, parsePairingUrl, PROTOCOL_VERSION, type Message } from "../../packages/protocol/src";
import { deviceIdArb, mutate } from "../support/arbitraries";
import { FakeNetwork } from "../support/fake-network";

const tick = () => new Promise((r) => setTimeout(r, 0));

// Feature: controller-input-modes, Property 30: Invalid Layout is reported once
// **Validates: Requirements 2.6**
describe("Property 30: Invalid Layout is reported once", () => {
  it("a raw invalid layout.set yields exactly one layout.rejected, without Layout content, and no onMessage delivery", async () => {
    await fc.assert(
      fc.asyncProperty(mutate(), deviceIdArb, async ({ layout }, deviceId) => {
        const net = new FakeNetwork();
        const host = createMotion({
          relayUrl: "ws://localhost:1",
          controllerUrl: "http://localhost:2/",
          webSocketFactory: net.factory,
        });
        const rejections: unknown[] = [];
        host.on("layout.rejected", (e) => void rejections.push(e));
        const params = parsePairingUrl(await host.start())!;
        const client = createControllerClient({
          relayUrl: "ws://localhost:1",
          sessionId: params.sessionId,
          pairingToken: params.pairingToken,
          deviceId,
          webSocketFactory: net.factory,
        });
        client.connect();
        await tick();
        expect(client.status).toBe("connected");

        const delivered: Message[] = [];
        client.onMessage((m) => void delivered.push(m));
        const socket = net.sockets[net.sockets.length - 1]!;
        const sentBefore = socket.sent.length;

        const raw = JSON.stringify({ v: PROTOCOL_VERSION, type: "layout.set", payload: { deviceId, layout } });
        const decoded = decode(raw);
        expect(decoded.ok).toBe(false);
        if (decoded.ok || decoded.error.code !== "invalid_message") return;
        const firstPath = decoded.error.issues[0]?.path ?? "";

        socket.onmessage?.({ data: raw });

        const newFrames = socket.sent.slice(sentBefore);
        expect(newFrames).toHaveLength(1);
        expect(newFrames[0]).toBe(
          encode({
            v: PROTOCOL_VERSION,
            type: "layout.rejected",
            payload: { deviceId, path: firstPath, message: "layout rejected" },
          }),
        );
        expect(delivered).toEqual([]);

        // The relay forwards the report to the host, which sees the same fields.
        expect(rejections).toEqual([{ deviceId, path: firstPath, message: "layout rejected" }]);

        client.close();
        await host.stop();
      }),
    );
  });
});
