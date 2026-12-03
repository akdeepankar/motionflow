import type { JsonValue } from "@motionflow/protocol";

/** Maximum number of transmissions in any sliding window (Send_Rate_Cap). */
const SEND_CAP = 40;
const WINDOW_MS = 1000;
const DEFAULT_INTERVAL_MS = 25;
const THROTTLE_MS = 2000;
/** Upper bound of queued discrete events. The oldest entry is dropped on overflow. */
const MAX_DISCRETE_QUEUE = 256;

export interface InputSubmission {
  name: string;
  payload: Record<string, JsonValue>;
  /** "discrete" is never dropped or merged. "continuous" is coalesced per name. */
  kind: "discrete" | "continuous";
  /** Capture time, integer epoch ms. Never changed by delays. */
  timestamp: number;
  /** Active_Mode name when the value was produced. */
  mode?: string;
  /** Minimum spacing for this name when continuous. Default 25. */
  intervalMs?: number;
  /** A discrete event that ends a gesture; drops pending continuous values for the name. */
  final?: boolean;
}

export interface EngineWake {
  /** Milliseconds from the `now` of the call until `tick` should run, or null when idle. */
  nextWakeMs: number | null;
}

/**
 * Pure rate-limiting queue for controller input. Takes `now` on every call,
 * owns no timers and performs no I/O besides the injected `transmit`.
 * `transmit` returns false when the message could not be sent (for example
 * while disconnected); the engine then keeps it pending and goes idle until
 * the next `submit` or `tick`.
 */
export class InputEngine {
  private readonly discrete: InputSubmission[] = [];
  private readonly continuous = new Map<string, InputSubmission>();
  private sentTimes: number[] = [];
  private readonly lastSentAt = new Map<string, number>();
  private throttleUntil = Number.NEGATIVE_INFINITY;
  private stalled = false;

  constructor(private readonly transmit: (s: InputSubmission) => boolean) {}

  submit(s: InputSubmission, now: number): EngineWake {
    if (s.kind === "continuous") {
      this.continuous.set(s.name, s);
    } else {
      if (s.final === true) this.continuous.delete(s.name);
      this.discrete.push(s);
      if (this.discrete.length > MAX_DISCRETE_QUEUE) this.discrete.shift();
    }
    return this.drain(now);
  }

  tick(now: number): EngineWake {
    return this.drain(now);
  }

  /** Halves the continuous rate for 2000 ms from `now`. Repeats restart the period and never stack. */
  onRateLimited(now: number): void {
    this.throttleUntil = now + THROTTLE_MS;
  }

  private drain(now: number): EngineWake {
    this.stalled = false;
    const cutoff = now - WINDOW_MS;
    this.sentTimes = this.sentTimes.filter((t) => t > cutoff);

    const record = (name: string | null): void => {
      this.sentTimes.push(now);
      if (name !== null) this.lastSentAt.set(name, now);
    };

    while (this.discrete.length > 0 && this.sentTimes.length < SEND_CAP) {
      const next = this.discrete[0] as InputSubmission;
      if (!this.transmit(next)) {
        this.stalled = true;
        return { nextWakeMs: null };
      }
      this.discrete.shift();
      record(null);
    }

    if (this.discrete.length === 0) {
      const eligible = [...this.continuous.values()]
        .filter((c) => this.eligibleAt(c) <= now)
        .sort((a, b) => a.timestamp - b.timestamp);
      for (const c of eligible) {
        if (this.sentTimes.length >= SEND_CAP) break;
        if (!this.transmit(c)) {
          this.stalled = true;
          return { nextWakeMs: null };
        }
        this.continuous.delete(c.name);
        record(c.name);
      }
    }

    return { nextWakeMs: this.nextWake(now) };
  }

  private eligibleAt(c: InputSubmission): number {
    const last = this.lastSentAt.get(c.name);
    if (last === undefined) return Number.NEGATIVE_INFINITY;
    const interval = c.intervalMs ?? DEFAULT_INTERVAL_MS;
    const normal = last + interval;
    const halved = last + interval * 2;
    if (this.throttleUntil <= last) return normal;
    // Halved spacing applies only until the throttle period ends.
    return Math.min(halved, Math.max(this.throttleUntil, normal));
  }

  private nextWake(now: number): number | null {
    if (this.stalled) return null;
    const hasDiscrete = this.discrete.length > 0;
    if (!hasDiscrete && this.continuous.size === 0) return null;

    const windowFree =
      this.sentTimes.length >= SEND_CAP ? (this.sentTimes[0] as number) + WINDOW_MS : now;

    let wakeAt = Number.POSITIVE_INFINITY;
    if (hasDiscrete) {
      wakeAt = windowFree;
    } else {
      for (const c of this.continuous.values()) {
        wakeAt = Math.min(wakeAt, Math.max(this.eligibleAt(c), windowFree));
      }
    }
    // Pending discrete events delay continuous values, so a discrete wake is enough.
    return Math.max(1, Math.ceil(wakeAt - now));
  }
}
