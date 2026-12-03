import { describe, expect, it } from "vitest";
import { createControllerClient } from "../../packages/core/src/controller";
import { createMotion } from "../../packages/core/src/index";
import { parsePairingUrl, type Message } from "../../packages/protocol/src";
import { MODES, registerModes } from "../../apps/haunted-survival/src/layouts";
import { FakeNetwork } from "../support/fake-network";
const tick = () => new Promise((r) => setTimeout(r, 0));
describe("game screens over the relay core", () => {
  it("every game screen reaches the phone, and the weapon dial input reaches the host", async () => {
    const net = new FakeNetwork();
    const host = createMotion({ relayUrl: "ws://localhost:8787", controllerUrl: "http://localhost:5173/", webSocketFactory: net.factory });
    const got: unknown[] = [];
    host.on("weapon", (e) => void got.push(e.payload));
    registerModes(host);
    const url = await host.start();
    const client = createControllerClient({ relayUrl: "ws://localhost:8787", ...parsePairingUrl(url)!, deviceId: "dev-a", webSocketFactory: net.factory });
    const messages: Message[] = [];
    client.onMessage((m) => void messages.push(m));
    client.connect();
    await tick();
    for (const name of Object.keys(MODES) as (keyof typeof MODES)[]) {
      host.setMode(name);
      await tick();
    }
    const sets = messages.filter((m) => m.type === "mode.set");
    const rejected = messages.filter((m) => m.type === "error" || m.type === "layout.rejected");
    expect(rejected).toEqual([]);
    expect(sets).toHaveLength(Object.keys(MODES).length);
    host.setMode("pistol");
    await tick();
    client.submit({ name: "weapon", payload: { value: 2 }, kind: "discrete", final: true, timestamp: Date.now(), mode: "pistol" });
    await tick();
    expect(got).toEqual([{ value: 2 }]);
    await host.stop();
    client.close();
  });
});
