import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { encode, PROTOCOL_VERSION, type Message } from "../../packages/protocol/src";
import { messageOfKindArb } from "../support/arbitraries";
import { Harness } from "../support/relay-harness";

const seedArb = fc.integer({ min: 1, max: 2 ** 31 });
const ALLOWED_LOG_FIELDS = new Set(["event", "conn", "code", "sessionRef"]);
const marker = (n: number) => `zqmark-${n}-qzmark`;

/** Keys whose string values carry user-visible content (labels, feedback text, error text). */
const CONTENT_KEYS = new Set(["label", "text", "message", "path"]);

/** Appends `mk` to content strings; in `input.event` payloads, to every string. */
function inject(value: unknown, mk: string, key = "", all = false): unknown {
  if (typeof value === "string") return all || CONTENT_KEYS.has(key) ? value + mk : value;
  if (Array.isArray(value)) return value.map((v) => inject(v, mk, key, all));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, inject(v, mk, k, all || k === "payload" && key === "")]),
    );
  }
  return value;
}

const frameArb = fc.record({
  msg: fc.oneof(
    messageOfKindArb("layout.set"),
    messageOfKindArb("mode.set"),
    messageOfKindArb("feedback"),
    messageOfKindArb("input.event"),
    messageOfKindArb("layout.rejected"),
  ) as fc.Arbitrary<Message>,
  from: fc.constantFrom("host", "device", "stranger"),
  retarget: fc.boolean(),
  garbage: fc.boolean(),
});

describe("relay logs", () => {
  // Feature: controller-input-modes, Property 24: No payload content in relay logs
  // **Validates: Requirements 17.5**
  it("Property 24: log effects never contain payload markers or secrets and use only allowed fields", () => {
    fc.assert(
      fc.property(
        seedArb,
        fc.array(frameArb, { minLength: 1, maxLength: 12 }),
        (seed, frames) => {
          const h = new Harness({ rateLimitPerSecond: 10_000 }, seed);
          const host = h.createHost();
          const dev = h.joinDevice(host, "dev-1");
          const stranger = h.newConn();
          const secrets = [host.hostCredential, host.pairingToken, dev.reconnectSecret];
          const markers: string[] = [];

          frames.forEach((f, i) => {
            const mk = marker(i);
            markers.push(mk);
            const conn = f.from === "host" ? host.conn : f.from === "device" ? dev.conn : stranger;
            const raw = inject(JSON.parse(encode(f.msg)), mk) as { payload: Record<string, unknown> };
            if (f.retarget) raw.payload.deviceId = dev.deviceId;
            h.raw(conn, f.garbage ? `{"v":${PROTOCOL_VERSION},"type":"layout.set","payload":"${mk}` : JSON.stringify(raw));
          });

          // Also provoke join/reconnect failures carrying markers and secrets in rejected fields.
          const mkJoin = marker(900);
          markers.push(mkJoin);
          h.join(host.sessionId, mkJoin, "dev-2");
          h.reconnectDevice(host.sessionId, dev.deviceId, mkJoin);

          expect(h.logs.length).toBeGreaterThan(0);
          for (const event of h.logs) {
            const text = JSON.stringify(event);
            for (const mk of markers) expect(text).not.toContain(mk);
            for (const s of secrets) expect(text).not.toContain(s);
            expect(text).not.toContain(host.sessionId);
            for (const k of Object.keys(event)) expect(ALLOWED_LOG_FIELDS.has(k)).toBe(true);
          }
        },
      ),
    );
  });
});
