import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { decode, encode, PROTOCOL_VERSION, type Message } from "../../packages/protocol/src";
import { inputNameArb, inputPayloadArb } from "../support/arbitraries";
import { Harness, closesOf, errorCodes, messagesTo, type HostInfo, type Joined } from "../support/relay-harness";

const seedArb = fc.integer({ min: 1, max: 2 ** 31 });

const modeArb = fc.option(fc.string({ minLength: 1, maxLength: 64 }), { nil: undefined });

type Draft =
  | { kind: "input"; name: string; payload: Record<string, unknown>; timestamp: number; mode: string | undefined }
  | { kind: "rejected"; path: string; message: string };

const draftArb: fc.Arbitrary<Draft> = fc.oneof(
  fc.record({
    kind: fc.constant("input" as const),
    name: inputNameArb,
    payload: inputPayloadArb,
    timestamp: fc.integer({ min: 0, max: 2 ** 40 }),
    mode: modeArb,
  }),
  fc.record({
    kind: fc.constant("rejected" as const),
    path: fc.string({ maxLength: 100 }),
    message: fc.string({ maxLength: 100 }),
  }),
);

function build(d: Draft, deviceId: string): Message {
  if (d.kind === "rejected") {
    return { v: PROTOCOL_VERSION, type: "layout.rejected", payload: { deviceId, path: d.path, message: d.message } };
  }
  const payload = { name: d.name, payload: d.payload, timestamp: d.timestamp, deviceId } as Record<string, unknown>;
  if (d.mode !== undefined) payload.mode = d.mode;
  return { v: PROTOCOL_VERSION, type: "input.event", payload } as Message;
}

describe("controller message forwarding", () => {
  // Feature: controller-input-modes, Property 23: Relay forwards controller messages unchanged
  // **Validates: Requirements 2.6, 4.9, 11.14, 16.8**
  it("Property 23: registered devices' input.event and layout.rejected reach only their own host, unchanged", () => {
    fc.assert(
      fc.property(
        seedArb,
        fc.integer({ min: 2, max: 5 }),
        fc.array(fc.tuple(fc.nat(1000), draftArb), { minLength: 1, maxLength: 60 }),
        (seed, sessionCount, events) => {
          const h = new Harness({ maxControllersPerSession: 4, rateLimitPerSecond: 10_000 }, seed);
          const hosts: HostInfo[] = [];
          const controllers: { host: HostInfo; dev: Joined }[] = [];
          for (let s = 0; s < sessionCount; s++) {
            const host = h.createHost();
            hosts.push(host);
            for (let d = 0; d < 2; d++) controllers.push({ host, dev: h.joinDevice(host, `s${s}d${d}`) });
          }
          for (const [who, draft] of events) {
            const { host, dev } = controllers[who % controllers.length]!;
            const message = build(draft, dev.deviceId);
            const expected = decode(encode(message));
            expect(expected.ok).toBe(true);
            const effects = h.send(dev.conn, message);
            const sends = effects.filter((e) => e.kind === "send");
            expect(sends).toHaveLength(1);
            const only = sends[0]!;
            expect(only.kind === "send" && only.conn).toBe(host.conn);
            if (only.kind === "send" && expected.ok) expect(only.message).toEqual(expected.message);
            expect(closesOf(effects)).toEqual([]);
          }
        },
      ),
    );
  });

  // Feature: controller-input-modes, Property 23: Relay forwards controller messages unchanged
  // **Validates: Requirements 2.6, 4.9, 11.14, 16.8**
  it("Property 23: a mismatched deviceId is rejected and nothing is forwarded", () => {
    fc.assert(
      fc.property(seedArb, draftArb, fc.string({ minLength: 1, maxLength: 20 }), (seed, draft, wrongId) => {
        const h = new Harness({}, seed);
        const host = h.createHost();
        const dev = h.joinDevice(host, "dev-1");
        const other = h.joinDevice(host, "dev-2");
        const claimed = wrongId === dev.deviceId ? wrongId + "!" : wrongId;
        for (const id of [claimed, other.deviceId]) {
          const effects = h.send(dev.conn, build(draft, id));
          expect(messagesTo(effects, host.conn)).toEqual([]);
          expect(errorCodes(effects, dev.conn)).toEqual(["device_mismatch"]);
          expect(closesOf(effects, dev.conn)).toEqual([]);
        }
      }),
    );
  });
});
