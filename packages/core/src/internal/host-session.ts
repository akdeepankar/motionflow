import {
  buildPairingUrl,
  checkInputAgainstLayout,
  decode,
  encode,
  FeedbackPayloadSchema,
  MAX_MESSAGE_BYTES,
  parseLayout,
  PROTOCOL_VERSION,
  utf8ByteLength,
  type FeedbackPayload,
  type Layout,
  type Message,
} from "@motionflow/protocol";
import { MotionError, type InputEvent, type Motion, type MotionEventMap, type MotionOptions, type MotionState, type Unsubscribe } from "../types.js";
import { assertPairingBase, validateOptions } from "../validate.js";
import { Connection } from "./connection.js";
import { EventBus } from "./event-bus.js";

const HOST_BACKOFF = { baseMs: 1000, capMs: 30_000, maxAttempts: 10 } as const;
const DEFAULT_START_TIMEOUT_MS = 10_000;
const LIFECYCLE_NAMES: ReadonlySet<string> = new Set([
  "error",
  "device.connected",
  "device.disconnected",
  "mode.changed",
  "layout.rejected",
]);

interface Pending {
  resolve: (url: string) => void;
  reject: (error: MotionError) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class HostSession implements Motion {
  private _state: MotionState = "idle";
  private _pairing: { url: string; expiresAt: number } | null = null;
  private readonly bus = new EventBus();
  private readonly devices = new Set<string>();
  private conn: Connection | null = null;
  private sessionId = "";
  private hostCredential = "";
  private pendingStart: Pending | null = null;
  private pendingRefresh: Pending | null = null;
  private readonly modes = new Map<string, Layout>();
  private view:
    | { kind: "layout"; layout: Layout }
    | { kind: "mode"; name: string; layout: Layout }
    | null = null;
  private _activeMode: string | null = null;

  constructor(private readonly options: MotionOptions) {
    validateOptions(options);
  }

  get state(): MotionState {
    return this._state;
  }

  get pairing(): { url: string; expiresAt: number } | null {
    return this._pairing;
  }

  get activeMode(): string | null {
    return this._activeMode;
  }

  setLayout(layout: Layout): void {
    const valid = this.parseLayoutOrThrow(layout);
    const message: Message = { v: PROTOCOL_VERSION, type: "layout.set", payload: { layout: valid } };
    const text = this.encodeChecked(message);
    this.view = { kind: "layout", layout: valid };
    this._activeMode = null;
    this.sendIfConnected(text);
  }

  registerMode(name: string, mode: Layout): void {
    this.assertModeName(name);
    const valid = this.parseLayoutOrThrow(mode);
    this.encodeChecked({ v: PROTOCOL_VERSION, type: "mode.set", payload: { name, layout: valid } });
    this.modes.set(name, valid);
  }

  setMode(name: string): void {
    this.assertModeName(name);
    const layout = this.modes.get(name);
    if (!layout) {
      throw new MotionError("mode_not_registered", `Mode "${name}" is not registered`);
    }
    const text = this.encodeChecked({
      v: PROTOCOL_VERSION,
      type: "mode.set",
      payload: { name, layout },
    });
    const changed = this._activeMode !== name;
    this.view = { kind: "mode", name, layout };
    this._activeMode = name;
    this.sendIfConnected(text);
    if (changed) this.bus.emit("mode.changed", { name });
  }

  feedback(message: FeedbackPayload): void {
    const parsed = FeedbackPayloadSchema.safeParse(message);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new MotionError(
        "invalid_feedback",
        `Invalid feedback: ${issue?.message ?? "unreadable"}`,
        undefined,
        issue ? issue.path.map(String).join(".") : undefined,
      );
    }
    const text = this.encodeChecked({
      v: PROTOCOL_VERSION,
      type: "feedback",
      payload: parsed.data,
    } as Message);
    this.sendIfConnected(text);
  }

  on<K extends keyof MotionEventMap>(
    name: K,
    handler: (event: MotionEventMap[K]) => void,
  ): Unsubscribe;
  on(name: string, handler: (event: InputEvent) => void): Unsubscribe;
  on(name: string, handler: (event: never) => void): Unsubscribe {
    return this.bus.on(name, handler as (event: unknown) => void);
  }

  start(): Promise<string> {
    if (this._state !== "idle") {
      return Promise.reject(
        new MotionError("invalid_state", `Cannot start while state is "${this._state}"`),
      );
    }
    try {
      assertPairingBase(this.options.relayUrl, this.options.controllerUrl);
    } catch (error) {
      return Promise.reject(error);
    }

    this._state = "connecting";
    return new Promise<string>((resolve, reject) => {
      const timeoutMs = this.options.startTimeoutMs ?? DEFAULT_START_TIMEOUT_MS;
      const timer = setTimeout(() => {
        this.failStart(new MotionError("start_timeout", `Could not create a session within ${timeoutMs} ms`));
      }, timeoutMs);
      this.pendingStart = { resolve, reject, timer };

      const conn = new Connection({
        url: this.options.relayUrl,
        backoff: HOST_BACKOFF,
        webSocketFactory: this.options.webSocketFactory,
      });
      this.conn = conn;
      conn.onOpen(() => this.handleOpen());
      conn.onMessage((text) => this.handleMessage(text));
      conn.onClose((info) => this.handleClose(info.willReconnect));
      conn.onExhausted(() => this.handleExhausted());
      conn.connect();
    });
  }

