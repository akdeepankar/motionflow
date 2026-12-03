import type { ReactElement } from "react";
import type { RadarComponent, RadarPoint } from "@motionflow/protocol";
import { radarPointPosition } from "./gestures";
import type { ViewEffect } from "./gestures";
import { EffectOverlay } from "./EffectOverlay";

export interface RadarProps {
  component: RadarComponent;
  points: readonly RadarPoint[];
  effect?: ViewEffect;
}

const LINE = "rgba(160,255,160,0.35)";
const ring = (size: number) =>
  ({
    position: "absolute",
    left: `${50 - size / 2}%`,
    top: `${50 - size / 2}%`,
    width: `${size}%`,
    height: `${size}%`,
    boxSizing: "border-box",
    borderRadius: "50%",
    border: `1px solid ${LINE}`,
    pointerEvents: "none",
  }) as const;

/**
 * A circular radar display: a dark disc with two inner rings, a crosshair and an arrow for the
 * player at the center. Points are red dots; a point with a label is larger and orange.
 * Angle 0 is the top and angles grow clockwise.
 */
export function Radar(props: RadarProps): ReactElement {
  const { component, points, effect } = props;
  return (
    <div
      data-component-id={component.id}
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        touchAction: "none",
        borderRadius: "50%",
        border: `1px solid ${LINE}`,
        background: "rgba(10,16,10,0.65)",
        boxShadow: "0 4px 14px rgba(0,0,0,0.5)",
        overflow: "hidden",
        color: "#ff4d4d",
      }}
    >
      <div aria-hidden style={ring(66)} />
      <div aria-hidden style={ring(33)} />
      <div aria-hidden style={{ position: "absolute", left: 0, right: 0, top: "50%", height: 1, background: LINE }} />
      <div aria-hidden style={{ position: "absolute", top: 0, bottom: 0, left: "50%", width: 1, background: LINE }} />
      {points.map((p, i) => {
        // Position in percent of the box: the radar radius is 50% of each side.
        const pos = radarPointPosition(p, 50);
        const marked = p.label !== undefined && p.label !== "";
        return (
          <div
            key={i}
            data-radar-point=""
            style={{
              position: "absolute",
              left: `${50 + pos.x}%`,
              top: `${50 + pos.y}%`,
              transform: "translate(-50%, -50%)",
              fontSize: marked ? 16 : 11,
              lineHeight: 1,
              color: marked ? "#ff9f43" : "#ff4d4d",
              pointerEvents: "none",
              whiteSpace: "nowrap",
            }}
          >
            {"\u25CF"}
            {p.label}
          </div>
        );
      })}
      <div
        aria-hidden
        style={{
          position: "absolute",
          left: "50%",
          top: "50%",
          width: 12,
          height: 14,
          transform: "translate(-50%, -55%)",
          background: "#e8ffe8",
          clipPath: "polygon(50% 0, 100% 100%, 50% 72%, 0 100%)",
          pointerEvents: "none",
        }}
      />
      <EffectOverlay effect={effect} />
    </div>
  );
}
