import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MESSAGE_KINDS, PROTOCOL_VERSION } from "../../packages/protocol/src";
import { messageOfKindArb } from "../support/arbitraries";
import { Harness, closesOf, errorCodes, messagesTo } from "../support/relay-harness";

const seedArb = fc.integer({ min: 1, max: 2 ** 31 });

const NEW_KINDS = ["layout.set", "mode.set", "feedback", "layout.rejected"] as const;
type NewKind = (typeof NEW_KINDS)[number];
const kindArb = fc.constantFrom(...NEW_KINDS);
const isHostKind = (k: NewKind) => k !== "layout.rejected";

type Fault = "payload-null" | "payload-array" | "device-id-number" | "oversize";
const faultArb = fc.constantFrom<Fault>("payload-null", "payload-array", "device-id-number", "oversize");

/** Turns a valid message of a new kind into invalid frame text. */
function breakMessage(message: object, fault: Fault): string {
  const copy = structuredClone(message) as { payload: Record<string, unknown> | null | unknown[] };
  switch (fault) {
    case "payload-null":
      copy.payload = null;
      break;
    case "payload-array":
      copy.payload = [];
      break;
    case "device-id-number":
      (copy.payload as Record<string, unknown>).deviceId = 123;
      break;
    case "oversize":
      (copy.payload as Record<string, unknown>).pad = "x".repeat(16_400);
      break;
  }
  return JSON.stringify(copy);
}

function setup(seed: number) {
  const h = new Harness({}, seed);
  const host = h.createHost();
  const device = h.joinDevice(host, "dev-1");
  const other = h.createHost();
  const otherDevice = h.joinDevice(other, "dev-2");
  return { h, host, device, other, otherDevice };
}

describe("relay validates new kinds before acting", () => {
  // Feature: controller-input-modes, Property 22: Relay validates new kinds before acting
  // **Validates: Requirements 12.5, 17.1, 17.2, 19.4**
  it("rejects invalid or oversize frames of new kinds with invalid_message, forwards nothing and changes no state", () => {
    fc.assert(
      fc.property(
        seedArb,
        kindArb.chain((kind) => fc.tuple(fc.constant(kind), messageOfKindArb(kind))),
        faultArb,
        (seed, [kind, valid], fault) => {
          const { h, host, device } = setup(seed);
          const sender = isHostKind(kind) ? host.conn : device.conn;
          const before = h.snapshot();

          const effects = h.raw(sender, breakMessage(valid, fault));

          // Only the sender hears anything, and only an invalid_message error.
          expect(effects.every((e) => e.kind === "log" || (e.kind === "send" && e.conn === sender))).toBe(true);
          expect(errorCodes(effects, sender)).toEqual(["invalid_message"]);
          expect(messagesTo(effects).filter((m) => m.type !== "session.error")).toEqual([]);
          expect(closesOf(effects)).toEqual([]);
          expect(h.snapshot()).toBe(before);
        },
      ),
    );
  });

  it("counts invalid frames of new kinds toward the invalid-frame limit", () => {
    fc.assert(
      fc.property(seedArb, kindArb, faultArb, (seed, kind, fault) => {
        const { h, host, device } = setup(seed);
        const sender = isHostKind(kind) ? host.conn : device.conn;
        const valid = fc.sample(messageOfKindArb(kind), { numRuns: 1, seed })[0]!;
        const text = breakMessage(valid, fault);
        const limit = h.limits.invalidLimit;
        for (let i = 1; i <= limit + 1; i++) {
          const effects = h.raw(sender, text);
          expect(errorCodes(effects, sender)).toEqual(["invalid_message"]);
          const closes = closesOf(effects, sender);
          if (i <= limit) expect(closes).toEqual([]);
          else expect(closes).toEqual([{ conn: sender, code: 1008 }]);
        }
      }),
    );
  });

  it("answers an undefined type with an error, keeps the connection open and still forwards valid messages", () => {
    const undefinedTypeArb = fc.string({ maxLength: 40 }).filter((t) => !(MESSAGE_KINDS as readonly string[]).includes(t));
    fc.assert(
      fc.property(seedArb, undefinedTypeArb, fc.boolean(), (seed, type, fromHost) => {
        const { h, host, device } = setup(seed);
        const sender = fromHost ? host.conn : device.conn;
        const before = h.snapshot();

        const effects = h.raw(sender, JSON.stringify({ v: PROTOCOL_VERSION, type, payload: {} }));
        expect(errorCodes(effects, sender)).toEqual(["invalid_message"]);
        expect(closesOf(effects)).toEqual([]);
        expect(messagesTo(effects).length).toBe(1);
        expect(h.snapshot()).toBe(before);

        // The connection keeps working: a valid input still reaches the host.
        const next = h.input(device.conn, device.deviceId);
        const forwarded = messagesTo(next, host.conn);
        expect(forwarded).toHaveLength(1);
        expect(forwarded[0]!.type).toBe("input.event");
      }),
    );
  });
});
