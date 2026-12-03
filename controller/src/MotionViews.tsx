import type { SyntheticEvent } from "react";

/**
 * What the motion permission area shows.
 * `hidden`: nothing (no Motion_Source, or already granted).
 */
export type MotionPermissionView = "hidden" | "needs_permission" | "denied" | "insecure" | "unsupported";

export const MOTION_MESSAGES = {
  denied: "Motion access was denied. Allow motion and orientation access for this site in your browser settings, then reload and tap Enable motion.",
  insecure: "Motion sensors need a secure connection (HTTPS). Open this page over HTTPS to use motion.",
  unsupported: "This browser does not support motion sensors.",
} as const;

const buttonStyle = {
  minHeight: 48,
  minWidth: 96,
  padding: "8px 16px",
  fontSize: 16,
  borderRadius: 8,
  border: "none",
  background: "#1e88e5",
  color: "#fff",
  touchAction: "manipulation",
} as const;

const noteStyle = { maxWidth: 320, textAlign: "center", margin: "8px 0" } as const;

export interface EnableMotionButtonProps {
  view: MotionPermissionView;
  /** Called from the click handler so the permission request keeps the user gesture. */
  onEnable: (event: SyntheticEvent<HTMLElement>) => void;
}

/** Permission button for motion sensors, or the reason motion cannot be used. */
export function EnableMotionButton({ view, onEnable }: EnableMotionButtonProps) {
  switch (view) {
    case "hidden":
      return null;
    case "needs_permission":
      return (
        <button type="button" onClick={onEnable} style={buttonStyle}>
          Enable motion
        </button>
      );
    case "denied":
      return (
        <div>
          <p role="alert" style={noteStyle}>
            {MOTION_MESSAGES.denied}
          </p>
          <button type="button" onClick={onEnable} style={buttonStyle}>
            Enable motion
          </button>
        </div>
      );
    case "insecure":
      return (
        <p role="alert" style={noteStyle}>
          {MOTION_MESSAGES.insecure}
        </p>
      );
    case "unsupported":
      return (
        <p role="alert" style={noteStyle}>
          {MOTION_MESSAGES.unsupported}
        </p>
      );
  }
}

export interface EnableAudioPromptProps {
  visible: boolean;
  onEnable: (event: SyntheticEvent<HTMLElement>) => void;
}

/** Asks for one tap so the browser lets the page play sound. */
export function EnableAudioPrompt({ visible, onEnable }: EnableAudioPromptProps) {
  if (!visible) return null;
  return (
    <button type="button" onClick={onEnable} style={buttonStyle}>
      Enable sound
    </button>
  );
}

export interface FeedbackToggleProps {
  enabled: boolean;
  onChange: (enabled: boolean) => void;
}

/** Turns haptic, visual and audio feedback on or off. */
export function FeedbackToggle({ enabled, onChange }: FeedbackToggleProps) {
  return (
    <label style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 48 }}>
      <input type="checkbox" checked={enabled} onChange={(e) => onChange(e.target.checked)} />
      Feedback
    </label>
  );
}


export interface SoundToggleProps {
  /** Feedback (sound, haptics, flashes) is switched on. */
  enabled: boolean;
  /** The browser has allowed this page to play sound. */
  audioUnlocked: boolean;
  /** Called inside the tap, so the browser lets the page start audio. */
  onUnlock: (event: SyntheticEvent<HTMLElement>) => void;
  onChange: (enabled: boolean) => void;
}

/**
 * A round speaker icon in the top-right corner. Muted until the first tap unlocks sound; after
 * that each tap switches feedback off or on.
 */
export function SoundToggle({ enabled, audioUnlocked, onUnlock, onChange }: SoundToggleProps) {
  const on = enabled && audioUnlocked;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={on ? "Sound on" : "Sound off"}
      onClick={(e) => {
        if (!enabled) {
          onChange(true);
          if (!audioUnlocked) onUnlock(e);
        } else if (!audioUnlocked) onUnlock(e);
        else onChange(false);
      }}
      style={{
        width: 32,
        height: 32,
        padding: 0,
        borderRadius: "50%",
        border: `1px solid ${on ? "rgba(74,222,128,0.45)" : "rgba(255,255,255,0.14)"}`,
        background: "transparent",
        color: "#fff",
        fontSize: 15,
        lineHeight: 1,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        touchAction: "manipulation",
      }}
    >
      <span aria-hidden>{on ? "\u{1F50A}" : "\u{1F507}"}</span>
    </button>
  );
}

