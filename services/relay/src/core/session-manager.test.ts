import { describe, expect, it } from "vitest";
import { encode, PROTOCOL_VERSION, type Message } from "@motionflow/protocol";
import { FakeClock } from "../../../../tests/support/fake-clock";
import { SeededRandom } from "../../../../tests/support/seeded-random";
import { DEFAULT_LIMITS, SessionManager, type Effect, type RelayLimits } from "./index";

const enc = new TextEncoder();
const text = (m: Message) => ({ data: enc.encode(encode(m)), isBinary: false });
const create = (refresh?: { sessionId: string; hostCredential: string }): Message => ({
  v: PROTOCOL_VERSION,
  type: "session.create",
  payload: refresh ? { refresh } : {},
});
const join = (sessionId: string, pairingToken: string, deviceId: string): Message => ({
  v: PROTOCOL_VERSION,
  type: "session.join",
  payload: { sessionId, pairingToken, deviceId },
});

function setup(over: Partial<RelayLimits> = {}) {
  const clock = new FakeClock();
  const m = new SessionManager({ ...DEFAULT_LIMITS, ...over }, { clock, random: new SeededRandom(1) });
  return { clock, m };
}
const sent = (effects: Effect[], conn?: string) =>
  effects.flatMap((e) => (e.kind === "send" && (conn === undefined || e.conn === conn) ? [e.message] : []));
const errCode = (effects: Effect[]) => {
  const msg = sent(effects)[0];
  return msg?.type === "session.error" ? msg.payload.code : undefined;
};

function host(m: SessionManager, conn = "h") {
  m.openConnection(conn);
  const created = sent(m.receive(conn, text(create())))[0];
  if (created?.type !== "session.created") throw new Error("create failed");
  return created.payload;
}

describe("session.create", () => {
  it("replies session.created with distinct secrets", () => {
    const { m } = setup();
    const p = host(m);
    expect(new Set([p.sessionId, p.hostCredential, p.pairingToken]).size).toBe(3);
    expect(m.activeSessionCount).toBe(1);
  });

  it("rejects at capacity and keeps the connection open", () => {
    const { m } = setup({ maxSessions: 1 });
    host(m, "a");
    m.openConnection("b");
    const effects = m.receive("b", text(create()));
    expect(errCode(effects)).toBe("capacity_exceeded");
    expect(effects.some((e) => e.kind === "close")).toBe(false);
    expect(m.activeSessionCount).toBe(1);
  });

  it("rejects a malformed create without creating a session", () => {
    const { m } = setup();
    m.openConnection("a");
    const effects = m.receive("a", { data: enc.encode('{"v":1,"type":"session.create","payload":{"refresh":{}}}'), isBinary: false });
    expect(errCode(effects)).toBe("invalid_message");
    expect(m.activeSessionCount).toBe(0);
  });
});

describe("token refresh", () => {
  it("supersedes the earlier unused token", () => {
    const { m } = setup();
    const p = host(m);
    const refreshed = sent(m.receive("h", text(create({ sessionId: p.sessionId, hostCredential: p.hostCredential }))))[0];
    expect(refreshed?.type).toBe("session.created");
    if (refreshed?.type !== "session.created") return;
    expect(refreshed.payload.pairingToken).not.toBe(p.pairingToken);
    m.openConnection("c");
    expect(errCode(m.receive("c", text(join(p.sessionId, p.pairingToken, "d1"))))).toBe("invalid_pairing");
    expect(sent(m.receive("c", text(join(p.sessionId, refreshed.payload.pairingToken, "d1"))))[0]?.type).toBe("session.joined");
  });

  it("requires the host connection and credential", () => {
    const { m } = setup();
    const p = host(m);
    m.openConnection("x");
    const other = m.receive("x", text(create({ sessionId: p.sessionId, hostCredential: p.hostCredential })));
    expect(errCode(other)).toBe("unauthorized");
    const wrong = m.receive("h", text(create({ sessionId: p.sessionId, hostCredential: "nope" })));
    expect(errCode(wrong)).toBe("unauthorized");
    expect(wrong.some((e) => e.kind === "close")).toBe(false);
  });
});

