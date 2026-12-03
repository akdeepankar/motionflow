import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { decode, PROTOCOL_VERSION } from "../../packages/protocol/src";
import { inputNameArb, inputPayloadArb } from "../support/arbitraries";
import { Harness, closesOf, errorCodes, messagesTo, type HostInfo, type Joined } from "../support/relay-harness";

const seedArb = fc.integer({ min: 1, max: 2 ** 31 });

describe("isolation, discard rules and stale connections", () => {
  // Feature: motionflow-core-session-pairing, Property 13: Session isolation and unchanged forwarding
  // **Validates: Requirements 6.3, 7.1, 7.2, 7.3, 7.6**
  it("Property 13: each input goes to exactly one connection, the sender's own host, unchanged", () => {
    const eventArb = fc.record({
      sender: fc.nat(1000),
      name: inputNameArb,
      payload: inputPayloadArb,
      timestamp: fc.integer({ min: 0, max: 2 ** 40 }),
      smuggle: fc.boolean(),
    });
    fc.assert(
      fc.property(
        seedArb,
        fc.integer({ min: 2, max: 20 }),
        fc.integer({ min: 1, max: 3 }),
        fc.array(eventArb, { minLength: 1, maxLength: 200 }),
        (seed, sessionCount, perSession, events) => {
          const h = new Harness({ maxControllersPerSession: 4, rateLimitPerSecond: 10_000 }, seed);
          const hosts: HostInfo[] = [];
          const controllers: { host: HostInfo; dev: Joined }[] = [];
          for (let s = 0; s < sessionCount; s++) {
            const host = h.createHost();
            hosts.push(host);
            for (let d = 0; d < perSession; d++) controllers.push({ host, dev: h.joinDevice(host, `s${s}d${d}`) });
          }
          for (const ev of events) {
            const { host, dev } = controllers[ev.sender % controllers.length]!;
            const other = hosts[(hosts.indexOf(host) + 1) % hosts.length]!;
            const payload = { name: ev.name, payload: ev.payload, timestamp: ev.timestamp, deviceId: dev.deviceId };
            const body = ev.smuggle
              ? { v: PROTOCOL_VERSION, type: "input.event", sessionId: other.sessionId, payload: { ...payload, sessionId: other.sessionId } }
              : { v: PROTOCOL_VERSION, type: "input.event", payload };
            const text = JSON.stringify(body);
            const effects = h.raw(dev.conn, text);
            const sends = effects.filter((e) => e.kind === "send");
            expect(sends.length).toBe(1);
            const only = sends[0]!;
            expect(only.kind === "send" && only.conn).toBe(host.conn);
            const validated = decode(text);
            expect(validated.ok).toBe(true);
            if (validated.ok && only.kind === "send") {
              expect(only.message).toEqual(validated.message);
              expect(JSON.stringify(only.message)).not.toContain(other.sessionId);
            }
          }
        },
      ),
    );
  });

  // Feature: motionflow-core-session-pairing, Property 14: Unregistered or mismatched input is discarded
  // **Validates: Requirements 6.4, 6.13, 7.4**
  it("Property 14: unjoined, mismatched, closed or replaced senders forward nothing", () => {
    fc.assert(
      fc.property(
        seedArb,
        fc.constantFrom("unjoined", "mismatch", "closed", "replaced"),
        inputNameArb,
        fc.string({ minLength: 1, maxLength: 20 }),
        (seed, mode, name, wrongId) => {
          const h = new Harness({}, seed);
          const host = h.createHost();
          const dev = h.joinDevice(host, "dev-1");
          let sender = dev.conn;
          let deviceId = dev.deviceId;
          if (mode === "unjoined") {
            sender = h.newConn();
          } else if (mode === "mismatch") {
            deviceId = wrongId === dev.deviceId ? wrongId + "!" : wrongId;
          } else if (mode === "closed") {
            h.close(dev.conn);
          } else {
            h.reconnectDevice(host.sessionId, dev.deviceId, dev.reconnectSecret);
          }
          const effects = h.input(sender, deviceId, name);
          expect(messagesTo(effects, host.conn).filter((m) => m.type === "input.event")).toEqual([]);
          if (mode === "unjoined") expect(errorCodes(effects, sender)).toEqual(["not_joined"]);
          if (mode === "mismatch") expect(errorCodes(effects, sender)).toEqual(["device_mismatch"]);
          expect(closesOf(effects, sender)).toEqual([]);
        },
      ),
    );
  });

  // Feature: motionflow-core-session-pairing, Property 15: Stale connections are ignored
  // **Validates: Requirements 8.6, 8.7**
  it("Property 15: only the newest open connection of a device is forwarded", () => {
    type Op = { t: "reconnect"; d: number } | { t: "close"; c: number } | { t: "send"; c: number };
    const opArb: fc.Arbitrary<Op> = fc.oneof(
      fc.record({ t: fc.constant("reconnect" as const), d: fc.nat(2) }),
      fc.record({ t: fc.constant("close" as const), c: fc.nat(30) }),
      fc.record({ t: fc.constant("send" as const), c: fc.nat(30) }),
      fc.record({ t: fc.constant("send" as const), c: fc.nat(30) }),
    );
    fc.assert(
      fc.property(seedArb, fc.array(opArb, { minLength: 5, maxLength: 60 }), (seed, ops) => {
        const h = new Harness({ maxControllersPerSession: 4 }, seed);
        const host = h.createHost();
        const devs = [0, 1, 2].map((i) => h.joinDevice(host, `dev-${i}`));
        // Every connection ever used by a device: [conn, deviceIndex]
        const conns: [string, number][] = devs.map((d, i) => [d.conn, i]);
        const current: (string | null)[] = devs.map((d) => d.conn);

        for (const op of ops) {
          if (op.t === "reconnect") {
            const d = devs[op.d]!;
            const { conn, effects } = h.reconnectDevice(host.sessionId, d.deviceId, d.reconnectSecret);
            expect(messagesTo(effects, conn)[0]?.type).toBe("session.joined");
            conns.push([conn, op.d]);
            current[op.d] = conn;
          } else if (op.t === "close") {
            const [conn, di] = conns[op.c % conns.length]!;
            h.close(conn);
            if (current[di] === conn) current[di] = null;
          } else {
            const [conn, di] = conns[op.c % conns.length]!;
            const effects = h.input(conn, devs[di]!.deviceId);
            const forwarded = messagesTo(effects, host.conn).filter((m) => m.type === "input.event").length;
            expect(forwarded).toBe(current[di] === conn ? 1 : 0);
          }
        }
      }),
    );
  });
});
