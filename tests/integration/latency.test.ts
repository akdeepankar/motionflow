import { afterEach, describe, expect, it } from "vitest";
import { PROTOCOL_VERSION } from "../../packages/protocol/src";
import { createHost, joinDevice, startRelay, until } from "../support/ws-client";

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanup.length) await cleanup.pop()!();
});

describe("button.fire latency on loopback", () => {
  it("delivers 200 sequential events with median < 50 ms and p95 < 100 ms", async () => {
    // Sequential loopback sends are faster than the default 60/s per-connection limit.
    const { relay, url } = await startRelay({ RATE_LIMIT_PER_SECOND: "10000" });
    cleanup.push(() => relay.close());
    const host = await createHost(url);
    cleanup.push(() => host.client.close());
    const phone = await joinDevice(url, host.sessionId, host.pairingToken, "phone-1");
    cleanup.push(() => phone.close());
    await phone.waitFor("session.joined");

    const samples: number[] = [];
    for (let i = 0; i < 200; i++) {
      const before = host.client.messages.filter((m) => m.type === "input.event").length;
      const start = performance.now();
      phone.send({
        v: PROTOCOL_VERSION,
        type: "input.event",
        payload: { name: "button.fire", payload: {}, timestamp: Date.now(), deviceId: "phone-1" },
      });
      await until(() => host.client.messages.filter((m) => m.type === "input.event").length > before, 1000);
      samples.push(performance.now() - start);
    }

    const sorted = [...samples].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length * 0.5)]!;
    const p95 = sorted[Math.ceil(sorted.length * 0.95) - 1]!;
    expect(host.client.messages.filter((m) => m.type === "input.event")).toHaveLength(200);
    expect(median).toBeLessThan(50);
    expect(p95).toBeLessThan(100);
  });
});
