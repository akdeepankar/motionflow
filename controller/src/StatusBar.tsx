import type { ControllerStatus } from "@motionflow/core/controller";
import { canRetry, errorMessage, statusText } from "./status";

export interface StatusBarProps {
  status: ControllerStatus;
  errorCode?: string;
  onRetry: () => void;
}

/** The small connection pill: a dot and one word. */
export function StatusBadge({ status }: { status: ControllerStatus }) {
  const ok = status === "connected";
  return (
    <span
      role="status"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        padding: "3px 10px",
        borderRadius: 999,
        border: "1px solid rgba(255,255,255,0.1)",
        fontSize: 11,
        fontWeight: 500,
        letterSpacing: "0.04em",
        color: ok ? "rgba(190,245,210,0.9)" : "rgba(244,215,160,0.9)",
        whiteSpace: "nowrap",
      }}
    >
      <i style={{ width: 6, height: 6, borderRadius: "50%", background: ok ? "#4ade80" : "#f5b942" }} />
      {statusText(status)}
    </span>
  );
}

/** The error message and the Retry button, shown only when there is something to say. */
export function StatusBar({ status, errorCode, onRetry }: StatusBarProps) {
  const message = status === "failed" ? errorMessage(errorCode) : null;
  if (!message && !canRetry(status)) return null;
  return (
    <div style={{ display: "grid", justifyItems: "center", gap: 8 }}>
      {message ? <p style={{ maxWidth: 320, margin: 0, textAlign: "center", fontSize: 14 }}>{message}</p> : null}
      {canRetry(status) ? (
        <button
          type="button"
          onClick={onRetry}
          style={{
            minHeight: 44,
            padding: "0 22px",
            borderRadius: 999,
            border: "1px solid rgba(255,255,255,0.25)",
            background: "transparent",
            color: "#fff",
          }}
        >
          Retry
        </button>
      ) : null}
    </div>
  );
}
