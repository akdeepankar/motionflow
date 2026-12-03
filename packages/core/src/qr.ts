import QRCode from "qrcode";

export interface QrSvgOptions {
  /** Quiet-zone width in modules. Default 4. */
  margin?: number;
  /** Error-correction level. Default "M". */
  ecc?: "M" | "Q";
}

/**
 * Render `text` as an SVG string containing a single `<path>`.
 * One 1x1 square is drawn per dark module, in module units.
 */
export function qrSvg(text: string, opts: QrSvgOptions = {}): string {
  const margin = opts.margin ?? 4;
  const ecc = opts.ecc ?? "M";
  if (!Number.isInteger(margin) || margin < 0) {
    throw new RangeError("margin must be a non-negative integer");
  }

  const { size, data } = QRCode.create(text, { errorCorrectionLevel: ecc }).modules;
  const total = size + margin * 2;

  let d = "";
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (data[row * size + col]) {
        d += `M${col + margin} ${row + margin}h1v1h-1z`;
      }
    }
  }

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" ` +
    `shape-rendering="crispEdges" role="img" aria-label="QR code">` +
    `<rect width="${total}" height="${total}" fill="#fff"/>` +
    `<path d="${d}" fill="#000"/></svg>`
  );
}
