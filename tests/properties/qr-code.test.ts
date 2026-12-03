import fc from "fast-check";
import QRCode from "qrcode";
import { describe, expect, it } from "vitest";
import { qrSvg } from "../../packages/core/src/qr";
import { buildPairingUrl } from "../../packages/protocol/src/routes";

const b64url = (min: number, max: number) =>
  fc.stringOf(
    fc.constantFrom(..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_".split("")),
    { minLength: min, maxLength: max },
  );

const pairingUrlArb = fc
  .tuple(
    fc.constantFrom("http://localhost:5173/", "https://192.168.1.20:5174/c", "https://example.com/app?x=1"),
    b64url(8, 32),
    b64url(24, 64),
  )
  .map(([base, sessionId, pairingToken]) => buildPairingUrl(base, { sessionId, pairingToken }));

function darkCellsFromSvg(svg: string, margin: number): Set<string> {
  const d = /<path d="([^"]*)"/.exec(svg)?.[1] ?? "";
  const cells = new Set<string>();
  for (const m of d.matchAll(/M(\d+) (\d+)h1v1h-1z/g)) {
    cells.add(`${Number(m[1]) - margin},${Number(m[2]) - margin}`);
  }
  return cells;
}

describe("QR code", () => {
  // Feature: motionflow-core-session-pairing, Property 6: QR code carries the Pairing_URL
  // **Validates: Requirements 4.4**
  it("Property 6: symbol data equals the URL's UTF-8 bytes and the SVG matches the module matrix", () => {
    fc.assert(
      fc.property(pairingUrlArb, fc.constantFrom<"M" | "Q">("M", "Q"), (url, ecc) => {
        const symbol = QRCode.create(url, { errorCorrectionLevel: ecc });

        const bytes = new TextEncoder().encode(url);
        const segmentBytes = symbol.segments.flatMap((s) => {
          const data = s.data as unknown;
          return typeof data === "string"
            ? Array.from(new TextEncoder().encode(data))
            : Array.from(data as ArrayLike<number>);
        });
        expect(Uint8Array.from(segmentBytes)).toEqual(bytes);

        const svg = qrSvg(url, { ecc });
        expect((svg.match(/<path /g) ?? []).length).toBe(1);

        const { size, data } = symbol.modules;
        const expected = new Set<string>();
        for (let row = 0; row < size; row++) {
          for (let col = 0; col < size; col++) {
            if (data[row * size + col]) expected.add(`${col},${row}`);
          }
        }
        expect(darkCellsFromSvg(svg, 4)).toEqual(expected);
      }),
      { numRuns: 100 },
    );
  });
});
