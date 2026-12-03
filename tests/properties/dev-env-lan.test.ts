import fc from "fast-check";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs scripts have no type declarations here
import { parseDevEnv } from "../../scripts/lib/env.mjs";
// @ts-expect-error plain .mjs scripts have no type declarations here
import { isPrivateIPv4, pickLanIPv4 } from "../../scripts/lib/lan.mjs";
import { parseRelayConfig } from "../../services/relay/src/config";

type Choice = { kind: "unset" } | { kind: "empty"; text: string } | { kind: "valid"; text: string } | { kind: "invalid"; text: string };

const choice = (valid: fc.Arbitrary<string>, invalid: fc.Arbitrary<string>): fc.Arbitrary<Choice> =>
  fc.oneof(
    fc.constant({ kind: "unset" } as Choice),
    fc.constantFrom("", "  ").map((text) => ({ kind: "empty", text }) as Choice),
    valid.map((text) => ({ kind: "valid", text }) as Choice),
    invalid.map((text) => ({ kind: "invalid", text }) as Choice),
  );

const portChoice = choice(
  fc.integer({ min: 1, max: 65535 }).map(String),
  fc.constantFrom("0", "65536", "99999", "abc", "-1", "1.5", "80a", "1e3"),
);
const ttlChoice = choice(
  fc.integer({ min: 1, max: 100_000 }).map(String),
  fc.constantFrom("0", "-5", "1.5", "abc", "12s", "1e3"),
);
const graceChoice = choice(
  fc.integer({ min: 1, max: 300 }).map(String),
  fc.constantFrom("0", "301", "-1", "1.5", "abc"),
);
const originChoice = choice(
  fc.constantFrom("http://localhost:5173", "https://192.168.1.2:5174", "http://a.example"),
  fc.constantFrom("not a url", "http://x/path", "example.com", "ftp//x", "http://x/"),
);
const tlsChoice = choice(fc.constantFrom("0", "1"), fc.constantFrom("2", "yes", "true"));

describe("environment parsing", () => {
  // Feature: motionflow-core-session-pairing, Property 28: Environment parsing
  // **Validates: Requirements 11.9, 11.10**
  it("Property 28: defaults for unset/empty, accepts valid values, names variable and value for invalid ones", () => {
    const vars = {
      RELAY_PORT: portChoice,
      CONTROLLER_PORT: portChoice,
      DEMO_PORT: portChoice,
      PAIRING_TTL_SECONDS: ttlChoice,
      SESSION_TTL_SECONDS: ttlChoice,
      HOST_GRACE_SECONDS: graceChoice,
      ALLOWED_ORIGINS: originChoice,
      DEV_TLS: tlsChoice,
    };
    fc.assert(
      fc.property(fc.record(vars), (choices) => {
        const env: Record<string, string> = {};
        for (const [name, c] of Object.entries(choices) as [string, Choice][]) {
          if (c.kind !== "unset") env[name] = c.text;
        }
        const result = parseDevEnv(env, { parseRelayConfig });
        const invalid = (Object.entries(choices) as [string, Choice][]).filter(([, c]) => c.kind === "invalid");

        if (invalid.length > 0) {
          expect(result.ok).toBe(false);
          for (const [name, c] of invalid) {
            expect(result.errors.some((e: any) => e.variable === name && e.value === c.text.trim())).toBe(true);
          }
          expect("config" in result).toBe(false);
          return;
        }

        expect(result.ok).toBe(true);
        const { relay, controllerPort, demoPort } = result.config;
        const val = (name: string, def: number): number => {
          const c = (choices as Record<string, Choice>)[name]!;
          return c.kind === "valid" ? Number(c.text) : def;
        };
        expect(relay.port).toBe(val("RELAY_PORT", 8787));
        expect(controllerPort).toBe(val("CONTROLLER_PORT", 5173));
        expect(demoPort).toBe(val("DEMO_PORT", 5174));
        expect(relay.limits.pairingTtlMs).toBe(val("PAIRING_TTL_SECONDS", 120) * 1000);
        expect(relay.limits.sessionTtlMs).toBe(val("SESSION_TTL_SECONDS", 1800) * 1000);
        expect(relay.limits.hostGraceMs).toBe(val("HOST_GRACE_SECONDS", 30) * 1000);
        const origins = choices.ALLOWED_ORIGINS;
        expect(relay.allowedOrigins).toEqual(origins.kind === "valid" ? [origins.text] : []);
        const tls = choices.DEV_TLS;
        expect(relay.tlsMode).toBe(tls.kind === "valid" ? (tls.text === "1" ? "on" : "off") : "auto");
      }),
    );
  });

  it("uses documented defaults for an empty environment", () => {
    const r = parseDevEnv({}, { parseRelayConfig });
    expect(r.ok).toBe(true);
    expect(r.config.relay.host).toBe("0.0.0.0");
    expect(r.config.relay.port).toBe(8787);
    expect(r.config.controllerPort).toBe(5173);
    expect(r.config.demoPort).toBe(5174);
    expect(r.config.relay.limits.maxSessions).toBe(1000);
    expect(r.config.relay.limits.maxControllersPerSession).toBe(4);
    expect(r.config.relay.limits.rateLimitPerSecond).toBe(60);
    expect(r.config.relay.maxFrameBytes).toBe(1_048_576);
    expect(r.config.relay.sweepIntervalMs).toBe(250);
  });
});

