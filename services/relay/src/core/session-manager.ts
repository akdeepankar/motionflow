import {
  decode,
  MESSAGE_ROUTES,
  PROTOCOL_VERSION,
  type ErrorCode,
  type Message,
  type MessageOf,
} from "@motionflow/protocol";
import { constantTimeEqual, generateHostCredential, generatePairingToken, generateReconnectSecret, generateSessionId } from "./secrets";
import type {
  Clock,
  ConnId,
  ConnectionRecord,
  Effect,
  LogEvent,
  RandomSource,
  RelayLimits,
  SessionManagerState,
  SessionRecord,
} from "./types";

const RATE_WINDOW_MS = 1000;
const INVALID_WINDOW_MS = 10_000;

/** WebSocket close codes used by the core. */
export const CLOSE_NORMAL = 1000;
export const CLOSE_POLICY = 1008;
export const CLOSE_REPLACED = 4001;

export interface Frame {
  data: Uint8Array;
  isBinary: boolean;
}

/**
 * Transport-agnostic session state machine. Every entry point returns a list
 * of effects for the adapter to execute in order. No timers, no I/O.
 */
export class SessionManager {
  private readonly state: SessionManagerState = { sessions: new Map(), connections: new Map() };
  /** Connections the core has asked the adapter to close. Their frames are ignored. */
  private readonly closing = new Set<ConnId>();
  private readonly textDecoder = new TextDecoder("utf-8", { fatal: true });

  constructor(
    private readonly limits: RelayLimits,
    private readonly deps: { clock: Clock; random: RandomSource },
  ) {}

  get activeSessionCount(): number {
    return this.state.sessions.size;
  }

  openConnection(conn: ConnId): Effect[] {
    this.closing.delete(conn);
    this.state.connections.set(conn, {
      conn,
      openedAt: this.deps.clock.now(),
      binding: null,
      recentMessageTimes: [],
      recentInvalidTimes: [],
    });
    return [log({ event: "connection_opened", conn })];
  }

  /**
   * Forgets the connection. A controller close marks its device disconnected
   * and notifies the host. A host close starts the grace period.
   */
  closeConnection(conn: ConnId): Effect[] {
    this.closing.delete(conn);
    const record = this.state.connections.get(conn);
    if (!record) return [];
    this.state.connections.delete(conn);
    const effects: Effect[] = [log({ event: "connection_closed", conn })];
    const binding = record.binding;
    const session = binding ? this.state.sessions.get(binding.sessionId) : undefined;
    if (!binding || !session) return effects;

    if (binding.role === "host") {
      if (session.hostConn === conn) {
        session.hostConn = null;
        session.hostLostAt = this.deps.clock.now();
        effects.push(log({ event: "host_lost", conn, sessionRef: session.sessionId.slice(0, 6) }));
      }
      return effects;
    }
    const device = session.devices.get(binding.deviceId);
    if (device && device.conn === conn) {
      device.conn = null;
      if (session.hostConn !== null) {
        effects.push({
          kind: "send",
          conn: session.hostConn,
          message: { v: PROTOCOL_VERSION, type: "device.disconnected", payload: { deviceId: device.deviceId } },
        });
      }
      effects.push(log({ event: "device_disconnected", conn, sessionRef: session.sessionId.slice(0, 6) }));
    }
    return effects;
  }

  receive(conn: ConnId, frame: Frame): Effect[] {
    const record = this.state.connections.get(conn);
    if (!record || this.closing.has(conn)) return [];
    const now = this.deps.clock.now();

    // 1. Guard
    const limited = this.guardRate(record, now);
    if (limited) return limited;
    if (frame.isBinary) return this.rejectInvalid(record, now, "binary_frame");

    // 2. Decode
    let text: string;
    try {
      text = this.textDecoder.decode(frame.data);
    } catch {
      return this.rejectInvalid(record, now, "invalid_utf8");
    }
    const decoded = decode(text);
    if (!decoded.ok) return this.rejectInvalid(record, now, decoded.error.code);

    // 3. Route
    return this.route(record, decoded.message, now);
  }

