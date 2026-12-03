/**
 * Sound effects. Recorded files from `public/sfx` (made with `pnpm sfx`) play when they are
 * there; a small synthesized sound stands in for any that are missing. Nothing plays until
 * `unlock()` runs inside a user gesture.
 */
export interface Sfx {
  unlock(): void;
  readonly unlocked: boolean;
  /** The night ambience on a loop, quiet, while `on` is true and sound has been unlocked. Cheap to call every frame. */
  ambient?(on: boolean): void;
  /** A gunshot; the kind of gun changes the sound. */
  shot(gun?: "pistol" | "shotgun" | "rifle"): void;
  /** Bowstring twang and whoosh. Optional so older fakes still fit. */
  arrow?(): void;
  /**
   * A zombie groan from somewhere around the player. `pan` runs from -1 (left) to 1 (right)
   * and `volume` from 0 to 1, quieter when the zombie is far. Optional so older fakes still fit.
   */
  groan?(pan: number, volume: number): void;
  dry(): void;
  reload(): void;
  hit(): void;
  kill(headshot: boolean): void;
  hurt(): void;
  wave(): void;
  over(): void;
}

export function createSfx(): Sfx {
  let ctx: AudioContext | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  let rain: { src: AudioBufferSourceNode; gain: GainNode; recorded: boolean } | null = null;
  /** Decoded recordings by file name. A name that failed to load is simply absent. */
  const buffers = new Map<string, AudioBuffer>();
  const NAMES = [
    "shot-pistol", "shot-shotgun", "shot-rifle", "arrow", "reload", "dry", "hit", "kill", "hurt",
    "wave", "over", "groan-1", "groan-2", "groan-3", "ambience",
  ];

  const loadRecordings = (): void => {
    const context = ctx;
    if (!context) return;
    const base = import.meta.env.BASE_URL;
    for (const name of NAMES) {
      void fetch(`${base}sfx/${name}.mp3`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error("missing"))))
        .then((data) => context.decodeAudioData(data))
        .then((buffer) => void buffers.set(name, buffer))
        .catch(() => undefined);
    }
  };

  /** Plays a recording if it has loaded. Returns false when there is none, so the caller can synthesize instead. */
  const play = (name: string, volume = 1, pan = 0): boolean => {
    const buffer = buffers.get(name);
    if (!ctx || ctx.state !== "running" || !buffer) return false;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    let out: AudioNode = gain;
    src.connect(gain);
    if (pan !== 0 && typeof ctx.createStereoPanner === "function") {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      gain.connect(panner);
      out = panner;
    }
    out.connect(ctx.destination);
    src.start();
    return true;
  };
  const tone = (
    freq: number,
    seconds: number,
    type: OscillatorType,
    volume: number,
    slideTo?: number,
    delay = 0,
  ): void => {
    if (!ctx || ctx.state !== "running") return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo !== undefined) osc.frequency.exponentialRampToValueAtTime(slideTo, t + seconds);
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + seconds + 0.02);
  };

  const noise = (seconds: number, volume: number, cutoff: number, delay = 0): void => {
    if (!ctx || ctx.state !== "running" || !noiseBuffer) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(cutoff, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(80, cutoff / 6), t + seconds);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(t);
    src.stop(t + seconds + 0.02);
  };

  return {
    get unlocked() {
      return ctx !== null && ctx.state === "running";
    },
    ambient(on) {
      if (!ctx || ctx.state !== "running" || !noiseBuffer) return;
      // Swap the rain stand-in for the recorded night ambience once that has loaded.
      if (on && rain && !rain.recorded && buffers.has("ambience")) {
        const old = rain;
        rain = null;
        old.src.stop();
        old.gain.disconnect();
      }
      if (on && !rain) {
        const recording = buffers.get("ambience");
        if (recording) {
          const src = ctx.createBufferSource();
          src.buffer = recording;
          src.loop = true;
          const gain = ctx.createGain();
          gain.gain.setValueAtTime(0, ctx.currentTime);
          gain.gain.linearRampToValueAtTime(0.35, ctx.currentTime + 2);
          src.connect(gain).connect(ctx.destination);
          src.start();
          rain = { src, gain, recorded: true };
          return;
        }
        const src = ctx.createBufferSource();
        src.buffer = noiseBuffer;
        src.loop = true;
        const band = ctx.createBiquadFilter();
        band.type = "bandpass";
        band.frequency.value = 2400;
        band.Q.value = 0.45;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0, ctx.currentTime);
        gain.gain.linearRampToValueAtTime(0.1, ctx.currentTime + 2);
        src.connect(band).connect(gain).connect(ctx.destination);
        src.start();
        rain = { src, gain, recorded: false };
      } else if (!on && rain) {
        const r = rain;
        rain = null;
        r.gain.gain.cancelScheduledValues(ctx.currentTime);
        r.gain.gain.setValueAtTime(r.gain.gain.value, ctx.currentTime);
        r.gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.5);
        r.src.stop(ctx.currentTime + 0.6);
      }
    },
    unlock() {
      try {
        if (!ctx) {
          const Ctor =
            window.AudioContext ??
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (!Ctor) return;
          ctx = new Ctor();
          const length = ctx.sampleRate;
          noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
          const data = noiseBuffer.getChannelData(0);
          for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
          loadRecordings();
        }
        if (ctx.state === "suspended") void ctx.resume();
      } catch {
        ctx = null;
      }
    },
    shot(gun) {
      if (play(`shot-${gun ?? "pistol"}`, gun === "rifle" ? 0.8 : 1)) return;
      if (gun === "shotgun") {
        noise(0.45, 0.8, 3200);
        tone(90, 0.3, "square", 0.32, 30);
      } else if (gun === "rifle") {
        noise(0.12, 0.45, 7000);
        tone(240, 0.08, "square", 0.18, 80);
      } else {
        noise(0.22, 0.55, 5000);
        tone(160, 0.14, "square", 0.25, 45);
      }
    },
    groan(pan, volume) {
      const names = ["groan-1", "groan-2", "groan-3"].filter((n) => buffers.has(n));
      const name = names[Math.floor(Math.random() * names.length)];
      if (name) play(name, Math.max(0, Math.min(1, volume)), pan);
    },
    arrow() {
      if (play("arrow")) return;
      tone(220, 0.18, "triangle", 0.22, 110);
      noise(0.35, 0.25, 2600, 0.02);
    },
    dry() {
      if (play("dry", 0.8)) return;
      tone(900, 0.04, "square", 0.12);
    },
    reload() {
      if (play("reload", 0.8)) return;
      tone(500, 0.05, "square", 0.12);
      tone(320, 0.06, "square", 0.12, undefined, 0.25);
      tone(700, 0.05, "square", 0.14, undefined, 0.9);
    },
    hit() {
      if (play("hit", 0.7)) return;
      noise(0.1, 0.35, 1400);
      tone(120, 0.1, "sawtooth", 0.15, 70);
    },
    kill(headshot) {
      if (play("kill", headshot ? 1 : 0.85)) return;
      noise(0.18, 0.45, 1800);
      tone(headshot ? 520 : 200, 0.25, "sawtooth", 0.18, 60);
      if (headshot) tone(880, 0.12, "triangle", 0.15, undefined, 0.05);
    },
    hurt() {
      if (play("hurt", 0.9)) return;
      tone(90, 0.3, "sawtooth", 0.4, 45);
      noise(0.25, 0.3, 600);
    },
    wave() {
      if (play("wave", 0.7)) return;
      tone(110, 0.9, "sawtooth", 0.22, 90);
      tone(165, 0.9, "sawtooth", 0.14, 135);
    },
    over() {
      if (play("over", 0.9)) return;
      tone(220, 1.2, "sawtooth", 0.3, 40);
      noise(0.9, 0.25, 500);
    },
  };
}
