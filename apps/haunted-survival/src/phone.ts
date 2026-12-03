import {
  radarPoints,
  type FeedbackPayload,
  type InputEvent,
  type Layout,
  type Motion,
  type RadarTarget,
} from "@motionflow/core";
import { z } from "zod";
import { DRAW_ID, LOOK_ID, RADAR_ID, TILT_ID, WEAPONS, WEAPON_ID, registerModes, type ModeName, type Weapon } from "./layouts";
import { CONFIG } from "./game/logic";

export type LinkStatus = "starting" | "waiting" | "connected" | "error";

export interface LinkState {
  status: LinkStatus;
  /** SVG of the pairing QR code. The pairing URL itself is never stored. */
  qrSvg: string | null;
  secondsLeft: number;
  error: string | null;
  /** True once a gyroscope or tilt sample has arrived from the connected phone. */
  motionLive: boolean;
  /** True when a phone has connected at some point since the page opened. */
  everConnected: boolean;
  /** True once a tilt sample showed the phone within 30 degrees of vertical. Cleared on disconnect. */
  upright: boolean;
}

export interface PhoneHandlers {
  onChange(state: LinkState): void;
  /** Gyroscope sample as degrees per second and the seconds it covers. */
  onLook(rate: { beta: number; gamma: number; alpha?: number }, seconds: number): void;
  /** Tilt in degrees. `heading` is the phone's absolute alpha angle, when the phone reports it. */
  onTilt(tilt: { pitch: number; roll: number; heading?: number }): void;
  onStick(stick: { x: number; y: number }): void;
  /** Movement joystick: x is right, y is forward, each in [-1, 1]. */
  onMove(move: { x: number; y: number }): void;
  /** Bow draw pad: how far it is dragged, each axis in [-1, 1]. Zero means let go. */
  onDraw(draw: { x: number; y: number }): void;
  /** A weapon tab was pressed. */
  onWeapon(weapon: Weapon): void;
  onFire(): void;
  onStart(): void;
  onAgain(): void;
  onReload(): void;
  onRecenter(): void;
}

export interface PhoneDeps {
  createHost: () => Motion;
  qrSvg: (text: string) => string;
  now: () => number;
}

/** A screen for the phone: a registered mode or an unnamed Layout. */
export type PhoneView = { mode: ModeName } | { layout: Layout };

const MAX_SAMPLE_GAP_S = 0.15;
/** Pitch (degrees) at or above which the phone counts as upright. */
const UPRIGHT_PITCH = 60;

// Every payload is untrusted: bad values become 0 and unknown fields are stripped.
const finiteOr0 = z.number().finite().catch(0);
const unit = z.number().finite().min(-1).max(1).catch(0);
const GyroPayload = z.object({ x: finiteOr0, y: finiteOr0, z: finiteOr0 }).catch({ x: 0, y: 0, z: 0 });
const TiltPayload = z
  .object({ pitch: finiteOr0, roll: finiteOr0, heading: z.number().finite().min(0).max(360).optional().catch(undefined) })
  .catch({ pitch: 0, roll: 0, heading: undefined });
const StickPayload = z.object({ x: unit, y: unit }).catch({ x: 0, y: 0 });

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Connects the game to a phone: pairing and QR, the screens, sanitized input, and the feedback
 * sent back. All sends are best effort.
 */
