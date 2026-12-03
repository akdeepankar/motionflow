import { createMotion } from "@motionflow/core";
import { qrSvg } from "@motionflow/core/qr";
import { createDemo, type DemoState } from "./demo-logic";
import { MODE_NAMES } from "./modes";

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

function render(s: DemoState): void {
  $("pairing").hidden = s.phase !== "showing";
  $("error").hidden = s.error === null;
  $("error-text").textContent = s.error ?? "";
  $("retry").hidden = s.phase !== "start_error" && s.phase !== "refresh_error";
  // The SVG comes from our own qrSvg, never from user input.
  $("qr").innerHTML = s.qrSvg ?? "";
  $("url").textContent = s.pairingUrl ?? "";
  $("countdown").textContent = String(s.secondsLeft);
  $("count").textContent = String(s.count);
  document.body.classList.toggle("flash", s.flash);
  $("active-mode").textContent = s.activeMode ?? "none";
  $("mode-error").hidden = s.modeError === null;
  $("mode-error").textContent = s.modeError ?? "";
  $("mode-selector")
    .querySelectorAll("button")
    .forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === s.activeMode)));
  $("values").replaceChildren(
    ...Object.entries(s.values).map(([name, payload]) => {
      const li = document.createElement("li");
      li.textContent = `${name}: ${JSON.stringify(payload)}`;
      return li;
    }),
  );
  const list = $("devices");
  list.replaceChildren(
    ...s.devices.map((id) => {
      const li = document.createElement("li");
      li.textContent = id;
      return li;
    }),
  );
}

const demo = createDemo({
  createHost: () =>
    createMotion({
      relayUrl: import.meta.env.VITE_RELAY_URL ?? "",
      controllerUrl: import.meta.env.VITE_CONTROLLER_URL ?? "",
    }),
  qrSvg: (text) => qrSvg(text),
  onChange: render,
});
for (const mode of MODE_NAMES) {
  const b = document.createElement("button");
  b.type = "button";
  b.dataset.mode = mode;
  b.textContent = mode;
  b.setAttribute("aria-pressed", "false");
  b.addEventListener("click", () => demo.selectMode(mode));
  $("mode-selector").append(b);
}
$("retry").addEventListener("click", () => demo.retry());
demo.start();
