import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createControllerClient } from "../../packages/core/src/controller";
import { createMotion, MotionError, type Motion, type MotionState } from "../../packages/core/src/index";
import { parsePairingUrl } from "../../packages/protocol/src";
import { FakeNetwork } from "../support/fake-network";

afterEach(() => {
  vi.useRealTimers();
});

const STATES: MotionState[] = ["idle", "connecting", "waiting_for_device", "active", "reconnecting", "closed"];

describe("option and base-URL validation", () => {
  const badUrl = fc.oneof(
    fc.constant(""),
    fc.constant(undefined),
    fc.constant(null),
    fc.constant(42),
    fc.string({ maxLength: 12 }).filter((s) => !s.includes(":")),
    fc.constantFrom("ftp://example.com", "localhost:80", "//host/path", "http://", "ws://"),
  );
  const host = fc.constantFrom(
    "localhost",
    "127.0.0.1",
    "192.168.1.20",
    "10.0.0.5",
    "example.com",
    "[::1]",
  );
  const port = fc.integer({ min: 1, max: 65535 });

  // Feature: motionflow-core-session-pairing, Property 7: Option and base-URL validation
  // **Validates: Requirements 4.8, 4.9, 10.2**
  it("Property 7: invalid options throw a MotionError naming the option", () => {
    fc.assert(
      fc.property(badUrl, fc.boolean(), (bad, breakRelay) => {
        const good = { relayUrl: "ws://localhost:1", controllerUrl: "http://localhost:2/" };
        const options = breakRelay ? { ...good, relayUrl: bad } : { ...good, controllerUrl: bad };
        let thrown: unknown;
        try {
          createMotion(options as never);
        } catch (e) {
          thrown = e;
        }
        expect(thrown).toBeInstanceOf(MotionError);
        expect((thrown as MotionError).code).toBe("invalid_option");
        expect((thrown as MotionError).message).toContain(breakRelay ? "relayUrl" : "controllerUrl");
      }),
    );
  });

  it("Property 7: start() rejects with invalid_controller_url iff relay is non-loopback and controller is localhost/127.0.0.1", async () => {
    await fc.assert(
      fc.asyncProperty(host, port, host, port, async (rh, rp, ch, cp) => {
        const net = new FakeNetwork();
        net.holdOpen = true;
        const m = createMotion({
          relayUrl: `ws://${rh}:${rp}`,
          controllerUrl: `http://${ch}:${cp}/`,
          webSocketFactory: net.factory,
          startTimeoutMs: 5,
        });
        const relayLoopback = ["localhost", "127.0.0.1", "[::1]"].includes(rh);
        const controllerBad = ch === "localhost" || ch === "127.0.0.1";
        const expectRefusal = !relayLoopback && controllerBad;
        let code: string | undefined;
        try {
          await m.start();
        } catch (e) {
          code = (e as MotionError).code;
        }
        if (expectRefusal) {
          expect(code).toBe("invalid_controller_url");
          expect(m.state).toBe("idle");
          expect(net.sockets.length).toBe(0);
        } else {
          expect(code).not.toBe("invalid_controller_url");
          expect(net.sockets.length).toBe(1);
          await m.stop();
        }
      }),
      { numRuns: 100 },
    );
  });
});

type HostOp =
  | "start"
  | "stop"
  | "refresh"
  | "join"
  | "leave"
  | "dropHost"
  | "wait";

