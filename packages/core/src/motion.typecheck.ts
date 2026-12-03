// Compile-time checks only. Never executed; verified by `pnpm typecheck` (tsc).
import type { FeedbackPayload, Layout } from "@motionflow/protocol";
import { createMotion } from "./motion.js";
import { radarPoints, type RadarPoint } from "./radar.js";

export function typeChecks(): void {
  const m = createMotion({ relayUrl: "ws://localhost:1", controllerUrl: "http://localhost:2/" });

  m.on("button.fire", (e) => {
    const name: "button.fire" = e.name;
    const id: string = e.deviceId;
    void name;
    void id;
  });
  m.on("device.connected", (e) => {
    const id: string = e.deviceId;
    void id;
  });
  m.on("error", (e) => {
    const code: string = e.code;
    void code;
  });

  // Names outside the event map are Layout-defined Input_Names and get an InputEvent.
  m.on("not.in.map", (e) => {
    const id: string = e.deviceId;
    void id;
  });
  m.on("mode.changed", (e) => {
    const n: string = e.name;
    void n;
  });
  m.on("layout.rejected", (e) => {
    const p: string = e.path;
    void p;
  });
  const active: string | null = m.activeMode;
  void active;

  const layout: Layout = { components: [] };
  m.setLayout(layout);
  m.registerMode("aim", layout);
  m.setMode("aim");
  const fb = {} as FeedbackPayload;
  m.feedback(fb);
  const off: () => void = m.on("custom.name", (e) => void e.payload);

  const points: RadarPoint[] = radarPoints({ x: 0, y: 0 }, [{ x: 1, y: 1, label: "a" }], {
    range: 10,
    heading: 90,
  });
  m.feedback({ kind: "radar", componentId: "radar", points });
  // @ts-expect-error range is required
  radarPoints({ x: 0, y: 0 }, [], {});

  // @ts-expect-error mode name must be a string
  m.setMode(1);
  // @ts-expect-error Layout-defined names get an InputEvent, not a string
  m.on("custom.name", (e: string) => void e);
  void off;

  // @ts-expect-error handler payload must match the event map entry
  m.on("device.connected", (e: { nope: number }) => void e);
}
