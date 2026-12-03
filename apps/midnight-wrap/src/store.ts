/**
 * External store for the Product_Viewer. One instance holds the single
 * ProductState plus the in-memory UiState. React reads it through
 * `useSyncExternalStore(store.subscribe, store.getState)`.
 *
 * Everything with side effects is injected (storage, timers, clock), so tests
 * drive the store directly. No DOM, no three.js.
 */

import { DEFAULT_POSE, distanceToZoom } from "./core/camera";
import { CONFIG_KEY, parseConfig, printConfig, type SavedConfig } from "./core/config";
import { echoForAction, echoForSnapshot, type EchoKind, type EchoOut } from "./core/echo";
import { stepFallback, type FallbackState } from "./core/fallback";
import { createPersister, type Persister } from "./core/persist";
import { faceView, resetRotation, type Rotation } from "./core/rotation";
import { reduce, defaultState, type Action, type ProductState, type Rejection } from "./core/state";
import type { Routed } from "./core/router";
import { Throttle } from "./core/throttle";
import { selectionKey, wireLayout } from "./core/layouts";
import { baseWire, planWire } from "./core/wire";
import type { Layout } from "@motionflow/core";

export type Connection = "starting" | "waiting" | "connected" | "reconnecting" | "error";

export interface Notice {
  text: string;
  /** Clock time (ms) at which the notice disappears. */
  until: number;
}

export interface Held {
  x: number;
  y: number;
}

export type CameraRequest = { seq: number; kind: "reset" };
export type ZoomRequest = { seq: number; value: number };
export type SnapshotRequest = { seq: number };

export interface UiState {
  connection: Connection;
  qrSvg: string | null;
  secondsLeft: number;
  error: string | null;
  /** 0..100. */
  zoom: number;
  motion: FallbackState;
  rotation: Rotation;
  notice: Notice | null;
  tipsVisible: boolean;
  tipsEnabled: boolean;
  tipsDismissed: boolean;
  drawerOpen: boolean;
  phonePanelOpen: boolean;
  /** Wire mode last sent successfully. */
  wire: string;
  /** 0.25..2, step 0.25. */
  motionSensitivity: number;
  /** Held phone sticks, read by the camera rig every frame. `move` slides the last sticker. */
  held: { orbit: Held; rotate: Held; move: Held };
  /** Pending one-shot requests for the scene. `seq` increases on every request. */
  cameraRequest: CameraRequest | null;
  zoomRequest: ZoomRequest | null;
  /** Asks the scene to save a picture of the current view. */
  snapshotRequest: SnapshotRequest | null;
}

export interface StoreState {
  product: ProductState;
  ui: UiState;
}

/** Actions the store accepts: the reducer actions plus the view-level ones. */
export type StoreAction =
  | Action
  | { type: "cameraReset" }
  | { type: "snapshot" }
  | { type: "zoom"; value: number };

export interface StorageDeps {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface StoreDeps {
  /** Missing or throwing storage means defaults and no persistence. */
  storage: StorageDeps | null | undefined;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  now: () => number;
}

/** What the phone link provides to the store once it exists. */
export interface StoreHooks {
  /** Switch the phone to `wire`, drawn with `layout`. May throw; the store then keeps the previous mode. */
  setWire(wire: string, layout: Layout): void;
  /** Send already-throttled Echoes. Must not throw. */
  sendEchoes(out: EchoOut[]): void;
}

export interface Store {
  getState(): StoreState;
  subscribe(listener: () => void): () => void;
  dispatch(action: StoreAction): void;
  /** Applies one routed phone input. */
  applyRouted(routed: Routed): void;

  attach(hooks: StoreHooks): () => void;
  /** The Layout for a wire mode, drawn with the current selection and zoom. */
  layoutFor(wire: string): Layout;
  /** The Layout the phone was last sent. Phone input is checked against it. */
  activeLayout(): Layout;
  /** Wire modes the host rejected; planning avoids them. */
  setRejectedWires(names: Iterable<string>): void;