  refreshPairing(): Promise<string> {
    if (
      (this._state !== "waiting_for_device" && this._state !== "active") ||
      !this.conn?.isOpen
    ) {
      return Promise.reject(
        new MotionError("invalid_state", `Cannot refresh pairing while state is "${this._state}"`),
      );
    }
    if (this.pendingRefresh) {
      return Promise.reject(new MotionError("invalid_state", "A pairing refresh is already in progress"));
    }
    return new Promise<string>((resolve, reject) => {
      const timeoutMs = this.options.startTimeoutMs ?? DEFAULT_START_TIMEOUT_MS;
      const timer = setTimeout(() => {
        if (this.pendingRefresh) {
          const p = this.pendingRefresh;
          this.pendingRefresh = null;
          p.reject(new MotionError("refresh_timeout", "No reply to the pairing refresh"));
        }
      }, timeoutMs);
      this.pendingRefresh = { resolve, reject, timer };
      this.send({
        v: PROTOCOL_VERSION,
        type: "session.create",
        payload: { refresh: { sessionId: this.sessionId, hostCredential: this.hostCredential } },
      });
    });
  }

  async stop(): Promise<void> {
    if (this._state === "closed" || this._state === "idle") return;
    this.shutdown();
  }

  // --- internals ---------------------------------------------------------

  private send(message: Message): boolean {
    return this.conn?.send(encode(message)) ?? false;
  }

  private parseLayoutOrThrow(input: unknown): Layout {
    const result = parseLayout(input);
    if (!result.ok) {
      const first = result.issues[0];
      throw new MotionError(
        "invalid_layout",
        `Invalid layout: ${first?.message ?? "unreadable"}`,
        undefined,
        first?.path ?? "",
      );
    }
    return result.layout;
  }

  private assertModeName(name: unknown): asserts name is string {
    if (typeof name !== "string" || name.length < 1 || name.length > 64) {
      throw new MotionError("invalid_mode_name", "A mode name must be 1 to 64 characters");
    }
  }

  /** Encodes a message and throws `message_too_large` when the frame exceeds the limit. */
  private encodeChecked(message: Message): string {
    const text = encode(message);
    if (utf8ByteLength(text) > MAX_MESSAGE_BYTES) {
      throw new MotionError(
        "message_too_large",
        `Encoded "${message.type}" message exceeds ${MAX_MESSAGE_BYTES} bytes`,
      );
    }
    return text;
  }

  private get canSend(): boolean {
    return (
      (this._state === "waiting_for_device" || this._state === "active") && !!this.conn?.isOpen
    );
  }

  private sendIfConnected(text: string): void {
    if (this.canSend) this.conn?.send(text);
  }

  /** Sends the current view to one device. Never throws. */
  private sendViewTo(deviceId: string): void {
    const view = this.view;
    if (!view || !this.canSend) return;
    const message: Message =
      view.kind === "layout"
        ? { v: PROTOCOL_VERSION, type: "layout.set", payload: { deviceId, layout: view.layout } }
        : {
            v: PROTOCOL_VERSION,
            type: "mode.set",
            payload: { deviceId, name: view.name, layout: view.layout },
          };
    try {
      this.sendIfConnected(this.encodeChecked(message));
    } catch (error) {
      if (error instanceof MotionError) this.emitError(error);
    }
  }

  private emitError(error: MotionError): void {
    if (this.bus.listenerCount("error") > 0) this.bus.emit("error", error);
    else console.error(error);
  }

  /** Closes everything and rejects pending promises. */
  private shutdown(error?: MotionError): void {
    this._state = "closed";
    this.conn?.close(1000, "stopped");
    this.conn = null;
    this.devices.clear();
    const reason = error ?? new MotionError("stopped", "Motion was stopped");
    for (const key of ["pendingStart", "pendingRefresh"] as const) {
      const p = this[key];
      this[key] = null;
      if (p) {
        clearTimeout(p.timer);
        p.reject(reason);
      }
    }
  }

  private failStart(error: MotionError): void {
    if (this._state !== "connecting") return;
    this.shutdown(error);
  }

  private handleOpen(): void {
    if (this._state === "connecting") {
      this.send({ v: PROTOCOL_VERSION, type: "session.create", payload: {} });
    } else if (this._state === "reconnecting") {
      this.send({
        v: PROTOCOL_VERSION,
        type: "session.reconnect",
        payload: { role: "host", sessionId: this.sessionId, hostCredential: this.hostCredential },
      });
    }
  }

