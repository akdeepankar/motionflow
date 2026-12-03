import { useLayoutEffect, useRef, useState } from "react";
import type { MouseEvent, PointerEvent, ReactElement } from "react";
import type { ButtonComponent } from "@motionflow/protocol";
import { createButtonGesture, isInsideRect } from "./gestures";
import type { ComponentEvent, ViewEffect } from "./gestures";
import { EffectOverlay } from "./EffectOverlay";

export interface ButtonProps {
  component: ButtonComponent;
  onEvent: (e: ComponentEvent) => void;
  effect?: ViewEffect;
  disabled?: boolean;
  /** Replaces the Layout's label, for example while the page needs a permission tap. */
  label?: string;
  /**
   * When set, a tap runs this click handler instead of sending a press. It runs inside the
   * click event, so browser permission prompts keep the user gesture.
   */
  onActivate?: (event: MouseEvent<HTMLDivElement>) => void;
}

/** A press-and-release button. Cancel or moving outside its rect counts as release. */
export function Button(props: ButtonProps): ReactElement {
  const { component, onEvent, effect, disabled, label, onActivate } = props;
  const flat = component.variant === "flat";
  const base = component.color ?? "#3a4f66";
  const text = label ?? component.label ?? "";
  const textRef = useRef<HTMLSpanElement>(null);
  // Shrink a label that is wider than its button, measured after layout and on resize.
  useLayoutEffect(() => {
    const span = textRef.current;
    const box = span?.parentElement;
    if (!span || !box) return;
    const fit = (): void => {
      span.style.fontSize = "";
      const avail = box.clientWidth * 0.86;
      const width = span.offsetWidth;
      if (avail > 0 && width > avail) {
        const size = parseFloat(getComputedStyle(span).fontSize) || 16;
        span.style.fontSize = `${Math.max(9, (size * avail) / width)}px`;
      }
    };
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(fit);
    ro.observe(box);
    return () => ro.disconnect();
  }, [text]);
  const [pressed, setPressed] = useState(false);
  const eventRef = useRef(onEvent);
  eventRef.current = onEvent;
  const gestureRef = useRef<ReturnType<typeof createButtonGesture>>();
  gestureRef.current ??= createButtonGesture(component.id, (ev) => eventRef.current(ev), setPressed);
  const gesture = gestureRef.current;
  const release = (): void => gesture.release();
  const onDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (disabled || onActivate || gesture.isDown()) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    gesture.down();
  };
  const onMove = (e: PointerEvent<HTMLDivElement>): void => {
    gesture.move(isInsideRect(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect()));
  };
  return (
    <div
      role="button"
      aria-pressed={pressed}
      data-component-id={component.id}
      data-pressed={pressed ? "true" : "false"}
      onClick={onActivate}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={release}
      onPointerCancel={release}
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        touchAction: "none",
        userSelect: "none",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        ...(flat
          ? {
              borderRadius: 10,
              border: component.color ? `1px solid ${component.color}` : "1px solid rgba(255,255,255,0.08)",
              color: component.color ? "#0a0b10" : "rgba(255,255,255,0.72)",
              fontWeight: 500,
              fontSize: "clamp(12px, 3.4vw, 18px)",
              letterSpacing: "0.06em",
              background: component.color ?? (pressed ? "rgba(255,255,255,0.12)" : "rgba(255,255,255,0.03)"),
              filter: pressed ? "brightness(1.25)" : "none",
              transition: "background 80ms",
            }
          : {
              borderRadius: 18,
              border: "1px solid rgba(255,255,255,0.22)",
              color: "#fff",
              fontWeight: 800,
              fontSize: "clamp(14px, 4.4vw, 26px)",
              letterSpacing: "0.12em",
              textShadow: "0 2px 6px rgba(0,0,0,0.6)",
              background: pressed
                ? `linear-gradient(180deg, ${base}aa 0%, ${base} 100%)`
                : `linear-gradient(180deg, ${base} 0%, ${base}99 100%), #000`,
              filter: pressed ? "brightness(1.35)" : "none",
              boxShadow: pressed
                ? "inset 0 4px 14px rgba(0,0,0,0.55)"
                : "0 6px 16px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.25)",
              transform: pressed ? "scale(0.97)" : "none",
              transition: "transform 60ms, background 80ms",
            }),
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <span ref={textRef} style={{ whiteSpace: "nowrap" }}>
        {text}
      </span>
      <EffectOverlay effect={effect} />
    </div>
  );
}
