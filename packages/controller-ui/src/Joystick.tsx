import { useRef, useState } from "react";
import type { PointerEvent, ReactElement } from "react";
import type { JoystickComponent } from "@motionflow/protocol";
import { computeJoystickVector, createJoystickGesture } from "./gestures";
import type { ComponentEvent, ViewEffect } from "./gestures";
import { EffectOverlay } from "./EffectOverlay";

export interface JoystickProps {
  component: JoystickComponent;
  onEvent: (e: ComponentEvent) => void;
  effect?: ViewEffect;
  disabled?: boolean;
}

/** A virtual stick. Emits x (right positive) and y (up positive) in [-1, 1]. */
export function Joystick(props: JoystickProps): ReactElement {
  const { component, onEvent, effect, disabled } = props;
  const [vec, setVec] = useState({ x: 0, y: 0 });
  const eventRef = useRef(onEvent);
  eventRef.current = onEvent;
  const gestureRef = useRef<ReturnType<typeof createJoystickGesture>>();
  gestureRef.current ??= createJoystickGesture(component.id, (ev) => eventRef.current(ev), setVec);
  const gesture = gestureRef.current;
  const vectorOf = (e: PointerEvent<HTMLDivElement>): { x: number; y: number } => {
    const r = e.currentTarget.getBoundingClientRect();
    const radius = Math.min(r.width, r.height) / 2;
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = r.top + r.height / 2 - e.clientY;
    return computeJoystickVector(dx, dy, radius, component.deadZone);
  };
  const end = (): void => gesture.end();
  if (component.variant === "pull") {
    return (
      <div
        data-component-id={component.id}
        onPointerDown={(e) => {
          if (disabled || gesture.isActive()) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          gesture.start(vectorOf(e));
        }}
        onPointerMove={(e) => {
          if (gesture.isActive()) gesture.move(vectorOf(e));
        }}
        onPointerUp={end}
        onPointerCancel={end}
        style={{
          position: "relative",
          width: "100%",
          height: "100%",
          boxSizing: "border-box",
          touchAction: "none",
          userSelect: "none",
          borderRadius: "50%",
          border: "2px solid rgba(255,255,255,0.18)",
          background: "radial-gradient(circle at 50% 40%, #2a2016 0%, #120d08 75%)",
          boxShadow: "0 6px 18px rgba(0,0,0,0.55), inset 0 0 30px rgba(0,0,0,0.7)",
          opacity: disabled ? 0.5 : 1,
          overflow: "hidden",
        }}
      >
        <PullArt x={vec.x} y={vec.y} label={component.label} />
        <EffectOverlay effect={effect} />
      </div>
    );
  }
  return (
    <div
      data-component-id={component.id}
      onPointerDown={(e) => {
        if (disabled || gesture.isActive()) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        gesture.start(vectorOf(e));
      }}
      onPointerMove={(e) => {
        if (gesture.isActive()) gesture.move(vectorOf(e));
      }}
      onPointerUp={end}
      onPointerCancel={end}
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        touchAction: "none",
        userSelect: "none",
        borderRadius: "50%",
        border: "2px solid rgba(255,255,255,0.25)",
        background: "radial-gradient(circle at 50% 50%, #2c3a4a 0%, #161d27 70%)",
        boxShadow: "0 6px 16px rgba(0,0,0,0.5), inset 0 0 24px rgba(0,0,0,0.6)",
        opacity: disabled ? 0.5 : 1,
      }}
    >
      {component.label ? (
        <div
          aria-hidden
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "flex-end",
            justifyContent: "center",
            paddingBottom: "12%",
            fontSize: 13,
            fontWeight: 800,
            letterSpacing: "0.14em",
            color: "rgba(255,255,255,0.45)",
            pointerEvents: "none",
          }}
        >
          {component.label}
        </div>
      ) : null}
      {vec.x !== 0 || vec.y !== 0 ? (
        <svg
          aria-hidden
          viewBox="0 0 100 100"
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}
        >
          <line
            x1="50"
            y1="50"
            x2={50 + vec.x * 40}
            y2={50 - vec.y * 40}
            stroke="rgba(255,255,255,0.55)"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      ) : null}
      <div
        style={{
          position: "absolute",
          left: `${50 + vec.x * 40}%`,
          top: `${50 - vec.y * 40}%`,
          width: "28%",
          height: "28%",
          transform: "translate(-50%, -50%)",
          borderRadius: "50%",
          background: "radial-gradient(circle at 35% 30%, #ffffff 0%, #b8c4d0 100%)",
          boxShadow: "0 4px 10px rgba(0,0,0,0.6)",
          pointerEvents: "none",
        }}
      />
      <EffectOverlay effect={effect} />
    </div>
  );
}

