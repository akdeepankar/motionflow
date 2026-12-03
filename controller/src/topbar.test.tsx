import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Layout } from "@motionflow/protocol";
import { ControllerView } from "./ControllerView";

const layout = (extra: Partial<Layout> = {}): Layout => ({
  components: [{ type: "button", id: "go", label: "GO", x: 0, y: 0, width: 1, height: 1 }],
  ...extra,
});

const render = (l: Layout | null, status: "connected" | "connecting" = "connected") =>
  renderToStaticMarkup(
    <ControllerView
      status={status}
      onFire={() => {}}
      onRetry={() => {}}
      layout={l}
      feedbackEnabled
      onFeedbackChange={() => {}}
    />,
  );

describe("controller top bar", () => {
  it("shows the page's title and the connection badge in the top bar", () => {
    const html = render(layout({ title: "MidnightWrap" }));
    const header = html.slice(html.indexOf("<header"), html.indexOf("</header>"));
    expect(header).toContain("MidnightWrap");
    expect(header).toContain(">Connected<");
  });

  it("falls back to MotionFlow without a title", () => {
    expect(render(layout())).toContain("MotionFlow");
  });

  it("hides the sound toggle when the page says it sends no sound", () => {
    expect(render(layout())).toContain('role="switch"');
    expect(render(layout({ sound: false }))).not.toContain('role="switch"');
  });
});
