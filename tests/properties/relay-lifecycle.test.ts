import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { Harness, closesOf, errorCodes, messagesTo, type HostInfo, type Joined } from "../support/relay-harness";

const seedArb = fc.integer({ min: 1, max: 2 ** 31 });

describe("reconnect authentication and lifecycle", () => {
  // Feature: motionflow-core-session-pairing, Property 16: Reconnect authentication
  // **Validates: Requirements 8.4, 8.5**
  it("Property 16: a controller reconnect succeeds iff session, device and secret all match", () => {
    const attempt = fc.record({
      session: fc.constantFrom("valid", "unknown", "other"),
      device: fc.constantFrom("registered", "unregistered"),
      secret: fc.constantFrom("right", "wrong", "other-device", "empty-like"),
      target: fc.nat(2),
    });
    fc.assert(
      fc.property(seedArb, fc.array(attempt, { minLength: 1, maxLength: 25 }), (seed, attempts) => {
        const h = new Harness({ maxControllersPerSession: 4 }, seed);
        const hosts = [h.createHost(), h.createHost()];
        const devs: Joined[][] = hosts.map((host, s) => [0, 1, 2].map((d) => h.joinDevice(host, `s${s}-d${d}`)));

        for (const a of attempts) {
          const s = a.target % 2;
          const host = hosts[s]!;
          const dev = devs[s]![a.target % 3]!;
          const otherDev = devs[s]![(a.target + 1) % 3]!;
          const sessionId = a.session === "valid" ? host.sessionId : a.session === "unknown" ? "unknown-session-id" : hosts[1 - s]!.sessionId;
          const deviceId = a.device === "registered" ? dev.deviceId : "never-registered";
          const secret =
            a.secret === "right" ? dev.reconnectSecret : a.secret === "wrong" ? dev.reconnectSecret + "x" : a.secret === "other-device" ? otherDev.reconnectSecret : "s";
          // Model: secret must be this device's secret within this session.
          const ownerSession = sessionId === host.sessionId ? s : sessionId === hosts[1 - s]!.sessionId ? 1 - s : -1;
          const registered = ownerSession >= 0 ? devs[ownerSession]!.find((d) => d.deviceId === deviceId) : undefined;
          const expectOk = registered !== undefined && registered.reconnectSecret === secret;

          const before = h.snapshot();
          const { conn, effects } = h.reconnectDevice(sessionId, deviceId, secret);
          if (expectOk) {
            expect(messagesTo(effects, conn)[0]?.type).toBe("session.joined");
            const ownerHost = hosts[ownerSession]!;
            expect(messagesTo(effects, ownerHost.conn).map((m) => m.type)).toEqual(["device.connected"]);
            // Keep the model current: the newest connection owns the device.
            registered!.conn = conn;
          } else {
            expect(errorCodes(effects, conn)).toEqual(["unauthorized"]);
            expect(messagesTo(effects).some((m) => m.type === "device.connected")).toBe(false);
            expect(h.snapshot()).toBe(before);
          }
        }
      }),
    );
  });

  // Feature: motionflow-core-session-pairing, Property 17: Session lifecycle and cleanup
  // **Validates: Requirements 8.1, 8.8, 8.9, 8.10, 8.11**
  describe("Property 17", () => {
    it("a controller close notifies the host", () => {
      fc.assert(
        fc.property(seedArb, fc.integer({ min: 1, max: 4 }), fc.nat(3), (seed, n, which) => {
          const h = new Harness({ maxControllersPerSession: 4 }, seed);
          const host = h.createHost();
          const devs = Array.from({ length: n }, (_, i) => h.joinDevice(host, `d${i}`));
          const dev = devs[which % n]!;
          const effects = h.close(dev.conn);
          const msgs = messagesTo(effects, host.conn);
          expect(msgs.map((m) => m.type)).toEqual(["device.disconnected"]);
          expect(msgs[0]?.type === "device.disconnected" && msgs[0].payload.deviceId).toBe(dev.deviceId);
        }),
      );
    });

    it("host loss keeps the session for the grace period and then removes everything", () => {
      fc.assert(
        fc.property(
          seedArb,
          fc.integer({ min: 1_000, max: 300_000 }),
          fc.integer({ min: 0, max: 400_000 }),
          fc.boolean(),
          (seed, grace, elapsed, hostDroppedFirst) => {
            const h = new Harness({ hostGraceMs: grace, sessionTtlMs: 10 * 3_600_000 }, seed);
            const host = h.createHost();
            const dev = h.joinDevice(host, "dev-1");
            const pairingBefore = host.pairingToken;
            void hostDroppedFirst;

            h.close(host.conn);
            h.clock.advance(elapsed);
            const sweepEffects = h.sweep();

            if (elapsed < grace) {
              // Still resumable within grace.
              expect(h.m.activeSessionCount).toBe(1);
              expect(closesOf(sweepEffects)).toEqual([]);
              const { conn, effects } = h.reconnectHost(host.sessionId, host.hostCredential);
              const joined = messagesTo(effects, conn)[0];
              expect(joined?.type).toBe("session.joined");
              if (joined?.type === "session.joined") {
                expect(joined.payload.role).toBe("host");
                expect(joined.payload.deviceIds).toEqual([dev.deviceId]);
              }
              expect(h.m.activeSessionCount).toBe(1);
            } else {
              // Closed on the sweep: controllers told and closed, session deleted.
              expect(errorCodes(sweepEffects, dev.conn)).toEqual(["session_closed"]);
              expect(closesOf(sweepEffects, dev.conn).map((c) => c.code)).toEqual([1000]);
              expect(h.m.activeSessionCount).toBe(0);
              expect(h.hasNoRecordsFor(host.sessionId)).toBe(true);

              const hostTry = h.reconnectHost(host.sessionId, host.hostCredential);
              expect(errorCodes(hostTry.effects, hostTry.conn)).toEqual(["unauthorized"]);
              const devTry = h.reconnectDevice(host.sessionId, dev.deviceId, dev.reconnectSecret);
              expect(errorCodes(devTry.effects, devTry.conn)).toEqual(["unauthorized"]);
              const joinTry = h.join(host.sessionId, pairingBefore, "late");
              expect(errorCodes(joinTry.effects, joinTry.conn)).toEqual(["invalid_pairing"]);
              const refreshTry = h.refresh(host);
              expect(errorCodes(refreshTry).length).toBeLessThanOrEqual(1);
              expect(h.m.activeSessionCount).toBe(0);
            }
          },
        ),
      );
    });

    it("sessions expire after Session_TTL without traffic; any valid message resets the timer", () => {
      type Step = { advance: number; activity: "none" | "host-ping" | "controller-ping" };
      const stepArb: fc.Arbitrary<Step> = fc.record({
        advance: fc.integer({ min: 0, max: 400_000 }),
        activity: fc.constantFrom("none", "host-ping", "controller-ping"),
      });
      fc.assert(
        fc.property(seedArb, fc.integer({ min: 10_000, max: 600_000 }), fc.array(stepArb, { minLength: 1, maxLength: 12 }), (seed, ttl, steps) => {
          const h = new Harness({ sessionTtlMs: ttl, hostGraceMs: 300_000 }, seed);
          const host: HostInfo = h.createHost();
          const dev = h.joinDevice(host, "dev-1");
          let last = h.clock.now();
          let alive = true;

          for (const step of steps) {
            if (!alive) break;
            h.clock.advance(step.advance);
            const effects = h.sweep();
            const shouldExpire = h.clock.now() - last >= ttl;
            if (shouldExpire) {
              expect(h.m.activeSessionCount).toBe(0);
              expect(errorCodes(effects, host.conn)).toEqual(["session_closed"]);
              expect(errorCodes(effects, dev.conn)).toEqual(["session_closed"]);
              expect(closesOf(effects).map((c) => c.code).sort()).toEqual([1000, 1000]);
              expect(h.hasNoRecordsFor(host.sessionId)).toBe(true);
              alive = false;
              break;
            }
            expect(h.m.activeSessionCount).toBe(1);
            if (step.activity === "host-ping") {
              h.ping(host.conn);
              last = h.clock.now();
            } else if (step.activity === "controller-ping") {
              h.ping(dev.conn);
              last = h.clock.now();
            }
          }
        }),
      );
    });
  });
});
