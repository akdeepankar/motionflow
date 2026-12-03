/**
 * Phone_Link: the shell around the host SDK. It owns the host, pairing and the QR code,
 * the phone's input subscriptions, wire-mode changes, Echo delivery and the timers.
 *
 * Everything with side effects is injected through `LinkDeps`. The Pairing_URL is
 * rendered to a QR SVG and then dropped: it is never kept in `LinkState`, logged or stored.
 */
import type { FeedbackPayload, Layout, Motion } from "@motionflow/core";
import { secondsLeft as countdownSeconds } from "../core/countdown";
import type { EchoKind, EchoOut } from "../core/echo";
import { allInputNames, registerAll } from "../core/layouts";
import type { RawInput } from "../core/router";
import { planWire } from "../core/wire";
import type { Connection, StoreState } from "../store";

export type { Connection };

export interface LinkState {
  connection: Connection;
  /** SVG of the pairing QR code. The Pairing_URL itself is never stored. */
  qrSvg: string | null;
  secondsLeft: number;
  error: string | null;
  deviceId: string | null;
  everConnected: boolean;
}

export interface LinkDeps {
  createHost: () => Motion;
  qrSvg: (text: string) => string;
  now: () => number;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  setTicker: (fn: () => void, ms: number) => unknown;
  clearTicker: (handle: unknown) => void;
}

/** What the link needs from the store. */
export interface LinkHooks {
  getState(): StoreState;
  /** The Layout of a wire mode, drawn with the current selection. */
  layoutFor(wire: string): Layout;
  /** The link state changed. */
  onLinkChange(state: LinkState): void;
  /** Wire modes the host refused to register. */
  onRejected(names: string[]): void;
  /** 500 ms tick: touch fallback and wire sync. */
  tick(): void;
  /** Releases throttled Echoes that are due. */
  flushEchoes(): void;
  nextEchoDueAt(): number | null;
  /** Called after every store change; lets the link re-aim its Echo timer. */
  subscribe(listener: () => void): () => void;
}

export interface PhoneLink {
  start(): void;
  retry(): void;
  stop(): void;
  /** Re-sends the current wire mode. Never throws. */
  refreshWire(): void;
  /** Store hook: switches the phone to `wire`, drawn with `layout`. Throws when the host refuses. */
  setWire(wire: string, layout: Layout): void;
  /** Store hook: sends Echoes to the connected phone, one try per message. */
  sendEchoes(out: EchoOut[]): void;
  /** Takes every queued phone input (oldest first) and empties the queue. */
  drainInputs(): RawInput[];
  readonly connectedDeviceId: string | null;
  getLinkState(): LinkState;
}

