import type { ComponentEvent, ViewEffect } from "@motionflow/controller-ui";
import { createControllerClient, type ControllerClient, type ControllerStatus } from "@motionflow/core/controller";
import type { Layout, MotionComponent, RadarPoint } from "@motionflow/protocol";
import {
  createMotionSampler,
  detectEnvironment,
  getMotionAvailability,
  requestMotionPermission,
  type MotionSampler,
  type SensorEnv,
} from "@motionflow/sensors";
import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import {
  initialControllerState,
  reduce,
  type Command,
  type ControllerState,
  type Incoming,
} from "./controller-state";
import { createFeedbackExecutor, type FeedbackExecutor } from "./feedback/executor";
import { createFeedbackSettings, type FeedbackSettings } from "./feedback/settings";
import { createInputBridge, type InputBridge } from "./input-bridge";
import type { MotionPermissionView } from "./MotionViews";

export interface ControllerClientParams {
  relayUrl: string;
  sessionId: string;
  pairingToken: string;
  deviceId: string;
}

const DEFAULT_MOTION_RATE = 20;

/** Motion Components of a Layout (the Motion_Sources). */
export function motionSources(layout: Layout | null): MotionComponent[] {
  return layout === null
    ? []
    : layout.components.filter((c): c is MotionComponent => c.type === "motion");
}

/** Maps the active effect list to the renderer's per-target record. */
function toViewEffects(
  list: ReturnType<FeedbackExecutor["effects"]["list"]>,
): Record<string, ViewEffect> {
  const out: Record<string, ViewEffect> = {};
  for (const a of list) {
    const key = a.target.kind === "screen" ? "screen" : a.target.componentId;
    out[key] = { ...a.effect, seq: a.expiresAt };
  }
  return out;
}

interface ActiveSampler {
  sampler: MotionSampler;
  source: "tilt" | "gyroscope";
  rate: number;
}

