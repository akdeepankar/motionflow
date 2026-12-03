import type { InputEvent, Motion } from "@motionflow/core";
import { INPUT_NAMES, RADAR_ID, registerModes } from "./modes";

export type DemoPhase = "starting" | "showing" | "start_error" | "refresh_error";

export interface DemoState {
  phase: DemoPhase;
  pairingUrl: string | null;
  qrSvg: string | null;
  secondsLeft: number;
  count: number;
  flash: boolean;
  devices: string[];
  error: string | null;
  /** Name of the current Active_Mode, or null before one is set. */
  activeMode: string | null;
  /** Error from the last failed mode change, or null. */
  modeError: string | null;
  /** Latest payload received per input name. */
  values: Record<string, InputEvent["payload"]>;
}

export interface DemoDeps {
  /** Creates a host. May throw (for example on an invalid controller URL). */
  createHost: () => Motion;
  qrSvg: (text: string) => string;
  now?: () => number;
  onChange: (state: DemoState) => void;
}

export const QR_DEADLINE_MS = 3000;
export const REFRESH_TIMEOUT_MS = 5000;
export const FLASH_MS = 200;
export const TICK_MS = 1000;
export const RADAR_INTERVAL_MS = 100;
export const RADAR_MODE = "keypad-radar";

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Demo page behavior without any DOM, so it can run under fake timers. */
export function createDemo(deps: DemoDeps) {
  const now = deps.now ?? Date.now;
  const state: DemoState = {
    phase: "starting",
    pairingUrl: null,
    qrSvg: null,
    secondsLeft: 0,
    count: 0,
    flash: false,
    devices: [],
    error: null,
    activeMode: null,
    modeError: null,
    values: {},
  };
  let host: Motion | null = null;
  let expiresAt = 0;
  let refreshing = false;
  let ticker: ReturnType<typeof setInterval> | undefined;
  let qrDeadline: ReturnType<typeof setTimeout> | undefined;
  let flashTimer: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;
  let radarTimer: ReturnType<typeof setInterval> | undefined;
  let radarStep = 0;

  const snapshot = (): DemoState => ({
    ...state,
    devices: [...state.devices],
    values: { ...state.values },
  });
  const emit = (): void => deps.onChange(snapshot());

  const stopRadar = (): void => {
    if (radarTimer) clearInterval(radarTimer);
    radarTimer = undefined;
  };
  const startRadar = (h: Motion): void => {
    stopRadar();
    radarTimer = setInterval(() => {
      radarStep = (radarStep + 1) % 72;
      try {
        h.feedback({
          kind: "radar",
          componentId: RADAR_ID,
          points: [
            { angle: radarStep * 5, distance: 0.8 },
            { angle: (radarStep * 5 + 180) % 360, distance: 0.4, label: "B" },
          ],
        });
      } catch {
        /* a failed radar update is skipped; the next one retries */
      }
    }, RADAR_INTERVAL_MS);
  };

  const selectMode = (name: string): void => {
    if (!host) return;
    try {
      host.setMode(name);
      state.modeError = null;
    } catch (error) {
      state.modeError = `Mode "${name}" was not applied: ${describe(error)}`;
    }
    emit();
  };

  const showPairing = (url: string, expires: number): void => {
    expiresAt = expires;
    state.pairingUrl = url;
    state.qrSvg = deps.qrSvg(url);
    state.phase = "showing";
    state.error = null;
    state.secondsLeft = Math.max(0, Math.ceil((expires - now()) / 1000));
  };

  const fail = (phase: "start_error" | "refresh_error", message: string): void => {
    state.phase = phase;
    state.error = message;
    state.qrSvg = null;
    state.pairingUrl = null;
    state.secondsLeft = 0;
    emit();
  };

  const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("No reply within 5 seconds")), ms);
      p.then(
        (v) => {
          clearTimeout(t);
          resolve(v);
        },
        (e) => {
          clearTimeout(t);
          reject(e);
        },
      );
    });

  const refresh = async (): Promise<void> => {
    if (!host || refreshing) return;
    refreshing = true;
    const gen = generation;
    try {
      await withTimeout(host.refreshPairing(), REFRESH_TIMEOUT_MS);
      if (gen !== generation || !host.pairing) return;
      showPairing(host.pairing.url, host.pairing.expiresAt);
      emit();
    } catch (error) {
      if (gen !== generation) return;
      fail("refresh_error", `The pairing code could not be refreshed: ${describe(error)}`);
    } finally {
      refreshing = false;
    }
  };

  const tick = (): void => {
    if (state.phase !== "showing") return;
    state.secondsLeft = Math.max(0, Math.ceil((expiresAt - now()) / 1000));
    emit();
    if (expiresAt <= now()) void refresh();
  };

  const begin = (): void => {
    generation += 1;
    const gen = generation;
    state.phase = "starting";
    state.error = null;
    state.qrSvg = null;
    state.pairingUrl = null;
    emit();

    let created: Motion;
    try {
      created = deps.createHost();
    } catch (error) {
      fail("start_error", `Cannot start: ${describe(error)}`);
      return;
    }
    host = created;
    stopRadar();
    state.activeMode = null;
    state.modeError = null;
    state.values = {};
    try {
      registerModes(created);
    } catch (error) {
      fail("start_error", `Cannot register modes: ${describe(error)}`);
      return;
    }
    for (const name of INPUT_NAMES) {
      created.on(name, (e: InputEvent) => {
        state.values[name] = e.payload;
        emit();
      });
    }
    created.on("mode.changed", (e) => {
      if (gen !== generation) return;
      state.activeMode = e.name;
      state.modeError = null;
      if (e.name === RADAR_MODE) startRadar(created);
      else stopRadar();
      emit();
    });
    created.on("button.fire", (e) => {
      try {
        created.feedback({ kind: "haptic", deviceId: e.deviceId, pattern: [60] });
        created.feedback({
          kind: "visual",
          deviceId: e.deviceId,
          effect: { type: "flash", color: "#ffffff", durationMs: 150 },
        });
      } catch {
        /* feedback is best effort */
      }

      state.count += 1;
      state.flash = true;
      emit();
      if (flashTimer) clearTimeout(flashTimer);
      flashTimer = setTimeout(() => {
        state.flash = false;
        emit();
      }, FLASH_MS);
    });
    created.on("device.connected", (e) => {
      if (!state.devices.includes(e.deviceId)) state.devices.push(e.deviceId);
      emit();
      selectMode("fire");
    });
    created.on("device.disconnected", (e) => {
      state.devices = state.devices.filter((d) => d !== e.deviceId);
      emit();
    });
    created.on("error", (e) => {
      if (gen !== generation) return;
      fail("start_error", `Connection problem: ${e.message}`);
    });

    if (qrDeadline) clearTimeout(qrDeadline);
    qrDeadline = setTimeout(() => {
      if (gen === generation && state.phase === "starting") {
        fail("start_error", "No QR code could be created within 3 seconds. Is the relay running?");
      }
    }, QR_DEADLINE_MS);

    created.start().then(
      (url) => {
        if (gen !== generation || !created.pairing) return;
        if (qrDeadline) clearTimeout(qrDeadline);
        showPairing(url, created.pairing.expiresAt);
        emit();
      },
      (error) => {
        if (gen !== generation) return;
        if (qrDeadline) clearTimeout(qrDeadline);
        fail("start_error", `Cannot start: ${describe(error)}`);
      },
    );
  };

  return {
    get state(): DemoState {
      return snapshot();
    },
    /** Called by the mode selector: one `setMode` call per selection. */
    selectMode,
    start(): void {
      if (!ticker) ticker = setInterval(tick, TICK_MS);
      begin();
    },
    /** Retry after a failure: refreshes when a session exists, otherwise starts over. */
    retry(): void {
      if (state.phase === "refresh_error" && host && host.state !== "closed") {
        void refresh();
      } else {
        const old = host;
        host = null;
        void old?.stop();
        begin();
      }
    },
    stop(): void {
      generation += 1;
      if (ticker) clearInterval(ticker);
      ticker = undefined;
      if (qrDeadline) clearTimeout(qrDeadline);
      if (flashTimer) clearTimeout(flashTimer);
      stopRadar();
      void host?.stop();
    },
  };
}
