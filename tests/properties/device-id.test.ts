import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createControllerClient, getOrCreateDeviceId } from "../../packages/core/src/controller";
import { parsePairingUrl } from "../../packages/protocol/src";
import { createMotion } from "../../packages/core/src/index";
import { FakeNetwork } from "../support/fake-network";

const KEY = "motionflow.deviceId";

function memoryStorage(initial?: string) {
  const map = new Map<string, string>();
  if (initial !== undefined) map.set(KEY, initial);
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
  };
}

describe("Device_Id persistence", () => {
  // Feature: motionflow-core-session-pairing, Property 27: Device_Id persistence
  // **Validates: Requirements 5.9, 5.12, 6.12**
  it("Property 27: same id on every call; stored; existing value never replaced", () => {
    fc.assert(
      fc.property(
        fc.option(fc.string({ minLength: 1, maxLength: 64 }), { nil: undefined }),
        fc.integer({ min: 1, max: 10 }),
        fc.boolean(),
        (initial, calls, useFallback) => {
          const storage = memoryStorage(initial);
          const random = () => crypto.getRandomValues(new Uint8Array(16));
          const restore = globalThis.crypto.randomUUID;
          if (useFallback) (globalThis.crypto as { randomUUID?: unknown }).randomUUID = undefined;
          try {
            const ids = Array.from({ length: calls }, () => getOrCreateDeviceId(storage, random));
            expect(new Set(ids).size).toBe(1);
            expect(storage.map.get(KEY)).toBe(ids[0]);
            if (initial !== undefined) expect(ids[0]).toBe(initial);
            expect(ids[0]!.length).toBeGreaterThanOrEqual(1);
            expect(ids[0]!.length).toBeLessThanOrEqual(64);
          } finally {
            (globalThis.crypto as { randomUUID?: unknown }).randomUUID = restore;
          }
        },
      ),
    );
  });
});

describe("ControllerClient examples", () => {
  const tick = () => new Promise((r) => setTimeout(r, 0));

  it("send transmits nothing while not connected", async () => {
    const net = new FakeNetwork();
    net.holdOpen = true;
    const client = createControllerClient({
      relayUrl: "ws://x",
      sessionId: "s",
      pairingToken: "t",
      deviceId: "d",
      webSocketFactory: net.factory,
    });
    expect(client.send("button.fire")).toBe(false);
    client.connect();
    expect(client.send("button.fire")).toBe(false);
    expect(net.sockets[0]!.sent).toEqual([]);
  });

  it("retry opens a fresh socket and sends exactly one join with the original params", async () => {
    const net = new FakeNetwork();
    const host = createMotion({
      relayUrl: "ws://localhost:1",
      controllerUrl: "http://localhost:2/",
      webSocketFactory: net.factory,
    });
    const params = parsePairingUrl(await host.start())!;
    const client = createControllerClient({
      relayUrl: "ws://localhost:1",
      sessionId: params.sessionId,
      pairingToken: "wrong-token-value-1234567890",
      deviceId: "d",
      webSocketFactory: net.factory,
    });
    client.connect();
    await tick();
    expect(client.status).toBe("failed");
    expect(client.lastError?.code).toBe("invalid_pairing");
    const before = net.sockets.length;

    client.retry();
    await tick();
    expect(net.sockets.length).toBe(before + 1);
    const joins = net.sockets[before]!.sent.filter((m) => m.includes('"session.join"'));
    expect(joins.length).toBe(1);
    expect(JSON.parse(joins[0]!).payload).toEqual({
      sessionId: params.sessionId,
      pairingToken: "wrong-token-value-1234567890",
      deviceId: "d",
    });
    await host.stop();
  });

  it("an unexpected close before joining shows a failure with a retry path", async () => {
    const net = new FakeNetwork();
    net.failOpen = true;
    const client = createControllerClient({
      relayUrl: "ws://x",
      sessionId: "s",
      pairingToken: "t",
      deviceId: "d",
      webSocketFactory: net.factory,
    });
    client.connect();
    await tick();
    expect(client.status).toBe("failed");
    expect(client.lastError?.code).toBe("connection_lost");
  });
});