  private handleClose(willReconnect: boolean): void {
    if (this._state === "closed" || this._state === "idle") return;
    if (this._state === "connecting") {
      this.failStart(new MotionError("connection_failed", "Could not connect to the relay"));
      return;
    }
    if (this.pendingRefresh) {
      const p = this.pendingRefresh;
      this.pendingRefresh = null;
      clearTimeout(p.timer);
      p.reject(new MotionError("connection_lost", "Connection lost during pairing refresh"));
    }
    if (willReconnect) {
      this._state = "reconnecting";
      this.devices.clear();
    }
  }

  private handleExhausted(): void {
    if (this._state === "closed") return;
    this.shutdown();
    this.emitError(new MotionError("reconnect_exhausted", "Reconnection to the relay was exhausted"));
  }

  private handleMessage(text: string): void {
    const result = decode(text);
    if (!result.ok) return;
    const msg = result.message;
    switch (msg.type) {
      case "session.created":
        this.handleCreated(msg.payload);
        break;
      case "session.joined":
        if (msg.payload.role === "host" && this._state === "reconnecting") {
          this.devices.clear();
          for (const id of msg.payload.deviceIds ?? []) this.devices.add(id);
          this._state = this.devices.size > 0 ? "active" : "waiting_for_device";
        }
        break;
      case "session.error":
        this.handleSessionError(msg.payload.code, msg.payload.message);
        break;
      case "device.connected":
        this.devices.add(msg.payload.deviceId);
        if (this._state === "waiting_for_device") this._state = "active";
        this.sendViewTo(msg.payload.deviceId);
        this.bus.emit("device.connected", { deviceId: msg.payload.deviceId });
        break;
      case "device.disconnected":
        this.devices.delete(msg.payload.deviceId);
        if (this._state === "active" && this.devices.size === 0) this._state = "waiting_for_device";
        this.bus.emit("device.disconnected", { deviceId: msg.payload.deviceId });
        break;
      case "input.event":
        if (this._state === "active" || this._state === "waiting_for_device") {
          const { name, payload, timestamp, deviceId, mode } = msg.payload;
          // A controller must not be able to trigger lifecycle or error handlers.
          if (LIFECYCLE_NAMES.has(name)) break;
          // Untagged events are accepted only while no mode is active.
          if (mode !== this._activeMode && !(mode === undefined && this._activeMode === null)) break;
          if (this.view) {
            const check = checkInputAgainstLayout(this.view.layout, name, payload);
            if (!check.ok) break;
          }
          this.bus.emit(name, { name, payload, timestamp, deviceId });
        }
        break;
      case "layout.rejected":
        if (this._state === "active" || this._state === "waiting_for_device") {
          const { deviceId, path, message } = msg.payload;
          this.bus.emit("layout.rejected", { deviceId, path, message });
        }
        break;
      case "ping":
        this.send({ v: PROTOCOL_VERSION, type: "pong", payload: { ts: msg.payload.ts } });
        break;
      default:
        break;
    }
  }

  private handleCreated(p: {
    sessionId: string;
    hostCredential: string;
    pairingToken: string;
    pairingExpiresAt: number;
  }): void {
    if (this._state === "connecting" && this.pendingStart) {
      this.sessionId = p.sessionId;
      this.hostCredential = p.hostCredential;
      const url = buildPairingUrl(this.options.controllerUrl, {
        sessionId: p.sessionId,
        pairingToken: p.pairingToken,
      });
      this._pairing = { url, expiresAt: p.pairingExpiresAt };
      this._state = "waiting_for_device";
      const pending = this.pendingStart;
      this.pendingStart = null;
      clearTimeout(pending.timer);
      pending.resolve(url);
    } else if (this.pendingRefresh) {
      const url = buildPairingUrl(this.options.controllerUrl, {
        sessionId: this.sessionId,
        pairingToken: p.pairingToken,
      });
      this._pairing = { url, expiresAt: p.pairingExpiresAt };
      const pending = this.pendingRefresh;
      this.pendingRefresh = null;
      clearTimeout(pending.timer);
      pending.resolve(url);
    }
  }

  private handleSessionError(code: string, message?: string): void {
    const error = new MotionError(code, message ?? `Relay error: ${code}`);
    if (this._state === "connecting") {
      this.failStart(error);
      return;
    }
    if (this.pendingRefresh) {
      const p = this.pendingRefresh;
      this.pendingRefresh = null;
      clearTimeout(p.timer);
      p.reject(error);
      return;
    }
    if (code === "unauthorized" || code === "session_closed") {
      if (this._state !== "closed") {
        this.shutdown();
        this.emitError(error);
      }
      return;
    }
    this.emitError(error);
  }
}
