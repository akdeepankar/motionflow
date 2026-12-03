import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PointerEvent, ReactElement } from "react";
import type { SliderComponent } from "@motionflow/protocol";
import { quantizeSlider } from "./gestures";
import type { ComponentEvent, ViewEffect } from "./gestures";
import { EffectOverlay } from "./EffectOverlay";

export interface SliderProps {
  component: SliderComponent;
  onEvent: (e: ComponentEvent) => void;
  effect?: ViewEffect;
  disabled?: boolean;
}

/** A horizontal slider. Emits a value in [min, max], snapped to the step when one is set. */
export function Slider(props: SliderProps): ReactElement {
  if (props.component.variant === "dial") return <Dial {...props} />;
  if (props.component.variant === "swipe") return <Swipe {...props} />;
  return <Bar {...props} />;
}

function Bar(props: SliderProps): ReactElement {
  const { component, onEvent, effect, disabled } = props;
  const [value, setValue] = useState<number>(component.value ?? component.min);
  const activeRef = useRef(false);
  const lastRef = useRef<number>(component.value ?? component.min);
  // Follow the value the host sends (after switching screens, say), unless a finger is on the bar.
  useEffect(() => {
    if (activeRef.current) return;
    const v = component.value ?? component.min;
    lastRef.current = v;
    setValue(v);
  }, [component.value, component.min]);
  const update = (e: PointerEvent<HTMLDivElement>): void => {
    const r = e.currentTarget.getBoundingClientRect();
    const pos = r.width > 0 ? (e.clientX - r.left) / r.width : 0;
    const v = quantizeSlider(pos, component);
    lastRef.current = v;
    setValue(v);
    onEvent({ type: "slider", id: component.id, phase: "move", value: v });
  };
  const end = (): void => {
    if (!activeRef.current) return;
    activeRef.current = false;
    onEvent({ type: "slider", id: component.id, phase: "end", value: lastRef.current });
  };
  const span = component.max - component.min;
  const fill = span > 0 ? ((value - component.min) / span) * 100 : 0;
  // A slim track with a round thumb and a small caption: nothing else on it.
  return (
    <div
      data-component-id={component.id}
      onPointerDown={(e) => {
        if (disabled || activeRef.current) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        activeRef.current = true;
        update(e);
      }}
      onPointerMove={(e) => {
        if (activeRef.current) update(e);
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
        color: "#fff",
        opacity: disabled ? 0.5 : 1,
      }}
    >
      {component.label ? (
        <div
          style={{
            position: "absolute",
            left: 4,
            top: "6%",
            fontSize: 11,
            fontWeight: 600,
            letterSpacing: "0.16em",
            color: "rgba(255,255,255,0.55)",
            pointerEvents: "none",
          }}
        >
          {component.label}
        </div>
      ) : null}
      <div
        style={{
          position: "absolute",
          left: 10,
          right: 10,
          top: component.label ? "62%" : "50%",
          height: 4,
          marginTop: -2,
          borderRadius: 2,
          background: "rgba(255,255,255,0.16)",
          pointerEvents: "none",
        }}
      >
        <div style={{ width: `${fill}%`, height: "100%", borderRadius: 2, background: "#fff" }} />
        <div
          style={{
            position: "absolute",
            left: `${fill}%`,
            top: "50%",
            width: 20,
            height: 20,
            marginLeft: -10,
            marginTop: -10,
            borderRadius: "50%",
            background: "#fff",
            boxShadow: "0 2px 8px rgba(0,0,0,0.5)",
          }}
        />
      </div>
      <EffectOverlay effect={effect} />
    </div>
  );
}
/** Number of choices on a dial. */
function dialCount(c: SliderProps["component"]): number {
  const step = c.step !== undefined && c.step > 0 ? c.step : 1;
  const fromRange = Math.floor((c.max - c.min) / step + 1e-9) + 1;
  return Math.max(1, Math.min(8, c.labels ? Math.min(c.labels.length, fromRange) : fromRange));
}

/**
 * A wheel along the bottom of its box, with only the top part showing. Drag sideways to turn it;
 * the choice under the red pointer is picked when you let go, and one event is sent then.
 */
