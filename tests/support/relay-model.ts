/**
 * Reference-model skeleton for relay properties (12, 13, 15, 17).
 * Later tasks fill in `apply`. The model is deliberately independent of
 * SessionManager internals.
 */
export interface ModelDevice {
  reconnectSecret: string | null;
  connected: boolean;
}

export interface ModelSession {
  activeToken: string;
  tokenExpiresAt: number;
  usedTokens: Set<string>;
  devices: Map<string, ModelDevice>;
  hostConnected: boolean;
  hostLostAt: number | null;
  lastActivityAt: number;
}

export class RelayModel {
  readonly sessions = new Map<string, ModelSession>();
  constructor(
    readonly limits: { maxSessions: number; maxControllersPerSession: number },
  ) {}

  /** Expected join outcome by the design's evaluation order. */
  expectedJoin(
    sessionId: string,
    token: string,
    deviceId: string,
    now: number,
  ): "ok" | "invalid_pairing" | "token_used" | "token_expired" | "session_full" {
    const s = this.sessions.get(sessionId);
    if (!s) return "invalid_pairing";
    if (token !== s.activeToken && !s.usedTokens.has(token)) return "invalid_pairing";
    if (s.usedTokens.has(token)) return "token_used";
    if (now > s.tokenExpiresAt) return "token_expired";
    if (s.devices.size >= this.limits.maxControllersPerSession && !s.devices.has(deviceId)) {
      return "session_full";
    }
    return "ok";
  }
}
