import { parsePairingFragment, type PairingParams } from "@motionflow/protocol";

export interface LocationLike {
  hash: string;
  pathname: string;
  search: string;
}
export interface HistoryLike {
  replaceState(data: unknown, unused: string, url?: string | null): void;
}

/**
 * Reads the pairing params from the URL fragment and immediately removes the
 * fragment from the address bar and history entry. Returns null when absent.
 */
export function takePairingParams(location: LocationLike, history: HistoryLike): PairingParams | null {
  const params = parsePairingFragment(location.hash);
  if (params) history.replaceState(null, "", location.pathname + location.search);
  return params;
}

/** Relay URL from the environment, falling back to this page's host name plus the relay port. */
export function resolveRelayUrl(
  env: { VITE_RELAY_URL?: string; VITE_RELAY_PORT?: string },
  page: { protocol: string; hostname: string },
): string {
  if (env.VITE_RELAY_URL) return env.VITE_RELAY_URL;
  const scheme = page.protocol === "https:" ? "wss" : "ws";
  return `${scheme}://${page.hostname}:${env.VITE_RELAY_PORT || "8787"}`;
}
