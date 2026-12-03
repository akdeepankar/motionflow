import { useRef } from "react";

export interface FireButtonProps {
  disabled: boolean;
  onFire: () => void;
}

const CLICK_SUPPRESS_MS = 700;

/** Sends one fire per press: pointer-down fires, and the click that follows is ignored. */
export function FireButton({ disabled, onFire }: FireButtonProps) {
  const lastPointerFire = useRef(0);
  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={(e) => {
        if (disabled || e.button !== 0) return;
        lastPointerFire.current = Date.now();
        onFire();
      }}
      onClick={() => {
        if (disabled) return;
        // Keyboard activation has no preceding pointer event.
        if (Date.now() - lastPointerFire.current < CLICK_SUPPRESS_MS) return;
        onFire();
      }}
      style={{
        minWidth: 96,
        minHeight: 96,
        width: 160,
        height: 160,
        borderRadius: "50%",
        border: "none",
        fontSize: 28,
        fontWeight: 700,
        background: disabled ? "#444" : "#e53935",
        color: "#fff",
        touchAction: "manipulation",
      }}
    >
      Fire
    </button>
  );
}