export const QUEUE_MAX = 256;
const TICK_MS = 500;
const COUNTDOWN_MS = 1000;

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createPhoneLink(deps: LinkDeps, hooks: LinkHooks): PhoneLink {
  const state: LinkState = {
    connection: "starting",
    qrSvg: null,
    secondsLeft: 0,
    error: null,
    deviceId: null,
    everConnected: false,
  };
  let host: Motion | null = null;
  let generation = 0;
  let expiresAt = 0;
  let refreshing = false;
  let unsubs: (() => void)[] = [];
  let queue: RawInput[] = [];
  let countdownHandle: unknown = null;
  let tickHandle: unknown = null;
  let echoTimer: unknown = null;
  let unsubStore: (() => void) | null = null;
  let lastHostState: Motion["state"] = "idle";

  const emit = (): void => {
    hooks.onLinkChange({ ...state });
  };

  const fail = (message: string): void => {
    state.connection = "error";
    state.error = message;
    state.qrSvg = null;
    emit();
  };

  const showPairing = (url: string, expires: number): void => {
    expiresAt = expires;
    state.qrSvg = deps.qrSvg(url);
    state.secondsLeft = countdownSeconds(expires, deps.now());
  };

  // --- Echo delivery -------------------------------------------------------------

  const deliver = (out: readonly EchoOut[]): void => {
    const h = host;
    const deviceId = state.deviceId;
    if (h === null || deviceId === null) return;
    for (const item of out) {
      for (const message of item.messages) {
        try {
          h.feedback({ ...message, deviceId } as FeedbackPayload);
        } catch {
          /* best effort: drop this message and go on with the next */
        }
      }
    }
  };

  function scheduleEchoTimer(): void {
    if (echoTimer !== null) {
      deps.clearTimer(echoTimer);
      echoTimer = null;
    }
    if (host === null) return;
    const a = hooks.nextEchoDueAt();
    const at = a;
    if (at === null) return;
    echoTimer = deps.setTimer(
      () => {
        echoTimer = null;
        try {
          hooks.flushEchoes();
        } catch {
          /* ignore */
        }
        scheduleEchoTimer();
      },
      Math.max(0, at - deps.now()),
    );
  }

  // --- Wire mode ----------------------------------------------------------------

  const setWire = (wire: string, layout: Layout): void => {
    if (host === null) throw new Error("The phone link is not running");
    // Registering the name again replaces its Layout, so the phone gets the new selection.
    host.registerMode(wire, layout);
    host.setMode(wire);
  };

  const refreshWire = (): void => {
    if (host === null) return;
    try {
      const wire = hooks.getState().ui.wire;
      host.registerMode(wire, hooks.layoutFor(wire));
      host.setMode(wire);
    } catch {
      /* the store keeps the previous mode; the next change retries */
    }
  };

  // --- Pairing ------------------------------------------------------------------

  const refreshPairing = async (): Promise<void> => {
    const h = host;
    if (h === null || refreshing) return;
    refreshing = true;
    const gen = generation;
    try {
      await h.refreshPairing();
      if (gen !== generation || h.pairing === null) return;
      showPairing(h.pairing.url, h.pairing.expiresAt);
      emit();
    } catch (error) {
      if (gen === generation) fail(`The pairing code could not be refreshed: ${describe(error)}`);
    } finally {
      refreshing = false;
    }
  };

  const countdownTick = (): void => {
    if (state.connection !== "waiting" || host === null) return;
    const left = countdownSeconds(expiresAt, deps.now());
    if (left !== state.secondsLeft) {
      state.secondsLeft = left;
      emit();
    }
    if (left === 0) void refreshPairing();
  };

  const pollHost = (): void => {
    const h = host;
    if (h === null) return;
    const hs = h.state;
    const prev = lastHostState;
    lastHostState = hs;
    if (hs === "reconnecting") {
      if (state.connection === "connected" || state.connection === "waiting") {
        state.connection = "reconnecting";
        emit();
      }
      return;
    }
    if (prev === "reconnecting" && (hs === "active" || hs === "waiting_for_device")) {
      if (state.connection === "reconnecting") {
        state.connection = state.deviceId !== null ? "connected" : "waiting";
        emit();
        if (state.deviceId !== null) {
          refreshWire();
        }
      }
    }
  };

  const onTick = (): void => {
    pollHost();
    try {
      hooks.tick();
    } catch {
      /* the store must not stop the ticker */
    }
    scheduleEchoTimer();
  };

  // --- Lifecycle ----------------------------------------------------------------

  const push = (name: string, e: { payload: unknown; timestamp: unknown; deviceId: string }): void => {
    if (state.deviceId === null || e.deviceId !== state.deviceId) return;
    queue.push({ name, payload: e.payload, timestamp: e.timestamp, deviceId: e.deviceId });
    if (queue.length > QUEUE_MAX) queue.splice(0, queue.length - QUEUE_MAX);
  };

  const teardownHost = (): void => {
    for (const u of unsubs) {
      try {
        u();
      } catch {
        /* ignore */
      }
    }
    unsubs = [];
    const old = host;
    host = null;
    if (old !== null) {
      try {
        void old.stop().catch(() => undefined);
      } catch {
        /* ignore */
      }
    }
  };

  const begin = (): void => {
    generation += 1;
    const gen = generation;
    state.connection = "starting";
    state.error = null;
    state.qrSvg = null;
    state.secondsLeft = 0;
    state.deviceId = null;
    queue = [];
    refreshing = false;
    lastHostState = "idle";
    emit();

    let created: Motion;
    try {
      created = deps.createHost();
      const { rejected } = registerAll(created, { product: hooks.getState().product, zoom: hooks.getState().ui.zoom });
      hooks.onRejected(rejected);
      const s = hooks.getState();
      const wire = planWire({ tab: s.product.tab, fallback: false, text: s.product.stickerView === "text" }, new Set(rejected));
      host = created;
      const names = allInputNames();
      for (const name of names) {
        unsubs.push(
          created.on(name, (e) => {
            if (gen === generation) push(name, e);
          }),
        );
      }
      created.registerMode(wire, hooks.layoutFor(wire));
      created.setMode(wire);
    } catch (error) {
      teardownHost();
      fail(`Cannot start: ${describe(error)}`);
      return;
    }

    unsubs.push(
      created.on("device.connected", (e) => {
        if (gen !== generation || state.deviceId !== null) return;
        state.deviceId = e.deviceId;
        state.connection = "connected";
        state.everConnected = true;
        state.qrSvg = null;
        queue = [];
        emit();
        refreshWire();
      }),
      created.on("device.disconnected", (e) => {
        if (gen !== generation || e.deviceId !== state.deviceId) return;
        state.deviceId = null;
        state.connection = "waiting";
        state.qrSvg = null;
        queue = [];
        emit();
        void refreshPairing();
      }),
      created.on("error", (e) => {
        if (gen === generation) fail(`Connection problem: ${e.message}`);
      }),
    );

    created.start().then(
      (url) => {
        if (gen !== generation || created.pairing === null || state.connection === "error") return;
        if (state.deviceId === null) {
          showPairing(url, created.pairing.expiresAt);
          if (state.connection === "starting") state.connection = "waiting";
        } else {
          expiresAt = created.pairing.expiresAt;
        }
        emit();
      },
      (error) => {
        if (gen === generation) fail(`Cannot start: ${describe(error)}`);
      },
    );
  };

  const startTimers = (): void => {
    if (countdownHandle === null) countdownHandle = deps.setTicker(countdownTick, COUNTDOWN_MS);
    if (tickHandle === null) tickHandle = deps.setTicker(onTick, TICK_MS);
    if (unsubStore === null) unsubStore = hooks.subscribe(scheduleEchoTimer);
  };

  const stopTimers = (): void => {
    if (countdownHandle !== null) deps.clearTicker(countdownHandle);
    if (tickHandle !== null) deps.clearTicker(tickHandle);
    if (echoTimer !== null) deps.clearTimer(echoTimer);
    countdownHandle = null;
    tickHandle = null;
    echoTimer = null;
    unsubStore?.();
    unsubStore = null;
  };

  return {
    start(): void {
      if (host !== null) return;
      startTimers();
      begin();
    },
    retry(): void {
      teardownHost();
      startTimers();
      begin();
    },
    stop(): void {
      generation += 1;
      stopTimers();
      teardownHost();
      state.deviceId = null;
      queue = [];
    },
    refreshWire,
    setWire,
    sendEchoes(out: EchoOut[]): void {
      deliver(out);
      scheduleEchoTimer();
    },
    drainInputs(): RawInput[] {
      const out = queue;
      queue = [];
      return out;
    },
    get connectedDeviceId(): string | null {
      return state.deviceId;
    },
    getLinkState: () => ({ ...state }),
  };
}