export function useControllerClient(params: ControllerClientParams) {
  const clientRef = useRef<ControllerClient | null>(null);
  const stateRef = useRef<ControllerState>(initialControllerState);
  const bridgeRef = useRef<InputBridge | null>(null);
  const executorRef = useRef<FeedbackExecutor | null>(null);
  const settingsRef = useRef<FeedbackSettings | null>(null);
  const envRef = useRef<SensorEnv | null>(null);
  const motionGrantedRef = useRef(false);
  const samplersRef = useRef(new Map<string, ActiveSampler>());

  const [status, setStatus] = useState<ControllerStatus>("idle");
  const [errorCode, setErrorCode] = useState<string | undefined>();
  const [ctrl, setCtrl] = useState<ControllerState>(initialControllerState);
  const [effects, setEffects] = useState<Record<string, ViewEffect>>({});
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [feedbackEnabled, setFeedbackEnabled] = useState(true);
  const [motionView, setMotionView] = useState<MotionPermissionView>("hidden");

  useEffect(() => {
    const client = createControllerClient(params);
    clientRef.current = client;

    const settings = createFeedbackSettings();
    settingsRef.current = settings;
    setFeedbackEnabled(settings.get());

    const executor = createFeedbackExecutor({
      isFeedbackEnabled: () => settings.get(),
      onEffectsChange: (list) => setEffects(toViewEffects(list)),
      onAudioUnlocked: () => setAudioUnlocked(true),
    });
    executorRef.current = executor;

    const bridge = createInputBridge({ now: () => Date.now(), getMode: () => stateRef.current.mode });
    bridgeRef.current = bridge;

    // On load only the availability is read. No permission request runs here.
    const env = detectEnvironment(window);
    envRef.current = env;
    const availability = getMotionAvailability(env);
    motionGrantedRef.current = availability === "granted";
    const samplers = samplersRef.current;

    const stopAllSamplers = () => {
      for (const s of samplers.values()) s.sampler.stop();
      samplers.clear();
    };

    /** Stops samplers with no Motion_Source right away, then starts or keeps the rest. */
    const syncSampling = () => {
      const sources = motionSources(stateRef.current.layout);
      const wanted = new Map(sources.map((c) => [c.id, c]));
      for (const [id, s] of [...samplers]) {
        const w = wanted.get(id);
        if (!w || w.source !== s.source || (w.rate ?? DEFAULT_MOTION_RATE) !== s.rate) {
          s.sampler.stop();
          samplers.delete(id);
        }
      }
      if (!motionGrantedRef.current) return;
      for (const c of sources) {
        if (samplers.has(c.id)) continue;
        const rate = c.rate ?? DEFAULT_MOTION_RATE;
        const sampler = createMotionSampler({
          source: c.source,
          rate,
          target: window,
          visibility: document,
          now: () => Date.now(),
          onSample: (sample) => {
            const p = sample.payload;
            const base = { id: c.id, rate, timestamp: sample.timestamp };
            client.submit(
              c.source === "tilt"
                ? bridge.motion({ ...base, source: "tilt", payload: { pitch: p.pitch ?? 0, roll: p.roll ?? 0, ...(p.heading !== undefined ? { heading: p.heading } : {}) } })
                : bridge.motion({ ...base, source: "gyroscope", payload: { x: p.x ?? 0, y: p.y ?? 0, z: p.z ?? 0 } }),
            );
          },
        });
        sampler.start();
        samplers.set(c.id, { sampler, source: c.source, rate });
      }
    };
    syncRef.current = syncSampling;

    const run = (commands: Command[]) => {
      for (const cmd of commands) {
        if (cmd.kind === "releaseAll") bridge.releaseAll(cmd.mode).forEach((s) => client.submit(s));
        else if (cmd.kind === "feedback") executor.execute(cmd.action);
        else syncSampling();
      }
    };

    const offMessage = client.onMessage((msg) => {
      if (msg.type !== "layout.set" && msg.type !== "mode.set" && msg.type !== "feedback") return;
      const result = reduce(stateRef.current, msg as Incoming, {
        layout: stateRef.current.layout,
        feedbackEnabled: settings.get(),
        audioUnlocked: executor.isAudioUnlocked(),
        vibrationSupported: executor.isVibrationSupported(),
      });
      stateRef.current = result.state;
      setCtrl(result.state);
      run(result.commands);
    });

    const offStatus = client.onStatus((s) => {
      setStatus(s);
      setErrorCode(client.lastError?.code);
    });
    client.connect();
    return () => {
      offMessage();
      offStatus();
      stopAllSamplers();
      executor.dispose();
      client.close();
      clientRef.current = null;
    };
    // The params come from the URL once and never change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Set inside the effect; lets the permission handler restart sampling after a grant.
  const syncRef = useRef<() => void>(() => {});

  // Derived: what the motion permission area shows.
  useEffect(() => {
    const env = envRef.current;
    if (!env) return;
    if (motionSources(ctrl.layout).length === 0) {
      setMotionView("hidden");
      return;
    }
    if (motionGrantedRef.current) {
      setMotionView("hidden");
      return;
    }
    const a = getMotionAvailability(env);
    setMotionView((prev) => (prev === "denied" && a === "needs_permission" ? prev : a === "granted" ? "hidden" : a));
  }, [ctrl.layout]);

  const enableMotion = (event: SyntheticEvent<HTMLElement>) => {
    const env = envRef.current;
    if (!env) return;
    // Called synchronously inside the click handler, so the user gesture is kept.
    void requestMotionPermission(env, event.nativeEvent).then((outcome) => {
      if (outcome === "granted") {
        motionGrantedRef.current = true;
        setMotionView("hidden");
        syncRef.current();
      } else if (outcome === "denied") setMotionView("denied");
      else if (outcome === "insecure" || outcome === "unsupported") setMotionView(outcome);
    });
  };

  const radar: Readonly<Record<string, readonly RadarPoint[]>> = ctrl.radar;

  return {
    status,
    errorCode,
    fire: () => void clientRef.current?.send("button.fire", {}),
    retry: () => clientRef.current?.retry(),
    layout: ctrl.layout,
    radarPoints: radar,
    effects,
    onComponentEvent: (e: ComponentEvent) => {
      const client = clientRef.current;
      const bridge = bridgeRef.current;
      if (!client || !bridge) return;
      for (const s of bridge.handle(e)) client.submit(s);
    },
    motionView,
    enableMotion,
    showAudioPrompt: ctrl.layout !== null && feedbackEnabled && !audioUnlocked,
    audioUnlocked,
    enableAudio: (event: SyntheticEvent<HTMLElement>) => {
      executorRef.current?.unlockAudio(event.nativeEvent);
    },
    feedbackEnabled,
    setFeedbackEnabled: (enabled: boolean) => {
      settingsRef.current?.set(enabled);
      setFeedbackEnabled(enabled);
    },
  };
}
