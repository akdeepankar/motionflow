import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { join } from "node:path";
import fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { PROTOCOL_VERSION } from "../../packages/protocol/src";
import { createHost, joinDevice, startRelay, TestClient, until } from "../support/ws-client";

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanup.length) await cleanup.pop()!();
});

const MAX_FRAME = 1_048_576;

describe("relay adapter", () => {
  // Feature: motionflow-core-session-pairing, Property 21: Relay survival under arbitrary input
  // **Validates: Requirements 9.8, 9.11**
  it("Property 21: arbitrary frames up to 1 MiB never take the relay down or disturb other connections", async () => {
    const { relay, url } = await startRelay({ RATE_LIMIT_PER_SECOND: "10000" });
    cleanup.push(() => relay.close());
    const host = await createHost(url);
    cleanup.push(() => host.client.close());
    const phone = await joinDevice(url, host.sessionId, host.pairingToken, "phone-1");
    cleanup.push(() => phone.close());
    await phone.waitFor("session.joined");

    const frame = fc.oneof(
      { weight: 6, arbitrary: fc.uint8Array({ minLength: 0, maxLength: 400 }) },
      { weight: 2, arbitrary: fc.integer({ min: 401, max: 20_000 }).chain((n) => fc.nat(255).map((b) => new Uint8Array(n).fill(b))) },
      { weight: 1, arbitrary: fc.integer({ min: 20_001, max: MAX_FRAME }).chain((n) => fc.nat(255).map((b) => new Uint8Array(n).fill(b))) },
    );

    let fires = 0;
    await fc.assert(
      fc.asyncProperty(frame, fc.boolean(), async (data, binary) => {
        const attacker = await TestClient.connect(url);
        attacker.sendRaw(data, binary);
        // A well-formed message afterwards still gets an answer (or the sender was closed).
        attacker.send({ v: PROTOCOL_VERSION, type: "ping", payload: { ts: 1 } });
        await until(() => attacker.closed || attacker.messages.some((m) => m.type === "pong"));
        attacker.close();

        expect(host.client.closed).toBe(false);
        expect(phone.closed).toBe(false);
        const before = host.client.messages.filter((m) => m.type === "input.event").length;
        phone.send({ v: PROTOCOL_VERSION, type: "input.event", payload: { name: "button.fire", payload: {}, timestamp: 1, deviceId: "phone-1" } });
        fires++;
        await until(() => host.client.messages.filter((m) => m.type === "input.event").length === before + 1);
        const fresh = await createHost(url);
        fresh.client.close();
      }),
      { numRuns: 100 },
    );
    expect(host.client.messages.filter((m) => m.type === "input.event")).toHaveLength(fires);
    const health = await fetch(`${url.replace("ws", "http")}/health`).then((r) => r.json());
    expect(health.activeSessions).toBeGreaterThanOrEqual(1);
  }, 120_000);

  it("closes an oversize frame with 1009 and leaves other connections open", async () => {
    const { relay, url } = await startRelay({ MAX_FRAME_BYTES: "20000" });
    cleanup.push(() => relay.close());
    const host = await createHost(url);
    cleanup.push(() => host.client.close());
    const phone = await joinDevice(url, host.sessionId, host.pairingToken, "p");
    cleanup.push(() => phone.close());
    await phone.waitFor("session.joined");

    const big = await TestClient.connect(url);
    big.sendRaw(new Uint8Array(20_001).fill(65));
    expect(await big.waitClosed()).toBe(1009);

    expect(host.client.closed).toBe(false);
    expect(phone.closed).toBe(false);
    phone.send({ v: PROTOCOL_VERSION, type: "input.event", payload: { name: "button.fire", payload: {}, timestamp: 1, deviceId: "p" } });
    await host.client.waitFor("input.event");
  });

  it("answers frames between 16384 bytes and the frame limit with invalid_message, keeping the connection", async () => {
    const { relay, url } = await startRelay();
    cleanup.push(() => relay.close());
    const c = await TestClient.connect(url);
    cleanup.push(() => c.close());
    c.sendRaw("x".repeat(16_385));
    expect(await c.nextError()).toBe("invalid_message");
    expect(c.closed).toBe(false);
  });

  it("refuses upgrades with a wrong or missing Origin when an allowlist is set", async () => {
    const { relay, url } = await startRelay({ ALLOWED_ORIGINS: "https://good.example" });
    cleanup.push(() => relay.close());
    await expect(TestClient.connect(url, { Origin: "https://evil.example" })).rejects.toThrow(/403/);
    await expect(TestClient.connect(url)).rejects.toThrow(/403/);
    const ok = await TestClient.connect(url, { Origin: "https://good.example" });
    ok.close();
  });

  it("serves /health with the active session count and 404 elsewhere", async () => {
    const { relay, url } = await startRelay();
    cleanup.push(() => relay.close());
    const http = url.replace("ws", "http");
    expect(await fetch(`${http}/health`).then((r) => r.json())).toEqual({ activeSessions: 0 });
    const host = await createHost(url);
    cleanup.push(() => host.client.close());
    expect(await fetch(`${http}/health`).then((r) => r.json())).toEqual({ activeSessions: 1 });
    expect((await fetch(`${http}/other`)).status).toBe(404);
  });

  it("closes every socket with 1001 on shutdown, well within 5 seconds", async () => {
    const { relay, url } = await startRelay();
    const a = await TestClient.connect(url);
    const b = await TestClient.connect(url);
    const start = Date.now();
    await relay.close();
    expect(await a.waitClosed()).toBe(1001);
    expect(await b.waitClosed()).toBe(1001);
    expect(Date.now() - start).toBeLessThan(5000);
  });

  it("terminates sockets that never complete the close handshake within 2 s", async () => {
    const { relay, url } = await startRelay();
    // A client that ignores the close frame: pause its socket so no close reply goes out.
    const stuck = new WebSocket(url);
    await new Promise<void>((r) => stuck.once("open", () => r()));
    (stuck as unknown as { _socket: { pause(): void } })._socket.pause();
    const start = Date.now();
    await relay.close();
    const took = Date.now() - start;
    expect(took).toBeGreaterThanOrEqual(1800);
    expect(took).toBeLessThan(5000);
    stuck.terminate();
  }, 10_000);

  it("fails to listen with a message naming host and port when the port is taken", async () => {
    const blocker = createServer();
    await new Promise<void>((r) => blocker.listen(0, "127.0.0.1", () => r()));
    cleanup.push(() => new Promise<void>((r) => void blocker.close(() => r())));
    const taken = (blocker.address() as { port: number }).port;
    const { createRelay } = await import("../../services/relay/src/relay");
    const { parseRelayConfig } = await import("../../services/relay/src/config");
    const parsed = parseRelayConfig({ RELAY_HOST: "127.0.0.1", DEV_TLS: "0" });
    if (!parsed.ok) throw new Error("bad config");
    const relay = createRelay({ ...parsed.config, port: taken, logger: { log: () => {} } });
    await expect(relay.listen()).rejects.toThrow(new RegExp(`127\\.0\\.0\\.1:${taken}`));
  });
});

