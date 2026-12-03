import {
  decode,
  encode,
  MAX_INPUT_PAYLOAD_BYTES,
  PROTOCOL_VERSION,
  utf8ByteLength,
  type ErrorCode,
  type JsonValue,
  type Message,
} from "@motionflow/protocol";
import { Connection, type WebSocketLike } from "./internal/connection.js";
import { EventBus } from "./internal/event-bus.js";
import { InputEngine, type InputSubmission } from "./internal/input-engine.js";

export type { InputSubmission } from "./internal/input-engine.js";

export type Unsubscribe = () => void;

export type ControllerStatus =
  | "idle"
  | "connecting"
  | "joining"
  | "connected"
  | "reconnecting"
  | "failed";

export interface ControllerClientOptions {
  relayUrl: string;
  sessionId: string;
  pairingToken: string;
  deviceId: string;
  webSocketFactory?: (url: string) => WebSocketLike;
}

export interface ControllerClient {
  readonly status: ControllerStatus;
  readonly lastError: { code: ErrorCode | "connection_lost" } | null;
  /** Opens the socket and sends `session.join` as soon as it opens. */
  connect(): void;
  /** Opens a fresh socket and sends one `session.join` with the original params. */
  retry(): void;
  /** Sends an `input.event`. Returns false and sends nothing when not connected. */
  send(name: string, payload?: Record<string, JsonValue>): boolean;
  /**
   * Queues a layout-driven input under the Send_Rate_Cap. Discrete events are never
   * dropped; continuous values are coalesced per name. `send()` is unaffected.
   */
  submit(input: InputSubmission): void;
  onStatus(handler: (status: ControllerStatus) => void): Unsubscribe;
  onMessage(handler: (message: Message) => void): Unsubscribe;
  close(): void;
}

const CONTROLLER_BACKOFF = { baseMs: 500, capMs: 5000 } as const;
const JOIN_FAILURES: ReadonlySet<string> = new Set([
  "token_used",
  "token_expired",
  "invalid_pairing",
  "session_full",
]);
const TERMINAL_FAILURES: ReadonlySet<string> = new Set(["unauthorized", "session_closed"]);

