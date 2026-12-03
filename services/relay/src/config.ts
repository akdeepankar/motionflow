import { DEFAULT_LIMITS, type RelayLimits } from "./core/types";

export interface RelayConfig {
  host: string;
  port: number;
  /** "auto" = use TLS if certificates exist; the caller loads key/cert files. */
  tlsMode: "auto" | "on" | "off";
  allowedOrigins: string[];
  maxFrameBytes: number;
  sweepIntervalMs: number;
  limits: RelayLimits;
}

export interface ConfigError {
  variable: string;
  value: string;
  reason: string;
}

export type ParseResult =
  | { ok: true; config: RelayConfig }
  | { ok: false; errors: ConfigError[] };

type Env = Record<string, string | undefined>;

export function parseRelayConfig(env: Env): ParseResult {
  const errors: ConfigError[] = [];
  const raw = (name: string): string | undefined => {
    const v = env[name];
    return v === undefined || v.trim() === "" ? undefined : v.trim();
  };
  const int = (name: string, def: number, min: number, max: number): number => {
    const v = raw(name);
    if (v === undefined) return def;
    if (!/^[+-]?\d+$/.test(v) || !Number.isSafeInteger(Number(v))) {
      errors.push({ variable: name, value: v, reason: "must be an integer" });
      return def;
    }
    const n = Number(v);
    if (n < min || n > max) {
      errors.push({ variable: name, value: v, reason: `must be between ${min} and ${max}` });
      return def;
    }
    return n;
  };
  const MAX = Number.MAX_SAFE_INTEGER;

  const host = raw("RELAY_HOST") ?? "0.0.0.0";
  // RELAY_PORT wins. Hosts such as Cloud Run, Render and Railway set PORT instead.
  const port = raw("RELAY_PORT") === undefined && raw("PORT") !== undefined ? int("PORT", 8787, 1, 65535) : int("RELAY_PORT", 8787, 1, 65535);
  const pairingS = int("PAIRING_TTL_SECONDS", DEFAULT_LIMITS.pairingTtlMs / 1000, 1, MAX / 1000);
  const sessionS = int("SESSION_TTL_SECONDS", DEFAULT_LIMITS.sessionTtlMs / 1000, 1, MAX / 1000);
  const graceS = int("HOST_GRACE_SECONDS", DEFAULT_LIMITS.hostGraceMs / 1000, 1, 300);
  const maxSessions = int("MAX_SESSIONS", DEFAULT_LIMITS.maxSessions, 1, MAX);
  const maxControllers = int("MAX_CONTROLLERS", DEFAULT_LIMITS.maxControllersPerSession, 1, MAX);
  const rate = int("RATE_LIMIT_PER_SECOND", DEFAULT_LIMITS.rateLimitPerSecond, 1, 10_000);
  const maxFrameBytes = int("MAX_FRAME_BYTES", 1_048_576, 16_384, MAX);
  const sweepIntervalMs = int("SWEEP_INTERVAL_MS", 250, 0, 10_000);

  const allowedOrigins: string[] = [];
  const originsRaw = raw("ALLOWED_ORIGINS");
  if (originsRaw !== undefined) {
    for (const o of originsRaw.split(",").map((s) => s.trim()).filter((s) => s !== "")) {
      let valid = false;
      try {
        valid = new URL(o).origin === o;
      } catch {
        valid = false;
      }
      if (valid) allowedOrigins.push(o);
      else errors.push({ variable: "ALLOWED_ORIGINS", value: o, reason: "not a valid origin" });
    }
  }

  let tlsMode: RelayConfig["tlsMode"] = "auto";
  const tls = raw("DEV_TLS");
  if (tls === "1") tlsMode = "on";
  else if (tls === "0") tlsMode = "off";
  else if (tls !== undefined) errors.push({ variable: "DEV_TLS", value: tls, reason: "must be 0 or 1" });

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    config: {
      host,
      port,
      tlsMode,
      allowedOrigins,
      maxFrameBytes,
      sweepIntervalMs,
      limits: {
        ...DEFAULT_LIMITS,
        maxSessions,
        maxControllersPerSession: maxControllers,
        pairingTtlMs: pairingS * 1000,
        sessionTtlMs: sessionS * 1000,
        hostGraceMs: graceS * 1000,
        rateLimitPerSecond: rate,
      },
    },
  };
}
