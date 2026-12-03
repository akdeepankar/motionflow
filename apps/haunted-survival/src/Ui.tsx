import { useEffect, useRef, useState } from "react";
import type { GameSession, Hud, RadarDot } from "./session";
import type { Settings } from "./settings";
import { CONFIG, type GunKind } from "./game/logic";

const GUN_NAMES: Record<GunKind, string> = { pistol: "PISTOL", shotgun: "SHOTGUN", rifle: "RIFLE · BURST" };

const RADAR_R = 62;

/** Screen effects that need to follow the game every frame: damage edge, hit marker, banner. */
export function FxLayer({ session }: { session: GameSession }) {
  const hurt = useRef<HTMLDivElement>(null);
  const marker = useRef<HTMLDivElement>(null);
  const banner = useRef<HTMLDivElement>(null);
  const bannerTitle = useRef<HTMLDivElement>(null);
  const bannerSub = useRef<HTMLDivElement>(null);
  const cross = useRef<HTMLDivElement>(null);
  const bow = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let id = 0;
    const loop = () => {
      const fx = session.fx;
      if (hurt.current) hurt.current.style.opacity = String(Math.min(1, fx.hurt));
      if (marker.current) {
        const a = Math.max(fx.hit, fx.kill);
        marker.current.style.opacity = String(Math.min(1, a));
        marker.current.dataset.kind = fx.kill > 0.05 ? (fx.headshot ? "head" : "kill") : "hit";
        marker.current.style.transform = `translate(-50%, -50%) scale(${1 + (1 - Math.min(1, a)) * 0.6})`;
      }
      // Bow: the plain crosshair gives way to an aiming pointer that tightens as the string is drawn.
      const bowOut = session.weapon === "bow" && session.state.phase === "playing";
      if (cross.current) cross.current.dataset.hidden = bowOut ? "true" : "false";
      if (bow.current) {
        const d = bowOut ? session.draw : 0;
        bow.current.dataset.on = bowOut ? "true" : "false";
        bow.current.dataset.drawing = d > 0 ? "true" : "false";
        bow.current.dataset.ready = d >= CONFIG.arrowMinDraw ? "true" : "false";
        bow.current.style.setProperty("--draw", String(d));
        // Same projection as the camera (72 degree vertical field of view).
        const off = bowOut ? session.aimView : 0;
        const px = (Math.tan((off * Math.PI) / 180) * (window.innerHeight / 2)) / Math.tan((36 * Math.PI) / 180);
        bow.current.style.transform = `translateX(${px.toFixed(1)}px)`;
      }
      if (banner.current) {
        const b = fx.banner;
        banner.current.style.opacity = b ? String(Math.min(1, b.left * 1.5)) : "0";
        if (b && bannerTitle.current && bannerSub.current) {
          bannerTitle.current.textContent = b.text;
          bannerSub.current.textContent = b.sub;
        }
      }
      id = requestAnimationFrame(loop);
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  }, [session]);

  return (
    <>
      <div className="fx-hurt" ref={hurt} />
      <div className="crosshair" ref={cross}>
        <span />
        <span />
        <span />
        <span />
        <div className="hitmarker" ref={marker} />
      </div>
      <div className="bow-pointer" ref={bow} data-on="false" aria-hidden>
        <div className="bow-ring" />
        <div className="bow-arrow" />
        <div className="bow-dot" />
      </div>
      <div className="banner" ref={banner}>
        <div className="banner-title" ref={bannerTitle} />
        <div className="banner-sub" ref={bannerSub} />
      </div>
    </>
  );
}

