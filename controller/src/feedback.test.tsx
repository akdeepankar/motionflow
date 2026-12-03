import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ControllerView } from "./ControllerView";
import { createEffectMap } from "./feedback/effects";
import {
  createFeedbackExecutor,
  type AudioContextLike,
  type GainLike,
  type OscillatorLike,
  type TimerApi,
} from "./feedback/executor";
import { EnableMotionButton, MOTION_MESSAGES } from "./MotionViews";

/** Manual clock that also acts as the timer API. */
function fakeClock() {
  let time = 0;
  let nextId = 1;
  const pending = new Map<number, { at: number; fn: () => void }>();
  const timers: TimerApi = {
    setTimeout(fn, ms) {
      const id = nextId++;
      pending.set(id, { at: time + ms, fn });
      return id;
    },
    clearTimeout(handle) {
      pending.delete(handle as number);
    },
  };
  return {
    timers,
    now: () => time,
    pendingCount: () => pending.size,
    advance(ms: number) {
      time += ms;
      for (const [id, t] of [...pending]) {
        if (t.at <= time) {
          pending.delete(id);
          t.fn();
        }
      }
    },
  };
}

function fakeAudio(state = "suspended") {
  const oscillators: (OscillatorLike & { started: boolean; stopped: boolean })[] = [];
  const ctx = {
    state,
    currentTime: 0,
    destination: {},
    resumeCalls: 0,
    resume() {
      this.resumeCalls++;
      return Promise.resolve();
    },
    createOscillator() {
      const osc = {
        type: "",
        frequency: { value: 0 },
        onended: null,
        started: false,
        stopped: false,
        connect: () => undefined,
        disconnect: () => undefined,
        start() {
          this.started = true;
        },
        stop() {
          this.stopped = true;
        },
      };
      oscillators.push(osc);
      return osc;
    },
    createGain(): GainLike {
      return { gain: { value: 0 }, connect: () => undefined, disconnect: () => undefined };
    },
  };
  return { ctx: ctx as unknown as AudioContextLike & { resumeCalls: number }, oscillators };
}

const tone = { kind: "tone", frequency: 440, durationMs: 200, volume: 0.5 } as const;

describe("feedback executor", () => {
  it("cancels the running vibration before starting a new pattern", () => {
    const calls: (number | number[])[] = [];
    const ex = createFeedbackExecutor({
      navigator: { vibrate: (p) => (calls.push(p), true) },
    });
    ex.execute({ kind: "vibrate", pattern: [10, 20] });
    ex.execute({ kind: "vibrate", pattern: [30] });
    expect(calls).toEqual([0, [10, 20], 0, [30]]);
  });

  it("does not vibrate when feedback is off", () => {
    const calls: unknown[] = [];
    const ex = createFeedbackExecutor({
      navigator: { vibrate: (p) => (calls.push(p), true) },
      isFeedbackEnabled: () => false,
    });
    ex.execute({ kind: "vibrate", pattern: [10] });
    expect(calls).toEqual([]);
  });

  it("skips audio, without queuing, while audio is locked", () => {
    const { ctx, oscillators } = fakeAudio();
    const ex = createFeedbackExecutor({ createAudioContext: () => ctx, timers: fakeClock().timers });
    ex.execute(tone);
    expect(oscillators).toHaveLength(0);
    ex.unlockAudio({ isTrusted: true });
    expect(oscillators).toHaveLength(0);
  });

  it("unlocks audio only on the first trusted tap and creates one context", () => {
    const { ctx } = fakeAudio();
    let created = 0;
    const ex = createFeedbackExecutor({
      createAudioContext: () => (created++, ctx),
      timers: fakeClock().timers,
    });
    expect(ex.unlockAudio({ isTrusted: false })).toBe(false);
    expect(created).toBe(0);
    expect(ex.unlockAudio({ isTrusted: true })).toBe(true);
    expect(ex.isAudioUnlocked()).toBe(true);
    ex.unlockAudio({ isTrusted: true });
    expect(created).toBe(1);
    expect(ctx.resumeCalls).toBe(1);
  });

  it("keeps at most one live oscillator and ends it after its duration", () => {
    const clock = fakeClock();
    const { ctx, oscillators } = fakeAudio("running");
    const ex = createFeedbackExecutor({ createAudioContext: () => ctx, timers: clock.timers, now: clock.now });
    ex.unlockAudio({ isTrusted: true });
    ex.execute(tone);
    ex.execute({ ...tone, frequency: 880 });
    expect(oscillators).toHaveLength(2);
    expect(oscillators[0]!.stopped).toBe(true);
    expect(oscillators[1]!.stopped).toBe(false);
    expect(oscillators[1]!.frequency.value).toBe(880);
    clock.advance(200);
    expect(oscillators[1]!.stopped).toBe(true);
    expect(clock.pendingCount()).toBe(0);
  });

  it("skips audio when feedback is off", () => {
    const { ctx, oscillators } = fakeAudio("running");
    const ex = createFeedbackExecutor({
      createAudioContext: () => ctx,
      isFeedbackEnabled: () => false,
      timers: fakeClock().timers,
    });
    ex.unlockAudio({ isTrusted: true });
    ex.execute(tone);
    expect(oscillators).toHaveLength(0);
  });
});

