import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildPairingUrl, parsePairingUrl } from "../../packages/protocol/src/routes";

const b64url = (min: number, max: number) =>
  fc.stringOf(
    fc.constantFrom(..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_".split("")),
    { minLength: min, maxLength: max },
  );
const short = fc.stringOf(fc.constantFrom(..."abcdefghijklmnop0123456789".split("")), {
  minLength: 1,
  maxLength: 8,
});

const baseArb = fc.record({
  scheme: fc.constantFrom("http", "https"),
  host: fc.constantFrom("localhost", "192.168.1.20", "example.com", "ctrl.example.org"),
  port: fc.option(fc.integer({ min: 1024, max: 65535 }), { nil: undefined }),
  path: fc.array(short, { maxLength: 3 }),
  query: fc.array(fc.tuple(short, short), { maxLength: 3 }),
});

describe("pairing URL", () => {
  // Feature: motionflow-core-session-pairing, Property 5: Pairing URL round trip and token placement
  // **Validates: Requirements 4.1, 4.2, 4.3, 4.10**
  it("Property 5: round trips; token only in fragment; base path/query preserved", () => {
    fc.assert(
      fc.property(
        baseArb,
        b64url(8, 32),
        b64url(24, 64),
        b64url(24, 64),
        (b, sessionId, pairingToken, hostCredential) => {
          fc.pre(!pairingToken.includes(hostCredential) && !hostCredential.includes(pairingToken));
          fc.pre(!sessionId.includes(hostCredential) && !hostCredential.includes(sessionId));
          const pathStr = b.path.length ? `/${b.path.join("/")}` : "/";
          const queryStr = b.query.length ? `?${b.query.map(([k, v]) => `${k}=${v}`).join("&")}` : "";
          const base = `${b.scheme}://${b.host}${b.port ? `:${b.port}` : ""}${pathStr}${queryStr}`;

          const built = buildPairingUrl(base, { sessionId, pairingToken });
          expect(parsePairingUrl(built)).toEqual({ sessionId, pairingToken });

          const u = new URL(built);
          const orig = new URL(base);
          expect(u.pathname).toBe(orig.pathname);
          expect(u.search).toBe(orig.search);
          expect(u.origin).toBe(orig.origin);
          expect(u.pathname).not.toContain(pairingToken);
          expect(u.search).not.toContain(pairingToken);
          expect(u.hash).toContain(pairingToken);
          expect(built).not.toContain(hostCredential);
        },
      ),
      { numRuns: 200 },
    );
  });
});
