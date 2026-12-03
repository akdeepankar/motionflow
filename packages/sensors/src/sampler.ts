/** Tilt in degrees. */
export interface Tilt {
  pitch: number;
  roll: number;
}

const DEFAULT_RATE = 20;
const MIN_RATE = 1;
const MAX_RATE = 30;

/** Wraps an angle in degrees to [-180, 180). A non-finite result becomes 0. */
function wrap180(degrees: number): number {
  const wrapped = ((((degrees + 180) % 360) + 360) % 360) - 180;
  return Number.isFinite(wrapped) ? wrapped : 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Converts raw `beta` and `gamma` (degrees) to tilt. Pitch is in [-90, 90] and roll is in
 * [-180, 180]. With a zero reference, the result is relative to it.
 */
export function normalizeTilt(beta: number, gamma: number, zero?: Tilt): Tilt {
  const pitch = clamp(wrap180(beta), -90, 90);
  const roll = wrap180(gamma);
  if (zero === undefined) return { pitch, roll };
  return {
    pitch: clamp(wrap180(pitch - zero.pitch), -90, 90),
    roll: wrap180(roll - zero.roll),
  };
}

/** Thrown when a sampler option is invalid. */
export class SensorConfigError extends Error {
  readonly field: "rate";

  constructor(field: "rate", message: string) {
    super(message);
    this.name = "SensorConfigError";
    this.field = field;
  }
}

/** A sample sent to `onSample`. */
export interface MotionSample {
  payload: Record<string, number>;
  timestamp: number;
}

/** Controls a running sampler. */
export interface MotionSampler {
  start(): void;
  stop(): void;
  /** Throws {@link SensorConfigError} for a rate that is not an integer from 1 to 30, and keeps the previous rate. */
  setRate(rate: number): void;
  /** Stores the latest valid orientation as the zero reference. */
  calibrate(): { ok: true } | { ok: false; reason: "no_sample" };
}

/** Options for {@link createMotionSampler}. */
export interface MotionSamplerOptions {
  source: "tilt" | "gyroscope";
  /** Integer from 1 to 30. Defaults to 20. */
  rate?: number;
  /** Receives `deviceorientation` (tilt) or `devicemotion` (gyroscope) events. */
  target: EventTarget;
  /** Receives `visibilitychange` events. */
  visibility: { hidden: boolean } & EventTarget;
  now: () => number;
  onSample: (sample: MotionSample) => void;
}

function validateRate(rate: unknown): number {
  if (typeof rate !== "number" || !Number.isInteger(rate) || rate < MIN_RATE || rate > MAX_RATE) {
    throw new SensorConfigError("rate", `Invalid sampling rate: expected an integer from ${MIN_RATE} to ${MAX_RATE}`);
  }
  return rate;
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function read(obj: unknown, key: string): unknown {
  return typeof obj === "object" && obj !== null ? (obj as Record<string, unknown>)[key] : undefined;
}

/**
 * Samples tilt or gyroscope events. Drops a whole sample when a required field is not a
 * finite number, limits emission to the configured rate, stops listening while the page is
 * hidden and resumes when it is visible, keeping the zero reference.
 */
export function createMotionSampler(options: MotionSamplerOptions): MotionSampler {
  let rate = options.rate === undefined ? DEFAULT_RATE : validateRate(options.rate);
  const eventName = options.source === "tilt" ? "deviceorientation" : "devicemotion";

  let started = false;
  let listening = false;
  let lastEmit: number | undefined;
  let lastOrientation: Tilt | undefined;
  let zero: Tilt | undefined;

  const emit = (payload: Record<string, number>): void => {
    const timestamp = options.now();
    if (lastEmit !== undefined && timestamp - lastEmit < 1000 / rate) return;
    lastEmit = timestamp;
    options.onSample({ payload, timestamp });
  };

  const handleEvent = (event: Event): void => {
    if (options.source === "tilt") {
      const beta = read(event, "beta");
      const gamma = read(event, "gamma");
      if (!finite(beta) || !finite(gamma)) return;
      lastOrientation = normalizeTilt(beta, gamma);
      const alpha = read(event, "alpha");
      const payload: Record<string, number> = { ...normalizeTilt(beta, gamma, zero) };
      if (finite(alpha) && alpha >= 0 && alpha <= 360) payload.heading = alpha;
      emit(payload);
      return;
    }
    const rotation = read(event, "rotationRate");
    const x = read(rotation, "beta");
    const y = read(rotation, "gamma");
    const z = read(rotation, "alpha");
    if (!finite(x) || !finite(y) || !finite(z)) return;
    emit({ x, y, z });
  };

  const attach = (): void => {
    if (listening) return;
    listening = true;
    options.target.addEventListener(eventName, handleEvent);
  };

  const detach = (): void => {
    if (!listening) return;
    listening = false;
    options.target.removeEventListener(eventName, handleEvent);
  };

  const handleVisibility = (): void => {
    if (!started) return;
    if (options.visibility.hidden) detach();
    else attach();
  };

  return {
    start() {
      if (started) return;
      started = true;
      options.visibility.addEventListener("visibilitychange", handleVisibility);
      if (!options.visibility.hidden) attach();
    },
    stop() {
      if (!started) return;
      started = false;
      options.visibility.removeEventListener("visibilitychange", handleVisibility);
      detach();
    },
    setRate(next) {
      rate = validateRate(next);
    },
    calibrate() {
      if (lastOrientation === undefined) return { ok: false, reason: "no_sample" };
      zero = { ...lastOrientation };
      return { ok: true };
    },
  };
}