describe("session.join", () => {
  it("joins, notifies the host, then reports token_used", () => {
    const { m } = setup();
    const p = host(m);
    m.openConnection("c1");
    const ok = m.receive("c1", text(join(p.sessionId, p.pairingToken, "d1")));
    expect(sent(ok, "c1")[0]?.type).toBe("session.joined");
    expect(sent(ok, "h")[0]?.type).toBe("device.connected");
    m.openConnection("c2");
    expect(errCode(m.receive("c2", text(join(p.sessionId, p.pairingToken, "d2"))))).toBe("token_used");
  });

  it("gives identical responses for unknown session and wrong token", () => {
    const { m } = setup();
    const p = host(m);
    m.openConnection("c");
    const unknown = m.receive("c", text(join("zzz", p.pairingToken, "d")));
    const wrong = m.receive("c", text(join(p.sessionId, "wrong", "d")));
    expect(sent(unknown)).toEqual(sent(wrong));
    expect(errCode(unknown)).toBe("invalid_pairing");
  });

  it("reports token_expired after the TTL", () => {
    const { m, clock } = setup();
    const p = host(m);
    clock.advance(DEFAULT_LIMITS.pairingTtlMs + 1);
    m.openConnection("c");
    expect(errCode(m.receive("c", text(join(p.sessionId, p.pairingToken, "d"))))).toBe("token_expired");
  });

  it("reports session_full without consuming the token", () => {
    const { m } = setup({ maxControllersPerSession: 1 });
    const p = host(m);
    m.openConnection("c1");
    m.receive("c1", text(join(p.sessionId, p.pairingToken, "d1")));
    const refreshed = sent(m.receive("h", text(create({ sessionId: p.sessionId, hostCredential: p.hostCredential }))))[0];
    if (refreshed?.type !== "session.created") throw new Error("refresh failed");
    m.openConnection("c2");
    const token = refreshed.payload.pairingToken;
    expect(errCode(m.receive("c2", text(join(p.sessionId, token, "d2"))))).toBe("session_full");
    expect(errCode(m.receive("c2", text(join(p.sessionId, token, "d2"))))).toBe("session_full");
  });

  it("rejects input from an unjoined connection with not_joined", () => {
    const { m } = setup();
    m.openConnection("c");
    const input: Message = {
      v: PROTOCOL_VERSION,
      type: "input.event",
      payload: { name: "button.fire", payload: {}, timestamp: 1, deviceId: "d" },
    };
    expect(errCode(m.receive("c", text(input)))).toBe("not_joined");
  });
});

describe("guard", () => {
  it("answers binary and undecodable frames with invalid_message and closes 1008 on the sixth", () => {
    const { m } = setup();
    m.openConnection("c");
    for (let i = 0; i < 5; i++) {
      const e = m.receive("c", { data: new Uint8Array([0xff, 0xfe]), isBinary: i % 2 === 0 });
      expect(errCode(e)).toBe("invalid_message");
      expect(e.some((x) => x.kind === "close")).toBe(false);
    }
    const sixth = m.receive("c", { data: enc.encode("{"), isBinary: false });
    expect(errCode(sixth)).toBe("invalid_message");
    expect(sixth).toContainEqual({ kind: "close", conn: "c", code: 1008, reason: expect.any(String) });
  });

  it("forgets invalid frames older than 10 s", () => {
    const { m, clock } = setup();
    m.openConnection("c");
    for (let i = 0; i < 5; i++) m.receive("c", { data: enc.encode("{"), isBinary: false });
    clock.advance(10_000);
    const e = m.receive("c", { data: enc.encode("{"), isBinary: false });
    expect(e.some((x) => x.kind === "close")).toBe(false);
  });

  it("rate limits without counting toward the invalid limit", () => {
    const { m } = setup({ rateLimitPerSecond: 2 });
    m.openConnection("c");
    const ping: Message = { v: PROTOCOL_VERSION, type: "ping", payload: { ts: 1 } };
    m.receive("c", text(ping));
    m.receive("c", text(ping));
    for (let i = 0; i < 10; i++) {
      const e = m.receive("c", text(ping));
      expect(errCode(e)).toBe("rate_limited");
      expect(e.some((x) => x.kind === "close")).toBe(false);
    }
  });
});

describe("handshake deadline", () => {
  it("closes an unbound connection with 1008 after the timeout only", () => {
    const { m, clock } = setup();
    m.openConnection("idle");
    host(m, "h");
    clock.advance(DEFAULT_LIMITS.handshakeTimeoutMs - 1);
    expect(m.sweep().some((e) => e.kind === "close")).toBe(false);
    clock.advance(1);
    const closes = m.sweep().filter((e) => e.kind === "close");
    expect(closes).toEqual([{ kind: "close", conn: "idle", code: 1008, reason: expect.any(String) }]);
    expect(m.sweep().filter((e) => e.kind === "close")).toEqual([]);
  });
});

const input = (deviceId: string, extra: Record<string, unknown> = {}): { data: Uint8Array; isBinary: boolean } => ({
  data: enc.encode(
    JSON.stringify({
      v: 1,
      type: "input.event",
      payload: { name: "button.fire", payload: {}, timestamp: 1, deviceId },
      sessionId: "other",
      ...extra,
    }),
  ),
  isBinary: false,
});