export interface EnableMotionScreenProps {
  /** `denied` shows what to do in the browser settings. */
  denied: boolean;
  /** Called from the tap itself, so the permission prompt keeps the user gesture. */
  onEnable: (event: SyntheticEvent<HTMLElement>) => void;
  /** Lets the player carry on with touch controls only. */
  onSkip: () => void;
}

/**
 * A screen-sized button that asks for motion access. The whole screen is the tap target, with a
 * slow pulsing ring around a phone, a headline and one line of help.
 */
export function EnableMotionScreen({ denied, onEnable, onSkip }: EnableMotionScreenProps) {
  return (
    <div
      role="dialog"
      aria-label="Turn on motion"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 100,
        display: "flex",
        flexDirection: "column",
        background: "radial-gradient(circle at 50% 38%, #1b2638 0%, #080b12 72%)",
      }}
    >
      <style>{`
        @keyframes mf-ring { 0% { transform: scale(0.7); opacity: 0.55; } 100% { transform: scale(1.7); opacity: 0; } }
        @keyframes mf-tilt { 0%, 100% { transform: rotate(-14deg); } 50% { transform: rotate(14deg); } }
        @media (prefers-reduced-motion: reduce) { .mf-anim { animation: none !important; } }
      `}</style>
      <button
        type="button"
        onClick={onEnable}
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 28,
          border: 0,
          borderRadius: 0,
          background: "transparent",
          color: "#fff",
          padding: "0 28px",
          touchAction: "manipulation",
          cursor: "pointer",
        }}
      >
        <span style={{ position: "relative", width: 150, height: 150, display: "grid", placeItems: "center" }}>
          {[0, 1].map((i) => (
            <span
              key={i}
              className="mf-anim"
              aria-hidden
              style={{
                position: "absolute",
                inset: 0,
                borderRadius: "50%",
                border: "2px solid rgba(255,255,255,0.5)",
                animation: `mf-ring 2.4s ease-out ${i * 1.2}s infinite`,
              }}
            />
          ))}
          <svg
            className="mf-anim"
            width="64"
            height="104"
            viewBox="0 0 64 104"
            aria-hidden
            style={{ animation: "mf-tilt 3s ease-in-out infinite" }}
          >
            <rect x="3" y="3" width="58" height="98" rx="12" fill="none" stroke="#fff" strokeWidth="4" />
            <rect x="22" y="10" width="20" height="4" rx="2" fill="#fff" opacity="0.6" />
            <circle cx="32" cy="88" r="4" fill="#fff" opacity="0.6" />
          </svg>
        </span>
        <span style={{ fontSize: "clamp(26px, 8vw, 40px)", fontWeight: 800, letterSpacing: "0.08em" }}>
          {denied ? "MOTION IS BLOCKED" : "TAP TO START"}
        </span>
        <span style={{ maxWidth: 300, fontSize: 16, lineHeight: 1.5, color: "rgba(255,255,255,0.7)" }}>
          {denied
            ? "Allow motion and orientation for this site in your browser settings, then tap here to try again."
            : "Tilt and turn your phone to move the view. Tap anywhere to allow motion."}
        </span>
        <span
          style={{
            marginTop: 8,
            padding: "16px 40px",
            borderRadius: 999,
            background: "#fff",
            color: "#0a0b10",
            fontSize: 17,
            fontWeight: 800,
            letterSpacing: "0.14em",
          }}
        >
          {denied ? "TRY AGAIN" : "ENABLE MOTION"}
        </span>
      </button>
      <button
        type="button"
        onClick={onSkip}
        style={{
          margin: "0 0 max(18px, env(safe-area-inset-bottom))",
          alignSelf: "center",
          border: 0,
          background: "transparent",
          color: "rgba(255,255,255,0.5)",
          fontSize: 14,
          letterSpacing: "0.08em",
          padding: "12px 20px",
          textDecoration: "underline",
          textUnderlineOffset: 4,
        }}
      >
        Continue without motion
      </button>
    </div>
  );
}
