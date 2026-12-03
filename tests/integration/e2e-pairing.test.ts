import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { parseRelayConfig } from "../../services/relay/src/config";
import { createRelay, type Relay } from "../../services/relay/src/relay";
import { createControllerClient } from "../../packages/core/src/controller";
import { createMotion } from "../../packages/core/src/index";
import { parsePairingUrl } from "../../packages/protocol/src";

const wsFactory = (url: string) => new WebSocket(url) as never;

async function startRelay(env: Record<string, string> = {}): Promise<{ relay: Relay; url: string }> {
  const parsed = parseRelayConfig({ RELAY_HOST: "127.0.0.1", RELAY_PORT: "1", DEV_TLS: "0", ...env });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
  const relay = createRelay({ ...parsed.config, port: 0, logger: { log: () => {} } });
  const { port } = await relay.listen();
  return { relay, url: `ws://127.0.0.1:${port}` };
}

async function until(cond: () => boolean, ms = 2000): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error("timed out waiting for condition");
    await new Promise((r) => setTimeout(r, 5));
  }
}

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanup.length) await cleanup.pop()!();
});

describe("end-to-end pairing over a real relay", () => {
  it("pairs a controller, delivers button.fire exactly once, and rejects token reuse", async () => {
    const { relay, url } = await startRelay();
    cleanup.push(() => relay.close());

    const host = createMotion({ relayUrl: url, controllerUrl: "http://localhost:5173/", webSocketFactory: wsFactory });
    cleanup.push(() => host.stop());
    let fires = 0;
    host.on("button.fire", () => void fires++);

    const pairingUrl = await host.start();
    expect(host.state).toBe("waiting_for_device");
    const params = parsePairingUrl(pairingUrl)!;
    expect(pairingUrl).toContain("#");

    const phone = createControllerClient({ relayUrl: url, ...params, deviceId: "phone-1", webSocketFactory: wsFactory });
    cleanup.push(() => phone.close());
    phone.connect();
    await until(() => phone.status === "connected");
    await until(() => host.state === "active");

    expect(phone.send("button.fire")).toBe(true);
    await until(() => fires >= 1);
    await new Promise((r) => setTimeout(r, 50));
    expect(fires).toBe(1);

    const second = createControllerClient({ relayUrl: url, ...params, deviceId: "phone-2", webSocketFactory: wsFactory });
    cleanup.push(() => second.close());
    second.connect();
    await until(() => second.status === "failed");
    expect(second.lastError?.code).toBe("token_used");
    expect(second.send("button.fire")).toBe(false);
    await new Promise((r) => setTimeout(r, 50));
    expect(fires).toBe(1);
  });
});