function Dial(props: SliderProps): ReactElement {
  const { component, onEvent, effect, disabled } = props;
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const step = component.step !== undefined && component.step > 0 ? component.step : 1;
  const n = dialCount(component);
  const indexOf = (v: number | undefined): number =>
    Math.min(n - 1, Math.max(0, Math.round(((v ?? component.min) - component.min) / step)));
  // With no `step` the wheel turns freely: it reports a value on every move, not only at the end.
  const continuous = component.step === undefined;
  const startIndex = indexOf(component.value);
  // The wheel's angle in radians. Choice i sits at i * spacing from the top when the wheel is at 0.
  const [theta, setTheta] = useState(0);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ x: number; theta: number } | null>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = (): void => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const R = Math.max(size.w * 0.62, size.h * 2.2, 40);
  const labelR = R * 0.8;
  const spacing = Math.min(0.62, Math.max(0.3, (size.w * 0.22) / Math.max(labelR, 1)));
  const maxTheta = (n - 1) * spacing;

  // Follow the value the host sends (for example after switching screens), unless a finger is on the wheel.
  const startTheta = continuous
    ? Math.min(n - 1, Math.max(0, ((component.value ?? component.min) - component.min) / step)) * spacing
    : startIndex * spacing;
  useEffect(() => {
    if (!drag.current) setTheta(startTheta);
  }, [startTheta]);
  const valueAt = (t: number): number => component.min + Math.min(n - 1, Math.max(0, t / spacing)) * step;

  const nearest = (t: number): number => Math.min(n - 1, Math.max(0, Math.round(t / spacing)));
  const shownIndex = nearest(theta);

  const labels = Array.from({ length: n }, (_, i) => component.labels?.[i] ?? String(component.min + i * step));
  const topY = size.h * 0.24;
  const cx = size.w / 2;
  const cy = topY + R;
  const deg = (r: number): number => (r * 180) / Math.PI;

  const finish = (): void => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    setDragging(false);
    if (continuous) {
      const t = Math.min(maxTheta, Math.max(0, theta));
      setTheta(t);
      onEvent({ type: "slider", id: component.id, phase: "end", value: valueAt(t) });
      return;
    }
    const i = nearest(theta);
    setTheta(i * spacing);
    if (i !== startIndex) onEvent({ type: "slider", id: component.id, phase: "end", value: component.min + i * step });
  };

  return (
    <div
      ref={box}
      data-component-id={component.id}
      onPointerDown={(e) => {
        if (disabled || drag.current) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, theta };
        setDragging(true);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        // The rim follows the finger: dragging right turns the wheel so that earlier choices come round.
        const next = d.theta - (e.clientX - d.x) / labelR;
        const t = Math.min(maxTheta + spacing * 0.3, Math.max(-spacing * 0.3, next));
        setTheta(t);
        if (continuous) {
          onEvent({ type: "slider", id: component.id, phase: "move", value: valueAt(Math.min(maxTheta, Math.max(0, t))) });
        }
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        touchAction: "none",
        userSelect: "none",
        overflow: "hidden",
        borderRadius: 16,
        background: "linear-gradient(180deg, rgba(8,10,16,0.0) 0%, rgba(8,10,16,0.55) 100%)",
        opacity: disabled ? 0.5 : 1,
      }}
    >
      {size.w > 0 ? (
        <svg width={size.w} height={size.h} style={{ position: "absolute", inset: 0, pointerEvents: "none" }} aria-hidden>
          <defs>
            <radialGradient id={`dial-face-${component.id}`} cx="50%" cy="0%" r="100%">
              <stop offset="0%" stopColor="#2b3340" />
              <stop offset="100%" stopColor="#10141b" />
            </radialGradient>
          </defs>
          <circle cx={cx} cy={cy} r={R} fill={`url(#dial-face-${component.id})`} stroke="rgba(255,255,255,0.28)" strokeWidth="2" />
          <circle cx={cx} cy={cy} r={R - 6} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
          <g
            transform={`rotate(${-deg(theta)} ${cx} ${cy})`}
            style={{ transition: dragging || continuous ? "none" : "transform 180ms ease-out" }}
          >
            {Array.from({ length: n * 6 + 1 }, (_, k) => {
              const a = -spacing * 0.5 + (k * spacing) / 6;
              if (a > (n - 1) * spacing + spacing * 0.5 + 1e-9) return null;
              const major = k % 6 === 3;
              return (
                <line
                  key={k}
                  x1={cx}
                  y1={cy - R + 2}
                  x2={cx}
                  y2={cy - R + (major ? 14 : 8)}
                  stroke={major ? "rgba(255,255,255,0.5)" : "rgba(255,255,255,0.22)"}
                  strokeWidth={major ? 2 : 1}
                  transform={`rotate(${deg(a)} ${cx} ${cy})`}
                />
              );
            })}
            {labels.map((t, i) => {
              const on = i === shownIndex;
              return (
                <text
                  key={i}
                  x={cx}
                  y={cy - labelR}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  transform={`rotate(${deg(i * spacing)} ${cx} ${cy})`}
                  fontSize={on ? 17 : 14}
                  fontWeight={800}
                  letterSpacing="1.5"
                  fill={on ? "#ffffff" : "rgba(255,255,255,0.45)"}
                  style={{ transition: "fill 120ms", filter: on ? "drop-shadow(0 0 6px rgba(255,255,255,0.8))" : "none" }}
                >
                  {t}
                </text>
              );
            })}
          </g>
          <polygon
            points={`${cx - 9},${topY - 12} ${cx + 9},${topY - 12} ${cx},${topY + 2}`}
            fill="#ffffff"
            stroke="rgba(255,255,255,0.6)"
            strokeWidth="1"
          />
        </svg>
      ) : null}
      <EffectOverlay effect={effect} />
    </div>
  );
}

