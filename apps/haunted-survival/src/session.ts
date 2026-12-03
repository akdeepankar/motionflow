import type { Motion } from "@motionflow/core";
import type { Sfx } from "./audio";
import {
  CONFIG,
  createGame,
  fire,
  look,
  radarTargets,
  recenter as recenterView,
  shiftWorld,
  shootArrow,
  equipGun,
  GUNS,
  type GunKind,
  reload,
  setPaused,
  startGame,
  step,
  angleDiff,
  type GameEvent,
  type GameState,
} from "./game/logic";
import { planFeedback } from "./feedback";
import { WEATHER_TEXT, weatherForWave } from "./game/weather";
import { LOOK_LAYOUTS, WEAPONS, type Weapon } from "./layouts";
import { createPhoneLink, type LinkState, type PhoneLink } from "./phone";
import { createRadarTimer, radarUpdate } from "./radar";
import { loadSettings, normalizeSensitivity, saveSettings, type Settings } from "./settings";

/** Short-lived visual effects, read by the scene and the HUD every frame. Each decays to 0. */
export interface Fx {
  muzzle: number;
  recoil: number;
  /** 1 right after switching weapon, falling to 0 while the new one is raised. */
  equip: number;
  hurt: number;
  hit: number;
  kill: number;
  headshot: boolean;
  shake: number;
  banner: { text: string; sub: string; left: number } | null;
  toast: { text: string; left: number } | null;
  /** At most 4 entries, 3 s each. */
  killFeed: { id: number; points: number; headshot: boolean; left: number }[];
}

export interface Steps {
  scan: boolean;
  motion: boolean;
  upright: boolean;
  start: boolean;
}

export interface RadarDot {
  /** Degrees clockwise from straight ahead. */
  angle: number;
  /** 0 at the player, 1 at the edge. */
  distance: number;
  brute: boolean;
}

export interface Hud {
  phase: GameState["phase"];
  /** True while the zombie models are still downloading. A run starts once they are in. */
  loading: boolean;
  health: number;
  maxHealth: number;
  ammo: number;
  magazine: number;
  reloading: boolean;
  score: number;
  kills: number;
  headshots: number;
  wave: number;
  best: number;
  newBest: boolean;
  intermission: number;
  alive: number;
  yaw: number;
  link: LinkState;
  pause: { byPlayer: boolean; byPhone: boolean };
  lookFallback: boolean;
  weapon: Weapon;
  /** The gun last held, shown when a gun is out. */
  gun: GunKind;
  /** True until the first interaction. */
  soundHint: boolean;
  settings: Settings;
  steps: Steps;
}

export type { Weapon };

export interface SessionDeps {
  createHost: () => Motion;
  qrSvg: (text: string) => string;
  random: () => number;
  now: () => number;
  sfx: Sfx;
  /** Defaults to `localStorage` when present. */
  storage?: Pick<Storage, "getItem" | "setItem">;
}

const RESTART_DELAY_MS = 1200;
const RADAR_EVERY_S = 0.1;
const MAX_DT = 0.05;
const NO_PHONE_LOOK_DEG_PER_PX = 0.22;
const STICK_DEG_PER_S = 90;
const FALLBACK_AFTER_MS = 5000;
const TILT_FRESH_MS = 1000;
/** How hard each gun kicks the view back. */
const GUN_KICK: Record<GunKind, number> = { pistol: 0.8, shotgun: 1.6, rifle: 0.45 };
const WEAPON_TOASTS: Record<Weapon, string> = {
  pistol: "Pistol: steady and quick",
  shotgun: "Shotgun: get close",
  rifle: "Rifle: three-round burst",
  bow: "Bow: pull back and let go",
};
/** Degrees of bow aim per degree of pull angle on the pad. */
const BOW_AIM_GAIN = 0.6;
/** How quickly the shown bow aim catches up with the pull, per second. */
const AIM_SMOOTH_PER_S = 12;
/** Extra turn speed for sideways phone rotation, so a quarter turn of the phone is a clear turn in the game. */
const YAW_GAIN = 3;
const TOAST_S = 1;
const WAVE_BANNER_S = 2.4;
const CLEARED_BANNER_S = 2.6;
const KILL_FEED_MAX = 4;
const KILL_FEED_S = 3;
const HURT_DECAY_PER_S = 1.6;
const HURT_PEAK = 0.85;
const HURT_PEAK_REDUCED = 0.35;

