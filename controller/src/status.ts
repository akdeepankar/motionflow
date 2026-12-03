import type { ControllerStatus } from "@motionflow/core/controller";

export type DisplayError = ControllerStatus | string;

/** Status text shown to the user. "Connected" only when the client is connected. */
export function statusText(status: ControllerStatus): "Connected" | "Disconnected" | "Connecting…" {
  if (status === "connected") return "Connected";
  if (status === "connecting" || status === "joining") return "Connecting…";
  return "Disconnected";
}

export function canFire(status: ControllerStatus): boolean {
  return status === "connected";
}

const MESSAGES: Record<string, string> = {
  token_used: "This QR code was already used. Ask the desktop page for a new one and scan it again.",
  token_expired: "This QR code has expired. Scan the new code shown on the desktop page.",
  invalid_pairing: "This pairing link is not valid. Scan the QR code on the desktop page again.",
  session_full: "This session already has the maximum number of phones connected.",
  unauthorized: "This phone is no longer allowed to join the session. Scan the QR code again.",
  session_closed: "The session has ended. Scan a new QR code to start again.",
  connection_lost: "The connection to the relay was lost. Check your network and try again.",
};

export function errorMessage(code: string | undefined): string | null {
  if (code === undefined) return null;
  return MESSAGES[code] ?? "Something went wrong. Try again.";
}

/** Whether the retry action is offered. */
export function canRetry(status: ControllerStatus): boolean {
  return status === "failed" || status === "reconnecting";
}