  /**
   * Handshake deadlines, host grace expiry and Session_TTL. Pairing expiry
   * needs no sweep: `session.join` compares the clock to `expiresAt`.
   */
  sweep(): Effect[] {
    const now = this.deps.clock.now();
    const effects: Effect[] = [];
    for (const record of this.state.connections.values()) {
      if (record.binding !== null || this.closing.has(record.conn)) continue;
      if (now - record.openedAt >= this.limits.handshakeTimeoutMs) {
        this.closing.add(record.conn);
        effects.push(
          { kind: "close", conn: record.conn, code: CLOSE_POLICY, reason: "handshake timeout" },
          log({ event: "handshake_timeout", conn: record.conn }),
        );
      }
    }
    for (const session of [...this.state.sessions.values()]) {
      const graceExpired =
        session.hostConn === null && session.hostLostAt !== null && now - session.hostLostAt >= this.limits.hostGraceMs;
      const ttlExpired = now - session.lastActivityAt >= this.limits.sessionTtlMs;
      if (graceExpired || ttlExpired) {
        effects.push(...this.closeSession(session, graceExpired ? "host_grace_expired" : "session_ttl"));
      }
    }
    return effects;
  }

  /** Notifies and closes every connection of the session, then removes all its records. */
  private closeSession(session: SessionRecord, reason: string): Effect[] {
    const effects: Effect[] = [];
    const conns: ConnId[] = [];
    if (session.hostConn !== null) conns.push(session.hostConn);
    for (const device of session.devices.values()) if (device.conn !== null) conns.push(device.conn);
    for (const conn of conns) {
      const rec = this.state.connections.get(conn);
      if (rec) rec.binding = null;
      this.closing.add(conn);
      effects.push(
        sendError(conn, "session_closed", "session closed"),
        { kind: "close", conn, code: CLOSE_NORMAL, reason: "session closed" },
      );
    }
    this.state.sessions.delete(session.sessionId);
    effects.push(log({ event: "session_closed", code: reason, sessionRef: session.sessionId.slice(0, 6) }));
    return effects;
  }

  // ---------------------------------------------------------------- guard

  private guardRate(record: ConnectionRecord, now: number): Effect[] | null {
    const times = record.recentMessageTimes;
    while (times.length > 0 && times[0]! <= now - RATE_WINDOW_MS) times.shift();
    times.push(now);
    if (times.length <= this.limits.rateLimitPerSecond) return null;
    return [
      sendError(record.conn, "rate_limited", "too many messages"),
      log({ event: "rate_limited", conn: record.conn, code: "rate_limited" }),
    ];
  }

  private rejectInvalid(record: ConnectionRecord, now: number, reason: string): Effect[] {
    const times = record.recentInvalidTimes;
    while (times.length > 0 && times[0]! <= now - INVALID_WINDOW_MS) times.shift();
    times.push(now);
    const effects: Effect[] = [
      sendError(record.conn, "invalid_message", "message rejected"),
      log({ event: "invalid_frame", conn: record.conn, code: reason }),
    ];
    if (times.length > this.limits.invalidLimit) {
      this.closing.add(record.conn);
      effects.push({ kind: "close", conn: record.conn, code: CLOSE_POLICY, reason: "too many invalid messages" });
    }
    return effects;
  }

  // --------------------------------------------------------------- router

  private route(record: ConnectionRecord, message: Message, now: number): Effect[] {
    const rule = MESSAGE_ROUTES[message.type];
    const binding = record.binding;

    // Kinds only the relay may originate.
    if (rule.from === "none") return [sendError(record.conn, "invalid_message", "message not accepted from clients", "type")];

    if (rule.auth === "host-session" && binding?.role !== "host") {
      return [this.reject(record.conn, "unauthorized", "not authorized as host")];
    }
    if (rule.from === "host" && binding?.role === "controller") {
      return [this.reject(record.conn, "unauthorized", "not authorized as host")];
    }
    if (rule.from === "controller") {
      // Only kinds that need a registered device require a prior join.
      if (binding === null && rule.auth === "registered") {
        return [this.reject(record.conn, "not_joined", "connection has not joined a session")];
      }
      if (binding?.role === "host") return [this.reject(record.conn, "unauthorized", "not authorized as controller")];
    }

    // Authenticated traffic counts as session activity (G11).
    if (binding !== null) {
      const session = this.state.sessions.get(binding.sessionId);
      if (session) session.lastActivityAt = now;
    }

    switch (message.type) {
      case "session.create":
        return this.handleCreate(record, message, now);
      case "session.join":
        return this.handleJoin(record, message, now);
      case "session.reconnect":
        return this.handleReconnect(record, message, now);
      case "input.event":
      case "layout.rejected":
        return this.forwardFromDevice(record, message);
      case "ping":
        return this.handlePing(record, message, now);
      case "layout.set":
      case "mode.set":
      case "feedback":
        return this.handleHostBroadcast(record, message, now);
      default:
        return [sendError(record.conn, "invalid_message", "message not accepted from clients", "type")];
    }
  }