/** Ties the rules, the phone and the sound together. The scene calls `update` every frame. */
export class GameSession {
  readonly state: GameState = createGame();
  readonly fx: Fx = {
    muzzle: 0,
    recoil: 0,
    equip: 0,
    hurt: 0,
    hit: 0,
    kill: 0,
    headshot: false,
    shake: 0,
    banner: null,
    toast: null,
    killFeed: [],
  };
  readonly sfx: Sfx;
  settings: Settings;
  link: LinkState;

  private readonly phone: PhoneLink;
  private readonly random: () => number;
  private readonly now: () => number;
  private overAt = 0;
  private readonly radarTimer = createRadarTimer(RADAR_EVERY_S);
  private readonly storage: SessionDeps["storage"];
  private byPlayer = false;
  private byPhone = false;
  private bestBeforeRun = 0;
  private lastPhase: GameState["phase"] = "lobby";
  private newBest = false;
  private events: ((e: GameEvent) => void)[] = [];
  private frameEvents: GameEvent[] = [];
  private soundHint = true;
  private feedId = 0;
  private stick = { x: 0, y: 0 };
  /** Seconds until the next zombie groan. */
  private groanIn = 2;
  /** The weapon in hand. Kept between runs. */
  weapon: Weapon = "pistol";
  /** How far the bow is drawn right now, from 0 to 1. Read by the scene and the pointer. */
  draw = 0;
  /**
   * Sideways aim from the angle of the pull, in degrees clockwise from the view. Read by the
   * scene (the bow turns) and the pointer (it slides across the screen).
   */
  aimOffset = 0;
  /** `aimOffset` eased over time, so the bow and the pointer glide instead of jumping between phone samples. */
  aimView = 0;
  /** Strongest draw since the string was last let go. */
  private drawPeak = 0;
  /** Desktop: when Space started drawing the bow, or null. */
  private keyDrawAt: number | null = null;
  /** Movement input: x right, y forward, each in [-1, 1]. */
  private move = { x: 0, y: 0 };
  /** Where the player stands, in metres from where the run began. Unlimited. Read by the scene. */
  readonly player = { x: 0, y: 0 };
  /** Height of the ground under the player, set by the scene each frame. */
  groundY = 0;
  private lastMotionAt = 0;
  private lookFallback = false;
  private wasConnected = false;
  private startSeen = false;
  private tilt: { pitch: number; roll: number; at: number } | null = null;
  private tiltNeutral = { pitch: 0, roll: 0 };
  /** Last alpha angle from the phone, and when it arrived. */
  private lastHeading: number | null = null;
  private lastHeadingAt = 0;

  constructor(deps: SessionDeps) {
    this.random = deps.random;
    this.now = deps.now;
    this.sfx = deps.sfx;
    this.storage = deps.storage;
    this.settings = loadSettings(deps.storage);
    this.bestBeforeRun = this.settings.best;
    this.link = {
      status: "starting",
      qrSvg: null,
      secondsLeft: 0,
      error: null,
      motionLive: false,
      everConnected: false,
      upright: false,
    };
    this.phone = createPhoneLink(
      { createHost: deps.createHost, qrSvg: deps.qrSvg, now: this.now },
      {
        onChange: (s) => {
          this.link = s;
          this.trackConnection();
          this.syncPause();
        },
        onFire: () => this.pressFire(),
        onStart: () => {
          this.startSeen = true;
          this.startRun();
        },
        onAgain: () => this.playAgain(),
        onReload: () => this.reloadNow(),
        onRecenter: () => {
          if (this.phone.connected) this.recenter();
        },
        onTilt: (t) => this.noteTilt(t),
        onStick: (v) => this.setLookStick(v.x, v.y),
        onMove: (v) => this.setMove(v.x, v.y),
        onDraw: (v) => this.bowPad(v.x, v.y),
        onWeapon: (w) => this.setWeapon(w),
        onLook: (rate, seconds) => this.lookRate(rate, seconds),
      },
    );
  }

