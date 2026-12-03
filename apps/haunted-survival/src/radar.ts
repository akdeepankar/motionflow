import { radarPoints, type RadarPoint } from "@motionflow/core";
import { CONFIG, radarTargets, type GameState } from "./game/logic";

/** Radar points for the phone and the HUD: the one place that calls radarPoints. */
export function radarUpdate(state: Pick<GameState, "zombies" | "yaw">): RadarPoint[] {
  // radarTargets reads only `zombies`, so the narrowed state is enough.
  return radarPoints({ x: 0, y: 0 }, radarTargets(state as GameState), {
    range: CONFIG.radarRange,
    heading: state.yaw,
  });
}

/** Fires at most once per period of accumulated time. Pure state in a closure. */
export function createRadarTimer(periodS = 0.1): { tick(dt: number): boolean; reset(): void } {
  let sum = 0;
  return {
    tick(dt: number): boolean {
      sum += dt;
      if (sum >= periodS) {
        sum = 0;
        return true;
      }
      return false;
    },
    reset(): void {
      sum = 0;
    },
  };
}
