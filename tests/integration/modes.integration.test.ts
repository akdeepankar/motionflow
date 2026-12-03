import { afterEach, describe, expect, it } from "vitest";
import { createControllerClient, type ControllerClient } from "../../packages/core/src/controller";
import { createMotion } from "../../packages/core/src/index";
import { parsePairingUrl, type Layout, type Message } from "../../packages/protocol/src";
import { FakeNetwork } from "../support/fake-network";

const RELAY = "ws://localhost:8787";
const tick = () => new Promise((r) => setTimeout(r, 0));

const MOVE: Layout = {
  components: [
    { type: "joystick", id: "stick", x: 0, y: 0.4, width: 0.5, height: 0.6 },
    { type: "button", id: "trigger", x: 0.6, y: 0.6, width: 0.4, height: 0.4 },
  ],
};
const AIM: Layout = {
  components: [
    { type: "slider", id: "power", min: 0, max: 10, step: 1, x: 0, y: 0.8, width: 1, height: 0.2 },
    { type: "radar", id: "scan", x: 0.2, y: 0, width: 0.6, height: 0.6 },
  ],
};
const PAD: Layout = {
  components: [
    { type: "keypad", id: "keys", keys: [{ id: "a", label: "A" }], x: 0, y: 0, width: 1, height: 1 },
  ],
};

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanup.length) await cleanup.pop()!();
});

interface Peer {
  client: ControllerClient;
  messages: Message[];
}

describe("modes over the relay core with fake sockets", () => {
  it("registers modes, switches them and routes input and feedback", async () => {
    const net = new FakeNetwork();
    const host = createMotion({
      relayUrl: RELAY,
      controllerUrl: "http://localhost:5173/",
      webSocketFactory: net.factory,
    });
    cleanup.push(() => host.stop());

    const changed: string[] = [];
    host.on("mode.changed", (e) => void changed.push(e.name));
    const received: { name: string; deviceId: string; payload: unknown }[] = [];
    for (const name of ["stick", "trigger.down", "trigger.up", "power"]) {
      host.on(name, (e) => void received.push({ name: e.name, deviceId: e.deviceId, payload: e.payload }));
    }

    const join = async (url: string, deviceId: string): Promise<Peer> => {
      const client = createControllerClient({
        relayUrl: RELAY,
        ...parsePairingUrl(url)!,
        deviceId,
        webSocketFactory: net.factory,
      });
      const messages: Message[] = [];
      client.onMessage((m) => void messages.push(m));
      cleanup.push(() => client.close());
      client.connect();
      await tick();
      expect(client.status).toBe("connected");
      return { client, messages };
    };
    const kinds = (p: Peer, type: string) => p.messages.filter((m) => m.type === type);

    const url = await host.start();

    // Requirement 11.1 and 2.1: registering sends nothing and keeps no active mode.
    host.registerMode("move", MOVE);
    host.registerMode("aim", AIM);
    host.registerMode("pad", PAD);
    expect(host.activeMode).toBeNull();

    const a = await join(url, "dev-a");
    expect(kinds(a, "mode.set")).toHaveLength(0);

    // Requirement 2.1, 11.4: setMode reaches the connected controller.
    host.setMode("move");
    expect(host.activeMode).toBe("move");
    expect(changed).toEqual(["move"]);
    expect(kinds(a, "mode.set")).toHaveLength(1);

    // A second controller joins with a fresh token and gets only its own copy of the current mode.
    const b = await join(await host.refreshPairing(), "dev-b");
    expect(kinds(b, "mode.set")).toHaveLength(1);
    expect(kinds(a, "mode.set")).toHaveLength(1);

    // Joystick input reaches the host unchanged and tagged with its sender.
    a.client.submit({
      name: "stick",
      payload: { x: 0.5, y: -0.5 },
      kind: "continuous",
      timestamp: Date.now(),
      mode: "move",
    });
    expect(received).toEqual([{ name: "stick", deviceId: "dev-a", payload: { x: 0.5, y: -0.5 } }]);

    // A Button is held, then the mode switches.
    a.client.submit({ name: "trigger.down", payload: {}, kind: "discrete", timestamp: Date.now(), mode: "move" });
    expect(received.map((r) => r.name)).toEqual(["stick", "trigger.down"]);

    host.setMode("aim");
    expect(changed).toEqual(["move", "aim"]);
    expect(kinds(a, "mode.set")).toHaveLength(2);
    expect(kinds(b, "mode.set")).toHaveLength(2);

    // Release tagged with the previous mode travels through the relay but the host discards it (11.9, 11.15).
    a.client.submit({ name: "trigger.up", payload: {}, kind: "discrete", timestamp: Date.now(), mode: "move" });
    expect(received.map((r) => r.name)).toEqual(["stick", "trigger.down"]);

    // Input tagged with the new mode is delivered.
    b.client.submit({ name: "power", payload: { value: 4 }, kind: "discrete", timestamp: Date.now(), mode: "aim" });
    expect(received.at(-1)).toEqual({ name: "power", deviceId: "dev-b", payload: { value: 4 } });

    // Requirement 12.2: targeted radar feedback reaches only its device.
    const radar = {
      kind: "radar" as const,
      componentId: "scan",
      points: [{ angle: 90, distance: 0.5, label: "x" }],
    };
    host.feedback({ ...radar, deviceId: "dev-b" });
    expect(kinds(b, "feedback")).toHaveLength(1);
    expect(kinds(a, "feedback")).toHaveLength(0);

    // Requirement 12.3: untargeted feedback reaches every connected device.
    host.feedback(radar);
    expect(kinds(a, "feedback")).toHaveLength(1);
    expect(kinds(b, "feedback")).toHaveLength(2);

    // Re-setting the active mode resends without a second mode.changed event.
    host.setMode("aim");
    expect(changed).toEqual(["move", "aim"]);
    expect(kinds(a, "mode.set")).toHaveLength(3);
  });
});
