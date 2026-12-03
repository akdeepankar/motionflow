import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { PROTOCOL_VERSION } from "../../packages/protocol/src";
import { base64urlDecodedLength } from "../../services/relay/src/core";
import { Harness, closesOf, errorCodes, messagesTo, type HostInfo } from "../support/relay-harness";

const seedArb = fc.integer({ min: 1, max: 2 ** 31 });

function secretsIn(h: Harness): string[] {
  const out: string[] = [];
  for (const { message } of h.sent) {
    if (message.type === "session.created") {
      out.push(message.payload.sessionId, message.payload.hostCredential, message.payload.pairingToken);
    } else if (message.type === "session.joined" && message.payload.reconnectSecret) {
      out.push(message.payload.reconnectSecret);
    }
  }
  return out;
}

describe("secrets, host authority, refresh and capacity", () => {
  // Feature: motionflow-core-session-pairing, Property 8: Secret generation
  // **Validates: Requirements 3.3, 3.4, 8.2**
  it("Property 8: every issued secret is >= 16 bytes, drawn from its own random call, and distinct", () => {
    fc.assert(
      fc.property(seedArb, fc.integer({ min: 1, max: 6 }), fc.integer({ min: 0, max: 3 }), (seed, sessions, devices) => {
        const h = new Harness({ maxControllersPerSession: 4 }, seed);
        for (let s = 0; s < sessions; s++) {
          const host = h.createHost();
          for (let d = 0; d < devices; d++) h.joinDevice(host, `dev${s}-${d}`);
        }
        const issued = secretsIn(h);
        // hostCredential is re-sent in refresh replies, so compare unique values to random calls.
        const unique = new Set(issued);
        expect(issued.length).toBeGreaterThan(0);
        for (const secret of unique) expect(base64urlDecodedLength(secret)).toBeGreaterThanOrEqual(16);

        const callTexts = h.random.calls.map((c) => c.length);
        for (const len of callTexts) expect(len).toBeGreaterThanOrEqual(16);
        // Distinct random calls, hence distinct secrets.
        const callKeys = new Set(h.random.calls.map((c) => Array.from(c).join(",")));
        expect(callKeys.size).toBe(h.random.calls.length);
        // Every issued secret is one value per call: counts match.
        expect(unique.size).toBeLessThanOrEqual(h.random.calls.length);
        const creates = sessions;
        const refreshesAndJoins = sessions * devices;
        // session id + credential + token per create, token per refresh, secret per join
        expect(h.random.calls.length).toBe(creates * 3 + refreshesAndJoins * 2);
        expect(unique.size).toBe(h.random.calls.length);
        // host credential is the longest
        const cred = h.sent.flatMap(({ message }) => (message.type === "session.created" ? [message.payload.hostCredential] : []));
        for (const c of cred) expect(base64urlDecodedLength(c)).toBeGreaterThanOrEqual(32);
      }),
    );
  });

  // Feature: motionflow-core-session-pairing, Property 9: Host authority
  // **Validates: Requirements 3.5, 3.6, 7.5**
  it("Property 9: refresh without host authority is rejected and changes nothing", () => {
    const wrongCred = fc.string({ minLength: 1, maxLength: 40 });
    fc.assert(
      fc.property(seedArb, wrongCred, fc.constantFrom("wrong", "other-conn", "controller", "unknown-session", "empty"), (seed, junk, mode) => {
        const h = new Harness({}, seed);
        const host = h.createHost();
        const dev = h.joinDevice(host, "dev-a");
        const before = h.snapshot();

        let sender = host.conn;
        let credential = host.hostCredential === junk ? junk + "x" : junk;
        let sessionId = host.sessionId;
        if (mode === "other-conn") {
          sender = h.newConn();
          credential = host.hostCredential;
        } else if (mode === "controller") {
          sender = dev.conn;
          credential = host.hostCredential;
        } else if (mode === "unknown-session") {
          sessionId = host.sessionId + "z";
          credential = host.hostCredential;
        }

        const raw =
          mode === "empty"
            ? JSON.stringify({ v: PROTOCOL_VERSION, type: "session.create", payload: { refresh: { sessionId, hostCredential: "" } } })
            : JSON.stringify({ v: PROTOCOL_VERSION, type: "session.create", payload: { refresh: { sessionId, hostCredential: credential } } });
        const effects = h.raw(sender, raw);

        expect(errorCodes(effects, sender)).toEqual([mode === "empty" ? "invalid_message" : "unauthorized"]);
        expect(messagesTo(effects).some((m) => m.type === "session.created")).toBe(false);
        expect(closesOf(effects)).toEqual([]);
        expect(h.snapshot()).toBe(before);
        // host connection still works
        expect(messagesTo(h.ping(host.conn), host.conn)[0]?.type).toBe("pong");
      }),
    );
  });

  // Feature: motionflow-core-session-pairing, Property 10: Token refresh invalidates earlier tokens
  // **Validates: Requirements 3.7**
  it("Property 10: only the latest token joins; each refresh issues a new token and expiry", () => {
    fc.assert(
      fc.property(seedArb, fc.integer({ min: 1, max: 8 }), fc.integer({ min: 0, max: 100_000 }), (seed, k, gap) => {
        const h = new Harness({}, seed);
        const host = h.createHost();
        const tokens = [host.pairingToken];
        for (let i = 0; i < k; i++) {
          h.clock.advance(gap);
          const effects = h.refresh(host);
          const reply = messagesTo(effects, host.conn)[0];
          expect(reply?.type).toBe("session.created");
          if (reply?.type !== "session.created") return;
          expect(tokens).not.toContain(reply.payload.pairingToken);
          expect(reply.payload.pairingExpiresAt).toBe(h.clock.now() + h.limits.pairingTtlMs);
          tokens.push(reply.payload.pairingToken);
        }
        const earlier = tokens.slice(0, -1);
        for (const [i, token] of earlier.entries()) {
          const { conn, effects } = h.join(host.sessionId, token, `early-${i}`);
          expect(errorCodes(effects, conn)).toEqual(["invalid_pairing"]);
        }
        const { conn, effects } = h.join(host.sessionId, tokens[tokens.length - 1]!, "late");
        expect(messagesTo(effects, conn)[0]?.type).toBe("session.joined");
      }),
    );
  });

  // Feature: motionflow-core-session-pairing, Property 11: Session capacity
  // **Validates: Requirements 3.8**
  it("Property 11: session count never exceeds maxSessions; excess creates leave sessions unchanged", () => {
    fc.assert(
      fc.property(seedArb, fc.integer({ min: 1, max: 6 }), fc.integer({ min: 1, max: 14 }), (seed, max, attempts) => {
        const h = new Harness({ maxSessions: max }, seed);
        const hosts: HostInfo[] = [];
        for (let i = 0; i < attempts; i++) {
          const before = h.snapshot();
          const conn = h.newConn();
          const effects = h.send(conn, { v: PROTOCOL_VERSION, type: "session.create", payload: {} });
          if (hosts.length < max) {
            const msg = messagesTo(effects, conn)[0];
            expect(msg?.type).toBe("session.created");
            if (msg?.type === "session.created") hosts.push({ conn, ...msg.payload });
          } else {
            expect(errorCodes(effects, conn)).toEqual(["capacity_exceeded"]);
            expect(h.snapshot()).toBe(before);
            expect(closesOf(effects)).toEqual([]);
          }
          expect(h.m.activeSessionCount).toBeLessThanOrEqual(max);
        }
        expect(h.m.activeSessionCount).toBe(Math.min(max, attempts));
      }),
    );
  });
});