/** Draws the radar from `session.radarDots()` every animation frame. */
export function RadarCanvas({ session }: { session: GameSession }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let id = 0;
    const draw = () => {
      const canvas = ref.current;
      const ctx = canvas?.getContext("2d");
      if (canvas && ctx) {
        const w = canvas.width;
        const c = w / 2;
        const r = c - 4;
        ctx.clearRect(0, 0, w, w);
        ctx.fillStyle = "rgba(10,16,10,0.65)";
        ctx.strokeStyle = "rgba(160,255,160,0.35)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(c, c, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        for (const k of [0.33, 0.66]) {
          ctx.beginPath();
          ctx.arc(c, c, r * k, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.moveTo(c - r, c);
        ctx.lineTo(c + r, c);
        ctx.moveTo(c, c - r);
        ctx.lineTo(c, c + r);
        ctx.stroke();
        for (const d of session.radarDots()) {
          const a = (d.angle * Math.PI) / 180;
          ctx.fillStyle = d.brute ? "#ff9f43" : "#ff4d4d";
          ctx.beginPath();
          ctx.arc(c + Math.sin(a) * d.distance * r, c - Math.cos(a) * d.distance * r, d.brute ? 4.5 : 3, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = "#e8ffe8";
        ctx.beginPath();
        ctx.moveTo(c, c - 7);
        ctx.lineTo(c + 5, c + 5);
        ctx.lineTo(c, c + 2);
        ctx.lineTo(c - 5, c + 5);
        ctx.closePath();
        ctx.fill();
      }
      id = requestAnimationFrame(draw);
    };
    id = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(id);
  }, [session]);
  return <canvas className="radar" ref={ref} width={140} height={140} aria-label="Radar" />;
}

export function PlayHud({ hud, session }: { hud: Hud; session: GameSession }) {
  const hp = Math.max(0, hud.health) / hud.maxHealth;
  const low = hp < 0.3;
  const { fx } = session;
  return (
    <>
      <div className="hud-top-left">
        <div className="hud-label">HEALTH{low ? " · LOW" : ""}</div>
        <div className="bar">
          <div className="bar-fill" style={{ width: `${hp * 100}%` }} data-low={low} />
        </div>
        <div className="hud-small health-number" data-low={low}>
          {Math.max(0, Math.ceil(hud.health))}
        </div>
        <div className="hud-small">
          Wave {hud.wave} · {hud.alive} zombies alive
        </div>
      </div>
      <div className="hud-top-right">
        <div className="score">{hud.score.toLocaleString()}</div>
        <div className="hud-small">Best {Math.max(hud.best, hud.score).toLocaleString()}</div>
        <ul className="kill-feed">
          {fx.killFeed.map((k) => (
            <li key={k.id} className={k.headshot ? "headshot" : ""}>
              {k.headshot ? "HEADSHOT " : "KILL "}+{k.points}
            </li>
          ))}
        </ul>
      </div>
      <div className="hud-bottom-left">
        {hud.weapon === "bow" ? (
          <>
            <div className="hud-label">BOW</div>
            <div className="hud-small">Pull back and let go · one arrow, one kill</div>
          </>
        ) : (
          <>
        <div className="hud-label">{GUN_NAMES[hud.gun]}</div>
        {hud.magazine <= 12 ? (
          <div className="ammo">
            {Array.from({ length: hud.magazine }, (_, i) => (
              <span key={i} className={i < hud.ammo ? "bullet on" : "bullet"} />
            ))}
          </div>
        ) : (
          <div className="ammo-count">
            <b>{hud.ammo}</b> / {hud.magazine}
          </div>
        )}
        <div className="hud-small">{hud.reloading ? "RELOADING" : hud.ammo === 0 ? "EMPTY" : "Ready"}</div>
          </>
        )}
      </div>
      <div className="hud-bottom-right">
        <RadarCanvas session={session} />
      </div>
      {hud.intermission > 0 && <div className="hud-center-note">Next wave in {Math.ceil(hud.intermission)}</div>}
      {fx.toast && <div className="toast">{fx.toast.text}</div>}
    </>
  );
}

/** Shared by the pairing and pause screens. */
export function SettingsPanel({
  settings,
  onChange,
}: {
  settings: Settings;
  onChange: (p: Partial<Settings>) => void;
}) {
  const check = (label: string, key: "invertYaw" | "invertPitch" | "sound" | "haptics" | "reducedEffects") => (
    <label className="check">
      <input type="checkbox" role="switch" checked={settings[key]} onChange={(e) => onChange({ [key]: e.target.checked })} />
      {label}
    </label>
  );
  return (
    <details className="settings">
      <summary>Settings</summary>
      <label>
        Sensitivity {settings.sensitivity.toFixed(1)}×
        <input
          type="range"
          min={0.3}
          max={3}
          step={0.1}
          value={settings.sensitivity}
          onChange={(e) => onChange({ sensitivity: Number(e.target.value) })}
        />
      </label>
      {check("Flip left and right", "invertYaw")}
      {check("Flip up and down", "invertPitch")}
      {check("Sound", "sound")}
      {check("Haptics", "haptics")}
      {check("Reduced effects", "reducedEffects")}
    </details>
  );
}

function Step({ n, done, children }: { n: number; done: boolean; children: React.ReactNode }) {
  return (
    <li className={done ? "step done" : "step"}>
      <span className="tick">{done ? "✓" : n}</span>
      <span>{children}</span>
    </li>
  );
}

export interface OverlayProps {
  hud: Hud;
  session: GameSession;
}

const TIPS = [
  "Headshots score extra. Aim high.",
  "Reload before the wave, not during it.",
  "Brutes are slow. Walkers are not.",
  "Zombies never look at the radar. You should.",
  "Run out of ammo? Run out of luck.",
  "Don't turn your back. Turn your phone.",
];

/** One short tip at a time, changing every few seconds. */
function Tip() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setI((n) => (n + 1) % TIPS.length), 4500);
    return () => clearInterval(id);
  }, []);
  return (
    <p className="home-tip" key={i}>
      {TIPS[i]}
    </p>
  );
}