  private reject(conn: ConnId, code: ErrorCode, message: string): Effect {
    return sendError(conn, code, message);
  }

  // ------------------------------------------------------------- handlers

  private handleCreate(record: ConnectionRecord, message: MessageOf<"session.create">, now: number): Effect[] {
    const refresh = message.payload.refresh;
    if (refresh) return this.handleRefresh(record, refresh, now);

    // A connection that already has a role cannot open a second session.
    if (record.binding !== null) return [sendError(record.conn, "invalid_message", "connection already in a session")];

    if (this.state.sessions.size >= this.limits.maxSessions) {
      return [
        sendError(record.conn, "capacity_exceeded", "relay is at capacity"),
        log({ event: "create_rejected", conn: record.conn, code: "capacity_exceeded" }),
      ];
    }

    const sessionId = generateSessionId(this.deps.random);
    const hostCredential = generateHostCredential(this.deps.random);
    const pairing = this.newPairing(now);
    const session: SessionRecord = {
      sessionId,
      hostCredential,
      hostConn: record.conn,
      hostLostAt: null,
      pairing,
      usedTokens: new Set(),
      devices: new Map(),
      createdAt: now,
      lastActivityAt: now,
    };
    this.state.sessions.set(sessionId, session);
    record.binding = { sessionId, role: "host" };
    return [
      {
        kind: "send",
        conn: record.conn,
        message: {
          v: PROTOCOL_VERSION,
          type: "session.created",
          payload: { sessionId, hostCredential, pairingToken: pairing.token, pairingExpiresAt: pairing.expiresAt },
        },
      },
      log({ event: "session_created", conn: record.conn, sessionRef: sessionId.slice(0, 6) }),
    ];
  }

  private handleRefresh(
    record: ConnectionRecord,
    refresh: { sessionId: string; hostCredential: string },
    now: number,
  ): Effect[] {
    const session = this.state.sessions.get(refresh.sessionId);
    const binding = record.binding;
    const isHostConn =
      session !== undefined &&
      binding !== null &&
      binding.role === "host" &&
      binding.sessionId === session.sessionId &&
      session.hostConn === record.conn;
    // Always run the compare so timing does not reveal whether the session exists.
    const credentialOk = constantTimeEqual(session?.hostCredential ?? "", refresh.hostCredential) && session !== undefined;
    if (!session || !isHostConn || !credentialOk) {
      return [
        sendError(record.conn, "unauthorized", "not authorized as host"),
        log({ event: "refresh_rejected", conn: record.conn, code: "unauthorized" }),
      ];
    }
    // Replacing the active token invalidates every earlier unused token.
    session.pairing = this.newPairing(now);
    session.lastActivityAt = now;
    return [
      {
        kind: "send",
        conn: record.conn,
        message: {
          v: PROTOCOL_VERSION,
          type: "session.created",
          payload: {
            sessionId: session.sessionId,
            hostCredential: session.hostCredential,
            pairingToken: session.pairing.token,
            pairingExpiresAt: session.pairing.expiresAt,
          },
        },
      },
      log({ event: "pairing_refreshed", conn: record.conn, sessionRef: session.sessionId.slice(0, 6) }),
    ];
  }