describe("effect expiry", () => {
  const flash = { type: "flash", color: "#fff", durationMs: 150 } as const;

  it("removes an effect once its duration has passed", () => {
    const clock = fakeClock();
    const map = createEffectMap();
    map.add({ target: { kind: "screen" }, effect: flash }, clock.now());
    clock.advance(149);
    expect(map.prune(clock.now())).toHaveLength(0);
    expect(map.list()).toHaveLength(1);
    clock.advance(1);
    expect(map.prune(clock.now())).toHaveLength(1);
    expect(map.list()).toHaveLength(0);
  });

  it("executor notifies on start and on expiry", () => {
    const clock = fakeClock();
    const seen: number[] = [];
    const ex = createFeedbackExecutor({
      navigator: null,
      timers: clock.timers,
      now: clock.now,
      onEffectsChange: (list) => seen.push(list.length),
    });
    ex.execute({ kind: "flash", durationMs: 150 });
    expect(seen).toEqual([1]);
    clock.advance(150);
    expect(seen).toEqual([1, 0]);
  });
});

describe("motion and default views", () => {
  const html = (view: Parameters<typeof EnableMotionButton>[0]["view"]) =>
    renderToStaticMarkup(<EnableMotionButton view={view} onEnable={() => {}} />);

  it("shows the Enable motion button when permission is needed", () => {
    expect(html("needs_permission")).toContain(">Enable motion<");
  });

  it("shows the denial message and a way to retry", () => {
    const out = html("denied");
    expect(out).toContain(MOTION_MESSAGES.denied.replace(/,/g, ","));
    expect(out).toContain(">Enable motion<");
  });

  it("shows the HTTPS message without a button", () => {
    const out = html("insecure");
    expect(out).toContain("HTTPS");
    expect(out).not.toContain("<button");
  });

  it("shows the unsupported message without a button", () => {
    const out = html("unsupported");
    expect(out).toContain(MOTION_MESSAGES.unsupported);
    expect(out).not.toContain("<button");
  });

  it("renders nothing when hidden", () => {
    expect(html("hidden")).toBe("");
  });


  it("asks for motion with a full-screen button when the layout has no red button", () => {
    const quiet = { components: [{ type: "button" as const, id: "reset", label: "RESET", x: 0, y: 0, width: 0.5, height: 0.2 }] };
    const out = renderToStaticMarkup(
      <ControllerView status="connected" onFire={() => {}} onRetry={() => {}} layout={quiet} motionView="needs_permission" />,
    );
    expect(out).toContain("ENABLE MOTION");
    expect(out).toContain("Continue without motion");
    expect(out).toContain("position:fixed");
    const game = {
      components: [{ type: "button" as const, id: "button.fire", label: "FIRE", x: 0, y: 0, width: 0.5, height: 0.2 }],
    };
    const inGame = renderToStaticMarkup(
      <ControllerView status="connected" onFire={() => {}} onRetry={() => {}} layout={game} motionView="needs_permission" />,
    );
    expect(inGame).not.toContain("Continue without motion");
  });
  it("default view with no layout is the Fire button only", () => {
    const out = renderToStaticMarkup(
      <ControllerView status="connected" onFire={() => {}} onRetry={() => {}} layout={null} />,
    );
    expect(out).toContain(">Fire<");
    expect(out).not.toContain("Enable motion");
    expect(out).not.toContain("Calibrate");
    expect(out).not.toContain("Enable sound");
    expect(out).not.toContain('type="checkbox"');
  });
});
