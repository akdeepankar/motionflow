/** Helpers for saving a picture of the canvas. No three or React here, so they are easy to test. */

/** File name for a snapshot taken at `date`, such as `midnight-wrap-20261201-153045.png`. */
export function snapshotFileName(date: Date): string {
  const p = (n: number, w = 2): string => String(n).padStart(w, "0");
  const day = `${p(date.getFullYear(), 4)}${p(date.getMonth() + 1)}${p(date.getDate())}`;
  const time = `${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
  return `midnight-wrap-${day}-${time}.png`;
}

/** Saves `blob` through a temporary link, which makes the browser download it. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Give the browser a moment to start the download before the address goes away.
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
