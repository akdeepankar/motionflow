import type { Message } from "@motionflow/protocol";

/** Millisecond clock. Injected so tests control time. */
export interface Clock {
  now(): number;
}

/** Source of random bytes. CSPRNG in production, seeded PRNG in tests. */
export interface RandomSource {
  bytes(n: number): Uint8Array;
}

/** Connection identifier assigned by the transport adapter. */
export type ConnId = string;

/**
 * Structured log record. It has no field that can hold a credential, token
 * or secret. `sessionRef` is at most the first 6 characters of a Session_Id.
 */
export interface LogEvent {
  readonly event: string;
  readonly conn?: string;
  readonly code?: string;
  readonly sessionRef?: string;
}

export type Effect =
  | { kind: "send"; conn: ConnId; message: Message }
  | { kind: "close"; conn: ConnId; code: number; reason: string }
  | { kind: "log"; event: LogEvent };

export interface RelayLimits {
  maxSessions: number;
  maxControllersPerSession: number;
  pairingTtlMs: number;
  sessionTtlMs: number;
  hostGraceMs: number;
  handshakeTimeoutMs: number;
  rateLimitPerSecond: number;
  invalidLimit: number;
}

export const DEFAULT_LIMITS: RelayLimits = {
  maxSessions: 1000,
  maxControllersPerSession: 4,
  pairingTtlMs: 120_000,
  sessionTtlMs: 1_800_000,
  hostGraceMs: 30_000,
  handshakeTimeoutMs: 10_000,
  rateLimitPerSecond: 60,
  invalidLimit: 5,
};

export type Role = "host" | "controller";

export interface Pairing {
  token: string;
  issuedAt: number;
  expiresAt: number;
}

export interface DeviceRecord {
  deviceId: string;
  reconnectSecret: string;
  /** null while disconnected */
  conn: ConnId | null;
}

export interface SessionRecord {
  sessionId: string;
  hostCredential: string;
  /** null during host grace */
  hostConn: ConnId | null;
  hostLostAt: number | null;
  pairing: Pairing;
  usedTokens: Set<string>;
  devices: Map<string, DeviceRecord>;
  createdAt: number;
  lastActivityAt: number;
}

export type Binding =
  | null
  | { sessionId: string; role: "host" }
  | { sessionId: string; role: "controller"; deviceId: string };

export interface ConnectionRecord {
  conn: ConnId;
  openedAt: number;
  binding: Binding;
  /** rolling 1 s window (rate limit) */
  recentMessageTimes: number[];
  /** rolling 10 s window (invalid frames) */
  recentInvalidTimes: number[];
}

export interface SessionManagerState {
  sessions: Map<string, SessionRecord>;
  connections: Map<ConnId, ConnectionRecord>;
}