  setLink(patch: Partial<Pick<UiState, "connection" | "qrSvg" | "secondsLeft" | "error">>): void;
  setHeld(id: "orbit" | "rotate" | "move", x: number, y: number): void;
  setRotation(rotation: Rotation): void;
  /** Called by the scene when the camera distance changes. */
  setZoom(zoom: number): void;
  /** A Motion_Sample arrived. */
  noteSample(): void;
  /** 500 ms tick: touch fallback, wire sync and throttled Echoes. */
  tick(): void;

  showNotice(text: string, ms: number): void;
  setSensitivity(value: number): void;
  dismissTips(): void;
  showTips(): void;
  setTipsEnabled(enabled: boolean): void;
  setDrawer(open: boolean): void;
  setPhonePanel(open: boolean): void;

  /** Releases Echoes whose throttle gap has passed. */
  flushEchoes(): void;
  nextEchoDueAt(): number | null;
  /** Writes the pending configuration now (for `pagehide`). */
  flushConfig(): void;
  dispose(): void;
}

const ZERO: Held = { x: 0, y: 0 };
const WIRE_FAIL_MS = 3000;
const WIRE_FAIL_TEXT = "Phone mode could not change";

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function quantizeSensitivity(v: number): number {
  return clamp(Math.round(clamp(v, 0.25, 2) * 4) / 4, 0.25, 2);
}

function readConfig(storage: StorageDeps | null | undefined): SavedConfig {
  let text: string | null = null;
  try {
    text = storage?.getItem(CONFIG_KEY) ?? null;
  } catch {
    text = null;
  }
  return parseConfig(text);
}

export function createStore(deps: StoreDeps): Store {
  // The saved configuration is applied before the first state is exposed.
  const saved = readConfig(deps.storage);
  const initialProduct = reduce(defaultState, { type: "load", design: saved.design }).state;

  let state: StoreState = {
    product: initialProduct,
    ui: {
      connection: "starting",
      qrSvg: null,
      secondsLeft: 0,
      error: null,
      zoom: distanceToZoom(DEFAULT_POSE.distance),
      motion: { connected: false, since: null, hasSample: false, active: false },
      rotation: { motionYaw: 0, motionPitch: 0, manualYaw: 0, manualPitch: 0, hasSample: false },
      notice: null,
      tipsVisible: saved.tips.enabled && !saved.tips.dismissed,
      tipsEnabled: saved.tips.enabled,
      tipsDismissed: saved.tips.dismissed,
      drawerOpen: false,
      phonePanelOpen: false,
      wire: baseWire(initialProduct.tab),
      motionSensitivity: saved.motionSensitivity,
      held: { orbit: ZERO, rotate: ZERO, move: ZERO },
      cameraRequest: null,
      zoomRequest: null,
      snapshotRequest: null,
    },
  };

  const listeners = new Set<() => void>();
  const throttle = new Throttle<EchoKind>({ haptic: 100 });
  const persister: Persister = createPersister({
    storage: deps.storage ?? null,
    setTimer: deps.setTimer,
    clearTimer: deps.clearTimer,
  });
  let hooks: StoreHooks | null = null;
  let rejectedWires: ReadonlySet<string> = new Set();
  let seq = 0;
  let noticeTimer: unknown = null;
  let noticeId = 0;
  /** Counts view resets, so the phone's zoom dial is sent back to its start. */
  let viewEpoch = 0;
  /** Counts sticker moves made on the desktop, so the phone pad is redrawn for them. */
  let moveEpoch = 0;
  /** What the phone was last sent: the wire mode and the selection it shows. */
  let sentKey = "";
  /** The Layout the phone was last sent, or null before the first one. */
  let sentLayout: Layout | null = null;
  let lastConfigText = printConfig(currentConfig(state));

  function currentConfig(s: StoreState): SavedConfig {
    return {
      version: 2,
      design: s.product.design,
      motionSensitivity: s.ui.motionSensitivity,
      tips: { enabled: s.ui.tipsEnabled, dismissed: s.ui.tipsDismissed },
    };
  }

  function notify(): void {
    for (const l of [...listeners]) l();
  }

  /** Replaces the snapshot. Does not notify; callers notify once at the end. */
  function put(product: ProductState, ui: Partial<UiState> = {}): void {
    state = { product, ui: { ...state.ui, ...ui } };
  }

  function putUi(ui: Partial<UiState>): void {
    state = { product: state.product, ui: { ...state.ui, ...ui } };
  }

  function schedulePersist(): void {
    const text = printConfig(currentConfig(state));
    if (text === lastConfigText) return;
    lastConfigText = text;
    persister.schedule(currentConfig(state));
  }

  function connected(): boolean {
    return state.ui.connection === "connected";
  }

  function emit(echoes: EchoOut[]): void {
    if (hooks === null || !connected() || echoes.length === 0) return;
    const out: EchoOut[] = [];
    const at = deps.now();
    for (const e of echoes) {
      const go = throttle.offer(e.kind, e, at);
      if (go !== null) out.push(go);
    }
    if (out.length > 0) hooks.sendEchoes(out);
  }

  function showNotice(text: string, ms: number): void {
    if (noticeTimer !== null) deps.clearTimer(noticeTimer);
    const id = ++noticeId;
    putUi({ notice: { text, until: deps.now() + ms } });
    noticeTimer = deps.setTimer(() => {
      if (id !== noticeId) return;
      noticeTimer = null;
      putUi({ notice: null });
      notify();
    }, ms);
  }

  function clearHeld(): void {
    const h = state.ui.held;
    if (h.orbit.x === 0 && h.orbit.y === 0 && h.rotate.x === 0 && h.rotate.y === 0 && h.move.x === 0 && h.move.y === 0) return;
    putUi({ held: { orbit: ZERO, rotate: ZERO, move: ZERO } });
  }

  /**
   * Sends the phone its screen when the screen or the selection it shows has changed. The
   * Layout is drawn from the current state, so whatever is chosen shows as selected.
   */
  function syncWire(): void {
    if (hooks === null) return;
    const target = planWire(
      { tab: state.product.tab, fallback: state.ui.motion.active, text: state.product.stickerView === "text" },
      rejectedWires,
    );
    const key = selectionKey(target, state.product, `${viewEpoch}:${moveEpoch}`);
    if (key === sentKey) return;
    try {
      const layout = layoutFor(target);
      hooks.setWire(target, layout);
      sentLayout = layout;
      sentKey = key;
      putUi({ wire: target });
    } catch {
      showNotice(WIRE_FAIL_TEXT, WIRE_FAIL_MS);
    }
  }

  function layoutFor(wire: string): Layout {
    return wireLayout(wire, { product: state.product, zoom: state.ui.zoom });
  }

  function requestCamera(kind: "reset"): void {
    putUi({ cameraRequest: { seq: ++seq, kind } });
  }

  function resetView(): void {
    viewEpoch += 1;
    requestCamera("reset");
    putUi({
      rotation: resetRotation(state.ui.rotation),
      zoom: distanceToZoom(DEFAULT_POSE.distance),
    });
  }

  function dispatch(action: StoreAction): void {
    const before = state.product;
    let echoes: EchoOut[] = [];
    switch (action.type) {
      case "cameraReset":
        resetView();
        break;
      case "snapshot":
        putUi({ snapshotRequest: { seq: ++seq } });
        echoes = echoForSnapshot();
        break;
      case "zoom": {
        if (!Number.isFinite(action.value)) break;
        const value = clamp(Math.round(action.value), 0, 100);
        putUi({ zoom: value, zoomRequest: { seq: ++seq, value } });
        break;
      }
      default: {
        const r = reduce(before, action);
        if (action.type === "moveSticker" && r.state !== before) moveEpoch += 1;
        const rejected: Rejection | null = r.rejected;
        put(r.state);
        if (action.type === "resetAll") resetView();
        echoes = echoForAction(before, r.state, rejected);
        if (r.state.tab !== before.tab) clearHeld();
        // Choosing a face of the box turns the box so that face is toward the camera.
        if (r.state.stickerFace !== before.stickerFace) {
          putUi({ rotation: faceView(state.ui.rotation, r.state.stickerFace) });
        }
        break;
      }
    }
    schedulePersist();
    syncWire();
    emit(echoes);
    notify();
  }

  function applyRouted(routed: Routed): void {
    switch (routed.kind) {
      case "discard":
      case "gyro":
        return;
      case "action":
        dispatch(routed.action);
        return;
      case "held":
        setHeld(routed.id, routed.x, routed.y);
        return;
      case "zoom":
        dispatch({ type: "zoom", value: routed.value });
        return;
      case "camera":
        dispatch({ type: "cameraReset" });
        return;
      case "snapshot":
        dispatch({ type: "snapshot" });
        return;
    }
  }

  function setHeld(id: "orbit" | "rotate" | "move", x: number, y: number): void {
    const held: Held = {
      x: Number.isFinite(x) ? clamp(x, -1, 1) : 0,
      y: Number.isFinite(y) ? clamp(y, -1, 1) : 0,
    };
    putUi({ held: { ...state.ui.held, [id]: held } });
    notify();
  }

  function setLink(patch: Partial<Pick<UiState, "connection" | "qrSvg" | "secondsLeft" | "error">>): void {
    const prev = state.ui.connection;
    putUi(patch);
    const next = state.ui.connection;
    if (next !== prev) {
      if (next === "connected") {
        putUi({ motion: stepFallback(state.ui.motion, { type: "connected", at: deps.now() }) });
      } else if (prev === "connected") {
        clearHeld();
        putUi({ motion: stepFallback(state.ui.motion, { type: "disconnected" }) });
      }
      syncWire();
    }
    notify();
  }

  const store: Store = {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispatch,
    applyRouted,

    attach(h) {
      hooks = h;
      return () => {
        if (hooks === h) hooks = null;
      };
    },
    layoutFor,
    activeLayout: () => sentLayout ?? layoutFor(state.ui.wire),
    setRejectedWires(names) {
      rejectedWires = new Set(names);
      syncWire();
      notify();
    },

    setLink,
    setHeld,
    setRotation(rotation) {
      putUi({ rotation });
      notify();
    },
    setZoom(zoom) {
      if (!Number.isFinite(zoom)) return;
      const z = clamp(Math.round(zoom), 0, 100);
      if (z === state.ui.zoom) return;
      putUi({ zoom: z });
      notify();
    },
    noteSample() {
      putUi({ motion: stepFallback(state.ui.motion, { type: "sample", at: deps.now() }) });
      syncWire();
      notify();
    },
    tick() {
      const next = stepFallback(state.ui.motion, { type: "tick", at: deps.now() });
      if (next !== state.ui.motion) {
        putUi({ motion: next });
        syncWire();
        notify();
      }
      store.flushEchoes();
    },

    showNotice(text, ms) {
      showNotice(text, ms);
      notify();
    },
    setSensitivity(value) {
      if (!Number.isFinite(value)) return;
      putUi({ motionSensitivity: quantizeSensitivity(value) });
      schedulePersist();
      notify();
    },
    dismissTips() {
      putUi({ tipsVisible: false, tipsDismissed: true });
      schedulePersist();
      notify();
    },
    showTips() {
      putUi({ tipsVisible: true, tipsDismissed: false, tipsEnabled: true });
      schedulePersist();
      notify();
    },
    setTipsEnabled(enabled) {
      putUi({ tipsEnabled: enabled, tipsVisible: enabled && !state.ui.tipsDismissed ? state.ui.tipsVisible : false });
      schedulePersist();
      notify();
    },
    setDrawer(open) {
      putUi({ drawerOpen: open });
      notify();
    },
    setPhonePanel(open) {
      putUi({ phonePanelOpen: open });
      notify();
    },

    flushEchoes() {
      if (hooks === null || !connected()) return;
      const due = throttle.due(deps.now());
      if (due.length > 0) hooks.sendEchoes(due);
    },
    nextEchoDueAt: () => throttle.nextDueAt(),
    flushConfig: () => persister.flush(),
    dispose() {
      if (noticeTimer !== null) deps.clearTimer(noticeTimer);
      noticeTimer = null;
      persister.flush();
      listeners.clear();
      hooks = null;
    },
  };

  return store;
}