  start(): void {
    this.phone.start();
  }
  stop(): void {
    this.phone.stop();
  }
  retryLink(): void {
    this.phone.retry();
  }

  /** The game waits while a phone that was connected has gone away. */
  get paused(): boolean {
    return this.byPlayer || this.byPhone;
  }

  /** Subscribes to game events (used by tests and sound). Returns an unsubscribe function. */
  onEvent(fn: (e: GameEvent) => void): () => void {
    this.events.push(fn);
    return () => {
      this.events = this.events.filter((f) => f !== fn);
    };
  }

  /** Advances the game and the effects. `dt` is seconds since the last frame. */
  update(rawDt: number): void {
    const dt = Number.isFinite(rawDt) ? Math.min(Math.max(rawDt, 0), MAX_DT) : 0;
    const fx = this.fx;
    fx.muzzle = Math.max(0, fx.muzzle - dt * 12);
    fx.recoil = Math.max(0, fx.recoil - dt * 8);
    fx.equip = Math.max(0, fx.equip - dt * 3);
    fx.hurt = Math.max(0, fx.hurt - dt * HURT_DECAY_PER_S);
    fx.hit = Math.max(0, fx.hit - dt * 5);
    fx.kill = Math.max(0, fx.kill - dt * 2.5);
    fx.shake = Math.max(0, fx.shake - dt * 3);
    if (fx.toast) {
      fx.toast.left -= dt;
      if (fx.toast.left <= 0) fx.toast = null;
    }
    if (fx.banner) {
      fx.banner.left -= dt;
      if (fx.banner.left <= 0) fx.banner = null;
    }
    for (const k of fx.killFeed) k.left -= dt;
    fx.killFeed = fx.killFeed.filter((k) => k.left > 0);

    this.advance(dt);
    this.flushFeedback();
  }

  /** Sends the feedback planned for this frame (one haptic at most) and clears the list. */
  private flushFeedback(): void {
    const events = this.frameEvents;
    this.frameEvents = [];
    if (events.length === 0) return;
    this.phone.send(planFeedback(events, this.settings));
  }

  private advance(dt: number): void {
    this.sfx.ambient?.(this.settings.sound);
    this.syncPause();
    if (this.paused) return;
    if (this.state.phase === "playing") this.groans(dt);
    if (this.state.phase === "playing" && (this.stick.x !== 0 || this.stick.y !== 0)) {
      const { sensitivity, invertYaw, invertPitch } = this.settings;
      const k = dt * STICK_DEG_PER_S * sensitivity;
      look(this.state, (invertYaw ? -1 : 1) * this.stick.x * k, (invertPitch ? -1 : 1) * this.stick.y * k);
    }
    if (this.state.phase === "playing") this.walk(dt);
    this.aimView += (this.aimOffset - this.aimView) * (1 - Math.exp(-dt * AIM_SMOOTH_PER_S));
    if (this.keyDrawAt !== null) this.setDraw((this.now() - this.keyDrawAt) / 700);
    this.handle(step(this.state, dt, this.random));
    this.syncPause();
    this.evaluateFallback();

    if (this.state.phase === "playing") {
      if (this.phone.connected && this.radarTimer.tick(dt)) {
        this.phone.sendRadar(radarTargets(this.state), this.state.yaw);
      }
    } else {
      this.radarTimer.reset();
    }
  }

  /** Now and then, a living zombie groans from where it stands: panned to its side and quieter when far. */
  private groans(dt: number): void {
    this.groanIn -= dt;
    if (this.groanIn > 0) return;
    this.groanIn = 3 + this.random() * 5;
    if (!this.settings.sound || !this.sfx.groan) return;
    const alive = this.state.zombies.filter((z) => z.dying === null);
    const z = alive[Math.floor(this.random() * alive.length)];
    if (!z) return;
    const dist = Math.hypot(z.x, z.y);
    const bearing = (Math.atan2(z.x, z.y) * 180) / Math.PI - this.state.yaw;
    const pan = Math.sin((bearing * Math.PI) / 180);
    this.sfx.groan(pan, Math.max(0.12, Math.min(0.7, 1 - dist / 36)));
  }

