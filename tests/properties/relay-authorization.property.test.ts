import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Message } from "../../packages/protocol/src";
import { deviceIdArb, messageOfKindArb } from "../support/arbitraries";
import { Harness, closesOf, errorCodes } from "../support/relay-harness";

const seedArb = fc.integer({ min: 1, max: 2 ** 31 });
const hostKindArb = fc.constantFrom("layout.set", "mode.set", "feedback" as const);

type HostKind = "layout.set" | "mode.set" | "feedback";
const hostMessageArb: fc.Arbitrary<Message> = hostKindArb.chain(
  (k) => messageOfKindArb(k as HostKind) as fc.Arbitrary<Message>,
);

/** Replaces the target deviceId of a host-bound message. */
function withTarget(message: Message, deviceId: string | undefined): Message {
  const payload = { ...(message.payload as Record<string, unknown>) };
  if (deviceId === undefined) delete payload.deviceId;
  else payload.deviceId = deviceId;
  return { ...message, payload } as Message;
}

describe("relay authorization for host-originated messages", () => {
  // Feature: controller-input-modes, Property 21: Relay rejects non-hosts and unknown targets
  // **Validates: Requirements 2.9, 12.6, 12.7**
  describe("Property 21", () => {
    it("answers unjoined, controller and foreign-host senders with unauthorized and forwards nothing", () => {
      fc.assert(
        fc.property(
          seedArb,
          hostMessageArb,
          fc.constantFrom("unjoined", "controller", "other-host"),
          fc.boolean(),
          (seed, message, senderKind, targetsKnownDevice) => {
            const h = new Harness({}, seed);
            const host = h.createHost();
            const dev = h.joinDevice(host, "dev-1");
            const otherHost = h.createHost();
            const sender =
              senderKind === "controller"
                ? dev.conn
                : senderKind === "other-host"
                  ? otherHost.conn
                  : h.newConn();
            const msg = withTarget(message, targetsKnownDevice ? dev.deviceId : undefined);
            const before = h.snapshot();
            const effects = h.send(sender, msg);

            if (senderKind === "other-host") {
              // Another session's host owns only its own session (which has no devices):
              // nothing reaches this session's host or devices.
              expect(effects.some((e) => e.kind === "send" && (e.conn === dev.conn || e.conn === host.conn))).toBe(false);
              expect(effects.filter((e) => e.kind === "send").length).toBeLessThanOrEqual(1);
              expect(closesOf(effects)).toEqual([]);
              // Another session's host addressing a device it does not own gets device_mismatch.
              if (targetsKnownDevice) expect(errorCodes(effects, sender)).toEqual(["device_mismatch"]);
              expect(h.snapshot()).toBe(before);
              return;
            }
            expect(errorCodes(effects, sender)).toEqual(["unauthorized"]);
            // The only effects are to the sender: no forwarding to any other connection.
            for (const e of effects) {
              if (e.kind === "send") expect(e.conn).toBe(sender);
            }
            expect(effects.filter((e) => e.kind === "send")).toHaveLength(1);
            expect(closesOf(effects)).toEqual([]);
            expect(h.snapshot()).toBe(before);
          },
        ),
      );
    });

    it("answers a host frame for a device without an open connection with device_mismatch and forwards nothing", () => {
      fc.assert(
        fc.property(
          seedArb,
          hostMessageArb,
          deviceIdArb.filter((d) => d !== "dev-1" && d !== "dev-2"),
          fc.constantFrom("never-joined", "disconnected"),
          (seed, message, unknownId, mode) => {
            const h = new Harness({}, seed);
            const host = h.createHost();
            const dev = h.joinDevice(host, "dev-1");
            const gone = h.joinDevice(host, "dev-2");
            h.close(gone.conn);
            const target = mode === "disconnected" ? gone.deviceId : unknownId;
            const effects = h.send(host.conn, withTarget(message, target));

            expect(errorCodes(effects, host.conn)).toEqual(["device_mismatch"]);
            expect(effects.filter((e) => e.kind === "send")).toHaveLength(1);
            expect(effects.some((e) => e.kind === "send" && e.conn === dev.conn)).toBe(false);
            expect(effects.some((e) => e.kind === "send" && e.conn === gone.conn)).toBe(false);
            expect(closesOf(effects)).toEqual([]);
          },
        ),
      );
    });
  });
});
