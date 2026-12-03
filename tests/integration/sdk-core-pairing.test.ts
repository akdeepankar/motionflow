import { describe, expect, it } from "vitest";
import { createControllerClient, getOrCreateDeviceId } from "../../packages/core/src/controller";
import { createMotion } from "../../packages/core/src/index";
import { parsePairingUrl } from "../../packages/protocol/src";
import { FakeNetwork } from "../support/fake-network";

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("host SDK and controller client against the relay core", () => {
  it("pairs, forwards button.fire once, and rejects token reuse", async () => {
    const net = new FakeNetwork();
    const host = createMotion({
      relayUrl: "ws://localhost:8787",
      controllerUrl: "http://localhost:5173/",
      webSocketFactory: net.factory,
    });
    let fires = 0;
    const connected: string[] = [];
    host.on("button.fire", () => void fires++);
    host.on("device.connected", (e) => void connected.push(e.deviceId));

    const url = await host.start();
    expect(host.state).toBe("waiting_for_device");
    const params = parsePairingUrl(url)!;

    const client = createControllerClient({
      relayUrl: "ws://localhost:8787",
      ...params,
      deviceId: "dev-1",
      webSocketFactory: net.factory,
    });
    client.connect();
    await tick();
    expect(client.status).toBe("connected");
    expect(host.state).toBe("active");
    expect(connected).toEqual(["dev-1"]);

    expect(client.send("button.fire")).toBe(true);
    expect(fires).toBe(1);

    const second = createControllerClient({
      relayUrl: "ws://localhost:8787",
      ...params,
      deviceId: "dev-2",
      webSocketFactory: net.factory,
    });
    second.connect();
    await tick();
    expect(second.status).toBe("failed");
    expect(second.lastError?.code).toBe("token_used");
    expect(second.send("button.fire")).toBe(false);
    expect(fires).toBe(1);

    await host.stop();
    expect(host.state).toBe("closed");
  });

  it("reconnects the controller with its secret after a drop", async () => {
    const net = new FakeNetwork();
    const host = createMotion({
      relayUrl: "ws://localhost:8787",
      controllerUrl: "http://localhost:5173/",
      webSocketFactory: net.factory,
    });
    let fires = 0;
    host.on("button.fire", () => void fires++);
    const params = parsePairingUrl(await host.start())!;
    const client = createControllerClient({
      relayUrl: "ws://localhost:8787",
      ...params,
      deviceId: "dev-1",
      webSocketFactory: net.factory,
    });
    client.connect();
    await tick();
    net.drop(net.sockets[1]!);
    expect(client.status).toBe("reconnecting");
    expect(client.send("button.fire")).toBe(false);
    await new Promise((r) => setTimeout(r, 600));
    expect(client.status).toBe("connected");
    expect(client.send("button.fire")).toBe(true);
    expect(fires).toBe(1);
    client.close();
    await host.stop();
  });

  it("persists the device id", () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    const a = getOrCreateDeviceId(storage);
    expect(getOrCreateDeviceId(storage)).toBe(a);
  });

  it("rejects a loopback controller URL for a LAN relay and stays idle", async () => {
    const host = createMotion({ relayUrl: "wss://192.168.1.5:8787", controllerUrl: "https://localhost:5173/" });
    await expect(host.start()).rejects.toMatchObject({ code: "invalid_controller_url" });
    expect(host.state).toBe("idle");
  });
});