  private handleJoin(record: ConnectionRecord, message: MessageOf<"session.join">, now: number): Effect[] {
    if (record.binding !== null) return [sendError(record.conn, "invalid_message", "connection already in a session")];
    const { sessionId, pairingToken, deviceId } = message.payload;
    const session = this.state.sessions.get(sessionId);

    const fail = (code: ErrorCode): Effect[] => [
      sendError(record.conn, code, joinErrorText(code)),
      log({ event: "join_rejected", conn: record.conn, code }),
    ];

    // 1. Unknown session and unmatched token give the same response.
    const isActive = session !== undefined && constantTimeEqual(session.pairing.token, pairingToken);
    const isUsed = session !== undefined && setHasConstantTime(session.usedTokens, pairingToken);
    if (!session || (!isActive && !isUsed)) return fail("invalid_pairing");
    // 2. Used
    if (isUsed) return fail("token_used");
    // 3. Expired
    if (now > session.pairing.expiresAt) return fail("token_expired");
    // 4. Capacity. A known Device_Id replaces its own record.
    if (session.devices.size >= this.limits.maxControllersPerSession && !session.devices.has(deviceId)) {
      return fail("session_full");
    }

    // 5. Success: consume the token and register the device.
    const effects: Effect[] = [];
    session.usedTokens.add(session.pairing.token);
    const previous = session.devices.get(deviceId);
    if (previous?.conn && previous.conn !== record.conn) {
      const old = this.state.connections.get(previous.conn);
      if (old) old.binding = null;
      this.closing.add(previous.conn);
      effects.push({ kind: "close", conn: previous.conn, code: CLOSE_REPLACED, reason: "replaced by newer connection" });
    }
    const reconnectSecret = generateReconnectSecret(this.deps.random);
    session.devices.set(deviceId, { deviceId, reconnectSecret, conn: record.conn });
    record.binding = { sessionId, role: "controller", deviceId };
    session.lastActivityAt = now;

    effects.push({
      kind: "send",
      conn: record.conn,
      message: {
        v: PROTOCOL_VERSION,
        type: "session.joined",
        payload: { sessionId, role: "controller", deviceId, reconnectSecret },
      },
    });
    if (session.hostConn !== null) {
      effects.push({
        kind: "send",
        conn: session.hostConn,
        message: { v: PROTOCOL_VERSION, type: "device.connected", payload: { deviceId } },
      });
    }
    effects.push(log({ event: "device_joined", conn: record.conn, sessionRef: sessionId.slice(0, 6) }));
    return effects;
  }

  private handleReconnect(record: ConnectionRecord, message: MessageOf<"session.reconnect">, now: number): Effect[] {
    if (record.binding !== null) return [sendError(record.conn, "invalid_message", "connection already in a session")];
    const payload = message.payload;
    const session = this.state.sessions.get(payload.sessionId);
    const refSession = session?.sessionId.slice(0, 6);
    const fail = (): Effect[] => [
      sendError(record.conn, "unauthorized", "reconnect not authorized"),
      log({ event: "reconnect_rejected", conn: record.conn, code: "unauthorized" }),
    ];
    const ref = refSession === undefined ? {} : { sessionRef: refSession };

    if (payload.role === "host") {
      // Always compare so timing does not reveal whether the session exists.
      const ok = constantTimeEqual(session?.hostCredential ?? "", payload.hostCredential) && session !== undefined;
      if (!ok || !session) return fail();
      const effects: Effect[] = [];
      const previous = session.hostConn;
      if (previous !== null && previous !== record.conn) {
        const old = this.state.connections.get(previous);
        if (old) old.binding = null;
        this.closing.add(previous);
        effects.push({ kind: "close", conn: previous, code: CLOSE_REPLACED, reason: "replaced by newer connection" });
      }
      session.hostConn = record.conn;
      session.hostLostAt = null;
      session.lastActivityAt = now;
      record.binding = { sessionId: session.sessionId, role: "host" };
      const deviceIds = [...session.devices.values()].filter((d) => d.conn !== null).map((d) => d.deviceId);
      effects.push(
        {
          kind: "send",
          conn: record.conn,
          message: {
            v: PROTOCOL_VERSION,
            type: "session.joined",
            payload: { sessionId: session.sessionId, role: "host", deviceIds },
          },
        },
        log({ event: "host_resumed", conn: record.conn, ...ref }),
      );
      return effects;
    }

    const device = session?.devices.get(payload.deviceId);
    const ok = constantTimeEqual(device?.reconnectSecret ?? "", payload.reconnectSecret) && device !== undefined;
    if (!ok || !session || !device) return fail();

    const effects: Effect[] = [];
    if (device.conn !== null && device.conn !== record.conn) {
      const old = this.state.connections.get(device.conn);
      if (old) old.binding = null;
      this.closing.add(device.conn);
      effects.push({ kind: "close", conn: device.conn, code: CLOSE_REPLACED, reason: "replaced by newer connection" });
    }
    device.conn = record.conn;
    record.binding = { sessionId: session.sessionId, role: "controller", deviceId: device.deviceId };
    session.lastActivityAt = now;
    effects.push({
      kind: "send",
      conn: record.conn,
      message: {
        v: PROTOCOL_VERSION,
        type: "session.joined",
        payload: {
          sessionId: session.sessionId,
          role: "controller",
          deviceId: device.deviceId,
          reconnectSecret: device.reconnectSecret,
        },
      },
    });
    if (session.hostConn !== null) {
      effects.push({
        kind: "send",
        conn: session.hostConn,
        message: { v: PROTOCOL_VERSION, type: "device.connected", payload: { deviceId: device.deviceId } },
      });
    }
    effects.push(log({ event: "device_reconnected", conn: record.conn, ...ref }));
    return effects;
  }