/** Title, pairing and reconnect screen. */
export function PairingOverlay({ hud, session }: OverlayProps) {
  const { link } = hud;
  const connected = link.status === "connected";
  const reconnecting = link.everConnected && !connected;
  return (
    <div className="overlay home">
      <div className="home-inner">
        <h1 className="title home-title">ZOMBIE SURVIVAL</h1>
        <p className="home-sub">
          {reconnecting
            ? "Your phone disconnected, so the game is paused. Scan again to carry on."
            : "Your phone is the gun. The zombies are coming."}
        </p>

        <div className="qr-box">
          <div className="qr-frame">
            {link.status === "error" ? (
              <div className="error">
                <p>{link.error}</p>
                <button type="button" onClick={() => session.retryLink()}>
                  Try again
                </button>
              </div>
            ) : link.qrSvg && !connected ? (
              <div className="qr" dangerouslySetInnerHTML={{ __html: link.qrSvg }} />
            ) : connected ? (
              <div className="phone-ok">
                <div className="phone-icon">📱</div>
                <div>Phone connected</div>
              </div>
            ) : (
              <div className="qr-wait">Starting…</div>
            )}
          </div>
          <div className="qr-caption">
            {link.status === "waiting"
              ? `Scan to play · new code in ${link.secondsLeft}s`
              : connected
                ? hud.loading
                  ? "Loading zombies… the game starts when they arrive"
                  : "Ready"
                : " "}
          </div>
        </div>

        <ol className="steps">
          <Step n={1} done={hud.steps.scan}>
            Scan the QR code
          </Step>
          <Step n={2} done={hud.steps.motion}>
            Tap the red <b>Enable motion</b> button
          </Step>
          <Step n={3} done={hud.steps.upright}>
            Hold the phone upright and turn to look
          </Step>
          <Step n={4} done={hud.steps.start}>
            {hud.phase === "lobby" ? (
              <>
                Press <b>START</b>
              </>
            ) : (
              <>Back to the game</>
            )}
          </Step>
        </ol>

        {connected && !link.motionLive && (
          <p className="notice">
            Waiting for motion. On iPhone you must tap “Enable motion”, and the page needs HTTPS (run{" "}
            <code>pnpm certs</code>).
          </p>
        )}

        <Tip />

        <footer className="home-foot">
          <span className="home-best">
            Best <b>{hud.best.toLocaleString()}</b>
          </span>
          <button type="button" className="link" onClick={() => session.startRun()} disabled={reconnecting}>
            No phone? Play with mouse and keyboard
          </button>
          <div className="home-settings card-less">
            <SettingsPanel settings={hud.settings} onChange={(p) => session.updateSettings(p)} />
          </div>
        </footer>
      </div>
    </div>
  );
}

export function PauseOverlay({ hud, session }: OverlayProps) {
  return (
    <div className="overlay dark">
      <div className="card narrow">
        <h1 className="title">PAUSED</h1>
        <button type="button" onClick={() => session.resume()}>
          Resume
        </button>
        <SettingsPanel settings={hud.settings} onChange={(p) => session.updateSettings(p)} />
        <p className="hud-small">Press Escape or P to resume</p>
      </div>
    </div>
  );
}

export function GameOverOverlay({ hud }: OverlayProps) {
  return (
    <div className="overlay dark">
      <div className="card narrow">
        <h1 className="title red">GAME OVER</h1>
        <p className="tagline">The zombies overran you.</p>
        <div className="final-score">{hud.score.toLocaleString()}</div>
        {hud.newBest && <div className="new-best">NEW BEST!</div>}
        <ul className="stats">
          <li>
            <b>{hud.wave}</b> wave reached
          </li>
          <li>
            <b>{hud.kills}</b> zombies down
          </li>
          <li>
            <b>{hud.headshots}</b> headshots
          </li>
          <li>
            <b>{hud.best.toLocaleString()}</b> best score
          </li>
        </ul>
        <p className="tagline">
          Press <b>PLAY AGAIN</b> on your phone, or press Enter.
        </p>
      </div>
    </div>
  );
}

export function SoundHint({ hud }: { hud: Hud }) {
  if (!hud.soundHint) return null;
  return <div className="sound-hint">Click anywhere to turn sound on</div>;
}