export function createPhoneLink(deps: PhoneDeps, handlers: PhoneHandlers) {
  const now = deps.now;
  const state: LinkState = {
    status: "starting",
    qrSvg: null,
    secondsLeft: 0,
    error: null,
    motionLive: false,
    everConnected: false,
    upright: false,
  };
  let host: Motion | null = null;
  let player: string | null = null;
  let expiresAt = 0;
  let refreshing = false;
  let ticker: ReturnType<typeof setInterval> | undefined;
  let generation = 0;
  let lastSampleAt: number | null = null;
  let wanted: PhoneView = { mode: "lobby" };

  const emit = (): void => handlers.onChange({ ...state });

  const showPairing = (url: string, expires: number): void => {
    expiresAt = expires;
    state.qrSvg = deps.qrSvg(url);
    state.secondsLeft = Math.max(0, Math.ceil((expires - now()) / 1000));
  };

  const fail = (message: string): void => {
    state.status = "error";
    state.error = message;
    state.qrSvg = null;
    emit();
  };

  /** Sends a view to the host. Returns false, leaving the previous view, when the SDK throws. */
  const applyView = (h: Motion, view: PhoneView): boolean => {
    try {
      if ("mode" in view) h.setMode(view.mode);
      else h.setLayout(view.layout);
      return true;
    } catch {
      return false;
    }
  };

  const refresh = async (): Promise<void> => {
    if (!host || refreshing) return;
    refreshing = true;
    const gen = generation;
    try {
      await host.refreshPairing();
      if (gen !== generation || !host.pairing) return;
      showPairing(host.pairing.url, host.pairing.expiresAt);
      emit();
    } catch (error) {
      if (gen === generation) fail(`The pairing code could not be refreshed: ${describe(error)}`);
    } finally {
      refreshing = false;
    }
  };

  const tick = (): void => {
    if (state.status !== "waiting") return;
    state.secondsLeft = Math.max(0, Math.ceil((expiresAt - now()) / 1000));
    emit();
    if (expiresAt <= now()) void refresh();
  };

  const begin = (): void => {
    generation += 1;
    const gen = generation;
    state.status = "starting";
    state.error = null;
    state.qrSvg = null;
    state.motionLive = false;
    state.upright = false;
    player = null;
    lastSampleAt = null;
    emit();

    let created: Motion;
    try {
      created = deps.createHost();
      registerModes(created);
      if (!applyView(created, wanted) && !("mode" in wanted)) applyView(created, { mode: "lobby" });
    } catch (error) {
      fail(`Cannot start: ${describe(error)}`);
      return;
    }
    host = created;

    /** Runs `fn` for an event from the connected phone only. The deviceId is checked first. */
    const fromPlayer = (name: string, fn: (e: InputEvent) => void): void => {
      created.on(name, (e: InputEvent) => {
        if (gen !== generation || player === null || e.deviceId !== player) return;
        fn(e);
      });
    };
    const markMotion = (): void => {
      if (state.motionLive) return;
      state.motionLive = true;
      emit();
    };

    created.on("device.connected", (e) => {
      if (gen !== generation || player !== null) return;
      player = e.deviceId;
      lastSampleAt = null;
      state.status = "connected";
      state.everConnected = true;
      state.motionLive = false;
      state.upright = false;
      applyView(created, wanted);
      emit();
    });
    created.on("device.disconnected", (e) => {
      if (gen !== generation || e.deviceId !== player) return;
      player = null;
      state.status = "waiting";
      state.motionLive = false;
      state.upright = false;
      emit();
      void refresh();
    });
    fromPlayer(LOOK_ID, (e) => {
      const stamp = (e as { timestamp?: unknown }).timestamp;
      let gap = 0;
      if (typeof stamp === "number" && Number.isFinite(stamp)) {
        if (lastSampleAt !== null) gap = (stamp - lastSampleAt) / 1000;
        lastSampleAt = stamp;
      } else {
        lastSampleAt = null;
      }
      const seconds = Number.isFinite(gap) ? Math.min(Math.max(gap, 0), MAX_SAMPLE_GAP_S) : 0;
      const g = GyroPayload.parse(e.payload);
      markMotion();
      handlers.onLook({ beta: g.x, gamma: g.y, alpha: g.z }, seconds);
    });
    fromPlayer(TILT_ID, (e) => {
      const t = TiltPayload.parse(e.payload);
      markMotion();
      if (t.pitch >= UPRIGHT_PITCH && !state.upright) {
        state.upright = true;
        emit();
      }
      handlers.onTilt(
        t.heading === undefined ? { pitch: t.pitch, roll: t.roll } : { pitch: t.pitch, roll: t.roll, heading: t.heading },
      );
    });
    fromPlayer("stick", (e) => handlers.onStick(StickPayload.parse(e.payload)));
    fromPlayer("move", (e) => handlers.onMove(StickPayload.parse(e.payload)));
    fromPlayer(DRAW_ID, (e) => handlers.onDraw(StickPayload.parse(e.payload)));
    // The weapon dial sends the index of the chosen weapon when it is let go.
    fromPlayer(WEAPON_ID, (e) => {
      const value = z.object({ value: z.number().finite() }).safeParse(e.payload);
      const w = value.success ? WEAPONS[Math.round(value.data.value)] : undefined;
      if (w) handlers.onWeapon(w);
    });
    fromPlayer("button.fire", () => handlers.onFire());
    fromPlayer("start.down", () => handlers.onStart());
    fromPlayer("reload.down", () => handlers.onReload());
    fromPlayer("recenter.down", () => handlers.onRecenter());
    fromPlayer("again.down", () => handlers.onAgain());
    created.on("error", (e) => {
      if (gen === generation) fail(`Connection problem: ${e.message}`);
    });

    created.start().then(
      (url) => {
        if (gen !== generation || !created.pairing) return;
        showPairing(url, created.pairing.expiresAt);
        // A phone may have connected while the page was still starting.
        if (state.status === "starting") state.status = "waiting";
        emit();
      },
      (error) => {
        if (gen === generation) fail(`Cannot start: ${describe(error)}`);
      },
    );
  };

  /** Runs one best-effort send to the connected phone. A throw is swallowed. */
  const attempt = (fn: (h: Motion, deviceId: string) => void): void => {
    if (!host || player === null) return;
    try {
      fn(host, player);
    } catch {
      /* feedback is best effort; the next one retries */
    }
  };

  const setView = (view: PhoneView): void => {
    if (!host) {
      wanted = view;
      return;
    }
    if (applyView(host, view)) wanted = view;
  };

  return {
    start(): void {
      if (!ticker) ticker = setInterval(tick, 1000);
      begin();
    },
    /** Starts over after an error. */
    retry(): void {
      const old = host;
      host = null;
      void old?.stop();
      begin();
    },
    stop(): void {
      generation += 1;
      if (ticker) clearInterval(ticker);
      ticker = undefined;
      void host?.stop();
      host = null;
    },
    get connected(): boolean {
      return player !== null;
    },
    /** Switches the phone to a screen. Remembered, so a phone that joins later gets it too. */
    setView,
    /** Shorthand for `setView({ mode })`. */
    setMode(name: ModeName): void {
      setView({ mode: name });
    },
    /** Sends feedback to the connected phone. Each message has its own try. */
    send(messages: readonly FeedbackPayload[]): void {
      for (const message of messages) {
        attempt((h, deviceId) => h.feedback({ ...message, deviceId } as FeedbackPayload));
      }
    },
    /** Sends zombie positions to the phone radar, relative to the player's view. */
    sendRadar(targets: readonly RadarTarget[], heading: number): void {
      attempt((h, deviceId) => {
        h.feedback({
          kind: "radar",
          deviceId,
          componentId: RADAR_ID,
          points: radarPoints({ x: 0, y: 0 }, targets, { range: CONFIG.radarRange, heading }),
        });
      });
    },
    haptic(pattern: number[]): void {
      attempt((h, deviceId) => h.feedback({ kind: "haptic", deviceId, pattern }));
    },
    flash(color: string, durationMs: number): void {
      attempt((h, deviceId) =>
        h.feedback({ kind: "visual", deviceId, effect: { type: "flash", color, durationMs } }),
      );
    },
  };
}

export type PhoneLink = ReturnType<typeof createPhoneLink>;