function paired(m: SessionManager) {
  const p = host(m);
  m.openConnection("c1");
  const joined = sent(m.receive("c1", text(join(p.sessionId, p.pairingToken, "d1"))), "c1")[0];
  if (joined?.type !== "session.joined") throw new Error("join failed");
  return { p, secret: joined.payload.reconnectSecret! };
}
const reconnect = (sessionId: string, deviceId: string, reconnectSecret: string): Message => ({
  v: PROTOCOL_VERSION,
  type: "session.reconnect",
  payload: { role: "controller", sessionId, deviceId, reconnectSecret },
});

describe("input routing", () => {
  it("forwards only to the own host, stripping body keys", () => {
    const { m } = setup();
    paired(m);
    host(m, "h2");
    const e = m.receive("c1", input("d1"));
    expect(e).toHaveLength(1);
    const fwd = sent(e, "h");
    expect(fwd).toHaveLength(1);
    expect(fwd[0]).toEqual({ v: 1, type: "input.event", payload: { name: "button.fire", payload: {}, timestamp: 1, deviceId: "d1" } });
  });

  it("rejects mismatched deviceId", () => {
    const { m } = setup();
    paired(m);
    const e = m.receive("c1", input("evil"));
    expect(errCode(e)).toBe("device_mismatch");
    expect(sent(e, "h")).toEqual([]);
  });
});

describe("reconnect", () => {
  it("replaces the older connection and discards its input", () => {
    const { m } = setup();
    const { p, secret } = paired(m);
    m.openConnection("c2");
    const e = m.receive("c2", text(reconnect(p.sessionId, "d1", secret)));
    expect(e).toContainEqual({ kind: "close", conn: "c1", code: 4001, reason: expect.any(String) });
    expect(sent(e, "c2")[0]?.type).toBe("session.joined");
    expect(sent(e, "h")[0]?.type).toBe("device.connected");
    expect(m.receive("c1", input("d1"))).toEqual([]);
    expect(sent(m.receive("c2", input("d1")), "h")).toHaveLength(1);
    expect(m.closeConnection("c1").some((x) => x.kind === "send")).toBe(false);
  });

  it("rejects a bad secret as unauthorized", () => {
    const { m } = setup();
    const { p } = paired(m);
    m.openConnection("c2");
    const e = m.receive("c2", text(reconnect(p.sessionId, "d1", "bad")));
    expect(errCode(e)).toBe("unauthorized");
    expect(sent(e, "h")).toEqual([]);
  });

  it("notifies the host on controller close and resumes the host within grace", () => {
    const { m, clock } = setup();
    const { p } = paired(m);
    expect(sent(m.closeConnection("c1"), "h")[0]?.type).toBe("device.disconnected");
    m.closeConnection("h");
    clock.advance(DEFAULT_LIMITS.hostGraceMs - 1);
    expect(m.sweep()).toEqual([]);
    m.openConnection("h2");
    const e = m.receive("h2", text({ v: 1, type: "session.reconnect", payload: { role: "host", sessionId: p.sessionId, hostCredential: p.hostCredential } }));
    const joined = sent(e, "h2")[0];
    expect(joined?.type === "session.joined" && joined.payload.deviceIds).toEqual([]);
  });
});

describe("sweep", () => {
  it("closes the session after host grace and removes the record", () => {
    const { m, clock } = setup();
    const { p } = paired(m);
    m.closeConnection("h");
    clock.advance(DEFAULT_LIMITS.hostGraceMs);
    const e = m.sweep();
    expect(errCode(e)).toBe("session_closed");
    expect(e).toContainEqual({ kind: "close", conn: "c1", code: 1000, reason: expect.any(String) });
    expect(m.activeSessionCount).toBe(0);
    m.openConnection("x");
    expect(errCode(m.receive("x", text(reconnect(p.sessionId, "d1", "s"))))).toBe("unauthorized");
  });

  it("expires on Session_TTL unless authenticated traffic occurs", () => {
    const { m, clock } = setup();
    paired(m);
    clock.advance(DEFAULT_LIMITS.sessionTtlMs - 1);
    m.receive("c1", text({ v: 1, type: "ping", payload: { ts: 1 } }));
    clock.advance(DEFAULT_LIMITS.sessionTtlMs - 1);
    expect(m.sweep().some((e) => e.kind === "close")).toBe(false);
    clock.advance(1);
    expect(m.sweep().filter((e) => e.kind === "close")).toHaveLength(2);
    expect(m.activeSessionCount).toBe(0);
  });

  it("answers ping with pong", () => {
    const { m } = setup();
    m.openConnection("c");
    expect(sent(m.receive("c", text({ v: 1, type: "ping", payload: { ts: 7 } })))[0]).toEqual({ v: 1, type: "pong", payload: { ts: 7 } });
  });
});
