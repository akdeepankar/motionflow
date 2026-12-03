import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { encode, PROTOCOL_VERSION } from "../../packages/protocol/src";
import { Harness, messagesTo } from "../support/relay-harness";

const MAX_FRAME = 1_048_576;

/** Arbitrary frames: random bytes, mutated valid messages, and a few very large frames. */
const frameArb: fc.Arbitrary<Uint8Array> = fc.oneof(
  { weight: 6, arbitrary: fc.uint8Array({ minLength: 0, maxLength: 512 }) },
  {
    weight: 4,
    arbitrary: fc
      .tuple(fc.uint8Array({ minLength: 1, maxLength: 8 }), fc.array(fc.nat(), { maxLength: 6 }))
      .map(([noise, positions]) => {
        const base = new TextEncoder().encode(
          encode({ v: PROTOCOL_VERSION, type: "input.event", payload: { name: "button.fire", payload: {}, timestamp: 1, deviceId: "dev-1" } }),
        );
        const out = base.slice();
        positions.forEach((p, i) => {
          out[p % out.length] = noise[i % noise.length]!;
        });
        return out;
      }),
  },
  {
    weight: 1,
    arbitrary: fc
      .tuple(fc.integer({ min: 16_385, max: MAX_FRAME }), fc.nat(255))
      .map(([n, fill]) => new Uint8Array(n).fill(fill)),
  },
  { weight: 1, arbitrary: fc.constant(new Uint8Array(MAX_FRAME).fill(0x7b)) },
);

describe("relay survival (core layer)", () => {
  // Feature: motionflow-core-session-pairing, Property 21: Relay survival under arbitrary input
  // **Validates: Requirements 9.8**
  it("Property 21: arbitrary frames never throw, never affect other connections, and valid flows still work", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 2 ** 31 }),
        fc.array(fc.tuple(frameArb, fc.boolean()), { minLength: 1, maxLength: 12 }),
        (seed, frames) => {
          const h = new Harness({}, seed);
          const host = h.createHost();
          const dev = h.joinDevice(host, "dev-1");
          const before = h.snapshot();

          const attacker = h.newConn();
          for (const [data, isBinary] of frames) {
            let effects;
            expect(() => {
              effects = h.bytes(attacker, data, isBinary);
            }).not.toThrow();
            // Effects only ever target the sending connection.
            for (const e of effects!) if (e.kind !== "log") expect(e.conn).toBe(attacker);
          }
          // Session state is untouched by garbage.
          expect(h.snapshot()).toBe(before);

          // Valid flows still succeed.
          expect(messagesTo(h.input(dev.conn, "dev-1"), host.conn).map((m) => m.type)).toEqual(["input.event"]);
          const host2 = h.createHost();
          const dev2 = h.joinDevice(host2, "dev-2");
          expect(messagesTo(h.input(dev2.conn, "dev-2"), host2.conn).map((m) => m.type)).toEqual(["input.event"]);
          expect(h.m.activeSessionCount).toBe(2);
        },
      ),
      { numRuns: 100 },
    );
  });

  it("closing and re-opening connections after garbage leaves other sessions intact", () => {
    const h = new Harness();
    const host = h.createHost();
    const dev = h.joinDevice(host, "dev-1");
    const junk = h.newConn();
    h.bytes(junk, new Uint8Array(MAX_FRAME).fill(0xff), true);
    h.close(junk);
    expect(messagesTo(h.input(dev.conn, "dev-1"), host.conn).length).toBe(1);
  });
});
