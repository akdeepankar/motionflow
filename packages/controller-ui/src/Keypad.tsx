import { useLayoutEffect, useRef, useState } from "react";
import type { PointerEvent, ReactElement } from "react";
import type { KeypadComponent } from "@motionflow/protocol";
import type { ComponentEvent, ViewEffect } from "./gestures";
import { EffectOverlay } from "./EffectOverlay";

export interface KeypadProps {
  component: KeypadComponent;
  onEvent: (e: ComponentEvent) => void;
  effect?: ViewEffect;
  disabled?: boolean;
}

/** A key caption drawn large, shrunk after layout when it is wider than its key. */
function KeyLabel({ text }: { text: string }): ReactElement {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const span = ref.current;
    const key = span?.parentElement;
    if (!span || !key) return;
    const fit = (): void => {
      span.style.fontSize = "";
      const avail = key.clientWidth * 0.84;
      const width = span.offsetWidth;
      if (avail > 0 && width > avail) {
        const size = parseFloat(getComputedStyle(span).fontSize) || 20;
        span.style.fontSize = `${Math.max(8, (size * avail) / width)}px`;
      }
    };
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(fit);
    ro.observe(key);
    return () => ro.disconnect();
  }, [text]);
  return (
    <span ref={ref} style={{ whiteSpace: "nowrap" }}>
      {text}
    </span>
  );
}

/** A grid of keys. Each press emits one `keypad` event with the key id. */
export function Keypad(props: KeypadProps): ReactElement {
  const { component, onEvent, effect, disabled } = props;
  const [pressedKey, setPressedKey] = useState<string | null>(null);
  const columns = component.columns ?? Math.ceil(Math.sqrt(component.keys.length));

  return (
    <div
      data-component-id={component.id}
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        display: "grid",
        gridTemplateColumns: `repeat(${columns}, 1fr)`,
        gap: 6,
        touchAction: "none",
        userSelect: "none",
        opacity: disabled ? 0.5 : 1,
      }}
    >
      {component.keys.map((key) => {
        const pressed = pressedKey === key.id;
        const selected = component.selected === key.id;
        const label = key.label ?? "";
        const swatch = key.color !== undefined;
        const release = (): void => setPressedKey((k) => (k === key.id ? null : k));
        const onDown = (e: PointerEvent<HTMLDivElement>): void => {
          if (disabled) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          setPressedKey(key.id);
          onEvent({ type: "keypad", id: component.id, keyId: key.id });
        };
        return (
          <div
            key={key.id}
            role="button"
            data-key-id={key.id}
            data-pressed={pressed ? "true" : "false"}
            onPointerDown={onDown}
            onPointerUp={release}
            onPointerCancel={release}
            style={{
              touchAction: "none",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              borderRadius: swatch ? 999 : 10,
              border: selected ? "2px solid #ffffff" : swatch ? "1px solid rgba(255,255,255,0.1)" : "1px solid rgba(255,255,255,0.08)",
              boxShadow: selected ? "0 0 0 2px rgba(0,0,0,0.6) inset" : "none",
              fontSize: 18,
              overflow: "hidden",
              fontWeight: 500,
              letterSpacing: "0.04em",
              color: swatch ? "#ffffff" : selected || pressed ? "#0a0b10" : "rgba(255,255,255,0.8)",
              background: swatch
                ? key.color
                : selected || pressed
                  ? "#ffffff"
                  : "rgba(255,255,255,0.03)",
              filter: pressed && swatch ? "brightness(1.3)" : "none",
              transition: "background 120ms, color 120ms",
            }}
          >
            {label ? <KeyLabel text={label} /> : null}
          </div>
        );
      })}
      <EffectOverlay effect={effect} />
    </div>
  );
}
