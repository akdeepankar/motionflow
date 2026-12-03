import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { PROTOCOL_VERSION } from "../../packages/protocol/src";
import { Harness, closesOf, errorCodes, messagesTo } from "../support/relay-harness";

const seedArb = fc.integer({ min: 1, max: 2 ** 31 });

describe("rate limit, invalid flood, handshake and log secrecy", () => {
  // Feature: motionflow-core-session-pairing, Property 18: Rate limiting
  // **Validates: Requirements 9.3**
  describe("Property 18", () => {
    it("processes at most L messages per 1 s window and answers the rest with rate_limited", () => {
      fc.assert(
        fc.property(
          seedArb,
          fc.integer({ min: 1, max: 40 }),
          fc.array(fc.integer({ min: 0, max: 400 }), { minLength: 1, maxLength: 150 }),
          (seed, limit, gaps) => {
            const h = new Harness({ rateLimitPerSecond: limit }, seed);
            const conn = h.newConn();
            const arrivals: number[] = [];
            const processed: number[] = [];
            for (const gap of gaps) {
              h.clock.advance(gap);
              const now = h.clock.now();
              arrivals.push(now);
              const effects = h.ping(conn, now);
              const codes = errorCodes(effects, conn);
              const pongs = messagesTo(effects, conn).filter((m) => m.type === "pong").length;
              const inWindow = arrivals.filter((t) => t > now - 1000).length;
              if (codes.length > 0) {
                expect(codes).toEqual(["rate_limited"]);
                expect(pongs).toBe(0);
                // Only limited when more than L messages arrived within the window.
                expect(inWindow).toBeGreaterThan(limit);
              } else {
                expect(pongs).toBe(1);
                processed.push(now);
              }
              // Never more than L processed in any 1 s window ending now.
              expect(processed.filter((t) => t > now - 1000).length).toBeLessThanOrEqual(limit);
              // Rate-limited messages never close the connection as "invalid".
              expect(closesOf(effects)).toEqual([]);
            }
          },
        ),
      );
    });

    it("handles the maximum configured limit of 10,000 within one window", () => {
      const h = new Harness({ rateLimitPerSecond: 10_000 });
      const conn = h.newConn();
      let pongs = 0;
      let limited = 0;
      for (let i = 0; i < 10_003; i++) {
        const effects = h.ping(conn, i);
        pongs += messagesTo(effects, conn).filter((m) => m.type === "pong").length;
        limited += errorCodes(effects, conn).filter((c) => c === "rate_limited").length;
      }
      expect(pongs).toBe(10_000);
      expect(limited).toBe(3);
      expect(h.closes).toEqual([]);
    });
  });

  // Feature: motionflow-core-session-pairing, Property 19: Invalid-message flood
  // **Validates: Requirements 9.1, 9.2, 9.5**
  it("Property 19: invalid frames get invalid_message; the sixth in a rolling 10 s window closes with 1008", () => {
    type Frame = { kind: "binary" | "garbage" | "badversion" | "valid"; gap: number };
    const frameArb: fc.Arbitrary<Frame> = fc.record({
      kind: fc.constantFrom("binary", "garbage", "badversion", "valid"),
      gap: fc.oneof(fc.integer({ min: 20, max: 500 }), fc.integer({ min: 1_000, max: 4_000 })),
    });
    fc.assert(
      fc.property(seedArb, fc.array(frameArb, { minLength: 1, maxLength: 60 }), (seed, frames) => {
        const h = new Harness({}, seed);
        const host = h.createHost();
        const dev = h.joinDevice(host, "dev-1");
        const conn = dev.conn;
        const before = h.snapshot();
        const invalidTimes: number[] = [];
        let closed = false;

        for (const f of frames) {
          h.clock.advance(f.gap);
          const now = h.clock.now();
          let effects;
          const invalid = f.kind !== "valid";
          if (f.kind === "binary") effects = h.bytes(conn, new Uint8Array([1, 2, 3]), true);
          else if (f.kind === "garbage") effects = h.raw(conn, "{not json");
          else if (f.kind === "badversion") effects = h.raw(conn, JSON.stringify({ v: 99, type: "ping", payload: { ts: 1 } }));
          else effects = h.ping(conn, now);

          if (closed) {
            expect(effects).toEqual([]);
            continue;
          }
          if (invalid) {
            invalidTimes.push(now);
            const inWindow = invalidTimes.filter((t) => t > now - 10_000).length;
            expect(errorCodes(effects, conn)).toEqual(["invalid_message"]);
            const closes = closesOf(effects, conn);
            if (inWindow >= 6) {
              expect(closes.map((c) => c.code)).toEqual([1008]);
              closed = true;
            } else {
              expect(closes).toEqual([]);
            }
          } else {
            expect(messagesTo(effects, conn).map((m) => m.type)).toEqual(["pong"]);
          }
        }
        expect(h.snapshot()).toBe(before);
      }),
    );
  });

  // Feature: motionflow-core-session-pairing, Property 20: Handshake deadline
  // **Validates: Requirements 9.4**
  it("Property 20: an unauthenticated connection is closed with 1008 after the 10 s deadline, not before", () => {
    fc.assert(
      fc.property(seedArb, fc.integer({ min: 0, max: 30_000 }), fc.constantFrom("none", "create", "join"), (seed, elapsed, mode) => {
        const h = new Harness({ handshakeTimeoutMs: 10_000, sessionTtlMs: 10 * 3_600_000 }, seed);
        const other = h.createHost();
        const conn = h.newConn();
        if (mode === "create") h.send(conn, { v: PROTOCOL_VERSION, type: "session.create", payload: {} });
        else if (mode === "join") h.join(other.sessionId, other.pairingToken, "dev-1", conn);
        h.clock.advance(elapsed);
        h.refresh(other); // keep the other host's session busy; irrelevant to `conn`
        const effects = h.sweep();
        const closed = closesOf(effects, conn);
        if (mode !== "none") {
          expect(closed).toEqual([]);
        } else if (elapsed < 10_000) {
          expect(closed).toEqual([]);
        } else if (elapsed > 10_000) {
          expect(closed.map((c) => c.code)).toEqual([1008]);
        }
      }),
    );
  });

  // Feature: motionflow-core-session-pairing, Property 22: No secrets in logs
  // **Validates: Requirements 9.7**
  it("Property 22: no log event contains an issued secret", () => {
    type Op =
      | { t: "garbage"; text: string }
      | { t: "leak"; field: "hostCredential" | "pairingToken" | "reconnectSecret" | "sessionId" }
      | { t: "badJoin" }
      | { t: "badRefresh" }
      | { t: "badReconnect" }
      | { t: "advance"; ms: number }
      | { t: "closeHost" };
    const opArb: fc.Arbitrary<Op> = fc.oneof(
      fc.string({ maxLength: 60 }).map((text) => ({ t: "garbage", text }) as Op),
      fc.constantFrom("hostCredential", "pairingToken", "reconnectSecret", "sessionId").map((field) => ({ t: "leak", field }) as Op),
      fc.constant({ t: "badJoin" } as Op),
      fc.constant({ t: "badRefresh" } as Op),
      fc.constant({ t: "badReconnect" } as Op),
      fc.integer({ min: 0, max: 200_000 }).map((ms) => ({ t: "advance", ms }) as Op),
      fc.constant({ t: "closeHost" } as Op),
    );
    fc.assert(
      fc.property(seedArb, fc.array(opArb, { maxLength: 30 }), (seed, ops) => {
        const h = new Harness({}, seed);
        const host = h.createHost();
        const dev = h.joinDevice(host, "dev-1");
        const secrets = [host.hostCredential, host.pairingToken, dev.reconnectSecret, host.sessionId];
        const junk = h.newConn();
        for (const op of ops) {
          if (op.t === "garbage") h.raw(junk, op.text);
          else if (op.t === "leak") {
            const value = { hostCredential: host.hostCredential, pairingToken: host.pairingToken, reconnectSecret: dev.reconnectSecret, sessionId: host.sessionId }[op.field];
            h.raw(junk, `{"v":1,"type":"session.join","payload":{"leak":"${value}"`);
            h.raw(junk, JSON.stringify({ v: 1, type: "session.error", payload: { code: "unauthorized", message: value } }));
          } else if (op.t === "badJoin") {
            h.join(host.sessionId, host.pairingToken + "x", "dev-x");
            h.join(host.sessionId, host.pairingToken, "dev-y");
          } else if (op.t === "badRefresh") {
            h.send(junk, { v: PROTOCOL_VERSION, type: "session.create", payload: { refresh: { sessionId: host.sessionId, hostCredential: host.hostCredential } } });
          } else if (op.t === "badReconnect") {
            h.reconnectDevice(host.sessionId, "dev-1", dev.reconnectSecret + "x");
            h.reconnectHost(host.sessionId, host.hostCredential + "x");
            h.reconnectHost(host.sessionId, host.hostCredential);
          } else if (op.t === "advance") {
            h.clock.advance(op.ms);
            h.sweep();
          } else {
            h.close(host.conn);
          }
        }
        const logText = JSON.stringify(h.logs);
        for (const s of secrets) expect(logText).not.toContain(s);
        for (const e of h.logs) {
          expect(Object.keys(e).every((k) => ["event", "conn", "code", "sessionRef"].includes(k))).toBe(true);
          if (e.sessionRef) expect(e.sessionRef.length).toBeLessThanOrEqual(6);
        }
      }),
    );
  });
});
