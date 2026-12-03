import { afterEach, describe, expect, it } from "vitest";
import { PROTOCOL_VERSION, type Message } from "../../packages/protocol/src";
import { createHost, joinDevice, startRelay, until, type TestClient } from "../support/ws-client";

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanup.length) await cleanup.pop()!();
});

const layout = {
  components: [
    { type: "joystick" as const, id: "stick", x: 0, y: 0.2, width: 0.5, height: 0.6 },
    { type: "button" as const, id: "button.fire", label: "Fire", x: 0.6, y: 0.2, width: 0.3, height: 0.3 },
    { type: "radar" as const, id: "scan", x: 0.55, y: 0.55, width: 0.4, height: 0.4 },
  ],
};

describe("layout and feedback over a real socket", () => {
  it("delivers layout.set and feedback to the phone and still forwards a Fire press to the host", async () => {
    const { relay, url } = await startRelay();
    cleanup.push(() => relay.close());

    const host = await createHost(url);
    cleanup.push(() => host.client.close());
    const phone: TestClient = await joinDevice(url, host.sessionId, host.pairingToken, "phone-1");
    cleanup.push(() => phone.close());
    await phone.waitFor("session.joined");
    await host.client.waitFor("device.connected");

    const layoutMsg: Message = { v: PROTOCOL_VERSION, type: "layout.set", payload: { layout } };
    host.client.send(layoutMsg);
    const gotLayout = await phone.waitFor("layout.set");
    expect(gotLayout.payload.layout).toEqual(layout);

    const feedbackMsg: Message = {
      v: PROTOCOL_VERSION,
      type: "feedback",
      payload: { kind: "radar", componentId: "scan", points: [{ angle: 90, distance: 0.5, label: "a" }] },
    };
    host.client.send(feedbackMsg);
    const gotFeedback = await phone.waitFor("feedback");
    expect(gotFeedback).toEqual(feedbackMsg);

    // Phase 1 Fire press is unchanged by the new message kinds.
    phone.send({
      v: PROTOCOL_VERSION,
      type: "input.event",
      payload: { name: "button.fire", payload: {}, timestamp: 1, deviceId: "phone-1" },
    });
    const fire = await host.client.waitFor("input.event");
    expect(fire.payload.name).toBe("button.fire");
    expect(fire.payload.deviceId).toBe("phone-1");
    await until(() => host.client.messages.filter((m) => m.type === "input.event").length === 1);
  });
});
