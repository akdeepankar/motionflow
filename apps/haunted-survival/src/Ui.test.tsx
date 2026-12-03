import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { GameOverOverlay, PairingOverlay, PauseOverlay, SettingsPanel } from "./Ui";
import type { GameSession, Hud } from "./session";
import { DEFAULT_SETTINGS } from "./settings";

// Rendering to static markup never calls the session, so an empty stand-in is enough.
const session = {} as unknown as GameSession;

function makeHud(over: Partial<Hud> = {}, link: Partial<Hud["link"]> = {}): Hud {
  return {
    phase: "lobby",
    health: 100,
    maxHealth: 100,
    ammo: 6,
    magazine: 6,
    reloading: false,
    score: 1200,
    kills: 7,
    headshots: 2,
    wave: 3,
    best: 2000,
    newBest: false,
    loading: false,
    intermission: 0,
    alive: 0,
    yaw: 0,
    link: {
      status: "waiting",
      qrSvg: "<svg></svg>",
      secondsLeft: 30,
      error: null,
      motionLive: false,
      everConnected: false,
      upright: false,
      ...link,
    },
    pause: { byPlayer: false, byPhone: false },
    lookFallback: false,
    weapon: "pistol",
    gun: "pistol",
    soundHint: false,
    settings: { ...DEFAULT_SETTINGS },
    steps: { scan: false, motion: false, upright: false, start: false },
    ...over,
  };
}

describe("Ui overlays", () => {
  it("pairing screen shows the title and mentions zombies", () => {
    const html = renderToStaticMarkup(<PairingOverlay hud={makeHud()} session={session} />);
    expect(html).toContain("ZOMBIE SURVIVAL");
    expect(html.toLowerCase()).toContain("zombie");
  });

  it("game-over screen shows the title and mentions zombies", () => {
    const html = renderToStaticMarkup(<GameOverOverlay hud={makeHud({ phase: "over" })} session={session} />);
    expect(html).toContain("GAME OVER");
    expect(html.toLowerCase()).toContain("zombie");
  });

  it("lists the four setup steps in order", () => {
    const html = renderToStaticMarkup(<PairingOverlay hud={makeHud()} session={session} />);
    const items = [...html.matchAll(/<li class="step[^"]*">/g)];
    expect(items).toHaveLength(4);
    const marks = ["Scan the QR code", "Enable motion", "Hold the phone upright", "START"].map((s) => html.indexOf(s));
    expect(marks.every((i) => i >= 0)).toBe(true);
    expect([...marks].sort((a, b) => a - b)).toEqual(marks);
  });

  it("shows the motion notice only when connected without motion", () => {
    const waiting = renderToStaticMarkup(
      <PairingOverlay hud={makeHud({}, { status: "connected", everConnected: true })} session={session} />,
    );
    expect(waiting).toContain("Waiting for motion");
    const live = renderToStaticMarkup(
      <PairingOverlay hud={makeHud({}, { status: "connected", everConnected: true, motionLive: true })} session={session} />,
    );
    expect(live).not.toContain("Waiting for motion");
    const notConnected = renderToStaticMarkup(<PairingOverlay hud={makeHud()} session={session} />);
    expect(notConnected).not.toContain("Waiting for motion");
  });

  it("shows the error and a Try again button on link error", () => {
    const html = renderToStaticMarkup(
      <PairingOverlay hud={makeHud({}, { status: "error", error: "Relay unreachable", qrSvg: null })} session={session} />,
    );
    expect(html).toContain("Relay unreachable");
    expect(html).toContain("Try again");
  });

  it("pause overlay has Resume and settings controls", () => {
    const html = renderToStaticMarkup(<PauseOverlay hud={makeHud({ phase: "playing" })} session={session} />);
    expect(html).toContain("PAUSED");
    expect(html).toContain("Resume");
    expect(html).toContain("Settings");
  });

  it("sensitivity slider is bounded from 0.3 to 3", () => {
    const html = renderToStaticMarkup(<SettingsPanel settings={{ ...DEFAULT_SETTINGS }} onChange={() => {}} />);
    expect(html).toMatch(/type="range"[^>]*min="0\.3"/);
    expect(html).toMatch(/type="range"[^>]*max="3"/);
  });
});
