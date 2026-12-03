import { GateScene } from "./GateScene";
import { useStoreState } from "./store-context";

/**
 * The entrance: a full-screen card with the app name and the pairing QR code. It stays up
 * until a phone connects, then fades away. The App removes it a moment after that.
 */
export function Gate({ onRetry }: { onRetry: () => void }) {
  const { ui } = useStoreState();
  const { connection } = ui;
  const open = connection === "connected";
  let line = "Getting ready…";
  if (connection === "waiting") line = "Scan with your phone to start wrapping";
  else if (connection === "reconnecting") line = "Reconnecting to the relay…";
  else if (open) line = "Connected";
  return (
    <div className={open ? "gate gate--open" : "gate"} role="dialog" aria-modal="true" aria-label="Midnight Wrap">
      <GateScene />
      <div className="gate__inner">
        <h2 className="gate__title">MIDNIGHT WRAP</h2>
        <p className="gate__line" aria-live="polite">
          {line}
        </p>
        {connection === "error" ? (
          <div className="gate__error" role="alert">
            <p>Could not start: {ui.error ?? "unknown error"}</p>
            <button type="button" onClick={onRetry}>
              Try again
            </button>
          </div>
        ) : (
          <div className="gate__frame">
            {ui.qrSvg !== null && !open ? (
              <div
                className="gate__qr"
                role="img"
                aria-label="QR code for pairing your phone"
                dangerouslySetInnerHTML={{ __html: ui.qrSvg }}
              />
            ) : (
              <div className="gate__qr gate__qr--empty" aria-hidden="true" />
            )}
          </div>
        )}
        {connection === "waiting" ? (
          <p className="gate__hint">Point your phone camera at the code. It refreshes in {ui.secondsLeft} s.</p>
        ) : null}
      </div>
    </div>
  );
}
