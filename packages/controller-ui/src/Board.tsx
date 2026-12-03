import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PointerEvent, ReactElement } from "react";
import type { BoardComponent } from "@motionflow/protocol";
import type { ComponentEvent, ViewEffect } from "./gestures";
import { EffectOverlay } from "./EffectOverlay";

export interface BoardProps {
  component: BoardComponent;
  onEvent: (e: ComponentEvent) => void;
  effect?: ViewEffect;
  disabled?: boolean;
}

/** Share of the box the palette row takes when there is one. */
const PALETTE_SHARE = 0.24;
/** A press that moves less than this many pixels is a tap. */
const TAP_SLOP = 8;

type Drag =
  | { kind: "item"; id: string; pointer: number; startX: number; startY: number; moved: boolean }
  | {
      kind: "palette";
      id: string;
      label: string;
      pointer: number;
      startX: number;
      startY: number;
      moved: boolean;
      /**
       * Decided by the first movement: sideways scrolls the row, anything else drags the entry
       * out toward the surface. `null` until the finger has moved past the tap slop.
       */
      mode: "scroll" | "drag" | null;
      /** The row's scroll offset when the finger went down. */
      scrollStart: number;
      /** Recent finger positions, for the fling when a scroll ends. */
      trail: { x: number; t: number }[];
    };

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

/**
 * A surface you put things on. A row of palette entries sits above it: tap one to add it, or
 * drag it onto the surface and let go where it should go. Drag an item on the surface to move
 * it, and tap it to select it. The page owns what is on the surface: while a finger is down
 * the board shows where the item is being dragged, and after that it shows what the page sends.
 */
