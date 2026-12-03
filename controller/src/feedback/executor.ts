import type { RadarPoint } from "@motionflow/protocol";
import { createEffectMap, type ActiveEffect, type EffectMap } from "./effects";
import type { FeedbackAction } from "./planner";

/** Minimal slice of `Navigator` that the executor uses. */
export interface VibrateTarget {
  vibrate?: (pattern: number | number[]) => boolean;
}

/** Minimal slice of an `AudioParam`. */
export interface AudioParamLike {
  value: number;
}

export interface OscillatorLike {
  type: string;
  frequency: AudioParamLike;
  onended: (() => void) | null;
  connect(destination: unknown): unknown;
  disconnect(): void;
  start(when?: number): void;
  stop(when?: number): void;
}

export interface GainLike {
  gain: AudioParamLike;
  connect(destination: unknown): unknown;
  disconnect(): void;
}

/** Minimal slice of `AudioContext` that the executor uses. */
export interface AudioContextLike {
  readonly state: string;
  readonly currentTime: number;
  readonly destination: unknown;
  resume(): Promise<void>;
  createOscillator(): OscillatorLike;
  createGain(): GainLike;
}

export interface TimerApi {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

/** White screen flash used in place of vibration. */
const FLASH_COLOR = "#ffffff";

export interface FeedbackExecutorOptions {
  /** Target for `vibrate`. Defaults to the global `navigator`. */
  navigator?: VibrateTarget | null;
  /** Creates the single `AudioContext`. Called at most once, on the first trusted tap. */
  createAudioContext?: () => AudioContextLike | null;
  timers?: TimerApi;
  /** Clock in ms. Defaults to `Date.now`. */
  now?: () => number;
  /** Whether feedback is turned on in settings. Read on every action. */
  isFeedbackEnabled?: () => boolean;
  /** Called whenever the set of active visual effects changes (start or expiry). */
  onEffectsChange?: (effects: ActiveEffect[]) => void;
  /** Called when audio becomes unlocked. */
  onAudioUnlocked?: () => void;
  /** Called for a validated radar update. */
  onRadar?: (componentId: string, points: RadarPoint[]) => void;
}

export interface FeedbackExecutor {
  /** Performs one planned action. Never throws. */
  execute(action: FeedbackAction): void;
  /**
   * Unlocks audio on the first trusted tap. Untrusted events and later calls do nothing.
   * Returns whether audio is unlocked after the call.
   */
  unlockAudio(event: { isTrusted: boolean }): boolean;
  isAudioUnlocked(): boolean;
  isVibrationSupported(): boolean;
  effects: EffectMap;
  /** Stops the tone, vibration and timers. */
  dispose(): void;
}

function defaultNavigator(): VibrateTarget | null {
  return typeof navigator === "undefined" ? null : (navigator as VibrateTarget);
}

function defaultCreateAudioContext(): AudioContextLike | null {
  const g = globalThis as unknown as {
    AudioContext?: new () => AudioContextLike;
    webkitAudioContext?: new () => AudioContextLike;
  };
  const Ctor = g.AudioContext ?? g.webkitAudioContext;
  return Ctor ? new Ctor() : null;
}

const defaultTimers: TimerApi = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (h) => globalThis.clearTimeout(h as ReturnType<typeof setTimeout>),
};

/** Creates the executor that turns planner actions into vibration, tones and visual effects. */
export function createFeedbackExecutor(options: FeedbackExecutorOptions = {}): FeedbackExecutor {
  const nav = options.navigator === undefined ? defaultNavigator() : options.navigator;
  const createAudioContext = options.createAudioContext ?? defaultCreateAudioContext;
  const timers = options.timers ?? defaultTimers;
  const now = options.now ?? Date.now;
  const isEnabled = options.isFeedbackEnabled ?? (() => true);
  const effects = createEffectMap();

  let ctx: AudioContextLike | null = null;
  let unlocked = false;
  let tone: { osc: OscillatorLike; gain: GainLike; timer: unknown } | null = null;
  const effectTimers = new Set<unknown>();

  const vibrationSupported = () => typeof nav?.vibrate === "function";

  function notifyEffects(): void {
    options.onEffectsChange?.(effects.list());
  }

  function scheduleExpiry(durationMs: number): void {
    const handle = timers.setTimeout(() => {
      effectTimers.delete(handle);
      if (effects.prune(now()).length > 0) notifyEffects();
    }, durationMs);
    effectTimers.add(handle);
  }

  function stopTone(): void {
    if (!tone) return;
    const current = tone;
    tone = null;
    timers.clearTimeout(current.timer);
    current.osc.onended = null;
    try {
      current.osc.stop();
    } catch {
      // Already stopped.
    }
    try {
      current.osc.disconnect();
      current.gain.disconnect();
    } catch {
      // Already disconnected.
    }
  }

  function playTone(frequency: number, durationMs: number, volume: number): void {
    if (!unlocked || !ctx || !isEnabled()) return; // Skipped, never queued.
    stopTone(); // At most one live oscillator.
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = frequency;
      gain.gain.value = volume;
      osc.connect(gain);
      gain.connect(ctx.destination);
      const entry = { osc, gain, timer: undefined as unknown };
      tone = entry;
      const finish = () => {
        if (tone !== entry) return;
        stopTone();
      };
      osc.onended = finish;
      entry.timer = timers.setTimeout(finish, durationMs);
      osc.start();
    } catch {
      stopTone();
    }
  }

  function vibrate(pattern: number[]): void {
    if (!isEnabled() || !nav?.vibrate) return;
    try {
      nav.vibrate(0); // Cancel any pattern still running.
      nav.vibrate(pattern);
    } catch {
      // Vibration is best effort.
    }
  }

  function showEffect(action: Extract<FeedbackAction, { kind: "visual" }>): void {
    if (!isEnabled()) return;
    effects.add({ target: action.target, effect: action.effect }, now());
    notifyEffects();
    scheduleExpiry(action.effect.durationMs);
  }

  return {
    effects,
    execute(action) {
      switch (action.kind) {
        case "none":
          return;
        case "vibrate":
          vibrate(action.pattern);
          return;
        case "flash":
          showEffect({
            kind: "visual",
            target: { kind: "screen" },
            effect: { type: "flash", color: FLASH_COLOR, durationMs: action.durationMs },
          });
          return;
        case "tone":
          playTone(action.frequency, action.durationMs, action.volume);
          return;
        case "visual":
          showEffect(action);
          return;
        case "radar":
          options.onRadar?.(action.componentId, action.points);
          return;
      }
    },
    unlockAudio(event) {
      if (unlocked || !event.isTrusted) return unlocked;
      try {
        ctx = ctx ?? createAudioContext();
        if (!ctx) return false;
        // Resume inside the gesture. A rejected promise leaves audio locked.
        const resumed = ctx.state === "running" ? Promise.resolve() : ctx.resume();
        unlocked = true;
        resumed.catch(() => {
          unlocked = false;
        });
        options.onAudioUnlocked?.();
      } catch {
        unlocked = false;
      }
      return unlocked;
    },
    isAudioUnlocked: () => unlocked,
    isVibrationSupported: vibrationSupported,
    dispose() {
      stopTone();
      for (const handle of effectTimers) timers.clearTimeout(handle);
      effectTimers.clear();
      try {
        nav?.vibrate?.(0);
      } catch {
        // Ignore.
      }
    },
  };
}