const EXCLUDED = ["docker", "br-", "bridge", "veth", "utun", "vmnet"];
const ifaceName = fc.constantFrom("en0", "eth0", "wlan0", "Wi-Fi", "docker0", "br-1a2b", "bridge0", "veth12", "utun3", "vmnet8", "lo0");
const ipv4 = fc.oneof(
  fc.tuple(fc.constant(10), fc.nat(255), fc.nat(255), fc.nat(255)),
  fc.tuple(fc.constant(172), fc.integer({ min: 0, max: 40 }), fc.nat(255), fc.nat(255)),
  fc.tuple(fc.constant(192), fc.constantFrom(168, 0, 1), fc.nat(255), fc.nat(255)),
  fc.tuple(fc.integer({ min: 1, max: 223 }), fc.nat(255), fc.nat(255), fc.nat(255)),
  fc.constant([169, 254, 1, 1]),
  fc.constant([127, 0, 0, 1]),
).map((p) => p.join("."));
const addrArb = fc.oneof(
  fc.record({ address: ipv4, family: fc.constantFrom("IPv4", 4), internal: fc.boolean() }),
  fc.record({ address: fc.constantFrom("fe80::1", "::1", "fd00::5"), family: fc.constantFrom("IPv6", 6), internal: fc.boolean() }),
);
const interfacesArb = fc
  .array(fc.tuple(ifaceName, fc.array(addrArb, { maxLength: 3 })), { maxLength: 8 })
  .map((entries) => Object.fromEntries(entries));

describe("LAN address selection", () => {
  // Feature: motionflow-core-session-pairing, Property 29: LAN address selection
  // **Validates: Requirements 11.7, 11.8**
  it("Property 29: returns the first qualifying private IPv4, or undefined when none qualifies", () => {
    fc.assert(
      fc.property(interfacesArb, (interfaces) => {
        const qualifying: string[] = [];
        for (const [name, addrs] of Object.entries(interfaces)) {
          if (EXCLUDED.some((p) => name.startsWith(p))) continue;
          for (const a of addrs) {
            const v4 = a.family === "IPv4" || a.family === 4;
            if (!v4 || a.internal) continue;
            const [o1, o2] = a.address.split(".").map(Number) as [number, number];
            if (o1 === 10 || (o1 === 172 && o2 >= 16 && o2 <= 31) || (o1 === 192 && o2 === 168)) qualifying.push(a.address);
          }
        }
        const picked = pickLanIPv4(interfaces);
        expect(picked).toBe(qualifying[0]);
        if (picked !== undefined) expect(isPrivateIPv4(picked)).toBe(true);
      }),
    );
  });

  it("returns undefined for no interfaces", () => {
    expect(pickLanIPv4({})).toBeUndefined();
  });
});
