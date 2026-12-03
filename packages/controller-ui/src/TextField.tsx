import { useEffect, useRef } from "react";
import type { ReactElement } from "react";
import type { TextFieldComponent } from "@motionflow/protocol";
import type { ComponentEvent, ViewEffect } from "./gestures";
import { EffectOverlay } from "./EffectOverlay";

export interface TextFieldProps {
  component: TextFieldComponent;
  onEvent: (e: ComponentEvent) => void;
  effect?: ViewEffect;
  disabled?: boolean;
}

/**
 * A single-line text field that opens the phone's own keyboard. Every change sends everything
 * the field holds. The page's `value` only replaces the text while the field is not focused,
 * so a new Layout never gets in the way of typing.
 */
export function TextField(props: TextFieldProps): ReactElement {
  const { component, onEvent, effect, disabled } = props;
  const input = useRef<HTMLInputElement>(null);
  const value = component.value ?? "";
  useEffect(() => {
    const el = input.current;
    if (el && document.activeElement !== el && el.value !== value) el.value = value;
  }, [value]);
  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <input
        ref={input}
        type="text"
        defaultValue={value}
        placeholder={component.label}
        maxLength={component.maxLength}
        disabled={disabled}
        aria-label={component.label ?? component.id}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="done"
        onChange={(e) => onEvent({ type: "text", id: component.id, value: e.currentTarget.value })}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        style={{
          boxSizing: "border-box",
          width: "100%",
          height: "100%",
          padding: "0 14px",
          // 16 px or more keeps iOS from zooming the page when the field is focused.
          fontSize: 18,
          fontWeight: 600,
          letterSpacing: "0.03em",
          color: "#ffffff",
          background: "rgba(255,255,255,0.06)",
          border: "1px solid rgba(255,255,255,0.18)",
          borderRadius: 10,
          outline: "none",
        }}
      />
      <EffectOverlay effect={effect} />
    </div>
  );
}
