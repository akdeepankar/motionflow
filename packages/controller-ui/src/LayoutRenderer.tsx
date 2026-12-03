import type { MouseEvent, ReactElement } from "react";
import type { Layout, RadarPoint } from "@motionflow/protocol";
import { placementStyle } from "./gestures";
import type { ComponentEvent, ViewEffect } from "./gestures";
import { Button } from "./Button";
import { Joystick } from "./Joystick";
import { Slider } from "./Slider";
import { Keypad } from "./Keypad";
import { Board } from "./Board";
import { TextField } from "./TextField";
import { Radar } from "./Radar";
import { Square } from "./Square";
import { EffectOverlay } from "./EffectOverlay";

export interface LayoutRendererProps {
  layout: Layout;
  onEvent: (e: ComponentEvent) => void;
  /** Radar points by Component_Id. */
  radarPoints: Readonly<Record<string, readonly RadarPoint[]>>;
  /** Visual effects by Component_Id, or `screen` for the whole area. */
  effects: Readonly<Record<string, ViewEffect>>;
  disabled?: boolean;
  /** Changes the label of a button, or makes a tap run `onActivate` instead of sending a press. */
  buttonOverrides?: Readonly<
    Record<string, { label?: string; onActivate?: (event: MouseEvent<HTMLDivElement>) => void; enabled?: boolean }>
  >;
}

const NO_POINTS: readonly RadarPoint[] = [];

/** Renders a Layout with percentage absolute placement, in list order. `motion` renders nothing. */
export function LayoutRenderer(props: LayoutRendererProps): ReactElement {
  const { layout, onEvent, radarPoints, effects, disabled, buttonOverrides } = props;
  return (
    <div
      style={{ position: "relative", width: "100%", height: "100%", touchAction: "none" }}
    >
      {layout.components.map((c) => {
        const effect = effects[c.id];
        switch (c.type) {
          case "button":
            return (
              <div key={c.id} style={placementStyle(c)}>
                <Button
                  component={c}
                  onEvent={onEvent}
                  effect={effect}
                  disabled={buttonOverrides?.[c.id]?.enabled ? false : disabled}
                  label={buttonOverrides?.[c.id]?.label}
                  onActivate={buttonOverrides?.[c.id]?.onActivate}
                />
              </div>
            );
          case "joystick":
            return (
              <div key={c.id} style={placementStyle(c)}>
                <Square>
                  <Joystick component={c} onEvent={onEvent} effect={effect} disabled={disabled} />
                </Square>
              </div>
            );
          case "slider":
            return (
              <div key={c.id} style={placementStyle(c)}>
                <Slider component={c} onEvent={onEvent} effect={effect} disabled={disabled} />
              </div>
            );
          case "keypad":
            return (
              <div key={c.id} style={placementStyle(c)}>
                <Keypad component={c} onEvent={onEvent} effect={effect} disabled={disabled} />
              </div>
            );
          case "radar":
            return (
              <div key={c.id} style={placementStyle(c)}>
                <Square>
                  <Radar component={c} points={radarPoints[c.id] ?? NO_POINTS} effect={effect} />
                </Square>
              </div>
            );
          case "board":
            return (
              <div key={c.id} style={placementStyle(c)}>
                <Board component={c} onEvent={onEvent} effect={effect} disabled={disabled} />
              </div>
            );
          case "textfield":
            return (
              <div key={c.id} style={placementStyle(c)}>
                <TextField component={c} onEvent={onEvent} effect={effect} disabled={disabled} />
              </div>
            );
          case "motion":
            return null;
        }
      })}
      <EffectOverlay effect={effects.screen} />
    </div>
  );
}
