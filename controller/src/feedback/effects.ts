import type { VisualEffect } from "@motionflow/protocol";
import type { VisualTarget } from "./planner";

export interface ActiveEffect {
  target: VisualTarget;
  effect: VisualEffect;
  /** Time in ms (same clock as `now`) at which the effect ends. */
  expiresAt: number;
}

export interface EffectMap {
  /** Starts an effect on its target, replacing any effect already on that target. */
  add(action: { target: VisualTarget; effect: VisualEffect }, now: number): void;
  /** Removes expired effects, which restores the target's normal appearance. Returns the removed ones. */
  prune(now: number): ActiveEffect[];
  /** The effect currently on a target, if any. */
  get(target: VisualTarget): ActiveEffect | undefined;
  /** All current effects. */
  list(): ActiveEffect[];
}

function keyOf(target: VisualTarget): string {
  return target.kind === "screen" ? "screen" : `component:${target.componentId}`;
}

/** Creates an empty map of active visual effects, at most one per target. */
export function createEffectMap(): EffectMap {
  const effects = new Map<string, ActiveEffect>();
  return {
    add({ target, effect }, now) {
      effects.set(keyOf(target), { target, effect, expiresAt: now + effect.durationMs });
    },
    prune(now) {
      const removed: ActiveEffect[] = [];
      for (const [key, active] of effects) {
        if (active.expiresAt <= now) {
          effects.delete(key);
          removed.push(active);
        }
      }
      return removed;
    },
    get: (target) => effects.get(keyOf(target)),
    list: () => [...effects.values()],
  };
}
