import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createMotion, MotionError } from "../../packages/core/src/index";
import { parseLayout } from "../../packages/protocol/src/index";
import { mutate, validLayoutArb } from "../support/arbitraries";
import { FakeNetwork } from "../support/fake-network";

// Feature: controller-input-modes, Property 26: Host Layout and Mode state model
// **Validates: Requirements 1.7, 1.8, 2.1, 2.2, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.13**

type Cmd =
  | { op: "setLayout"; layout: unknown }
  | { op: "registerMode"; name: unknown; layout: unknown }
  | { op: "setMode"; name: unknown };

const validName = fc.constantFrom("a", "b", "c", "mode.one");
const badName = fc.constantFrom("", "x".repeat(65), 7, null, undefined);
const nameArb = fc.oneof({ weight: 6, arbitrary: validName }, { weight: 1, arbitrary: badName });
const badLayout = fc.oneof(
  mutate().map((m) => m.layout),
  fc.constantFrom<unknown>(null, {}, "layout", 3, { components: "x" }),
);
const layoutArb = fc.oneof({ weight: 4, arbitrary: validLayoutArb as fc.Arbitrary<unknown> }, { weight: 1, arbitrary: badLayout });

const cmdArb: fc.Arbitrary<Cmd> = fc.oneof(
  layoutArb.map((layout): Cmd => ({ op: "setLayout", layout })),
  fc.tuple(nameArb, layoutArb).map(([name, layout]): Cmd => ({ op: "registerMode", name, layout })),
  nameArb.map((name): Cmd => ({ op: "setMode", name })),
);

const validNameOk = (n: unknown): n is string => typeof n === "string" && n.length >= 1 && n.length <= 64;
const layoutOf = (l: unknown) => {
  const r = parseLayout(l);
  return r.ok ? r.layout : null;
};

describe("Property 26: Host Layout and Mode state model", () => {
  it("matches the reference model for random command sequences", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(cmdArb, { maxLength: 30 }), async (cmds) => {
        const net = new FakeNetwork();
        const motion = createMotion({
          relayUrl: "ws://localhost:1",
          controllerUrl: "http://localhost:2/",
          webSocketFactory: net.factory as never,
        });
        await motion.start();
        const ws = net.sockets[0]!;

        // Reference model.
        const modes = new Map<string, unknown>();
        let active: string | null = null;
        const expectedChanged: Array<[number, string]> = [];
        const gotChanged: Array<[number, string]> = [];
        motion.on("mode.changed", (e) => gotChanged.push([1, e.name]));
        motion.on("mode.changed", (e) => gotChanged.push([2, e.name]));

        for (const cmd of cmds) {
          const before = ws.sent.length;
          let thrown: unknown;
          try {
            if (cmd.op === "setLayout") motion.setLayout(cmd.layout as never);
            else if (cmd.op === "registerMode") motion.registerMode(cmd.name as never, cmd.layout as never);
            else motion.setMode(cmd.name as never);
          } catch (e) {
            thrown = e;
          }
          const frames = ws.sent.slice(before).map((s) => JSON.parse(s) as { type: string; payload: Record<string, unknown> });

          if (cmd.op === "setLayout") {
            const l = layoutOf(cmd.layout);
            if (l) {
              expect(thrown).toBeUndefined();
              expect(frames).toHaveLength(1);
              expect(frames[0]!.type).toBe("layout.set");
              expect(frames[0]!.payload["layout"]).toEqual(JSON.parse(JSON.stringify(l)));
              active = null;
            } else {
              expect(thrown).toBeInstanceOf(MotionError);
              expect((thrown as MotionError).code).toBe("invalid_layout");
              expect(frames).toHaveLength(0);
            }
          } else if (cmd.op === "registerMode") {
            expect(frames).toHaveLength(0);
            if (!validNameOk(cmd.name)) {
              expect((thrown as MotionError).code).toBe("invalid_mode_name");
            } else if (!layoutOf(cmd.layout)) {
              expect((thrown as MotionError).code).toBe("invalid_layout");
            } else {
              expect(thrown).toBeUndefined();
              modes.set(cmd.name, layoutOf(cmd.layout));
            }
          } else {
            if (!validNameOk(cmd.name)) {
              expect((thrown as MotionError).code).toBe("invalid_mode_name");
              expect(frames).toHaveLength(0);
            } else if (!modes.has(cmd.name)) {
              expect((thrown as MotionError).code).toBe("mode_not_registered");
              expect(frames).toHaveLength(0);
            } else {
              expect(thrown).toBeUndefined();
              expect(frames).toHaveLength(1);
              expect(frames[0]!.type).toBe("mode.set");
              expect(frames[0]!.payload["name"]).toBe(cmd.name);
              expect(frames[0]!.payload["layout"]).toEqual(JSON.parse(JSON.stringify(modes.get(cmd.name))));
              if (active !== cmd.name) {
                expectedChanged.push([1, cmd.name], [2, cmd.name]);
              }
              active = cmd.name;
            }
          }
          if (thrown !== undefined) expect(thrown).toBeInstanceOf(MotionError);
          expect(motion.activeMode).toBe(active);
          expect(gotChanged).toEqual(expectedChanged);
        }
        await motion.stop();
      }),
    );
  });
});
