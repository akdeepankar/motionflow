import { afterEach, describe, expect, it } from "vitest";
import { createPhoneLink, type PhoneHandlers } from "../../apps/haunted-survival/src/phone";
import { createControllerClient } from "../../packages/core/src/controller";
import { createMotion } from "../../packages/core/src/index";
import { parsePairingUrl } from "../../packages/protocol/src";
import { FakeNetwork } from "../support/fake-network";

const RELAY = "ws://localhost:8787";
const tick = () => new Promise((r) => setTimeout(r, 0));

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanup.length) await cleanup.pop()!();
});

describe("zombie game phone inputs over the relay core with fake sockets", () => {
  it("delivers start, reload and recenter presses to the app handlers", async () => {
    const net = new FakeNetwork();
    const calls: string[] = [];
    const handlers: PhoneHandlers = {
      onChange: () => {},
      onLook: () => {},
      onTilt: () => {},
      onStick: () => {},
      onMove: () => {},
      onDraw: () => {},
      onWeapon: () => {},
      onFire: () => void calls.push("fire"),
      onStart: () => void calls.push("start"),
      onAgain: () => void calls.push("again"),
      onReload: () => void calls.push("reload"),
      onRecenter: () => void calls.push("recenter"),
    };
    let pairingUrl = "";
    const link = createPhoneLink(
      {
        createHost: () =>
          createMotion({
            relayUrl: RELAY,
            controllerUrl: "http://localhost:5173/",
            webSocketFactory: net.factory,
          }),
        qrSvg: (text) => {
          pairingUrl = text;
          return "<svg/>";
        },
        now: () => Date.now(),
      },
      handlers,
    );
    cleanup.push(() => link.stop());
    link.start();
    await tick();
    expect(pairingUrl).not.toBe("");

    const client = createControllerClient({
      relayUrl: RELAY,
      ...parsePairingUrl(pairingUrl)!,
      deviceId: "phone-1",
      webSocketFactory: net.factory,
    });
    cleanup.push(() => client.close());
    client.connect();
    await tick();
    expect(client.status).toBe("connected");
    expect(link.connected).toBe(true);

    const press = (name: string, mode: string) =>
      client.submit({ name, payload: {}, kind: "discrete", timestamp: Date.now(), mode });

    // Lobby screen: start.
    press("start.down", "lobby");
    expect(calls).toEqual(["start"]);

    // Play screen: reload and recenter.
    link.setMode("pistol");
    press("reload.down", "pistol");
    press("recenter.down", "pistol");
    expect(calls).toEqual(["start", "reload", "recenter"]);
  });
});
