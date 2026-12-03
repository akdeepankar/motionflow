import { afterEach, describe, expect, it, vi } from "vitest";
import { createControllerClient } from "../../packages/core/src/controller";
import { createMotion, MotionError, type Motion } from "../../packages/core/src/index";
import { MAX_MESSAGE_BYTES, parseLayout, parsePairingUrl, utf8ByteLength } from "../../packages/protocol/src";
import { FakeNetwork } from "../support/fake-network";

// Unit tests for the client timer and host errors.
// Requirements: 1.8, 10.1, 11.5

afterEach(() => {
  vi.useRealTimers();
});

const goodLayout = {
  components: [{ type: "button", id: "a", x: 0, y: 0, width: 0.5, height: 0.5 }],
};

function makeHost(net: FakeNetwork): Motion {
  return createMotion({
    relayUrl: "ws://localhost:1",
    controllerUrl: "http://localhost:2/",
    webSocketFactory: net.factory as never,
  });
}

/** A valid Layout whose JSON is exactly the Layout size limit, so its frame exceeds the message limit. */
function oversizedLayout(): unknown {
  const keys = (i: number) =>
    Array.from({ length: 20 }, (_, j) => ({ id: `k${i}-${j}`, label: "k" }));
  const layout = {
    components: Array.from({ length: 16 }, (_, i) => ({
      type: "keypad",
      id: `p${i}`,
      x: 0,
      y: 0,
      width: 0.5,
      height: 0.5,
      keys: keys(i),
    })),
  };
  // Grow key ids (max 32 characters) one byte at a time up to the Layout limit.
  const size = () => utf8ByteLength(JSON.stringify(layout));
  for (const c of layout.components) {
    for (const k of c.keys) {
      while (k.id.length < 32 && size() < MAX_MESSAGE_BYTES) k.id += "x";
    }
  }
  return layout;
}

function catchError(fn: () => void): MotionError {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(MotionError);
    return e as MotionError;
  }
  throw new Error("expected a MotionError");
}

