import type { ControllerStatus } from "@motionflow/core/controller";
import fc from "fast-check";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ControllerView, MissingPairing } from "./ControllerView";
import { takePairingParams, resolveRelayUrl } from "./pairing";
import { canFire, errorMessage, statusText } from "./status";

const STATUSES: ControllerStatus[] = ["idle", "connecting", "joining", "connected", "reconnecting", "failed"];

const render = (status: ControllerStatus, errorCode?: string) =>
  renderToStaticMarkup(<ControllerView status={status} errorCode={errorCode} onFire={() => {}} onRetry={() => {}} />);

describe("controller app", () => {
  // Feature: motionflow-core-session-pairing, Property 26: Controller status and button enablement
  // **Validates: Requirements 5.10, 5.11, 6.11, 6.12**
  it("Property 26: 'Connected' and an enabled Fire button appear iff status is connected", () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...STATUSES), { minLength: 1, maxLength: 20 }), (seq) => {
        for (const status of seq) {
          const html = render(status);
          const connected = status === "connected";
          expect(statusText(status) === "Connected").toBe(connected);
          expect(html.includes(">Connected<")).toBe(connected);
          expect(canFire(status)).toBe(connected);
          expect(/<button[^>]*disabled=""[^>]*>Fire</.test(html)).toBe(!connected);
        }
      }),
    );
  });

  it("renders a Fire button of at least 96 by 96 CSS px", () => {
    const html = render("connected");
    expect(html).toContain(">Fire<");
    expect(html).toContain("min-width:96px");
    expect(html).toContain("min-height:96px");
  });

  it("shows status text for each state and a retry action when disconnected", () => {
    expect(statusText("connecting")).toBe("Connecting…");
    expect(statusText("joining")).toBe("Connecting…");
    expect(statusText("reconnecting")).toBe("Disconnected");
    expect(statusText("failed")).toBe("Disconnected");
    expect(render("failed", "token_used")).toContain("Retry");
    expect(render("reconnecting")).toContain("Retry");
    expect(render("connected")).not.toContain("Retry");
  });

  it("shows a plain-language message for each join error code", () => {
    for (const code of ["token_used", "token_expired", "invalid_pairing", "session_full"]) {
      const text = errorMessage(code);
      expect(text).toBeTruthy();
      expect(render("failed", code)).toContain(text!.replace(/'/g, "&#x27;"));
    }
    const all = new Set(["token_used", "token_expired", "invalid_pairing", "session_full"].map((c) => errorMessage(c)));
    expect(all.size).toBe(4);
  });

  it("tells the user to scan the QR code when pairing params are missing", () => {
    expect(renderToStaticMarkup(<MissingPairing />)).toContain("Scan the QR code");
    const history = { replaceState: vi.fn() };
    expect(takePairingParams({ hash: "", pathname: "/", search: "" }, history)).toBeNull();
    expect(takePairingParams({ hash: "#s=only", pathname: "/", search: "" }, history)).toBeNull();
    expect(history.replaceState).not.toHaveBeenCalled();
  });

  it("removes the fragment from the address bar right after reading it", () => {
    const history = { replaceState: vi.fn() };
    const params = takePairingParams({ hash: "#s=sess1&t=tok1", pathname: "/app", search: "?x=1" }, history);
    expect(params).toEqual({ sessionId: "sess1", pairingToken: "tok1" });
    expect(history.replaceState).toHaveBeenCalledWith(null, "", "/app?x=1");
  });

  it("resolves the relay URL from env, or from the page host plus port", () => {
    expect(resolveRelayUrl({ VITE_RELAY_URL: "wss://r.example:1" }, { protocol: "https:", hostname: "h" })).toBe("wss://r.example:1");
    expect(resolveRelayUrl({ VITE_RELAY_PORT: "9000" }, { protocol: "https:", hostname: "192.168.1.5" })).toBe("wss://192.168.1.5:9000");
    expect(resolveRelayUrl({}, { protocol: "http:", hostname: "h" })).toBe("ws://h:8787");
  });
});