/**
 * A quiet panel that shows the current choice. Swipe left for the next one and right for the
 * previous one; the choices wrap round. One event is sent when the finger lifts.
 */
function Swipe(props: SliderProps): ReactElement {
  const { component, onEvent, effect, disabled } = props;
  const step = component.step !== undefined && component.step > 0 ? component.step : 1;
  const n = Math.max(1, component.labels?.length ?? Math.floor((component.max - component.min) / step + 1e-9) + 1);
  const start = Math.min(n - 1, Math.max(0, Math.round(((component.value ?? component.min) - component.min) / step)));
  const [index, setIndex] = useState(start);
  const [offset, setOffset] = useState(0);
  const [settling, setSettling] = useState(false);
  // A new set of choices (another category, say) starts again from the first.
  const choices = (component.labels ?? []).join("|");
  useEffect(() => {
    setIndex(start);
  }, [choices, start]);
  const drag = useRef<{ x: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const label = component.labels?.[index] ?? String(component.min + index * step);
  const finish = (): void => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const width = box.current?.clientWidth ?? 300;
    const far = Math.max(36, width * 0.16);
    if (Math.abs(offset) >= far && n > 1) {
      const dir = offset < 0 ? 1 : -1;
      const next = (index + dir + n) % n;
      setIndex(next);
      // The new label slides in from the side the swipe is heading to.
      setSettling(false);
      setOffset(-dir * width * 0.25);
      requestAnimationFrame(() => {
        setSettling(true);
        setOffset(0);
      });
      onEvent({ type: "slider", id: component.id, phase: "end", value: component.min + next * step });
    } else {
      setSettling(true);
      setOffset(0);
    }
  };
  return (
    <div
      ref={box}
      data-component-id={component.id}
      onPointerDown={(e) => {
        if (disabled || drag.current) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX };
        setSettling(false);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d) setOffset(e.clientX - d.x);
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        touchAction: "none",
        userSelect: "none",
        overflow: "hidden",
        borderRadius: 18,
        border: "1px solid rgba(255,255,255,0.12)",
        background: "linear-gradient(180deg, rgba(255,255,255,0.07), rgba(255,255,255,0.02))",
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <div
        aria-hidden
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 16px",
          fontSize: 26,
          color: "rgba(255,255,255,0.28)",
          pointerEvents: "none",
        }}
      >
        <span>‹</span>
        <span>›</span>
      </div>
      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          paddingBottom: 14,
          fontSize: "clamp(18px, 6vw, 28px)",
          fontWeight: 700,
          letterSpacing: "0.12em",
          color: "#fff",
          transform: `translateX(${offset}px)`,
          opacity: Math.max(0.25, 1 - Math.abs(offset) / 260),
          transition: settling ? "transform 200ms ease-out, opacity 200ms" : "none",
          pointerEvents: "none",
        }}
      >
        {label}
      </div>
      <div
        aria-hidden
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 10,
          display: "flex",
          justifyContent: "center",
          gap: 7,
          pointerEvents: "none",
        }}
      >
        {Array.from({ length: n }, (_, i) => (
          <i
            key={i}
            style={{
              width: 6,
              height: 6,
              borderRadius: "50%",
              background: i === index ? "#fff" : "rgba(255,255,255,0.25)",
              transform: i === index ? "scale(1.3)" : "none",
              transition: "background 150ms, transform 150ms",
            }}
          />
        ))}
      </div>
      <EffectOverlay effect={effect} />
    </div>
  );
}
