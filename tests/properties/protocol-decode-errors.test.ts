// Property tests for decode error classification and input.event constraints.
// Validates: Requirements 2.3, 2.5, 2.6, 2.7, 2.8, 2.9
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { decode } from "../../packages/protocol/src/codec";
import {
  MAX_INPUT_PAYLOAD_BYTES,
  MAX_MESSAGE_BYTES,
  MAX_TIMESTAMP,
  MESSAGE_KINDS,
} from "../../packages/protocol/src/schemas";

const RUNS = { numRuns: 100 };
const enc = new TextEncoder();
const bytesOf = (s: string): number => enc.encode(s).length;

// ---------------------------------------------------------------------------
// Local generators
// ---------------------------------------------------------------------------

/** Characters of 1, 2, 3 and 4 UTF-8 bytes. */
const MIXED_CHARS = ["a", "z", "é", "€", "😀"] as const;

/** Small JSON-safe value (keeps generated messages far below the size limit). */
const smallJson: fc.Arbitrary<unknown> = fc.jsonValue({ maxDepth: 2 });

/** Builds a valid `ping` text with an extra string key and space padding to exactly `target` bytes. */
function paddedPing(padChars: string[], target: number, spacesBefore: number): string {
  const base = JSON.stringify({ v: 1, type: "ping", payload: { ts: 1 }, pad: padChars.join("") });
  const fill = target - bytesOf(base);
  if (fill < 0) throw new Error("padding too large");
  const before = Math.min(spacesBefore, fill);
  return " ".repeat(before) + base + " ".repeat(fill - before);
}

const padArb = fc.array(fc.constantFrom(...MIXED_CHARS), { maxLength: 3000 });

// ---------------------------------------------------------------------------
// Property 3: Decode error classification
// ---------------------------------------------------------------------------

