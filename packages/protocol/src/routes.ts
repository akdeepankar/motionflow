import type { MessageKind } from "./schemas";

export interface RouteRule {
  /** Who may send this kind. "none" means only the relay originates it. */
  from: "host" | "controller" | "any" | "none";
  to: "relay" | "host" | "controllers" | "device";
  auth: "host-credential" | "pairing" | "reconnect" | "registered" | "host-session" | "none";
}

export const MESSAGE_ROUTES: Record<MessageKind, RouteRule> = {
  // Host credential is only required (inside the payload) when `refresh` is set.
  "session.create": { from: "host", to: "relay", auth: "none" },
  "session.created": { from: "none", to: "host", auth: "none" },
  "session.join": { from: "controller", to: "relay", auth: "pairing" },
  "session.joined": { from: "none", to: "device", auth: "none" },
  "session.reconnect": { from: "any", to: "relay", auth: "reconnect" },
  "session.error": { from: "none", to: "device", auth: "none" },
  "device.connected": { from: "none", to: "host", auth: "none" },
  "device.disconnected": { from: "none", to: "host", auth: "none" },
  "input.event": { from: "controller", to: "host", auth: "registered" },
  "layout.set": { from: "host", to: "controllers", auth: "host-session" },
  "mode.set": { from: "host", to: "controllers", auth: "host-session" },
  feedback: { from: "host", to: "controllers", auth: "host-session" },
  "layout.rejected": { from: "controller", to: "host", auth: "registered" },
  ping: { from: "any", to: "relay", auth: "none" },
  pong: { from: "none", to: "device", auth: "none" },
};

export interface PairingParams {
  sessionId: string;
  pairingToken: string;
}

/**
 * Appends `#s=<id>&t=<token>` to the controller base URL. The base path and
 * query are preserved; any existing fragment is replaced. The token appears
 * only in the fragment.
 */
export function buildPairingUrl(controllerBaseUrl: string, p: PairingParams): string {
  const url = new URL(controllerBaseUrl);
  url.hash = `s=${encodeURIComponent(p.sessionId)}&t=${encodeURIComponent(p.pairingToken)}`;
  return url.toString();
}

/** Parses a fragment such as `#s=abc&t=def` (leading `#` optional). */
export function parsePairingFragment(hash: string): PairingParams | null {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  const params = new URLSearchParams(raw);
  const sessionId = params.get("s");
  const pairingToken = params.get("t");
  if (!sessionId || !pairingToken) return null;
  return { sessionId, pairingToken };
}

export function parsePairingUrl(url: string): PairingParams | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  return parsePairingFragment(parsed.hash);
}