describe("relay main process", () => {
  it("exits non-zero naming host and port when the bind fails, and exits 0 on SIGTERM", async () => {
    const { buildRelay } = await import("../../scripts/build-relay.mjs" as string);
    await buildRelay();
    const main = join(process.cwd(), "services/relay/dist/main.js");

    const blocker = createServer();
    await new Promise<void>((r) => blocker.listen(0, "127.0.0.1", () => r()));
    cleanup.push(() => new Promise<void>((r) => void blocker.close(() => r())));
    const taken = (blocker.address() as { port: number }).port;

    const failing = spawn(process.execPath, [main], {
      env: { ...process.env, RELAY_HOST: "127.0.0.1", RELAY_PORT: String(taken), DEV_TLS: "0" },
    });
    let stderr = "";
    failing.stderr.on("data", (d) => (stderr += d));
    const code = await new Promise<number | null>((r) => failing.on("exit", r));
    expect(code).not.toBe(0);
    expect(stderr).toContain(`127.0.0.1:${taken}`);

    const probe = createServer();
    await new Promise<void>((r) => probe.listen(0, "127.0.0.1", () => r()));
    const free = (probe.address() as { port: number }).port;
    await new Promise<void>((r) => void probe.close(() => r()));
    const ok = spawn(process.execPath, [main], {
      env: { ...process.env, RELAY_HOST: "127.0.0.1", RELAY_PORT: String(free), DEV_TLS: "0" },
    });
    let stdout = "";
    ok.stdout.on("data", (d) => (stdout += d));
    await until(() => stdout.includes("Relay listening on"), 5000);
    const start = Date.now();
    ok.kill("SIGTERM");
    const okCode = await new Promise<number | null>((r) => ok.on("exit", r));
    expect(okCode).toBe(0);
    expect(Date.now() - start).toBeLessThan(5000);
  }, 60_000);
});
