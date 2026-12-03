import { encode, PROTOCOL_VERSION, type Message } from "../../packages/protocol/src";
import {
  DEFAULT_LIMITS,
  SessionManager,
  type Effect,
  type LogEvent,
  type RelayLimits,
} from "../../services/relay/src/core";
import { FakeClock } from "./fake-clock";
import { SeededRandom } from "./seeded-random";

const enc = new TextEncoder();

/** Random source that records every call so tests can inspect issued secrets. */
export class RecordingRandom {
  readonly calls: Uint8Array[] = [];
  private readonly inner: SeededRandom;
  constructor(seed: number) {
    this.inner = new SeededRandom(seed);
  }
  bytes(n: number): Uint8Array {
    const out = this.inner.bytes(n);
    this.calls.push(out.slice());
    return out;
  }
}

export interface Joined {
  conn: string;
  deviceId: string;
  reconnectSecret: string;
}

export interface HostInfo {
  conn: string;
  sessionId: string;
  hostCredential: string;
  pairingToken: string;
  pairingExpiresAt: number;
}

/** Drives a `SessionManager` and records everything it emits. */
export class Harness {
  readonly clock = new FakeClock();
  readonly random: RecordingRandom;
  readonly m: SessionManager;
  readonly limits: RelayLimits;
  readonly logs: LogEvent[] = [];
  readonly sent: { conn: string; message: Message }[] = [];
  readonly closes: { conn: string; code: number }[] = [];
  private n = 0;

  constructor(over: Partial<RelayLimits> = {}, seed = 1) {
    this.limits = { ...DEFAULT_LIMITS, ...over };
    this.random = new RecordingRandom(seed);
    this.m = new SessionManager(this.limits, { clock: this.clock, random: this.random });
  }

  /** Records effects and returns them. */
  record(effects: Effect[]): Effect[] {
    for (const e of effects) {
      if (e.kind === "send") this.sent.push({ conn: e.conn, message: e.message });
      else if (e.kind === "close") this.closes.push({ conn: e.conn, code: e.code });
      else this.logs.push(e.event);
    }
    return effects;
  }

  newConn(): string {
    const conn = `c${++this.n}`;
    this.record(this.m.openConnection(conn));
    return conn;
  }

  send(conn: string, message: Message): Effect[] {
    return this.raw(conn, encode(message));
  }

  raw(conn: string, text: string): Effect[] {
    return this.record(this.m.receive(conn, { data: enc.encode(text), isBinary: false }));
  }

  bytes(conn: string, data: Uint8Array, isBinary: boolean): Effect[] {
    return this.record(this.m.receive(conn, { data, isBinary }));
  }

  close(conn: string): Effect[] {
    return this.record(this.m.closeConnection(conn));
  }

  sweep(): Effect[] {
    return this.record(this.m.sweep());
  }

  createHost(): HostInfo {
    const conn = this.newConn();
    const effects = this.send(conn, { v: PROTOCOL_VERSION, type: "session.create", payload: {} });
    const msg = messagesTo(effects, conn)[0];
    if (msg?.type !== "session.created") throw new Error("session.create did not succeed");
    return { conn, ...msg.payload };
  }

  refresh(host: HostInfo): Effect[] {
    const effects = this.send(host.conn, {
      v: PROTOCOL_VERSION,
      type: "session.create",
      payload: { refresh: { sessionId: host.sessionId, hostCredential: host.hostCredential } },
    });
    const msg = messagesTo(effects, host.conn)[0];
    if (msg?.type === "session.created") {
      host.pairingToken = msg.payload.pairingToken;
      host.pairingExpiresAt = msg.payload.pairingExpiresAt;
    }
    return effects;
  }

  join(sessionId: string, pairingToken: string, deviceId: string, conn = this.newConn()): { conn: string; effects: Effect[] } {
    const effects = this.send(conn, {
      v: PROTOCOL_VERSION,
      type: "session.join",
      payload: { sessionId, pairingToken, deviceId },
    });
    return { conn, effects };
  }

  /** Refreshes the host token, then joins a device with it. Throws when the join fails. */
  joinDevice(host: HostInfo, deviceId: string): Joined {
    this.refresh(host);
    const { conn, effects } = this.join(host.sessionId, host.pairingToken, deviceId);
    const msg = messagesTo(effects, conn)[0];
    if (msg?.type !== "session.joined" || !msg.payload.reconnectSecret) throw new Error("join failed");
    return { conn, deviceId, reconnectSecret: msg.payload.reconnectSecret };
  }

  reconnectDevice(sessionId: string, deviceId: string, reconnectSecret: string, conn = this.newConn()) {
    const effects = this.send(conn, {
      v: PROTOCOL_VERSION,
      type: "session.reconnect",
      payload: { role: "controller", sessionId, deviceId, reconnectSecret },
    });
    return { conn, effects };
  }

  reconnectHost(sessionId: string, hostCredential: string, conn = this.newConn()) {
    const effects = this.send(conn, {
      v: PROTOCOL_VERSION,
      type: "session.reconnect",
      payload: { role: "host", sessionId, hostCredential },
    });
    return { conn, effects };
  }

  input(conn: string, deviceId: string, name = "button.fire", payload: Record<string, never> = {}): Effect[] {
    return this.send(conn, {
      v: PROTOCOL_VERSION,
      type: "input.event",
      payload: { name, payload, timestamp: this.clock.now(), deviceId },
    });
  }

  ping(conn: string, ts = 0): Effect[] {
    return this.send(conn, { v: PROTOCOL_VERSION, type: "ping", payload: { ts } });
  }

  /** JSON-safe snapshot of session records, excluding activity timestamps. */
  snapshot(): string {
    const state = (this.m as unknown as { state: { sessions: Map<string, any>; connections: Map<string, any> } }).state;
    const sessions = [...state.sessions.values()].map((s) => ({
      ...s,
      usedTokens: [...s.usedTokens],
      devices: [...s.devices.values()],
      lastActivityAt: undefined,
    }));
    return JSON.stringify(sessions);
  }

  /** True when no session or connection record references the session id. */
  hasNoRecordsFor(sessionId: string): boolean {
    const state = (this.m as unknown as { state: { sessions: Map<string, any>; connections: Map<string, any> } }).state;
    if (state.sessions.has(sessionId)) return false;
    for (const c of state.connections.values()) if (c.binding?.sessionId === sessionId) return false;
    return true;
  }
}

export function messagesTo(effects: Effect[], conn?: string): Message[] {
  return effects.flatMap((e) => (e.kind === "send" && (conn === undefined || e.conn === conn) ? [e.message] : []));
}

export function errorCodes(effects: Effect[], conn?: string): string[] {
  return messagesTo(effects, conn).flatMap((m) => (m.type === "session.error" ? [m.payload.code] : []));
}

export function closesOf(effects: Effect[], conn?: string): { conn: string; code: number }[] {
  return effects.flatMap((e) => (e.kind === "close" && (conn === undefined || e.conn === conn) ? [{ conn: e.conn, code: e.code }] : []));
}
