import type { Connection } from "../store";

export const CONNECTION_LABELS: Record<Connection, string> = {
  starting: "Starting",
  waiting: "Waiting for phone",
  connected: "Connected",
  reconnecting: "Reconnecting",
  error: "Error",
};

export function capitalize(text: string): string {
  return text.length === 0 ? text : text[0]!.toUpperCase() + text.slice(1);
}
