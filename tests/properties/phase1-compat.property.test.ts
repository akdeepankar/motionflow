import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { decode, encode, type Message } from "../../packages/protocol/src/index";
import { messageOfKindArb } from "../support/arbitraries";

const PHASE1_KINDS = [
  "session.create",
  "session.created",
  "session.join",
  "session.joined",
  "session.reconnect",
  "session.error",
  "device.connected",
  "device.disconnected",
  "input.event",
  "ping",
  "pong",
] as const;

/** A Phase 1 message: one of the original kinds, and an `input.event` without `mode`. */
const phase1MessageArb: fc.Arbitrary<Message> = fc
  .oneof(...PHASE1_KINDS.map((k) => messageOfKindArb(k) as fc.Arbitrary<Message>))
  .map((m) => {
    if (m.type !== "input.event") return m;
    const { mode: _mode, ...payload } = m.payload;
    return { ...m, payload } as Message;
  });

describe("controller-input-modes Phase 1 compatibility", () => {
  // Feature: controller-input-modes, Property 35: Phase 1 messages stay valid
  // **Validates: Requirements 19.3**
  it("Property 35: Phase 1 messages decode and round trip unchanged", () => {
    fc.assert(
      fc.property(phase1MessageArb, (message) => {
        if (message.type === "input.event") expect("mode" in message.payload).toBe(false);
        const result = decode(encode(message));
        expect(result.ok).toBe(true);
        if (result.ok) {
          expect(result.message).toEqual(message);
          expect(encode(result.message)).toBe(encode(message));
        }
      }),
    );
  });
});
