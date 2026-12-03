import type { FeedbackPayload, JsonValue, Layout } from "@motionflow/protocol";
import type { WebSocketLike } from "./internal/connection.js";

export type { JsonValue, WebSocketLike };

export type MotionState =
  | "idle"
  | "connecting"
  | "waiting_for_device"
  | "active"
  | "reconnecting"
  | "closed";

export type Unsubscribe = () => void;

export interface MotionOptions {
  /** `ws://` or `wss://` URL of the relay. */
  relayUrl: string;
  /** Absolute `http(s)://` URL of the controller app. */
  controllerUrl: string;
  /** Time allowed for `start()` to connect and create a session. Default 10000. */
  startTimeoutMs?: number;
  /** Custom WebSocket constructor, mainly for tests and Node. Default: `globalThis.WebSocket`. */
  webSocketFactory?: (url: string) => WebSocketLike;
}

export interface InputEvent<N extends string = string> {
  name: N;
  payload: Record<string, JsonValue>;
  timestamp: number;
  deviceId: string;
}

export interface DeviceEvent {
  deviceId: string;
}

export class MotionError extends Error {
  readonly code: string;
  override readonly cause?: unknown;
  /** Path of the first failing field when a Layout is rejected, such as `components.0.type`. */
  readonly path?: string;

  constructor(code: string, message: string, cause?: unknown, path?: string) {
    super(message);
    this.name = "MotionError";
    this.code = code;
    if (cause !== undefined) this.cause = cause;
    if (path !== undefined) this.path = path;
  }
}

/**
 * Event names accepted by `motion.on`. Later specs add entries by declaration
 * merging: `declare module "@motionflow/core" { interface MotionEventMap { ... } }`.
 */
export interface MotionEventMap {
  "button.fire": InputEvent<"button.fire">;
  "device.connected": DeviceEvent;
  "device.disconnected": DeviceEvent;
  error: MotionError;
  "mode.changed": { name: string };
  "layout.rejected": { deviceId: string; path: string; message: string };
}

export interface Motion {
  readonly state: MotionState;
  readonly pairing: { url: string; expiresAt: number } | null;
  /** Creates a session and resolves with the Pairing_URL. */
  start(): Promise<string>;
  /** Requests a new Pairing_Token; earlier unused tokens stop working. */
  refreshPairing(): Promise<string>;
  /** Closes the session connection. Idempotent. */
  stop(): Promise<void>;
  /** Name of the active registered mode, or `null` when a Layout set by `setLayout` is active or none is set. */
  readonly activeMode: string | null;
  /** Validates a Layout and sends it to every connected controller. */
  setLayout(layout: Layout): void;
  /** Stores a named Layout without sending it or changing the active mode. */
  registerMode(name: string, mode: Layout): void;
  /** Activates a registered mode and sends its Layout to every connected controller. */
  setMode(name: string): void;
  /** Sends a feedback command to every connected controller. */
  feedback(message: FeedbackPayload): void;
  on<K extends keyof MotionEventMap>(
    name: K,
    handler: (event: MotionEventMap[K]) => void,
  ): Unsubscribe;
  /** Subscribes to an Input_Name defined by a Layout. */
  on(name: string, handler: (event: InputEvent) => void): Unsubscribe;
}
