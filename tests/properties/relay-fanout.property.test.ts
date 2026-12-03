import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { decode, encode, type Message } from "../../packages/protocol/src";
import { messageOfKindArb } from "../support/arbitraries";
import { Harness, errorCodes, type HostInfo, type Joined } from "../support/relay-harness";

const seedArb = fc.integer({ min: 1, max: 2 ** 31 });

type HostFrame = Extract<Message, { type: "layout.set" | "mode.set" | "feedback" }>;

const hostFrameArb: fc.Arbitrary<HostFrame> = fc.oneof(
  messageOfKindArb("layout.set"),
  messageOfKindArb("mode.set"),
  messageOfKindArb("feedback"),
) as fc.Arbitrary<HostFrame>;

/** Replaces the frame's deviceId (removes it when `deviceId` is undefined). */
function withTarget(frame: HostFrame, deviceId: string | undefined): HostFrame {
  const { deviceId: _drop, ...rest } = frame.payload as Record<string, unknown>;
  const payload = deviceId === undefined ? rest : { ...rest, deviceId };
  return { ...frame, payload } as unknown as HostFrame;
}

interface World {
  h: Harness;
  hosts: HostInfo[];
  devices: { host: number; dev: Joined; connected: boolean }[];
}

function buildWorld(seed: number, sessions: number[], disconnectMask: boolean[], rateLimit = 10_000): World {
  const h = new Harness({ maxControllersPerSession: 4, rateLimitPerSecond: rateLimit }, seed);
  const hosts: HostInfo[] = [];
  const devices: World["devices"] = [];
  sessions.forEach((count, s) => {
    const host = h.createHost();
    hosts.push(host);
    for (let d = 0; d < count; d++) {
      h.clock.advance(1001); // keep setup traffic under small rate limits
      devices.push({ host: s, dev: h.joinDevice(host, `s${s}d${d}`), connected: true });
    }
  });
  devices.forEach((entry, i) => {
    if (disconnectMask[i % Math.max(1, disconnectMask.length)]) {
      h.close(entry.dev.conn);
      entry.connected = false;
    }
  });
  return { h, hosts, devices };
}

describe("relay host fan-out", () => {
  // Feature: controller-input-modes, Property 20: Relay host fan-out
  // **Validates: Requirements 2.1, 2.8, 12.2, 12.3, 12.4, 12.10, 12.11**
  it("Property 20: host frames reach exactly the targeted or all connected devices of that session, unchanged", () => {
    fc.assert(
      fc.property(
        seedArb,
        fc.array(fc.integer({ min: 0, max: 4 }), { minLength: 1, maxLength: 5 }),
        fc.array(fc.boolean(), { minLength: 1, maxLength: 20 }),
        hostFrameArb,
        fc.nat(1000),
        fc.nat(1000),
        fc.boolean(),
        (seed, sessions, mask, frame, hostPick, devPick, targeted) => {
          const w = buildWorld(seed, sessions, mask);
          const hostIdx = hostPick % w.hosts.length;
          const host = w.hosts[hostIdx]!;
          const own = w.devices.filter((d) => d.host === hostIdx);
          const target = targeted && own.length > 0 ? own[devPick % own.length]! : null;

          const outgoing = withTarget(frame, target?.dev.deviceId);
          const effects = w.h.send(host.conn, outgoing);
          const expected = decode(encode(outgoing));
          expect(expected.ok).toBe(true);
          if (!expected.ok) return;

          const sends = effects.filter((e) => e.kind === "send");
          if (target !== null && !target.connected) {
            // A targeted, disconnected device gives one error to the host and nothing else.
            expect(sends.map((e) => (e.kind === "send" ? e.conn : ""))).toEqual([host.conn]);
            expect(errorCodes(effects, host.conn)).toEqual(["device_mismatch"]);
            return;
          }

          const wantedConns =
            target !== null
              ? [target.dev.conn]
              : own.filter((d) => d.connected).map((d) => d.dev.conn);
          expect(sends.map((e) => (e.kind === "send" ? e.conn : ""))).toEqual(wantedConns);
          for (const e of sends) if (e.kind === "send") expect(e.message).toEqual(expected.message);
          // No close effects, no errors; zero connected devices means no effects at all.
          expect(effects.filter((e) => e.kind === "close")).toEqual([]);
          expect(errorCodes(effects)).toEqual([]);
          if (wantedConns.length === 0) expect(effects.filter((e) => e.kind !== "log")).toEqual([]);
        },
      ),
    );
  });

  // Feature: controller-input-modes, Property 20: Relay host fan-out (rate limit counts frames, not recipients)
  // **Validates: Requirements 12.11**
  it("Property 20: one host frame counts once toward the rate limit regardless of recipients", () => {
    fc.assert(
      fc.property(
        seedArb,
        fc.integer({ min: 1, max: 4 }),
        fc.integer({ min: 1, max: 12 }),
        hostFrameArb,
        (seed, deviceCount, limit, frame) => {
          const w = buildWorld(seed, [deviceCount], [false], limit);
          w.h.clock.advance(1001); // setup traffic leaves the rate window
          const host = w.hosts[0]!;
          const outgoing = withTarget(frame, undefined);
          for (let i = 0; i < limit; i++) {
            const effects = w.h.send(host.conn, outgoing);
            expect(errorCodes(effects)).toEqual([]);
            expect(effects.filter((e) => e.kind === "send").length).toBe(deviceCount);
          }
          const over = w.h.send(host.conn, outgoing);
          expect(errorCodes(over, host.conn)).toEqual(["rate_limited"]);
          expect(over.filter((e) => e.kind === "send" && e.conn !== host.conn)).toEqual([]);
        },
      ),
    );
  });
});
