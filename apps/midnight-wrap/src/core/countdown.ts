/**
 * Whole seconds left until `expiresAt`, rounded up and never below 0.
 * Non-finite inputs yield 0.
 */
export function secondsLeft(expiresAt: number, now: number): number {
  const seconds = Math.ceil((expiresAt - now) / 1000);
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  return seconds;
}