export function createControllerClient(options: ControllerClientOptions): ControllerClient {
  const bus = new EventBus();
  let status: ControllerStatus = "idle";
  let lastError: { code: ErrorCode | "connection_lost" } | null = null;
  let conn: Connection | null = null;
  let reconnectSecret: string | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  const transmit = (s: InputSubmission): boolean => {
    if (status !== "connected") return false;
    if (utf8ByteLength(JSON.stringify(s.payload)) > MAX_INPUT_PAYLOAD_BYTES) return true; // unsendable: discard
    return sendMessage({
      v: PROTOCOL_VERSION,
      type: "input.event",
      payload: {
        name: s.name,
        payload: s.payload,
        timestamp: s.timestamp,
        deviceId: options.deviceId,
        ...(s.mode !== undefined ? { mode: s.mode } : {}),
      },
    });
  };
  const engine = new InputEngine(transmit);

  const schedule = (wake: { nextWakeMs: number | null }): void => {
    clearTimer();
    if (wake.nextWakeMs === null) return;
    timer = setTimeout(() => {
      timer = null;
      schedule(engine.tick(Date.now()));
    }, wake.nextWakeMs);
  };

  const setStatus = (next: ControllerStatus): void => {
    if (status === next) return;
    status = next;
    bus.emit("status", next);
    if (next === "connected") schedule(engine.tick(Date.now()));
    else if (next === "failed" || next === "idle") clearTimer();
  };

  const rejectLayout = (path: string): void => {
    sendMessage({
      v: PROTOCOL_VERSION,
      type: "layout.rejected",
      payload: { deviceId: options.deviceId, path, message: "layout rejected" },
    });
  };

  const fail = (code: ErrorCode | "connection_lost"): void => {
    lastError = { code };
    reconnectSecret = null;
    conn?.close();
    conn = null;
    setStatus("failed");
  };

  const sendMessage = (message: Message): boolean => conn?.send(encode(message)) ?? false;

  const handleMessage = (text: string): void => {
    const result = decode(text);
    if (!result.ok) {
      if (result.error.code === "invalid_message") {
        let raw: unknown;
        try {
          raw = JSON.parse(text);
        } catch {
          return;
        }
        if ((raw as { type?: unknown } | null)?.type === "layout.set") {
          rejectLayout(result.error.issues[0]?.path ?? "");
        }
      }
      return;
    }
    const msg = result.message;
    if (msg.type === "session.joined" && msg.payload.role === "controller") {
      if (msg.payload.reconnectSecret) reconnectSecret = msg.payload.reconnectSecret;
      lastError = null;
      setStatus("connected");
    } else if (msg.type === "session.error") {
      const code = msg.payload.code;
      if (code === "rate_limited") engine.onRateLimited(Date.now());
      if (JOIN_FAILURES.has(code) || TERMINAL_FAILURES.has(code)) fail(code);
    } else if (msg.type === "ping") {
      sendMessage({ v: PROTOCOL_VERSION, type: "pong", payload: { ts: msg.payload.ts } });
    }
    bus.emit("message", msg);
  };

  const open = (): void => {
    conn?.close();
    lastError = null;
    const c = new Connection({
      url: options.relayUrl,
      backoff: CONTROLLER_BACKOFF,
      webSocketFactory: options.webSocketFactory,
    });
    conn = c;
    c.onOpen(() => {
      if (conn !== c) return;
      if (reconnectSecret) {
        sendMessage({
          v: PROTOCOL_VERSION,
          type: "session.reconnect",
          payload: {
            role: "controller",
            sessionId: options.sessionId,
            deviceId: options.deviceId,
            reconnectSecret,
          },
        });
      } else {
        setStatus("joining");
        sendMessage({
          v: PROTOCOL_VERSION,
          type: "session.join",
          payload: {
            sessionId: options.sessionId,
            pairingToken: options.pairingToken,
            deviceId: options.deviceId,
          },
        });
      }
    });
    c.onMessage(handleMessage);
    c.onClose((info) => {
      if (conn !== c || status === "failed" || status === "idle") return;
      // Before the join is acknowledged there is nothing to resume: surface the failure.
      if (reconnectSecret && info.willReconnect) setStatus("reconnecting");
      else fail("connection_lost");
    });
    setStatus(reconnectSecret ? "reconnecting" : "connecting");
    c.connect();
  };

  return {
    get status() {
      return status;
    },
    get lastError() {
      return lastError;
    },
    connect() {
      if (status !== "idle") return;
      open();
    },
    retry() {
      reconnectSecret = null;
      open();
    },
    send(name, payload = {}) {
      if (status !== "connected") return false;
      if (utf8ByteLength(JSON.stringify(payload)) > MAX_INPUT_PAYLOAD_BYTES) return false;
      return sendMessage({
        v: PROTOCOL_VERSION,
        type: "input.event",
        payload: { name, payload, timestamp: Date.now(), deviceId: options.deviceId },
      });
    },
    submit(input) {
      schedule(engine.submit(input, Date.now()));
    },
    onStatus: (handler) => bus.on("status", handler),
    onMessage: (handler) => bus.on("message", handler),
    close() {
      conn?.close(1000, "closed");
      conn = null;
      reconnectSecret = null;
      setStatus("idle");
    },
  };
}

const DEVICE_ID_KEY = "motionflow.deviceId";

/** Returns the persisted Device_Id, creating and storing one on first use. */
export function getOrCreateDeviceId(
  storage: Pick<Storage, "getItem" | "setItem">,
  random: () => Uint8Array = () => globalThis.crypto.getRandomValues(new Uint8Array(16)),
): string {
  try {
    const existing = storage.getItem(DEVICE_ID_KEY);
    if (existing && existing.length >= 1 && existing.length <= 64) return existing;
  } catch {
    // storage unavailable: fall through and generate an in-memory id
  }
  const cryptoObj = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  const id =
    typeof cryptoObj?.randomUUID === "function"
      ? cryptoObj.randomUUID()
      : Array.from(random(), (b) => b.toString(16).padStart(2, "0")).join("");
  try {
    storage.setItem(DEVICE_ID_KEY, id);
  } catch {
    // ignore: id works for this page load
  }
  return id;
}