describe("Controller_Client timer follows nextWakeMs", () => {
  async function connected() {
    vi.useFakeTimers();
    const net = new FakeNetwork();
    const host = makeHost(net);
    const started = host.start();
    await vi.advanceTimersByTimeAsync(0);
    const params = parsePairingUrl(await started)!;
    const client = createControllerClient({
      relayUrl: "ws://localhost:1",
      ...params,
      deviceId: "d",
      webSocketFactory: net.factory as never,
    });
    client.connect();
    await vi.advanceTimersByTimeAsync(0);
    expect(client.status).toBe("connected");
    const ws = net.sockets[net.sockets.length - 1]!;
    const inputs = () => ws.sent.filter((s) => s.includes('"input.event"')).length;
    return { client, host, inputs };
  }

  it("holds a coalesced continuous value until the 25 ms interval has passed", async () => {
    const { client, host, inputs } = await connected();
    const submit = () =>
      client.submit({ name: "stick", payload: { x: 1 }, kind: "continuous", timestamp: Date.now() });
    submit();
    expect(inputs()).toBe(1);
    submit();
    expect(inputs()).toBe(1);
    await vi.advanceTimersByTimeAsync(24);
    expect(inputs()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(inputs()).toBe(2);
    // Nothing left pending: no further wake produces a send.
    await vi.advanceTimersByTimeAsync(5000);
    expect(inputs()).toBe(2);
    client.close();
    await host.stop();
  });

  it("holds discrete events beyond the send cap until the window frees after 1000 ms", async () => {
    const { client, host, inputs } = await connected();
    for (let i = 0; i < 41; i++) {
      client.submit({ name: "tap", payload: {}, kind: "discrete", timestamp: Date.now() });
    }
    expect(inputs()).toBe(40);
    await vi.advanceTimersByTimeAsync(999);
    expect(inputs()).toBe(40);
    await vi.advanceTimersByTimeAsync(1);
    expect(inputs()).toBe(41);
    client.close();
    await host.stop();
  });

  it("clears the timer when the client is closed", async () => {
    const { client, host, inputs } = await connected();
    const submit = () =>
      client.submit({ name: "stick", payload: { x: 1 }, kind: "continuous", timestamp: Date.now() });
    submit();
    submit();
    const before = vi.getTimerCount();
    client.close();
    expect(vi.getTimerCount()).toBeLessThan(before);
    await vi.advanceTimersByTimeAsync(100);
    expect(inputs()).toBe(1);
    await host.stop();
  });
});

describe("Host errors carry code and path", () => {
  const make = () => makeHost(new FakeNetwork());

  it("invalid_layout from setLayout and registerMode includes the failing path", () => {
    const m = make();
    const a = catchError(() => m.setLayout({ components: [] } as never));
    expect(a.code).toBe("invalid_layout");
    expect(a.path).toBe("components");
    const b = catchError(() => m.registerMode("x", { components: "no" } as never));
    expect(b.code).toBe("invalid_layout");
    expect(b.path).toBe("components");
    const c = catchError(() => m.setLayout(null as never));
    expect(c.code).toBe("invalid_layout");
    expect(c.path).toBe("");
  });

  it("invalid_feedback includes the failing path", () => {
    const m = make();
    const a = catchError(() => m.feedback({ kind: "haptic", pattern: [] } as never));
    expect(a.code).toBe("invalid_feedback");
    expect(a.path).toBe("pattern");
    const b = catchError(() => m.feedback({ kind: "haptic", pattern: [0] } as never));
    expect(b.code).toBe("invalid_feedback");
    expect(b.path).toBe("pattern.0");
  });

  it("invalid_mode_name from registerMode and setMode has no path", () => {
    const m = make();
    for (const name of ["", "x".repeat(65), 7, null]) {
      const a = catchError(() => m.registerMode(name as never, goodLayout as never));
      expect(a.code).toBe("invalid_mode_name");
      expect(a.path).toBeUndefined();
      const b = catchError(() => m.setMode(name as never));
      expect(b.code).toBe("invalid_mode_name");
      expect(b.path).toBeUndefined();
    }
  });

  it("mode_not_registered from setMode has no path", () => {
    const m = make();
    const e = catchError(() => m.setMode("missing"));
    expect(e.code).toBe("mode_not_registered");
    expect(e.path).toBeUndefined();
    expect(m.activeMode).toBeNull();
  });

  it("message_too_large when the encoded frame exceeds the message limit", async () => {
    const layout = oversizedLayout();
    expect(parseLayout(layout).ok).toBe(true);
    const net = new FakeNetwork();
    const m = makeHost(net);
    const e1 = catchError(() => m.setLayout(layout as never));
    expect(e1.code).toBe("message_too_large");
    expect(e1.path).toBeUndefined();
    const e2 = catchError(() => m.registerMode("big", layout as never));
    expect(e2.code).toBe("message_too_large");
    expect(m.activeMode).toBeNull();
    expect(catchError(() => m.setMode("big")).code).toBe("mode_not_registered");
  });
});

describe("setMode before start()", () => {
  it("stores state, sends nothing, and delivers the mode to a device that joins later", async () => {
    vi.useFakeTimers();
    const net = new FakeNetwork();
    const m = makeHost(net);
    const changed: string[] = [];
    m.on("mode.changed", (e) => void changed.push(e.name));

    m.registerMode("play", goodLayout as never);
    m.setMode("play");
    expect(m.activeMode).toBe("play");
    expect(changed).toEqual(["play"]);
    expect(net.sockets).toHaveLength(0);

    const started = m.start();
    await vi.advanceTimersByTimeAsync(0);
    const params = parsePairingUrl(await started)!;
    // Only session.create has been sent by the host so far.
    const hostFrames = net.sockets[0]!.sent.map((s) => (JSON.parse(s) as { type: string }).type);
    expect(hostFrames).toEqual(["session.create"]);

    const client = createControllerClient({
      relayUrl: "ws://localhost:1",
      ...params,
      deviceId: "d",
      webSocketFactory: net.factory as never,
    });
    const received: string[] = [];
    client.onMessage((msg) => void received.push(msg.type));
    client.connect();
    await vi.advanceTimersByTimeAsync(0);
    expect(received).toContain("mode.set");
    client.close();
    await m.stop();
  });
});
