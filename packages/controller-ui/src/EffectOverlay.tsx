import { useEffect, useState } from "react";
import type { ReactElement } from "react";
import type { ViewEffect } from "./gestures";

/** Shows a visual effect for its duration. Text is rendered as a React text child. */
export function EffectOverlay(props: { effect?: ViewEffect }): ReactElement | null {
  const { effect } = props;
  const [visible, setVisible] = useState(false);
  const seq = effect?.seq;
  const durationMs = effect?.durationMs;
  useEffect(() => {
    if (seq === undefined || durationMs === undefined) return undefined;
    setVisible(true);
    const t = setTimeout(() => setVisible(false), durationMs);
    return () => clearTimeout(t);
  }, [seq, durationMs]);
  if (!effect || !visible) return null;
  const isPulse = effect.type === "pulse";
  return (
    <div
      data-effect={effect.type}
      style={{
        position: "absolute",
        inset: 0,
        pointerEvents: "none",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: effect.color,
        background: effect.type === "text" ? "transparent" : effect.color,
        opacity: isPulse ? 0.5 : effect.type === "flash" ? 0.8 : 1,
      }}
    >
      {effect.type === "text" ? effect.text : null}
    </div>
  );
}
