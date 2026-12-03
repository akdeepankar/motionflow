import { useRef } from "react";
import { motionLabel } from "../core/fallback";
import { useStoreState } from "./store-context";

export const MOTION_NOTICE =
  'iPhone users must tap "Enable motion" on the phone. Motion access needs the page to be served over HTTPS.';

export interface PairingPanelProps {
  /** Discards the failed session and starts a new one. */
  onRetry: () => void;
}

export function PairingPanel({ onRetry }: PairingPanelProps) {
  const { ui } = useStoreState();
  const { connection } = ui;

  // Remember that a phone was connected, so "Phone disconnected" shows while waiting again.
  const prev = useRef(connection);
  const disconnected = useRef(false);
  if (prev.current !== connection) {
    if (connection === "connected") disconnected.current = false;
    else if (connection === "waiting" && (prev.current === "connected" || prev.current === "reconnecting")) {
      disconnected.current = true;
    } else if (connection === "error") disconnected.current = false;
    prev.current = connection;
  }

  const visible = ui.phonePanelOpen || connection !== "connected";

  return (
    <section className="panel pairing" aria-labelledby="pairing-heading" hidden={!visible}>
      <h2 id="pairing-heading">Phone</h2>
      <div aria-live="polite">
        {connection === "starting" ? <p>Starting pairing</p> : null}

        {connection === "waiting" ? (
          <>
            {disconnected.current ? <p>Phone disconnected</p> : null}
            {ui.qrSvg !== null ? (
              <div
                className="qr"
                role="img"
                aria-label="QR code for pairing your phone"
                dangerouslySetInnerHTML={{ __html: ui.qrSvg }}
              />
            ) : null}
            <p>Scan with your phone. Expires in {ui.secondsLeft} s</p>
          </>
        ) : null}

        {connection === "reconnecting" ? <p>Reconnecting to the relay</p> : null}

        {connection === "connected" ? (
          <>
            <p>Phone connected</p>
            <p data-testid="motion-label">{motionLabel(ui.motion)}</p>
            {!ui.motion.hasSample ? (
              <p className="notice notice--motion" data-testid="motion-notice">
                {MOTION_NOTICE}
              </p>
            ) : null}
          </>
        ) : null}

        {connection === "error" ? (
          <div className="error" role="alert">
            <p>Pairing failed: {ui.error ?? "unknown error"}</p>
            <button type="button" onClick={onRetry}>
              Try again
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