describe("host state machine", () => {
  // Feature: motionflow-core-session-pairing, Property 25: Host state machine
  // **Validates: Requirements 4.8, 4.9, 10.3, 10.5, 10.7, 10.8, 10.9, 10.11, 10.12, 10.14**
  it("Property 25: state is always valid and active iff a device is connected", async () => {
    vi.useFakeTimers();
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.constantFrom<HostOp>("start", "stop", "refresh", "join", "leave", "dropHost", "wait"), {
          maxLength: 25,
        }),
        async (ops) => {
          const net = new FakeNetwork({ maxControllersPerSession: 100 });
          const m: Motion = createMotion({
            relayUrl: "ws://localhost:1",
            controllerUrl: "http://localhost:2/",
            webSocketFactory: net.factory,
          });
          m.on("error", () => {});
          const clients: ReturnType<typeof createControllerClient>[] = [];
          // Relay truth: controllers that are currently registered and connected.
          const connectedDevices = () => clients.filter((c) => c.status === "connected").length;
          let n = 0;
          let hostSocketIndex = -1;

          const flush = () => vi.advanceTimersByTimeAsync(0);

          for (const op of ops) {
            const before = m.state;
            if (op === "start") {
              const p = m.start();
              p.catch(() => {});
              await flush();
              if (before !== "idle") await expect(p).rejects.toBeInstanceOf(MotionError);
              if (before !== "idle") expect(m.state).toBe(before);
              if (before === "idle") hostSocketIndex = net.sockets.length - 1;
            } else if (op === "stop") {
              await m.stop();
              // stop() on an idle instance resolves without changing state (Req 10.14)
              const expected = before === "idle" ? "idle" : "closed";
              expect(m.state).toBe(expected);
              await m.stop();
              expect(m.state).toBe(expected);
            } else if (op === "refresh") {
              const p = m.refreshPairing();
              p.catch(() => {});
              await flush();
            } else if (op === "join") {
              const url = m.pairing?.url;
              const params = url ? parsePairingUrl(url) : null;
              if (params && m.state !== "reconnecting" && m.state !== "closed") {
                const c = createControllerClient({
                  relayUrl: "ws://localhost:1",
                  ...params,
                  deviceId: `d${n++}`,
                  webSocketFactory: net.factory,
                });
                clients.push(c);
                c.connect();
                await flush();
              }
            } else if (op === "leave") {
              const c = clients.shift();
              c?.close();
              await flush();
            } else if (op === "dropHost") {
              const s = net.sockets[hostSocketIndex];
              if (s && s.readyState === 1 && m.state !== "closed") {
                net.drop(s);
                await flush();
              }
            } else {
              await vi.advanceTimersByTimeAsync(1500);
              // a reconnect makes a new host socket
              if (m.state !== "closed" && m.state !== "idle") {
                hostSocketIndex = net.sockets.findLastIndex((s) => s.url === "ws://localhost:1" && s.sent[0]?.includes('"role":"host"'));
              }
            }

            expect(STATES).toContain(m.state);
            if (m.state === "active") expect(connectedDevices()).toBeGreaterThan(0);
            if (m.state === "waiting_for_device") expect(connectedDevices()).toBe(0);
          }
          await m.stop();
          for (const c of clients) c.close();
        },
      ),
      { numRuns: 100 },
    );
  });

  it("closes with an error event after 10 failed reconnect attempts", async () => {
    vi.useFakeTimers();
    const net = new FakeNetwork();
    const m = createMotion({
      relayUrl: "ws://localhost:1",
      controllerUrl: "http://localhost:2/",
      webSocketFactory: net.factory,
    });
    const errors: MotionError[] = [];
    m.on("error", (e) => void errors.push(e));
    const started = m.start();
    await vi.advanceTimersByTimeAsync(0);
    await started;

    net.failOpen = true;
    net.drop(net.sockets[0]!);
    expect(m.state).toBe("reconnecting");
    await vi.advanceTimersByTimeAsync(400_000);
    expect(m.state).toBe("closed");
    expect(errors.map((e) => e.code)).toEqual(["reconnect_exhausted"]);
    expect(net.sockets.length).toBe(1 + 10);
  });

  it("resumes the session and returns to active when devices remain", async () => {
    vi.useFakeTimers();
    const net = new FakeNetwork();
    const m = createMotion({
      relayUrl: "ws://localhost:1",
      controllerUrl: "http://localhost:2/",
      webSocketFactory: net.factory,
    });
    const started = m.start();
    await vi.advanceTimersByTimeAsync(0);
    const params = parsePairingUrl(await started)!;
    const c = createControllerClient({
      relayUrl: "ws://localhost:1",
      ...params,
      deviceId: "d",
      webSocketFactory: net.factory,
    });
    c.connect();
    await vi.advanceTimersByTimeAsync(0);
    expect(m.state).toBe("active");
    net.drop(net.sockets[0]!);
    expect(m.state).toBe("reconnecting");
    await vi.advanceTimersByTimeAsync(1000);
    expect(m.state).toBe("active");
    c.close();
    await m.stop();
  });

  it("start() times out with state closed when the relay never answers", async () => {
    vi.useFakeTimers();
    const net = new FakeNetwork();
    net.holdOpen = true;
    const m = createMotion({
      relayUrl: "ws://localhost:1",
      controllerUrl: "http://localhost:2/",
      webSocketFactory: net.factory,
    });
    const p = m.start();
    const assertion = expect(p).rejects.toMatchObject({ code: "start_timeout" });
    await vi.advanceTimersByTimeAsync(10_000);
    await assertion;
    expect(m.state).toBe("closed");
    expect(net.sockets[0]!.readyState).toBe(3);
  });
});