  /**
   * Forwards a controller-originated message (`input.event`, `layout.rejected`)
   * unchanged to the host of the sender's session only. The relay does not
   * interpret names or content, and content never reaches a log.
   */
  private forwardFromDevice(record: ConnectionRecord, message: MessageOf<"input.event"> | MessageOf<"layout.rejected">): Effect[] {
    const binding = record.binding;
    // The router already rejected unjoined and host connections.
    if (binding === null || binding.role !== "controller") return [];
    const session = this.state.sessions.get(binding.sessionId);
    const device = session?.devices.get(binding.deviceId);
    // Stale connection: another connection owns this device now.
    if (!session || !device || device.conn !== record.conn) return [];
    if (message.payload.deviceId !== binding.deviceId) {
      return [
        sendError(record.conn, "device_mismatch", "deviceId does not match this connection", "payload.deviceId"),
        log({ event: "device_message_rejected", conn: record.conn, code: "device_mismatch" }),
      ];
    }
    // No host connection during grace: nothing to deliver to.
    if (session.hostConn === null) return [];
    // `message` is the validated, re-encoded form; any body session id was stripped.
    return [{ kind: "send", conn: session.hostConn, message }];
  }

  /**
   * Forwards a host-originated message to one device (when `payload.deviceId`
   * is set) or to every connected device in insertion order. The decoded
   * message is forwarded unchanged. Content never reaches a log.
   */
  private handleHostBroadcast(
    record: ConnectionRecord,
    message: MessageOf<"layout.set"> | MessageOf<"mode.set"> | MessageOf<"feedback">,
    now: number,
  ): Effect[] {
    const binding = record.binding;
    if (binding === null || binding.role !== "host") return [this.reject(record.conn, "unauthorized", "not authorized as host")];
    const session = this.state.sessions.get(binding.sessionId);
    if (!session || session.hostConn !== record.conn) return [];
    session.lastActivityAt = now;

    const target = message.payload.deviceId;
    if (target !== undefined) {
      const device = session.devices.get(target);
      if (!device || device.conn === null) {
        return [
          sendError(record.conn, "device_mismatch", "device is not connected", "payload.deviceId"),
          log({ event: "broadcast_rejected", conn: record.conn, code: "device_mismatch" }),
        ];
      }
      return [{ kind: "send", conn: device.conn, message }];
    }
    const effects: Effect[] = [];
    for (const device of session.devices.values()) {
      if (device.conn !== null) effects.push({ kind: "send", conn: device.conn, message });
    }
    return effects;
  }

  private handlePing(record: ConnectionRecord, message: MessageOf<"ping">, _now: number): Effect[] {
    return [{ kind: "send", conn: record.conn, message: { v: PROTOCOL_VERSION, type: "pong", payload: { ts: message.payload.ts } } }];
  }

  private newPairing(now: number): SessionRecord["pairing"] {
    return {
      token: generatePairingToken(this.deps.random),
      issuedAt: now,
      expiresAt: now + this.limits.pairingTtlMs,
    };
  }
}

function sendError(conn: ConnId, code: ErrorCode, message: string, path?: string): Effect {
  return {
    kind: "send",
    conn,
    message: {
      v: PROTOCOL_VERSION,
      type: "session.error",
      payload: path === undefined ? { code, message } : { code, message, path },
    },
  };
}

function log(event: LogEvent): Effect {
  return { kind: "log", event };
}

/** Same text for every cause that shares a code, so responses are identical. */
function joinErrorText(code: ErrorCode): string {
  switch (code) {
    case "invalid_pairing":
      return "pairing is not valid";
    case "token_used":
      return "pairing token already used";
    case "token_expired":
      return "pairing token expired";
    case "session_full":
      return "session is full";
    default:
      return "join rejected";
  }
}

function setHasConstantTime(set: ReadonlySet<string>, value: string): boolean {
  let found = false;
  for (const item of set) if (constantTimeEqual(item, value)) found = true;
  return found;
}
