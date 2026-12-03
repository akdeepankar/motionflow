import { afterEach, describe, expect, it } from "vitest";
import { PROTOCOL_VERSION } from "../../packages/protocol/src";
import { FakeClock } from "../support/fake-clock";
import { createHost, joinDevice, startRelay, TestClient, until } from "../support/ws-client";

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanup.length) await cleanup.pop()!();
});

async function setup(env: Record<string, string> = {}) {
  const clock = new FakeClock();
  const r = await startRelay({ SWEEP_INTERVAL_MS: "0", ...env }, { clock });
  cleanup.push(() => r.relay.close());
  return { ...r, clock };
}

const track = <T extends TestClient>(c: T): T => {
  cleanup.push(() => c.close());
  return c;
};

describe("relay with a fake clock and manual sweep", () => {
  it("rejects reuse of a pairing token", async () => {
    const { url } = await setup();
    const host = await createHost(url);
    track(host.client);
    const first = track(await joinDevice(url, host.sessionId, host.pairingToken, "d1"));
    expect(first.messages.some((m) => m.type === "session.joined")).toBe(true);
    const second = track(await joinDevice(url, host.sessionId, host.pairingToken, "d2"));
    expect(await second.nextError()).toBe("token_used");
    expect(host.client.messages.filter((m) => m.type === "device.connected")).toHaveLength(1);
  });

  it("rejects an expired pairing token", async () => {
    const { url, clock } = await setup({ PAIRING_TTL_SECONDS: "60" });
    const host = await createHost(url);
    track(host.client);
    clock.advance(60_001);
    const late = track(await joinDevice(url, host.sessionId, host.pairingToken, "d1"));
    expect(await late.nextError()).toBe("token_expired");
  });

  it("restores a controller that reconnects with the right secret and rejects a wrong one", async () => {
    const { url } = await setup();
    const host = await createHost(url);
    track(host.client);
    const dev = track(await joinDevice(url, host.sessionId, host.pairingToken, "d1"));
    const joined = await dev.waitFor("session.joined");
    const secret = joined.payload.reconnectSecret!;
    dev.close();
    await host.client.waitFor("device.disconnected");

    const bad = track(await TestClient.connect(url));
    bad.send({ v: PROTOCOL_VERSION, type: "session.reconnect", payload: { role: "controller", sessionId: host.sessionId, deviceId: "d1", reconnectSecret: secret + "x" } });
    expect(await bad.nextError()).toBe("unauthorized");
    expect(host.client.messages.filter((m) => m.type === "device.connected")).toHaveLength(1);

    const good = track(await TestClient.connect(url));
    good.send({ v: PROTOCOL_VERSION, type: "session.reconnect", payload: { role: "controller", sessionId: host.sessionId, deviceId: "d1", reconnectSecret: secret } });
    await good.waitFor("session.joined");
    await until(() => host.client.messages.filter((m) => m.type === "device.connected").length === 2);
  });

  it("keeps the session during host grace, then closes it and removes it after grace expires", async () => {
    const { url, clock, relay } = await setup({ HOST_GRACE_SECONDS: "30" });
    const host = await createHost(url);
    const dev = track(await joinDevice(url, host.sessionId, host.pairingToken, "d1"));
    await dev.waitFor("session.joined");

    host.client.close();
    await host.client.waitClosed();
    await until(() => relay.sessionCount === 1);
    clock.advance(29_000);
    relay.sweep();
    expect(relay.sessionCount).toBe(1);
    expect(dev.closed).toBe(false);

    // The host can still resume inside the grace period.
    const resumed = track(await TestClient.connect(url));
    resumed.send({ v: PROTOCOL_VERSION, type: "session.reconnect", payload: { role: "host", sessionId: host.sessionId, hostCredential: host.hostCredential } });
    const ack = await resumed.waitFor("session.joined");
    expect(ack.payload.role).toBe("host");
    expect(ack.payload.deviceIds).toEqual(["d1"]);

    // Lose the host again and let grace run out.
    resumed.close();
    await resumed.waitClosed();
    clock.advance(30_001);
    relay.sweep();
    expect(await dev.nextError()).toBe("session_closed");
    expect(await dev.waitClosed()).toBe(1000);
    expect(relay.sessionCount).toBe(0);

    const late = track(await TestClient.connect(url));
    late.send({ v: PROTOCOL_VERSION, type: "session.reconnect", payload: { role: "host", sessionId: host.sessionId, hostCredential: host.hostCredential } });
    expect(await late.nextError()).toBe("unauthorized");
  });

  it("expires an idle session after the Session_TTL and rejects its credentials afterwards", async () => {
    const { url, clock, relay } = await setup({ SESSION_TTL_SECONDS: "600" });
    const host = await createHost(url);
    const dev = track(await joinDevice(url, host.sessionId, host.pairingToken, "d1"));
    const joined = await dev.waitFor("session.joined");

    clock.advance(599_000);
    relay.sweep();
    expect(relay.sessionCount).toBe(1);
    // Traffic resets the idle timer.
    host.client.send({ v: PROTOCOL_VERSION, type: "ping", payload: { ts: 1 } });
    await host.client.waitFor("pong");
    clock.advance(599_000);
    relay.sweep();
    expect(relay.sessionCount).toBe(1);

    clock.advance(2_000);
    relay.sweep();
    expect(relay.sessionCount).toBe(0);
    expect(await host.client.nextError()).toBe("session_closed");
    expect(await host.client.waitClosed()).toBe(1000);
    expect(await dev.waitClosed()).toBe(1000);

    const again = track(await TestClient.connect(url));
    again.send({ v: PROTOCOL_VERSION, type: "session.reconnect", payload: { role: "controller", sessionId: host.sessionId, deviceId: "d1", reconnectSecret: joined.payload.reconnectSecret! } });
    expect(await again.nextError()).toBe("unauthorized");
  });
});