  /** Moves the player by the movement input, relative to where they look, inside the walk radius. */
  private walk(dt: number): void {
    const { x: sx, y: fy } = this.move;
    if (sx === 0 && fy === 0) return;
    const len = Math.hypot(sx, fy);
    const scale = len > 1 ? 1 / len : 1;
    const yaw = (this.state.yaw * Math.PI) / 180;
    const v = CONFIG.walkSpeed * dt * scale;
    // The world has no edge, so there is no limit to how far the player can walk.
    const nx = this.player.x + (fy * Math.sin(yaw) + sx * Math.cos(yaw)) * v;
    const ny = this.player.y + (fy * Math.cos(yaw) - sx * Math.sin(yaw)) * v;
    shiftWorld(this.state, nx - this.player.x, ny - this.player.y);
    this.player.x = nx;
    this.player.y = ny;
  }

  /** Switches weapon and the phone screen that goes with it. */
  setWeapon(w: Weapon): void {
    if (!WEAPONS.includes(w)) return;
    this.draw = 0;
    this.drawPeak = 0;
    this.keyDrawAt = null;
    this.aimOffset = 0;
    if (w === this.weapon) return;
    this.weapon = w;
    if (w !== "bow") this.handle(equipGun(this.state, w));
    this.fx.equip = 1;
    this.fx.toast = { text: WEAPON_TOASTS[w], left: TOAST_S };
    if (this.state.phase === "playing") {
      if (this.lookFallback) this.phone.setView({ layout: LOOK_LAYOUTS[w] });
      else this.phone.setMode(this.playMode());
    }
  }

  /** The phone screen for play with the current weapon. */
  private playMode(): Weapon {
    return this.weapon;
  }

  /**
   * Bow draw from 0 (slack) to 1 (full). The arrow is loosed when the string is let go after a
   * draw of at least `arrowMinDraw`.
   */
  setDraw(amount: number): void {
    const d = Number.isFinite(amount) ? Math.min(1, Math.max(0, amount)) : 0;
    if (this.weapon !== "bow" || this.state.phase !== "playing" || this.paused) {
      this.draw = 0;
      this.drawPeak = 0;
      this.aimOffset = 0;
      return;
    }
    if (d < 0.08) {
      const peak = this.drawPeak;
      this.draw = 0;
      this.drawPeak = 0;
      const offset = this.aimOffset;
      this.aimOffset = 0;
      if (peak > 0) this.handle(shootArrow(this.state, peak, offset));
      return;
    }
    this.draw = d;
    this.drawPeak = Math.max(this.drawPeak, d);
  }

  /**
   * The bow pad. Dragged back (y below -0.1) it draws the bow by how far it is pulled, and the
   * player stands still. Pushed forward or sideways it walks. Letting go looses a drawn arrow.
   */
  bowPad(x: number, y: number): void {
    const cx = Number.isFinite(x) ? Math.min(1, Math.max(-1, x)) : 0;
    const cy = Number.isFinite(y) ? Math.min(1, Math.max(-1, y)) : 0;
    if (cy < -0.1) {
      this.setMove(0, 0);
      // The arrow points away from the pull: pulling down-left aims right.
      const angle = (Math.atan2(-cx, -cy) * 180) / Math.PI;
      this.aimOffset = Math.max(-CONFIG.maxAimOffset, Math.min(CONFIG.maxAimOffset, angle * BOW_AIM_GAIN));
      this.setDraw(Math.hypot(cx, cy));
      return;
    }
    this.setDraw(0);
    this.setMove(cx, Math.max(0, cy));
  }

  /** Desktop bow: Space down starts drawing; the draw builds over 0.7 s. */
  startKeyDraw(): void {
    if (this.weapon !== "bow" || this.state.phase !== "playing" || this.paused) return;
    if (this.keyDrawAt === null) this.keyDrawAt = this.now();
  }

  /** Desktop bow: Space up looses the arrow. */
  endKeyDraw(): void {
    if (this.keyDrawAt === null) return;
    this.keyDrawAt = null;
    this.setDraw(0);
  }

