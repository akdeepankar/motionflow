import { HostSession } from "./internal/host-session.js";
import { MotionError, type Motion, type MotionOptions } from "./types.js";
import { validateOptions } from "./validate.js";

/** Creates a host session object. Throws `MotionError("invalid_option")` synchronously. */
export function createMotion(options: MotionOptions): Motion {
  validateOptions(options);
  return new HostSession(options);
}

export type DefaultMotion = Motion & { configure(options: MotionOptions): void };

function createDefault(): DefaultMotion {
  let instance: Motion | null = null;
  const require = (): Motion => {
    if (!instance) {
      throw new MotionError("not_configured", "Call motion.configure(options) before using motion");
    }
    return instance;
  };
  return {
    configure(options) {
      if (instance && instance.state !== "idle") {
        throw new MotionError("invalid_state", `Cannot configure while state is "${instance.state}"`);
      }
      instance = createMotion(options);
    },
    get state() {
      return instance ? instance.state : "idle";
    },
    get pairing() {
      return instance ? instance.pairing : null;
    },
    start: () => {
      try {
        return require().start();
      } catch (error) {
        return Promise.reject(error);
      }
    },
    refreshPairing: () => {
      try {
        return require().refreshPairing();
      } catch (error) {
        return Promise.reject(error);
      }
    },
    stop: async () => {
      if (instance) await instance.stop();
    },
    get activeMode() {
      return instance ? instance.activeMode : null;
    },
    setLayout: (layout) => require().setLayout(layout),
    registerMode: (name, mode) => require().registerMode(name, mode),
    setMode: (name) => require().setMode(name),
    feedback: (message) => require().feedback(message),
    on: ((name: string, handler: (event: never) => void) =>
      require().on(name as never, handler as never)) as Motion["on"],
  };
}

/** Lazy default instance. Call `motion.configure(options)` while idle before use. */
export const motion: DefaultMotion = createDefault();
