import type { InputSubmission } from "@motionflow/core/controller";
import type { ComponentEvent } from "@motionflow/controller-ui";

/** Component id of the Phase 1 Fire button. It sends `button.fire` on press only. */
export const FIRE_BUTTON_ID = "button.fire";

const JOYSTICK_INTERVAL_MS = 25;

export type MotionSample =
  | { id: string; source: "tilt"; rate: number; timestamp: number; payload: { pitch: number; roll: number; heading?: number } }
  | { id: string; source: "gyroscope"; rate: number; timestamp: number; payload: { x: number; y: number; z: number } };

export interface InputBridgeOptions {
  /** Injected clock, integer epoch milliseconds. */
  now: () => number;
  /** Returns the Active_Mode name, or null when no Mode is active. Read at production time. */
  getMode: () => string | null;
}

export interface InputBridge {
  /** Maps one component event to zero or more submissions and updates the held set. */
  handle(event: ComponentEvent): InputSubmission[];
  /** Maps one motion sample to a continuous submission. */
  motion(sample: MotionSample): InputSubmission;
  /**
   * Emits one release (`.up`, zero joystick vector, or last slider value) for every held
   * component, stamped with `mode`, then clears the held set.
   */
  releaseAll(mode: string | null): InputSubmission[];
  /** Ids of components currently held. */
  heldIds(): string[];
}

type Held =
  | { type: "button" }
  | { type: "joystick" }
  | { type: "slider"; value: number };

/** Creates a pure input bridge. It holds only the held-component set. */
export function createInputBridge(options: InputBridgeOptions): InputBridge {
  const held = new Map<string, Held>();

  const stamp = (
    mode: string | null,
    s: Omit<InputSubmission, "timestamp" | "mode">,
    timestamp: number = options.now(),
  ): InputSubmission => (mode === null ? { ...s, timestamp } : { ...s, timestamp, mode });

  const release = (id: string, h: Held, mode: string | null): InputSubmission => {
    switch (h.type) {
      case "button":
        return stamp(mode, { name: `${id}.up`, payload: {}, kind: "discrete" });
      case "joystick":
        return stamp(mode, { name: id, payload: { x: 0, y: 0 }, kind: "discrete", final: true });
      case "slider":
        return stamp(mode, { name: id, payload: { value: h.value }, kind: "discrete", final: true });
    }
  };

  return {
    handle(event) {
      const mode = options.getMode();
      switch (event.type) {
        case "button": {
          if (event.id === FIRE_BUTTON_ID) {
            return event.phase === "down"
              ? [stamp(mode, { name: FIRE_BUTTON_ID, payload: {}, kind: "discrete" })]
              : [];
          }
          if (event.phase === "down") {
            held.set(event.id, { type: "button" });
            return [stamp(mode, { name: `${event.id}.down`, payload: {}, kind: "discrete" })];
          }
          held.delete(event.id);
          return [stamp(mode, { name: `${event.id}.up`, payload: {}, kind: "discrete" })];
        }
        case "joystick": {
          if (event.phase === "move") {
            held.set(event.id, { type: "joystick" });
            return [
              stamp(mode, {
                name: event.id,
                payload: { x: event.x, y: event.y },
                kind: "continuous",
                intervalMs: JOYSTICK_INTERVAL_MS,
              }),
            ];
          }
          held.delete(event.id);
          return [stamp(mode, { name: event.id, payload: { x: 0, y: 0 }, kind: "discrete", final: true })];
        }
        case "slider": {
          if (event.phase === "move") {
            held.set(event.id, { type: "slider", value: event.value });
            return [stamp(mode, { name: event.id, payload: { value: event.value }, kind: "continuous" })];
          }
          held.delete(event.id);
          return [
            stamp(mode, { name: event.id, payload: { value: event.value }, kind: "discrete", final: true }),
          ];
        }
        case "board": {
          if (event.op === "add" && event.key !== undefined) {
            const payload: Record<string, string | number> = { op: "add", key: event.key };
            if (event.x !== undefined && event.y !== undefined) {
              payload.x = event.x;
              payload.y = event.y;
            }
            return [stamp(mode, { name: event.id, payload, kind: "discrete" })];
          }
          if (event.op === "move" && event.item !== undefined && event.x !== undefined && event.y !== undefined) {
            const payload = { op: "move", item: event.item, x: event.x, y: event.y };
            return event.phase === "end"
              ? [stamp(mode, { name: event.id, payload, kind: "discrete", final: true })]
              : [stamp(mode, { name: event.id, payload, kind: "continuous", intervalMs: JOYSTICK_INTERVAL_MS })];
          }
          if (event.op === "select") {
            return [
              stamp(mode, {
                name: event.id,
                payload: event.item !== undefined ? { op: "select", item: event.item } : { op: "select" },
                kind: "discrete",
              }),
            ];
          }
          return [];
        }
        case "text":
          return [stamp(mode, { name: event.id, payload: { value: event.value }, kind: "discrete" })];
        case "keypad":
          return [
            stamp(mode, {
              name: event.id,
              payload: { componentId: event.id, keyId: event.keyId },
              kind: "discrete",
            }),
          ];
      }
    },

    motion(sample) {
      const payload: Record<string, number> =
        sample.source === "tilt"
          ? {
              pitch: sample.payload.pitch,
              roll: sample.payload.roll,
              ...(sample.payload.heading !== undefined ? { heading: sample.payload.heading } : {}),
            }
          : { x: sample.payload.x, y: sample.payload.y, z: sample.payload.z };
      return stamp(
        options.getMode(),
        {
          name: sample.id,
          payload,
          kind: "continuous",
          intervalMs: Math.round(1000 / sample.rate),
        },
        sample.timestamp,
      );
    },

    releaseAll(mode) {
      const out: InputSubmission[] = [];
      for (const [id, h] of held) out.push(release(id, h, mode));
      held.clear();
      return out;
    },

    heldIds() {
      return [...held.keys()];
    },
  };
}