export function Board(props: BoardProps): ReactElement {
  const { component, onEvent, effect, disabled } = props;
  const root = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const fling = useRef<number | null>(null);
  useEffect(() => () => {
    if (fling.current !== null) cancelAnimationFrame(fling.current);
  }, []);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [drag, setDrag] = useState<Drag | null>(null);
  /** Where a dragged item is, or where a dragged palette entry hovers, in surface fractions. */
  const [at, setAt] = useState<{ x: number; y: number; over: boolean } | null>(null);
  /** Last position sent for each item, kept until the page's Layout catches up. */
  const [moved, setMoved] = useState<Record<string, { x: number; y: number }>>({});

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = (): void => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // A new Layout from the page is the truth again.
  const itemsKey = component.items.map((i) => `${i.id}:${i.x}:${i.y}`).join("|");
  useEffect(() => {
    if (drag === null) setMoved({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemsKey]);

  const palette = component.palette ?? [];
  const paletteH = palette.length > 0 ? size.h * PALETTE_SHARE : 0;
  const aspect = component.aspect ?? 1;
  const roomW = size.w;
  const roomH = Math.max(0, size.h - paletteH - (palette.length > 0 ? 6 : 0));
  const surfW = Math.min(roomW, roomH * aspect);
  const surfH = aspect > 0 ? surfW / aspect : 0;

  const toSurface = (clientX: number, clientY: number): { x: number; y: number; over: boolean } => {
    const r = surface.current?.getBoundingClientRect();
    if (!r || r.width === 0 || r.height === 0) return { x: 0.5, y: 0.5, over: false };
    const x = (clientX - r.left) / r.width;
    const y = (clientY - r.top) / r.height;
    return { x: clamp01(x), y: clamp01(y), over: x >= 0 && x <= 1 && y >= 0 && y <= 1 };
  };

  const begin = (e: PointerEvent<HTMLElement>, d: Drag): void => {
    if (disabled || drag !== null) return;
    e.stopPropagation();
    root.current?.setPointerCapture(e.pointerId);
    setDrag(d);
    if (d.kind === "item") onEvent({ type: "board", id: component.id, op: "select", item: d.id });
  };

  const onMove = (e: PointerEvent<HTMLDivElement>): void => {
    if (drag === null || e.pointerId !== drag.pointer) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const far = Math.hypot(dx, dy) > TAP_SLOP;
    if (!drag.moved && !far) return;
    if (drag.kind === "palette") {
      const mode = drag.mode ?? (Math.abs(dx) > Math.abs(dy) ? "scroll" : "drag");
      if (mode === "scroll") {
        if (row.current) row.current.scrollLeft = drag.scrollStart - dx;
        const trail = [...drag.trail, { x: e.clientX, t: e.timeStamp }].slice(-5);
        setDrag({ ...drag, moved: true, mode, trail });
        return;
      }
      if (!drag.moved || drag.mode === null) setDrag({ ...drag, moved: true, mode });
    } else if (!drag.moved) {
      setDrag({ ...drag, moved: true });
    }
    const p = toSurface(e.clientX, e.clientY);
    setAt(p);
    if (drag.kind === "item") {
      setMoved((m) => ({ ...m, [drag.id]: { x: p.x, y: p.y } }));
      onEvent({ type: "board", id: component.id, op: "move", phase: "move", item: drag.id, x: p.x, y: p.y });
    }
  };

  const onUp = (e: PointerEvent<HTMLDivElement>): void => {
    if (drag === null || e.pointerId !== drag.pointer) return;
    if (drag.kind === "palette") {
      if (!drag.moved) onEvent({ type: "board", id: component.id, op: "add", key: drag.id });
      else if (drag.mode === "scroll") startFling(drag.trail);
      else {
        const p = toSurface(e.clientX, e.clientY);
        if (p.over) onEvent({ type: "board", id: component.id, op: "add", key: drag.id, x: p.x, y: p.y });
      }
    } else if (drag.moved) {
      const p = toSurface(e.clientX, e.clientY);
      onEvent({ type: "board", id: component.id, op: "move", phase: "end", item: drag.id, x: p.x, y: p.y });
    }
    setDrag(null);
    setAt(null);
  };

  /** Lets a quick swipe of the row keep gliding for a moment after the finger lifts. */
  const startFling = (trail: { x: number; t: number }[]): void => {
    const first = trail[0];
    const last = trail[trail.length - 1];
    const el = row.current;
    if (!first || !last || !el || last.t - first.t <= 0) return;
    let v = -(last.x - first.x) / (last.t - first.t); // pixels per millisecond
    let prev = performance.now();
    const step = (now: number): void => {
      const dt = now - prev;
      prev = now;
      el.scrollLeft += v * dt;
      v *= Math.pow(0.994, dt);
      fling.current = Math.abs(v) > 0.02 ? requestAnimationFrame(step) : null;
    };
    if (fling.current !== null) cancelAnimationFrame(fling.current);
    fling.current = requestAnimationFrame(step);
  };

  const onCancel = (): void => {
    setDrag(null);
    setAt(null);
  };

  const selected = component.selected;
  const glyphFont = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",system-ui,sans-serif';

  return (
    <div
      ref={root}
      data-component-id={component.id}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onCancel}
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        touchAction: "none",
        userSelect: "none",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: palette.length > 0 ? 6 : 0,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      {palette.length > 0 ? (
        <div
          ref={row}
          style={{
            width: "100%",
            height: paletteH,
            flex: "none",
            display: "flex",
            gap: 4,
            overflowX: "auto",
            overflowY: "hidden",
            scrollbarWidth: "none",
            // Soft edges show that the row goes on.
            WebkitMaskImage: "linear-gradient(90deg, transparent 0, #000 16px, #000 calc(100% - 16px), transparent 100%)",
            maskImage: "linear-gradient(90deg, transparent 0, #000 16px, #000 calc(100% - 16px), transparent 100%)",
          }}
        >
          {palette.map((p) => (
            <div
              key={p.id}
              role="button"
              data-palette-id={p.id}
              onPointerDown={(e) => {
                if (fling.current !== null) {
                  cancelAnimationFrame(fling.current);
                  fling.current = null;
                }
                begin(e, {
                  kind: "palette",
                  id: p.id,
                  label: p.label,
                  pointer: e.pointerId,
                  startX: e.clientX,
                  startY: e.clientY,
                  moved: false,
                  mode: null,
                  scrollStart: row.current?.scrollLeft ?? 0,
                  trail: [{ x: e.clientX, t: e.timeStamp }],
                });
              }}
              style={{
                flex: "1 0 auto",
                minWidth: paletteH * 0.9,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                borderRadius: 10,
                border: "1px solid rgba(255,255,255,0.06)",
                background:
                  drag?.kind === "palette" && drag.id === p.id && drag.mode !== "scroll"
                    ? "rgba(255,255,255,0.14)"
                    : "rgba(255,255,255,0.03)",
                fontFamily: glyphFont,
                fontSize: Math.max(12, paletteH * 0.55),
                touchAction: "none",
              }}
            >
              {p.label}
            </div>
          ))}
        </div>
      ) : null}
      <div
        ref={surface}
        onPointerDown={(e) => {
          if (disabled || drag !== null) return;
          if (e.target === e.currentTarget) onEvent({ type: "board", id: component.id, op: "select" });
        }}
        style={{
          position: "relative",
          width: surfW,
          height: surfH,
          flex: "none",
          borderRadius: 10,
          overflow: "hidden",
          background: component.color ?? "#22252e",
          boxShadow:
            drag?.kind === "palette" && drag.mode === "drag" && at?.over ? "0 0 0 2px #ffffff inset" : "0 0 0 1px rgba(255,255,255,0.1) inset",
        }}
      >
        {component.items.map((item) => {
          const pos = moved[item.id] ?? item;
          const isSel = item.id === selected;
          return (
            <div
              key={item.id}
              role="button"
              data-item-id={item.id}
              data-selected={isSel ? "true" : "false"}
              onPointerDown={(e) =>
                begin(e, { kind: "item", id: item.id, pointer: e.pointerId, startX: e.clientX, startY: e.clientY, moved: false })
              }
              style={{
                position: "absolute",
                left: pos.x * surfW,
                top: pos.y * surfH,
                transform: `translate(-50%, -50%) rotate(${item.rotation ?? 0}deg)`,
                fontFamily: glyphFont,
                fontSize: Math.max(8, item.size * surfH),
                lineHeight: 1,
                padding: 2,
                borderRadius: 6,
                outline: isSel ? "2px dashed rgba(255,255,255,0.9)" : "none",
                outlineOffset: 2,
                touchAction: "none",
                cursor: "grab",
              }}
            >
              {item.label}
            </div>
          );
        })}
      </div>
      {drag?.kind === "palette" && drag.mode === "drag" && at ? (
        <div
          aria-hidden
          style={{
            position: "absolute",
            left: (size.w - surfW) / 2 + at.x * surfW,
            top: (palette.length > 0 ? paletteH + 6 : 0) + at.y * surfH,
            transform: "translate(-50%, -50%)",
            fontFamily: glyphFont,
            fontSize: Math.max(16, surfH * 0.2),
            opacity: at.over ? 0.9 : 0.4,
            pointerEvents: "none",
          }}
        >
          {drag.label}
        </div>
      ) : null}
      <EffectOverlay effect={effect} />
    </div>
  );
}
