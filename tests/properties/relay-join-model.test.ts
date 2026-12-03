import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { encode } from "../../packages/protocol/src";
import { Harness, errorCodes, messagesTo, type HostInfo } from "../support/relay-harness";
import { RelayModel, type ModelSession } from "../support/relay-model";

type Op =
  | { t: "create" }
  | { t: "refresh"; s: number }
  | { t: "advance"; ms: number }
  | { t: "join"; s: number; tok: "active" | "old" | "used" | "garbage" | "foreign"; device: number }
  | { t: "joinUnknown"; device: number };

const opArb: fc.Arbitrary<Op> = fc.oneof(
  { weight: 2, arbitrary: fc.constant({ t: "create" } as Op) },
  { weight: 2, arbitrary: fc.nat(5).map((s) => ({ t: "refresh", s }) as Op) },
  { weight: 2, arbitrary: fc.integer({ min: 0, max: 150_000 }).map((ms) => ({ t: "advance", ms }) as Op) },
  {
    weight: 8,
    arbitrary: fc.record({
      t: fc.constant("join" as const),
      s: fc.nat(5),
      tok: fc.constantFrom("active", "old", "used", "garbage", "foreign") as fc.Arbitrary<"active" | "old" | "used" | "garbage" | "foreign">,
      device: fc.nat(7),
    }) as fc.Arbitrary<Op>,
  },
  { weight: 1, arbitrary: fc.nat(7).map((device) => ({ t: "joinUnknown", device }) as Op) },
);

describe("join outcomes", () => {
  // Feature: motionflow-core-session-pairing, Property 12: Join outcome matches the model
  // **Validates: Requirements 3.1, 5.3, 5.4, 5.5, 5.6, 5.13**
  it("Property 12: join outcome equals the reference model", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 2 ** 31 }),
        fc.integer({ min: 1, max: 2 }),
        fc.array(opArb, { minLength: 15, maxLength: 60 }),
        (seed, maxControllers, ops) => {
          const h = new Harness({ maxControllersPerSession: maxControllers }, seed);
          const model = new RelayModel({ maxSessions: 1000, maxControllersPerSession: maxControllers });
          const hosts: HostInfo[] = [];
          const oldTokens = new Map<string, string[]>();
          let invalidPairingBytes: string | undefined;

          const mkSession = (host: HostInfo): ModelSession => ({
            activeToken: host.pairingToken,
            tokenExpiresAt: host.pairingExpiresAt,
            usedTokens: new Set(),
            devices: new Map(),
            hostConnected: true,
            hostLostAt: null,
            lastActivityAt: h.clock.now(),
          });

          for (let i = 0; i < 2; i++) {
            const host = h.createHost();
            hosts.push(host);
            model.sessions.set(host.sessionId, mkSession(host));
            oldTokens.set(host.sessionId, []);
          }

          for (const op of ops) {
            if (op.t === "create") {
              if (hosts.length >= 6) continue;
              const host = h.createHost();
              hosts.push(host);
              model.sessions.set(host.sessionId, mkSession(host));
              oldTokens.set(host.sessionId, []);
            } else if (op.t === "advance") {
              h.clock.advance(op.ms);
            } else if (op.t === "refresh") {
              const host = hosts[op.s % Math.max(hosts.length, 1)];
              if (!host) continue;
              const prev = host.pairingToken;
              h.refresh(host);
              const ms = model.sessions.get(host.sessionId)!;
              if (!ms.usedTokens.has(prev)) oldTokens.get(host.sessionId)!.push(prev);
              ms.activeToken = host.pairingToken;
              ms.tokenExpiresAt = host.pairingExpiresAt;
            } else if (op.t === "joinUnknown") {
              const { conn, effects } = h.join("no-such-session", "garbage-token-value", `dev${op.device}`);
              expect(errorCodes(effects, conn)).toEqual(["invalid_pairing"]);
              const bytes = JSON.stringify(messagesTo(effects, conn)[0]);
              invalidPairingBytes ??= bytes;
              expect(bytes).toBe(invalidPairingBytes);
            } else {
              const host = hosts[op.s % Math.max(hosts.length, 1)];
              if (!host) continue;
              const ms = model.sessions.get(host.sessionId)!;
              const foreign = hosts.find((x) => x !== host)?.pairingToken ?? "foreign-token-none";
              const used = [...ms.usedTokens][0];
              const old = oldTokens.get(host.sessionId)![0];
              const token =
                op.tok === "active"
                  ? ms.activeToken
                  : op.tok === "used"
                    ? (used ?? ms.activeToken)
                    : op.tok === "old"
                      ? (old ?? "old-token-none")
                      : op.tok === "foreign"
                        ? foreign
                        : "garbage-token-value";
              const deviceId = `dev${op.device}`;
              const expected = model.expectedJoin(host.sessionId, token, deviceId, h.clock.now());
              const hostSendsBefore = h.sent.length;
              const { conn, effects } = h.join(host.sessionId, token, deviceId);
              const msgs = messagesTo(effects, conn);
              if (expected === "ok") {
                expect(msgs[0]?.type).toBe("session.joined");
                const toHost = messagesTo(effects, host.conn);
                expect(toHost.map((m) => m.type)).toEqual(["device.connected"]);
                ms.usedTokens.add(token);
                ms.devices.set(deviceId, { reconnectSecret: "x", connected: true });
              } else {
                expect(errorCodes(effects, conn)).toEqual([expected]);
                expect(messagesTo(effects, host.conn)).toEqual([]);
                if (expected === "invalid_pairing") {
                  // Same response bytes for unknown session and unmatched token.
                  const bytes = JSON.stringify(msgs[0]);
                  invalidPairingBytes ??= bytes;
                  expect(bytes).toBe(invalidPairingBytes);
                }
                if (expected === "session_full") expect(ms.usedTokens.has(token)).toBe(false);
              }
              void hostSendsBefore;
              void encode;
            }
          }
          // Replay used tokens: always token_used and never registered again.
          for (const host of hosts) {
            const ms = model.sessions.get(host.sessionId)!;
            for (const token of ms.usedTokens) {
              const { conn, effects } = h.join(host.sessionId, token, "replay");
              expect(errorCodes(effects, conn)).toEqual(["token_used"]);
            }
          }
        },
      ),
      { numRuns: 300 },
    );
  });
});
