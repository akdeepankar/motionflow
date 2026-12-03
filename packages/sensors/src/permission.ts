/** Result of a single permission request for one sensor API. */
type RequestResult = "granted" | "denied";

/** What the page can currently do with motion sensors. */
export interface SensorEnv {
  /** True when the page is served over HTTPS or localhost. */
  isSecureContext: boolean;
  /** True when `DeviceMotionEvent` exists. */
  hasDeviceMotion: boolean;
  /** True when `DeviceOrientationEvent` exists. */
  hasDeviceOrientation: boolean;
  /** Present only where the browser requires a permission prompt (iOS Safari). */
  requestMotion?: () => Promise<RequestResult>;
  /** Present only where the browser requires a permission prompt (iOS Safari). */
  requestOrientation?: () => Promise<RequestResult>;
}

/** Motion availability, in order of precedence. */
export type MotionAvailability = "insecure" | "unsupported" | "needs_permission" | "granted";

/** Outcome of {@link requestMotionPermission}. */
export type PermissionOutcome = "granted" | "denied" | "insecure" | "unsupported" | "no_gesture";

interface PermissionApi {
  requestPermission?: () => Promise<string>;
}

function toRequest(api: unknown): (() => Promise<RequestResult>) | undefined {
  if (typeof api !== "function" && (typeof api !== "object" || api === null)) return undefined;
  const candidate = api as PermissionApi;
  if (typeof candidate.requestPermission !== "function") return undefined;
  return async () => ((await candidate.requestPermission!()) === "granted" ? "granted" : "denied");
}

/**
 * Reads the sensor capabilities of a window. Never calls a permission request.
 */
export function detectEnvironment(win: Window): SensorEnv {
  const w = win as unknown as Record<string, unknown>;
  const motion = w["DeviceMotionEvent"];
  const orientation = w["DeviceOrientationEvent"];
  const env: SensorEnv = {
    isSecureContext: win.isSecureContext === true,
    hasDeviceMotion: motion !== undefined && motion !== null,
    hasDeviceOrientation: orientation !== undefined && orientation !== null,
  };
  const requestMotion = toRequest(motion);
  const requestOrientation = toRequest(orientation);
  if (requestMotion) env.requestMotion = requestMotion;
  if (requestOrientation) env.requestOrientation = requestOrientation;
  return env;
}

/**
 * Reports availability without calling a permission request.
 * Precedence: insecure, unsupported, needs_permission, granted. A browser with sensor
 * events but no `requestPermission` (Android) counts as granted.
 */
export function getMotionAvailability(env: SensorEnv): MotionAvailability {
  if (!env.isSecureContext) return "insecure";
  if (!env.hasDeviceMotion || !env.hasDeviceOrientation) return "unsupported";
  if (env.requestMotion !== undefined || env.requestOrientation !== undefined) return "needs_permission";
  return "granted";
}

const GESTURE_TYPES: ReadonlySet<string> = new Set(["click", "touchstart", "touchend"]);

function isUserGesture(event: Event): boolean {
  return event.isTrusted === true && GESTURE_TYPES.has(event.type);
}

async function settle(request: Promise<RequestResult> | undefined): Promise<RequestResult> {
  if (request === undefined) return "granted";
  try {
    return await request;
  } catch {
    return "denied";
  }
}

/**
 * Asks the browser for motion access. Call it only from a click or touch handler.
 * Both requests start synchronously, before any `await`. Without a trusted click or
 * touch event, nothing is forwarded and `no_gesture` is returned.
 */
export function requestMotionPermission(env: SensorEnv, gesture: Event): Promise<PermissionOutcome> {
  const availability = getMotionAvailability(env);
  if (availability === "insecure" || availability === "unsupported") {
    return Promise.resolve(availability);
  }
  if (!isUserGesture(gesture)) return Promise.resolve("no_gesture");
  if (availability === "granted") return Promise.resolve("granted");

  let motion: Promise<RequestResult> | undefined;
  let orientation: Promise<RequestResult> | undefined;
  try {
    motion = env.requestMotion?.();
  } catch {
    motion = Promise.resolve("denied");
  }
  try {
    orientation = env.requestOrientation?.();
  } catch {
    orientation = Promise.resolve("denied");
  }
  return Promise.all([settle(motion), settle(orientation)]).then(([m, o]) =>
    m === "granted" && o === "granted" ? "granted" : "denied",
  );
}