/**
 * Artwork for the `pull` variant, in a 100 x 100 box. Dragged toward the bottom, it is a drawn
 * bow: the string runs from the arc's tips to the thumb, the arrow points away from the pull and
 * a ring shows the power. Dragged toward the top or the sides it is a plain stick.
 */
function PullArt({ x, y, label }: { x: number; y: number; label?: string }): ReactElement {
  const power = Math.min(1, Math.hypot(x, y));
  const pulling = y < -0.1;
  const moving = !pulling && power > 0.02;
  const active = pulling;
  // Thumb point. At rest the string is straight between the tips.
  const tx = active ? 50 + x * 40 : 50;
  const ty = active ? 50 - y * 40 : 30;
  // The arrow points from the thumb away from the pull direction.
  const dx = active ? -x / power : 0;
  const dy = active ? y / power : -1;
  const len = 34 + power * 10;
  const hx = tx + dx * len;
  const hy = ty + dy * len;
  const hue = Math.round(power * 120);
  const glow = `hsl(${hue}, 95%, 60%)`;
  const ring = 2 * Math.PI * 44;
  return (
    <svg
      aria-hidden
      viewBox="0 0 100 100"
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}
    >
      <defs>
        <filter id="pull-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="1.6" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <circle cx="50" cy="50" r="44" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="3" />
      <circle
        cx="50"
        cy="50"
        r="44"
        fill="none"
        stroke={glow}
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={`${ring * power} ${ring}`}
        transform="rotate(-90 50 50)"
        filter="url(#pull-glow)"
        opacity={active ? 1 : 0}
      />
      <path d="M14 34 Q50 4 86 34" fill="none" stroke="#c48a4a" strokeWidth="4.5" strokeLinecap="round" />
      <path d="M14 34 Q50 4 86 34" fill="none" stroke="#f0c48a" strokeWidth="1.2" strokeLinecap="round" opacity="0.7" />
      <polyline
        points={`14,34 ${tx},${ty} 86,34`}
        fill="none"
        stroke={active ? "#fff6dc" : "rgba(255,246,220,0.6)"}
        strokeWidth="1.3"
      />
      <g filter={active ? "url(#pull-glow)" : undefined}>
        <line x1={tx} y1={ty} x2={hx} y2={hy} stroke="#e9d3a6" strokeWidth="2.2" strokeLinecap="round" />
        <polygon
          points={`${hx + dx * 7},${hy + dy * 7} ${hx - dy * 4},${hy + dx * 4} ${hx + dy * 4},${hy - dx * 4}`}
          fill={active ? glow : "#cfd6dd"}
        />
        <line
          x1={tx}
          y1={ty}
          x2={tx + dx * 7 - dy * 4}
          y2={ty + dy * 7 + dx * 4}
          stroke="#e0533f"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <line
          x1={tx}
          y1={ty}
          x2={tx + dx * 7 + dy * 4}
          y2={ty + dy * 7 - dx * 4}
          stroke="#e0533f"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </g>
      {/* Stick cues: chevrons at the top and the sides. */}
      <g fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="45,15 50,10 55,15" />
        <polyline points="13,46 8,51 13,56" />
        <polyline points="87,46 92,51 87,56" />
      </g>
      {moving ? (
        <>
          <line
            x1="50"
            y1="50"
            x2={50 + x * 40}
            y2={50 - y * 40}
            stroke="rgba(160,220,255,0.6)"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle cx={50 + x * 40} cy={50 - y * 40} r="8" fill="rgba(160,220,255,0.85)" filter="url(#pull-glow)" />
        </>
      ) : null}
      <circle cx={tx} cy={ty} r={active ? 5 : 3.5} fill={active ? "#ffffff" : "rgba(255,255,255,0.5)"} />
      <text
        x="50"
        y="86"
        textAnchor="middle"
        fontSize="9"
        fontWeight="800"
        letterSpacing="1.5"
        fill={active ? glow : "rgba(255,255,255,0.5)"}
      >
        {active ? `${Math.round(power * 100)}%` : (label ?? "")}
      </text>
    </svg>
  );
}
