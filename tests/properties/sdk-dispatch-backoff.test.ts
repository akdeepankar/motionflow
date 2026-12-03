import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { backoffDelay, Connection } from "../../packages/core/src/internal/connection";
import { EventBus } from "../../packages/core/src/internal/event-bus";
import { FakeNetwork } from "../support/fake-network";

type Op =
  | { t: "on"; name: string; throws: boolean }
  | { t: "off"; idx: number }
  | { t: "offTwice"; idx: number }
  | { t: "emit"; name: string };

const nameArb = fc.constantFrom("a", "b", "c");
const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({ t: fc.constant("on" as const), name: nameArb, throws: fc.boolean() }),
  fc.record({ t: fc.constant("off" as const), idx: fc.nat(20) }),
  fc.record({ t: fc.constant("offTwice" as const), idx: fc.nat(20) }),
  fc.record({ t: fc.constant("emit" as const), name: nameArb }),
);

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("handler dispatch", () => {
  // Feature: motionflow-core-session-pairing, Property 23: Handler dispatch
  // **Validates: Requirements 6.5, 6.6, 6.7, 6.8, 10.6, 10.13**
  it("Property 23: each event runs every subscribed handler once, in order; errors reach error handlers", () => {
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 40 }), fc.boolean(), (ops, withErrorHandler) => {
        const spy = vi.spyOn(console, "error").mockImplementation(() => {});
        const bus = new EventBus();
        const calls: number[] = [];
        const errors: unknown[] = [];
        if (withErrorHandler) bus.on("error", (e) => void errors.push(e));

        const regs: { id: number; name: string; throws: boolean; off: () => void; live: boolean }[] = [];
        let nextId = 0;
        let expectedErrors = 0;
        let expectedConsole = 0;

        for (const op of ops) {
          if (op.t === "on") {
            const id = nextId++;
            const reg = {
              id,
              name: op.name,
              throws: op.throws,
              live: true,
              off: bus.on(op.name, () => {
                calls.push(id);
                if (op.throws) throw new Error(`h${id}`);
              }),
            };
            regs.push(reg);
          } else if (op.t === "off" || op.t === "offTwice") {
            const reg = regs[op.idx % Math.max(regs.length, 1)];
            if (reg) {
              reg.off();
              if (op.t === "offTwice") reg.off();
              reg.live = false;
            }
          } else {
            calls.length = 0;
            const expected = regs.filter((r) => r.live && r.name === op.name);
            bus.emit(op.name);
            expect(calls).toEqual(expected.map((r) => r.id));
            const thrown = expected.filter((r) => r.throws).length;
            if (withErrorHandler) expectedErrors += thrown;
            else expectedConsole += thrown;
          }
        }
        expect(errors.length).toBe(expectedErrors);
        expect(spy).toHaveBeenCalledTimes(expectedConsole);
        spy.mockRestore();
      }),
    );
  });
});

describe("backoff schedule", () => {
  // Feature: motionflow-core-session-pairing, Property 24: Backoff schedule
  // **Validates: Requirements 8.3, 10.10**
  it("Property 24: delays follow min(base * 2^n, cap)", () => {
    fc.assert(
      fc.property(fc.nat(60), (n) => {
        expect(backoffDelay({ baseMs: 500, capMs: 5000 }, n)).toBe(Math.min(500 * 2 ** n, 5000));
        expect(backoffDelay({ baseMs: 1000, capMs: 30000 }, n)).toBe(Math.min(1000 * 2 ** n, 30000));
      }),
    );
  });

  it("Property 24: a connection retries at the scheduled delays and gives up after maxAttempts", async () => {
    vi.useFakeTimers();
    const net = new FakeNetwork();
    net.failOpen = true;
    const conn = new Connection({
      url: "ws://x",
      backoff: { baseMs: 1000, capMs: 30000, maxAttempts: 10 },
      webSocketFactory: net.factory,
    });
    let exhausted = false;
    conn.onExhausted(() => void (exhausted = true));
    conn.connect();
    await vi.advanceTimersByTimeAsync(0);
    expect(net.sockets.length).toBe(1);

    const expectedDelays = Array.from({ length: 10 }, (_, n) => Math.min(1000 * 2 ** n, 30000));
    for (const [i, delay] of expectedDelays.entries()) {
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(net.sockets.length).toBe(i + 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(net.sockets.length).toBe(i + 2);
    }
    expect(exhausted).toBe(true);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(net.sockets.length).toBe(11);
  });
});
