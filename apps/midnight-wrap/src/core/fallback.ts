/**
 * Touch fallback timer. Pure: time arrives as an argument,
 * and there are no timers or DOM access.
 */
export interface FallbackState {
  connected: boolean;
  /** Latest of connect time and last sample. Null when not counting. */
  since: number | null;
  hasSample: boolean;
  active: boolean;
}

/** Milliseconds without a Motion_Sample before the Touch_Fallback Layout is used. */
export const FALLBACK_AFTER_MS = 5000;

export type FallbackEvent =
  | { type: "connected"; at: number }
  | { type: "disconnected" }
  | { type: "sample"; at: number }
  | { type: "tick"; at: number };

export type MotionLabel = "Waiting for motion" | "Motion active" | "Touch fallback";

export function stepFallback(s: FallbackState, e: FallbackEvent): FallbackState {
  switch (e.type) {
    case "connected":
      return { connected: true, since: e.at, hasSample: false, active: false };
    case "disconnected":
      return { connected: false, since: null, hasSample: false, active: false };
    case "sample": {
      if (!s.connected) return s;
      return { ...s, hasSample: true, since: e.at, active: false };
    }
    case "tick": {
      if (s.active) return s;
      if (s.connected && s.since !== null && e.at - s.since >= FALLBACK_AFTER_MS) {
        return { ...s, active: true };
      }
      return s;
    }
  }
}

export function motionLabel(s: Pick<FallbackState, "hasSample" | "active">): MotionLabel {
  if (s.active) return "Touch fallback";
  return s.hasSample ? "Motion active" : "Waiting for motion";
}
