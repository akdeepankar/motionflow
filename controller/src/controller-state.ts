import type { Layout, Message, RadarPoint } from "@motionflow/protocol";
import { planFeedback, type FeedbackAction, type FeedbackContext } from "./feedback/planner";

/**
 * What the phone currently shows. `layout: null` means no Layout was set, so the
 * view renders the Phase 1 Fire button only.
 */
export interface ControllerState {
  layout: Layout | null;
  mode: string | null;
  radar: Record<string, RadarPoint[]>;
}

export type Incoming = Extract<Message, { type: "layout.set" | "mode.set" | "feedback" }>;

export type Command =
  | { kind: "releaseAll"; mode: string | null }
  | { kind: "syncSampling" }
  | { kind: "feedback"; action: FeedbackAction };

export const initialControllerState: ControllerState = { layout: null, mode: null, radar: {} };

/**
 * Pure reducer. A `layout.set` or `mode.set` yields `releaseAll(previous mode)`, then the
 * new state, then `syncSampling`. It never yields a join command, so the socket and
 * session stay as they are.
 */
export function reduce(
  state: ControllerState,
  msg: Incoming,
  ctx: FeedbackContext,
): { state: ControllerState; commands: Command[] } {
  switch (msg.type) {
    case "layout.set":
      return {
        state: { layout: msg.payload.layout, mode: null, radar: {} },
        commands: [{ kind: "releaseAll", mode: state.mode }, { kind: "syncSampling" }],
      };
    case "mode.set":
      return {
        state: { layout: msg.payload.layout, mode: msg.payload.name, radar: {} },
        commands: [{ kind: "releaseAll", mode: state.mode }, { kind: "syncSampling" }],
      };
    case "feedback": {
      // Plan against the layout held in state, not the one in the caller's context.
      const action = planFeedback(msg.payload, { ...ctx, layout: state.layout });
      if (action.kind === "none") return { state, commands: [] };
      if (action.kind === "radar") {
        return {
          state: { ...state, radar: { ...state.radar, [action.componentId]: action.points } },
          commands: [{ kind: "feedback", action }],
        };
      }
      return { state, commands: [{ kind: "feedback", action }] };
    }
  }
}
