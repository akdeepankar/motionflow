import type { Unsubscribe } from "./event-bus.js";

/** Minimal WebSocket surface used by the SDK (satisfied by the DOM WebSocket and `ws`). */
export interface WebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null;
  onerror: ((event: unknown) => void) | null;
}

export type WebSocketFactory = (url: string) => WebSocketLike;

export interface BackoffPolicy {
  baseMs: number;
  capMs: number;
  /** Maximum number of reconnect attempts after a drop. Unlimited when omitted. */
  maxAttempts?: number;
}

/** Delay before reconnect attempt `n` (0-based): min(baseMs * 2^n, capMs). */
export function backoffDelay(policy: BackoffPolicy, attempt: number): number {
  return Math.min(policy.baseMs * 2 ** attempt, policy.capMs);
}

export interface TimerApi {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export interface ConnectionOptions {
  url: string;
  backoff: BackoffPolicy;
  webSocketFactory?: WebSocketFactory;
  timers?: TimerApi;
}

export interface CloseInfo {
  code?: number;
  reason?: string;
  /** True when a reconnect attempt has been scheduled. */
  willReconnect: boolean;
}

const OPEN = 1;

const defaultTimers: TimerApi = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

function defaultFactory(url: string): WebSocketLike {
  const Ctor = (globalThis as { WebSocket?: new (url: string) => WebSocketLike }).WebSocket;
  if (!Ctor) throw new Error("No global WebSocket available; pass webSocketFactory");
  return new Ctor(url);
}

/**
 * Reconnecting WebSocket wrapper. After an unexpected close it retries with
 * `min(baseMs * 2^n, capMs)` delays. The attempt counter resets whenever a
 * socket opens. When `maxAttempts` consecutive attempts fail, `onExhausted`
 * handlers fire and no further attempt is made. `close()` is final.
 */
export class Connection {
  private readonly factory: WebSocketFactory;
  private readonly timers: TimerApi;
  private socket: WebSocketLike | null = null;
  private timer: unknown = null;
  private attempt = 0;
  private stopped = true;
  private opened = false;

  private readonly openHandlers = new Set<(info: { reconnect: boolean }) => void>();
  private readonly messageHandlers = new Set<(text: string) => void>();
  private readonly closeHandlers = new Set<(info: CloseInfo) => void>();
  private readonly exhaustedHandlers = new Set<() => void>();
  private hasOpenedBefore = false;

  constructor(private readonly options: ConnectionOptions) {
    this.factory = options.webSocketFactory ?? defaultFactory;
    this.timers = options.timers ?? defaultTimers;
  }

  get isOpen(): boolean {
    return this.socket !== null && this.opened && this.socket.readyState === OPEN;
  }

  onOpen(h: (info: { reconnect: boolean }) => void): Unsubscribe {
    return add(this.openHandlers, h);
  }
  onMessage(h: (text: string) => void): Unsubscribe {
    return add(this.messageHandlers, h);
  }
  onClose(h: (info: CloseInfo) => void): Unsubscribe {
    return add(this.closeHandlers, h);
  }
  onExhausted(h: () => void): Unsubscribe {
    return add(this.exhaustedHandlers, h);
  }

  connect(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.attempt = 0;
    this.open();
  }

  /** Sends text; returns false (and sends nothing) when the socket is not open. */
  send(text: string): boolean {
    if (!this.isOpen) return false;
    try {
      this.socket!.send(text);
      return true;
    } catch {
      return false;
    }
  }

  /** Stops reconnecting and closes the socket. Safe to call repeatedly. */
  close(code?: number, reason?: string): void {
    this.stopped = true;
    this.clearTimer();
    const socket = this.socket;
    this.socket = null;
    this.opened = false;
    if (socket) {
      detach(socket);
      try {
        socket.close(code, reason);
      } catch {
        // already closed
      }
    }
  }

  private open(): void {
    let socket: WebSocketLike;
    try {
      socket = this.factory(this.options.url);
    } catch {
      this.handleDrop({});
      return;
    }
    this.socket = socket;
    this.opened = false;
    socket.onopen = () => {
      if (this.socket !== socket) return;
      this.opened = true;
      this.attempt = 0;
      const reconnect = this.hasOpenedBefore;
      this.hasOpenedBefore = true;
      for (const h of [...this.openHandlers]) safe(() => h({ reconnect }));
    };
    socket.onmessage = (event) => {
      if (this.socket !== socket) return;
      if (typeof event.data !== "string") return;
      for (const h of [...this.messageHandlers]) safe(() => h(event.data as string));
    };
    socket.onerror = () => {
      // A close event always follows; handled there.
    };
    socket.onclose = (event) => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.opened = false;
      this.handleDrop(event);
    };
  }

  private handleDrop(event: { code?: number; reason?: string }): void {
    if (this.stopped) return;
    const { maxAttempts } = this.options.backoff;
    const exhausted = maxAttempts !== undefined && this.attempt >= maxAttempts;
    const info: CloseInfo = { ...event, willReconnect: !exhausted };
    for (const h of [...this.closeHandlers]) safe(() => h(info));
    if (this.stopped) return; // a close handler may have called close()
    if (exhausted) {
      this.stopped = true;
      for (const h of [...this.exhaustedHandlers]) safe(h);
      return;
    }
    const delay = backoffDelay(this.options.backoff, this.attempt);
    this.attempt += 1;
    this.timer = this.timers.set(() => {
      this.timer = null;
      if (!this.stopped) this.open();
    }, delay);
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      this.timers.clear(this.timer);
      this.timer = null;
    }
  }
}

function add<T>(set: Set<T>, handler: T): Unsubscribe {
  set.add(handler);
  return () => {
    set.delete(handler);
  };
}

function detach(socket: WebSocketLike): void {
  socket.onopen = null;
  socket.onmessage = null;
  socket.onclose = null;
  socket.onerror = null;
}

function safe(fn: () => void): void {
  try {
    fn();
  } catch (error) {
    console.error(error);
  }
}