describe("Property 3: Decode error classification", () => {
  // Feature: motionflow-core-session-pairing, Property 3: Decode error classification
  it("text longer than 16384 UTF-8 bytes yields message_too_large before parsing", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...MIXED_CHARS),
        fc.integer({ min: 0, max: 4000 }),
        (ch, extra) => {
          // Smallest repeat count that exceeds the limit, plus a random surplus.
          const unit = bytesOf(ch);
          const count = Math.floor(MAX_MESSAGE_BYTES / unit) + 1 + extra;
          const text = ch.repeat(count); // not JSON: proves the size check runs first
          const bytes = bytesOf(text);
          expect(bytes).toBeGreaterThan(MAX_MESSAGE_BYTES);
          const r = decode(text);
          expect(r).toEqual({ ok: false, error: { code: "message_too_large", bytes } });
        },
      ),
      RUNS,
    );
  });

  // Feature: motionflow-core-session-pairing, Property 3: Decode error classification
  it("a valid message of exactly 16384 bytes is parsed and accepted; one more byte is too large", () => {
    fc.assert(
      fc.property(padArb, fc.nat({ max: 20000 }), (pad, spacesBefore) => {
        const exact = paddedPing(pad, MAX_MESSAGE_BYTES, spacesBefore);
        expect(bytesOf(exact)).toBe(MAX_MESSAGE_BYTES);
        const ok = decode(exact);
        expect(ok.ok).toBe(true);
        if (ok.ok) expect(ok.message.type).toBe("ping");

        const over = exact + " ";
        expect(bytesOf(over)).toBe(MAX_MESSAGE_BYTES + 1);
        const bad = decode(over);
        expect(bad).toEqual({
          ok: false,
          error: { code: "message_too_large", bytes: MAX_MESSAGE_BYTES + 1 },
        });
      }),
      RUNS,
    );
  });

  // Feature: motionflow-core-session-pairing, Property 3: Decode error classification
  it("non-JSON text of exactly 16384 bytes reaches parsing and yields invalid_json", () => {
    fc.assert(
      fc.property(fc.constantFrom(...MIXED_CHARS), (ch) => {
        const unit = bytesOf(ch);
        // "{" + filler + ad-hoc padding of "a" to hit 16384 exactly.
        const fillerCount = Math.floor((MAX_MESSAGE_BYTES - 1) / unit);
        const filler = "{" + ch.repeat(fillerCount);
        const text = filler + "a".repeat(MAX_MESSAGE_BYTES - bytesOf(filler));
        expect(bytesOf(text)).toBe(MAX_MESSAGE_BYTES);
        expect(decode(text)).toEqual({ ok: false, error: { code: "invalid_json" } });
      }),
      RUNS,
    );
  });

  // Feature: motionflow-core-session-pairing, Property 3: Decode error classification
  it("text that is not valid JSON yields invalid_json", () => {
    const notJson = fc
      .string({ maxLength: 200 })
      .filter((s) => {
        try {
          JSON.parse(s);
          return false;
        } catch {
          return true;
        }
      });
    fc.assert(
      fc.property(fc.oneof(notJson, fc.constantFrom("", "{", "}", "{'v':1}", "undefined", "{\"v\":1,")), (text) => {
        expect(decode(text)).toEqual({ ok: false, error: { code: "invalid_json" } });
      }),
      RUNS,
    );
  });

  // Feature: motionflow-core-session-pairing, Property 3: Decode error classification
  it("an object with integer v other than 1 yields unsupported_version regardless of other fields", () => {
    const otherFields = fc.dictionary(
      fc.string({ maxLength: 12 }).filter((k) => k !== "v"),
      smallJson,
      { maxKeys: 6 },
    );
    const version = fc
      .oneof(
        fc.integer(),
        fc.constantFrom(0, 2, -1, 1000, Number.MAX_SAFE_INTEGER, Number.MIN_SAFE_INTEGER),
      )
      .filter((n) => n !== 1);
    fc.assert(
      fc.property(version, otherFields, (v, rest) => {
        // `__proto__` keys would be dropped by JSON.stringify of a plain assignment; use defineProperty-safe spread.
        const obj = { ...rest, v };
        const text = JSON.stringify(obj);
        fc.pre(bytesOf(text) <= MAX_MESSAGE_BYTES);
        expect(decode(text)).toEqual({ ok: false, error: { code: "unsupported_version", version: v } });
      }),
      RUNS,
    );
  });

  // Feature: motionflow-core-session-pairing, Property 3: Decode error classification
  it("a version-1 object with an unknown type yields invalid_message with path `type`", () => {
    const unknownType = fc
      .oneof(
        fc.string({ maxLength: 30 }),
        fc.constantFrom("session", "input", "input.event ", "INPUT.EVENT", "", "motion.tilt"),
        smallJson,
      )
      .filter((t) => !(MESSAGE_KINDS as readonly unknown[]).includes(t));
    const rest = fc.dictionary(
      fc.string({ maxLength: 10 }).filter((k) => k !== "v" && k !== "type"),
      smallJson,
      { maxKeys: 4 },
    );
    fc.assert(
      fc.property(unknownType, rest, (type, extra) => {
        const text = JSON.stringify({ ...extra, v: 1, type });
        const r = decode(text);
        expect(r.ok).toBe(false);
        if (!r.ok) {
          expect(r.error.code).toBe("invalid_message");
          if (r.error.code === "invalid_message") {
            expect(r.error.issues.map((i) => i.path)).toContain("type");
          }
        }
      }),
      RUNS,
    );
  });

  // Valid base messages with the paths of their required fields.
  const bases: { msg: Record<string, unknown>; paths: string[][] }[] = [
    {
      msg: { v: 1, type: "session.join", payload: { sessionId: "s1", pairingToken: "t1", deviceId: "d1" } },
      paths: [["payload", "sessionId"], ["payload", "pairingToken"], ["payload", "deviceId"], ["payload"]],
    },
    {
      msg: {
        v: 1,
        type: "session.created",
        payload: { sessionId: "s1", hostCredential: "h1", pairingToken: "t1", pairingExpiresAt: 123 },
      },
      paths: [["payload", "sessionId"], ["payload", "hostCredential"], ["payload", "pairingToken"], ["payload", "pairingExpiresAt"]],
    },
    {
      msg: { v: 1, type: "session.error", payload: { code: "unauthorized" } },
      paths: [["payload", "code"]],
    },
    {
      msg: { v: 1, type: "device.connected", payload: { deviceId: "d1" } },
      paths: [["payload", "deviceId"]],
    },
    {
      msg: { v: 1, type: "ping", payload: { ts: 5 } },
      paths: [["payload", "ts"]],
    },
    {
      msg: {
        v: 1,
        type: "input.event",
        payload: { name: "button.fire", payload: {}, timestamp: 10, deviceId: "d1" },
      },
      paths: [
        ["payload", "name"],
        ["payload", "payload"],
        ["payload", "timestamp"],
        ["payload", "deviceId"],
      ],
    },
  ];

  // Feature: motionflow-core-session-pairing, Property 3: Decode error classification
  it("a valid message with one field corrupted yields invalid_message including that field's path", () => {
    // None of these is valid for any field above (strings, numbers, enums, records).
    const corruption = fc.constantFrom<unknown>(null, true, [], [1, 2], "__remove__");
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: bases.length - 1 }),
        fc.nat(),
        corruption,
        (bi, pi, bad) => {
          const base = bases[bi]!;
          const path = base.paths[pi % base.paths.length]!;
          const copy = structuredClone(base.msg) as Record<string, any>;
          let parent = copy;
          for (const k of path.slice(0, -1)) parent = parent[k];
          const last = path[path.length - 1]!;
          if (bad === "__remove__") delete parent[last];
          else parent[last] = bad;

          const r = decode(JSON.stringify(copy));
          expect(r.ok).toBe(false);
          if (!r.ok) {
            expect(r.error.code).toBe("invalid_message");
            if (r.error.code === "invalid_message") {
              expect(r.error.issues.map((i) => i.path)).toContain(path.join("."));
            }
          }
        },
      ),
      RUNS,
    );
  });

  // Feature: motionflow-core-session-pairing, Property 3: Decode error classification
  it("each uncorrupted base message decodes successfully (control)", () => {
    for (const b of bases) expect(decode(JSON.stringify(b.msg)).ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Property 4: input.event field constraints
// ---------------------------------------------------------------------------

const NAME_RE = /^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)*$/;

const nameOk = (n: unknown): boolean =>
  typeof n === "string" && n.length >= 1 && n.length <= 64 && NAME_RE.test(n);

const deviceIdOk = (d: unknown): boolean => typeof d === "string" && d.length >= 1 && d.length <= 64;

const timestampOk = (t: unknown): boolean =>
  typeof t === "number" && Number.isInteger(t) && t >= 0 && t <= MAX_TIMESTAMP;

const payloadOk = (p: unknown): boolean =>
  typeof p === "object" &&
  p !== null &&
  !Array.isArray(p) &&
  bytesOf(JSON.stringify(p)) <= MAX_INPUT_PAYLOAD_BYTES;

const ASCII = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._- /:";
const asciiChar = fc.constantFrom(...ASCII.split(""));

/** A valid name of exactly `len` characters ("a" and "a.a" segments). */
function nameOfLength(len: number): string {
  let s = "";
  while (s.length < len) s += s.length % 2 === 1 && s.length + 1 < len ? "." : "a";
  return s.slice(0, len);
}

const nameArb: fc.Arbitrary<unknown> = fc.oneof(
  // boundary lengths
  fc.constantFrom(0, 1, 64, 65).map((n) => nameOfLength(n)),
  // pattern violations of otherwise plausible names
  fc.constantFrom(
    "A", "Button.fire", "1a", "a.", ".a", "a..b", "a-b", "a b", "a_b", "a.1b", "a.B", "é", "button.fire\n",
    "button.fire", "a", "a.b.c", "a1.b2", "joystick.move", "motion.tilt",
  ),
  // arbitrary valid names
  fc
    .array(
      fc
        .tuple(fc.constantFrom(..."abcdefghij".split("")), fc.array(fc.constantFrom(..."abz019".split("")), { maxLength: 6 }))
        .map(([h, t]) => h + t.join("")),
      { minLength: 1, maxLength: 6 },
    )
    .map((segs) => segs.join(".")),
  // arbitrary text
  fc.array(asciiChar, { maxLength: 70 }).map((c) => c.join("")),
  // wrong types
  fc.constantFrom<unknown>(null, 5, true, [], {}),
);

/** Payload whose JSON encoding is exactly `size` bytes (size >= 8). */
function payloadOfSize(size: number, multibyte: boolean): Record<string, string> {
  const n = size - 8; // {"k":""} is 8 bytes
  const value = multibyte ? "é".repeat(Math.floor(n / 2)) + "x".repeat(n % 2) : "x".repeat(n);
  return { k: value };
}

const payloadArb: fc.Arbitrary<unknown> = fc.oneof(
  fc
    .tuple(fc.constantFrom(8191, 8192, 8193), fc.boolean())
    .map(([size, mb]) => payloadOfSize(size, mb)),
  fc.tuple(fc.integer({ min: 8, max: 9000 }), fc.boolean()).map(([size, mb]) => payloadOfSize(size, mb)),
  fc.constantFrom<unknown>({}, { a: 1 }, { nested: { list: [1, "two", null, true] } }),
  fc.dictionary(fc.string({ maxLength: 8 }), smallJson, { maxKeys: 5 }),
  fc.constantFrom<unknown>(null, [], [1], "text", 7, true),
);

const timestampArb: fc.Arbitrary<unknown> = fc.oneof(
  fc.constantFrom<unknown>(-1, 0, 1, MAX_TIMESTAMP - 1, MAX_TIMESTAMP, MAX_TIMESTAMP + 1, 1.5, -0.5, 0.1, null, "10", true),
  fc.integer({ min: -1000, max: 2_000_000_000_000 }),
  fc.double({ noNaN: true, noDefaultInfinity: true }),
  fc.integer({ min: 0, max: MAX_TIMESTAMP }),
);

const deviceIdArb: fc.Arbitrary<unknown> = fc.oneof(
  fc.constantFrom(0, 1, 64, 65).map((n) => "d".repeat(n)),
  fc.array(asciiChar, { maxLength: 70 }).map((c) => c.join("")),
  fc.constantFrom<unknown>(null, 5, [], {}),
);

describe("Property 4: input.event field constraints", () => {
  // Feature: motionflow-core-session-pairing, Property 4: input.event field constraints
  it("decodes successfully if and only if every Req 2.3 constraint holds", () => {
    fc.assert(
      fc.property(nameArb, payloadArb, timestampArb, deviceIdArb, (name, payload, timestamp, deviceId) => {
        const text = JSON.stringify({ v: 1, type: "input.event", payload: { name, payload, timestamp, deviceId } });
        // Whole message must stay within the frame limit so only field rules decide the outcome.
        fc.pre(bytesOf(text) <= MAX_MESSAGE_BYTES);

        // JSON round trip: e.g. -0 and non-finite values change when serialised.
        const sent = JSON.parse(text).payload as Record<string, unknown>;
        const expected =
          nameOk(sent.name) && payloadOk(sent.payload) && timestampOk(sent.timestamp) && deviceIdOk(sent.deviceId);

        const r = decode(text);
        expect(r.ok).toBe(expected);
        if (r.ok) {
          expect(r.message.type).toBe("input.event");
          if (r.message.type === "input.event") {
            expect(r.message.payload).toEqual(sent);
          }
        } else {
          expect(r.error.code).toBe("invalid_message");
        }
      }),
      { numRuns: 300 },
    );
  });

  // Feature: motionflow-core-session-pairing, Property 4: input.event field constraints
  it("accepts and rejects each boundary value exactly as specified", () => {
    const valid = { name: "button.fire", payload: {}, timestamp: 0, deviceId: "d" };
    const run = (over: Record<string, unknown>) =>
      decode(JSON.stringify({ v: 1, type: "input.event", payload: { ...valid, ...over } })).ok;

    expect(run({})).toBe(true);
    // name
    expect(run({ name: nameOfLength(0) })).toBe(false);
    expect(run({ name: nameOfLength(1) })).toBe(true);
    expect(run({ name: nameOfLength(64) })).toBe(true);
    expect(run({ name: nameOfLength(65) })).toBe(false);
    // payload bytes
    expect(run({ payload: payloadOfSize(8191, false) })).toBe(true);
    expect(run({ payload: payloadOfSize(8192, false) })).toBe(true);
    expect(run({ payload: payloadOfSize(8193, false) })).toBe(false);
    expect(run({ payload: payloadOfSize(8192, true) })).toBe(true);
    expect(run({ payload: payloadOfSize(8193, true) })).toBe(false);
    // timestamp
    expect(run({ timestamp: -1 })).toBe(false);
    expect(run({ timestamp: 0 })).toBe(true);
    expect(run({ timestamp: MAX_TIMESTAMP })).toBe(true);
    expect(run({ timestamp: MAX_TIMESTAMP + 1 })).toBe(false);
    expect(run({ timestamp: 1.5 })).toBe(false);
    // deviceId
    expect(run({ deviceId: "" })).toBe(false);
    expect(run({ deviceId: "d" })).toBe(true);
    expect(run({ deviceId: "d".repeat(64) })).toBe(true);
    expect(run({ deviceId: "d".repeat(65) })).toBe(false);
  });
});