  /** Stores the movement input, each axis in [-1, 1]. */
  setMove(x: number, y: number): void {
    const c = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(-1, v)) : 0);
    this.move = { x: c(x), y: c(y) };
  }

  /** Zombie models still downloading. A START pressed meanwhile is remembered and run once they are in. */
  private assetsReady = true;
  private startWanted = false;

  /** The scene reports whether the zombie models have loaded. */
  setAssetsReady(ready: boolean): void {
    this.assetsReady = ready;
    if (!ready) return;
    if (this.startWanted && this.state.phase === "lobby") this.begin();
    this.startWanted = false;
  }

  /** Starts a run. Only works in the lobby, and waits for the zombie models if they are still loading. */
  startRun(): void {
    if (this.state.phase !== "lobby") return;
    if (!this.assetsReady) {
      this.startWanted = true;
      return;
    }
    this.begin();
  }

  /** Starts another run after game over, once the 1.2 s delay has passed. */
  playAgain(): void {
    if (this.state.phase !== "over") return;
    if (this.now() - this.overAt >= RESTART_DELAY_MS) this.begin();
  }

  /** Player pause: works while playing or while already paused by the player. */
  togglePause(): void {
    if (this.byPlayer) this.byPlayer = false;
    else if (this.state.phase === "playing") this.byPlayer = true;
    else return;
    this.syncPause();
  }

  resume(): void {
    this.byPlayer = false;
    this.syncPause();
  }

  /** Recomputes both pause reasons and copies the result into the rules. */
  private syncPause(): void {
    const phase = this.state.phase;
    if (phase !== "playing") this.byPlayer = false;
    this.byPhone = phase === "playing" && this.link.everConnected && !this.phone.connected;
    if (phase !== this.lastPhase) {
      this.lastPhase = phase;
      this.radarTimer.reset();
      this.stick = { x: 0, y: 0 };
      this.move = { x: 0, y: 0 };
      this.draw = 0;
      this.drawPeak = 0;
      this.keyDrawAt = null;
      this.aimOffset = 0;
      if (phase === "playing") this.lastMotionAt = this.now();
      else this.lookFallback = false;
    }
    setPaused(this.state, this.paused);
  }

  /** Fire from the phone, the keyboard or a click. Works only while playing and not paused. */
  pressFire(): void {
    if (this.state.phase !== "playing" || this.paused) return;
    if (this.weapon === "bow") this.handle(shootArrow(this.state, 1));
    else this.handle(fire(this.state));
  }

  reloadNow(): void {
    if (!this.paused) this.handle(reload(this.state));
  }

  /**
   * Phone gyroscope rates (degrees per second) over `seconds`.
   * Used only as a fallback: up and down when no tilt sample arrived recently, and left and
   * right when the phone does not report its alpha angle. Otherwise `noteTilt` follows the
   * beta and alpha angles directly.
   */
  lookRate(rate: { beta: number; gamma: number; alpha?: number }, seconds: number): void {
    this.noteMotion();
    if (this.paused || this.state.phase !== "playing") return;
    const { sensitivity, invertYaw, invertPitch } = this.settings;
    const dead = (v: number) => (Math.abs(v) < 0.25 ? 0 : v);
    const yawSign = invertYaw ? 1 : -1;
    const pitchSign = invertPitch ? -1 : 1;
    const dyaw = this.headingLive() ? 0 : yawSign * dead(rate.alpha ?? 0) * seconds * sensitivity * YAW_GAIN;
    const t = this.tilt;
    const tiltLive = t !== null && this.now() - t.at <= TILT_FRESH_MS;
    const dpitch = tiltLive ? 0 : pitchSign * dead(rate.beta) * seconds * sensitivity;
    look(this.state, dyaw, dpitch);
  }

  /** True when a tilt sample with an alpha angle arrived recently. */
  private headingLive(): boolean {
    return this.lastHeading !== null && this.now() - this.lastHeadingAt <= TILT_FRESH_MS;
  }

  /** Turns by mouse drag distance in pixels (desktop testing). */
  lookPixels(dx: number, dy: number): void {
    look(this.state, dx * NO_PHONE_LOOK_DEG_PER_PX, -dy * NO_PHONE_LOOK_DEG_PER_PX);
  }

  /** Points the view straight ahead and level. */
  recenter(): void {
    recenterView(this.state);
    this.fx.toast = { text: "View recentered", left: TOAST_S };
    const t = this.tilt;
    if (t && this.now() - t.at <= TILT_FRESH_MS) this.tiltNeutral = { pitch: t.pitch, roll: t.roll };
  }

  /** Latest tilt minus the neutral stored by the last Recenter. */
  tiltOffset(): { pitch: number; roll: number } {
    const t = this.tilt;
    if (!t) return { pitch: 0, roll: 0 };
    return { pitch: t.pitch - this.tiltNeutral.pitch, roll: t.roll - this.tiltNeutral.roll };
  }

  /** Stores the Look_Joystick value, each axis in [-1, 1]. */
  setLookStick(x: number, y: number): void {
    const c = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(-1, v)) : 0);
    this.stick = { x: c(x), y: c(y) };
  }

  private noteTilt(t: { pitch: number; roll: number; heading?: number }): void {
    this.lastMotionAt = this.now();
    this.tilt = { pitch: t.pitch, roll: t.roll, at: this.now() };
    this.noteMotion();
    if (!this.paused && this.state.phase === "playing") {
      // Up and down follow the phone's beta angle, measured from the angle at the last Recenter.
      // Raising the far edge of the phone increases beta and aims higher.
      const { sensitivity, invertPitch } = this.settings;
      const target = (invertPitch ? -1 : 1) * (t.pitch - this.tiltNeutral.pitch) * sensitivity;
      look(this.state, 0, target - this.state.pitch);
    }
    if (t.heading === undefined) return;
    // Left and right follow the phone's alpha angle. Alpha grows when the phone turns left
    // (counterclockwise seen from above), and the game's yaw grows clockwise.
    const prev = this.headingLive() ? this.lastHeading : null;
    this.lastHeading = t.heading;
    this.lastHeadingAt = this.now();
    if (prev === null || this.paused || this.state.phase !== "playing") return;
    const { sensitivity, invertYaw } = this.settings;
    // YAW_GAIN 3: a 60 degree turn of the phone turns the view 180 degrees, so the player
    // can look behind without turning around.
    look(this.state, (invertYaw ? 1 : -1) * angleDiff(t.heading, prev) * sensitivity * YAW_GAIN, 0);
  }

  /** A motion sample arrived: restart the fallback timer and leave the Look_Joystick Layout. */
  private noteMotion(): void {
    this.lastMotionAt = this.now();
    if (this.lookFallback) {
      this.lookFallback = false;
      this.stick = { x: 0, y: 0 };
      this.phone.setView({ mode: this.playMode() });
    }
  }

  private evaluateFallback(): void {
    if (
      this.state.phase === "playing" &&
      !this.paused &&
      this.phone.connected &&
      !this.lookFallback &&
      this.now() - this.lastMotionAt >= FALLBACK_AFTER_MS
    ) {
      this.lookFallback = true;
      this.phone.setView({ layout: LOOK_LAYOUTS[this.weapon] });
    }
  }

  /** Reacts to the phone connecting or leaving. */
  private trackConnection(): void {
    const connected = this.link.status === "connected";
    if (connected === this.wasConnected) return;
    this.wasConnected = connected;
    this.stick = { x: 0, y: 0 };
    this.move = { x: 0, y: 0 };
    this.lookFallback = false;
    this.tilt = null;
    this.tiltNeutral = { pitch: 0, roll: 0 };
    this.lastHeading = null;
    this.startSeen = false;
    if (connected) this.lastMotionAt = this.now();
  }

  /** First click, key or touch: hides the sound hint and unlocks desktop audio. */
  noteInteraction(): void {
    this.soundHint = false;
    this.sfx.unlock();
  }

  /** Normalizes, stores and applies a settings change at once. Storage failures are ignored. */
  updateSettings(patch: Partial<Settings>): void {
    const next = { ...this.settings, ...patch };
    next.sensitivity = normalizeSensitivity(next.sensitivity, this.settings.sensitivity);
    this.settings = next;
    saveSettings(this.settings, this.storage);
  }

  /** Radar dots for drawing, from the same mapping the phone receives. */
  radarDots(): RadarDot[] {
    return radarUpdate(this.state).map((p) => ({
      angle: p.angle,
      distance: p.distance,
      brute: p.label === "B",
    }));
  }

  snapshot(): Hud {
    const s = this.state;
    return {
      phase: s.phase,
      loading: !this.assetsReady,
      health: s.health,
      maxHealth: CONFIG.maxHealth,
      ammo: s.ammo,
      magazine: GUNS[s.gun].magazine,
      reloading: s.reloadLeft > 0,
      score: s.score,
      kills: s.kills,
      headshots: s.headshots,
      wave: s.wave,
      best: this.settings.best,
      newBest: this.newBest,
      intermission: s.intermission,
      alive: s.zombies.filter((z) => z.dying === null).length,
      yaw: s.yaw,
      link: this.link,
      pause: { byPlayer: this.byPlayer, byPhone: this.byPhone },
      lookFallback: this.lookFallback,
      weapon: this.weapon,
      gun: s.gun,
      soundHint: this.soundHint,
      settings: this.settings,
      steps: {
        scan: this.link.status === "connected",
        motion: this.link.motionLive,
        upright: this.link.upright,
        start: this.startSeen,
      },
    };
  }

  private begin(): void {
    this.newBest = false;
    this.bestBeforeRun = this.settings.best;
    this.byPlayer = false;
    this.lookFallback = false;
    this.stick = { x: 0, y: 0 };
    this.move = { x: 0, y: 0 };
    this.player.x = 0;
    this.player.y = 0;
    this.lastMotionAt = this.now();
    this.radarTimer.reset();
    this.fx.banner = null;
    this.handle(startGame(this.state));
    this.syncPause();
  }

  private handle(events: GameEvent[]): void {
    if (events.length === 0) return;
    const { sound, reducedEffects } = this.settings;
    const fx = this.fx;
    for (const e of events) {
      this.frameEvents.push(e);
      for (const fn of this.events) fn(e);
      switch (e.type) {
        case "start":
          this.phone.setMode(this.playMode());
          break;
        case "arrow":
          fx.recoil = 0.35;
          if (sound) (this.sfx.arrow ?? this.sfx.shot).call(this.sfx);
          break;
        case "shot":
          fx.muzzle = 1;
          fx.recoil = GUN_KICK[e.gun];
          if (sound) this.sfx.shot(e.gun);
          break;
        case "equip":
          if (sound) this.sfx.reload();
          break;
        case "dry":
          if (sound) this.sfx.dry();
          break;
        case "reload":
          if (sound) this.sfx.reload();
          break;
        case "hit":
          fx.hit = 1;
          if (sound) this.sfx.hit();
          break;
        case "kill":
          fx.kill = 1;
          fx.headshot = e.headshot;
          fx.killFeed.push({ id: this.feedId++, points: e.points, headshot: e.headshot, left: KILL_FEED_S });
          if (fx.killFeed.length > KILL_FEED_MAX) fx.killFeed.splice(0, fx.killFeed.length - KILL_FEED_MAX);
          if (sound) this.sfx.kill(e.headshot);
          break;
        case "hurt":
          fx.hurt = reducedEffects ? HURT_PEAK_REDUCED : HURT_PEAK;
          if (!reducedEffects) fx.shake = 1;
          if (sound) this.sfx.hurt();
          break;
        case "wave":
          fx.banner = { text: `WAVE ${e.wave}`, sub: WEATHER_TEXT[weatherForWave(e.wave)], left: WAVE_BANNER_S };
          if (sound) this.sfx.wave();
          break;
        case "cleared":
          fx.banner = {
            text: "WAVE CLEARED",
            sub: `+${CONFIG.clearHeal} health, ammo refilled`,
            left: CLEARED_BANNER_S,
          };
          break;
        case "over":
          this.overAt = this.now();
          if (sound) this.sfx.over();
          if (e.score > this.bestBeforeRun) {
            this.newBest = true;
            this.updateSettings({ best: e.score });
          }
          this.phone.setMode("over");
          this.radarTimer.reset();
          break;
        default:
          break;
      }
    }
  }
}
