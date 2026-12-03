import type { ControllerStatus } from "@motionflow/core/controller";
import { LayoutRenderer, type ComponentEvent, type ViewEffect } from "@motionflow/controller-ui";
import type { Layout, RadarPoint } from "@motionflow/protocol";
import { useRef, useState, type SyntheticEvent } from "react";
import { FireButton } from "./FireButton";
import {
  EnableMotionButton,
  EnableMotionScreen,
  SoundToggle,
  MOTION_MESSAGES,
  type MotionPermissionView,
} from "./MotionViews";
import { StatusBadge, StatusBar } from "./StatusBar";

/** Height of the top bar, without the safe area. */
const BAR_H = 48;
import { canFire } from "./status";

export interface ControllerViewProps {
  status: ControllerStatus;
  errorCode?: string;
  onFire: () => void;
  onRetry: () => void;
  /** `null` or omitted renders the Phase 1 Fire button. */
  layout?: Layout | null;
  radarPoints?: Readonly<Record<string, readonly RadarPoint[]>>;
  effects?: Readonly<Record<string, ViewEffect>>;
  onComponentEvent?: (event: ComponentEvent) => void;
  motionView?: MotionPermissionView;
  /** Called from a click or touch handler so the permission request keeps the user gesture. */
  onEnableMotion?: (event: SyntheticEvent<HTMLElement>) => void;
  showAudioPrompt?: boolean;
  /** True once the browser lets the page play sound. */
  audioUnlocked?: boolean;
  onEnableAudio?: (event: SyntheticEvent<HTMLElement>) => void;
  feedbackEnabled?: boolean;
  onFeedbackChange?: (enabled: boolean) => void;
}

const NO_POINTS: Readonly<Record<string, readonly RadarPoint[]>> = {};
const NO_EFFECTS: Readonly<Record<string, ViewEffect>> = {};
const noop = () => {};

export function ControllerView({
  status,
  errorCode,
  onFire,
  onRetry,
  layout = null,
  radarPoints = NO_POINTS,
  effects = NO_EFFECTS,
  onComponentEvent = noop,
  motionView = "hidden",
  onEnableMotion = noop,
  audioUnlocked,
  onEnableAudio = noop,
  feedbackEnabled,
  onFeedbackChange,
}: ControllerViewProps) {
  const asked = useRef(0);
  const [skipped, setSkipped] = useState(false);
  const needsMotion = layout !== null && (motionView === "needs_permission" || motionView === "denied");
  // While motion still needs permission, the main button (Fire, or Start in the lobby) is the
  // Enable motion button: it says so, and tapping it asks for access instead of firing.
  const askMotion = (event: SyntheticEvent<HTMLElement>): void => {
    if (!needsMotion) return;
    const now = Date.now();
    if (now - asked.current < 800) return;
    asked.current = now;
    onEnableMotion(event);
  };
  const mainButtons = layout?.components.filter(
    (c) => c.type === "button" && (c.id === "button.fire" || c.id === "start"),
  );
  // A layout with no main button (the product viewer, for one) needs the plain button instead.
  const carried = (mainButtons?.length ?? 0) > 0;
  const buttonOverrides = needsMotion && carried
    ? Object.fromEntries(
        (mainButtons ?? []).map((c) => [c.id, { label: "ENABLE MOTION", onActivate: askMotion, enabled: true }]),
      )
    : undefined;
  // A screen with no red button to carry the request (the product viewer) gets a full-screen one.
  const gate =
    layout !== null && !carried && !skipped && (motionView === "needs_permission" || motionView === "denied");
  return (
    <>
      {gate ? (
        <EnableMotionScreen denied={motionView === "denied"} onEnable={onEnableMotion} onSkip={() => setSkipped(true)} />
      ) : null}
      <header
        style={{
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          zIndex: 20,
          height: BAR_H,
          paddingTop: "env(safe-area-inset-top)",
          paddingLeft: "calc(16px + env(safe-area-inset-left))",
          paddingRight: "calc(12px + env(safe-area-inset-right))",
          display: "flex",
          alignItems: "center",
          gap: 10,
          borderBottom: "1px solid rgba(255,255,255,0.06)",
          background: "rgba(10,11,15,0.85)",
          WebkitBackdropFilter: "blur(12px)",
          backdropFilter: "blur(12px)",
        }}
      >
        <strong
          style={{
            flex: 1,
            minWidth: 0,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            fontSize: 15,
            fontWeight: 650,
            letterSpacing: "0.02em",
          }}
        >
          {layout?.title ?? "MotionFlow"}
        </strong>
        <StatusBadge status={status} />
        {layout !== null && layout.sound !== false && feedbackEnabled !== undefined && onFeedbackChange ? (
          <SoundToggle
            enabled={feedbackEnabled}
            audioUnlocked={audioUnlocked ?? false}
            onUnlock={onEnableAudio}
            onChange={onFeedbackChange}
          />
        ) : null}
      </header>
      <div aria-hidden style={{ height: `calc(${BAR_H}px + env(safe-area-inset-top))`, flex: "none" }} />
      <StatusBar status={status} errorCode={errorCode} onRetry={onRetry} />
      {layout === null ? (
        <FireButton disabled={!canFire(status)} onFire={onFire} />
      ) : (
        <div className="mf-stage" style={{ position: "relative", width: "100%", maxWidth: 560, flex: "1 1 auto", maxHeight: 760 }}>
          <LayoutRenderer
            layout={layout}
            onEvent={onComponentEvent}
            radarPoints={radarPoints}
            effects={effects}
            disabled={!canFire(status)}
            buttonOverrides={buttonOverrides}
          />
        </div>
      )}
      {gate ? null : layout === null || !carried ? (
        <EnableMotionButton view={motionView} onEnable={onEnableMotion} />
      ) : motionView === "denied" ? (
        <p role="alert" style={{ maxWidth: 320, textAlign: "center", margin: "8px 0" }}>
          {MOTION_MESSAGES.denied}
        </p>
      ) : motionView === "needs_permission" ? (
        <p style={{ maxWidth: 320, textAlign: "center", margin: "8px 0", color: "#c9d6e3" }}>
          Tap the red button to turn on motion controls.
        </p>
      ) : (
        <EnableMotionButton view={motionView} onEnable={onEnableMotion} />
      )}
    </>
  );
}

export function MissingPairing() {
  return <p style={{ maxWidth: 320, textAlign: "center" }}>Scan the QR code shown on the desktop page to connect this phone.</p>;
}
