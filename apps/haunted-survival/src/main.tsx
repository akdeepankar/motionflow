import { createMotion } from "@motionflow/core";
import { qrSvg } from "@motionflow/core/qr";
import { createSfx } from "./audio";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { GameSession } from "./session";
import "./styles.css";

const session = new GameSession({
  createHost: () =>
    createMotion({
      relayUrl: import.meta.env.VITE_RELAY_URL ?? "",
      controllerUrl: import.meta.env.VITE_CONTROLLER_URL ?? "",
    }),
  qrSvg: (text) => qrSvg(text),
  random: Math.random,
  now: Date.now,
  sfx: createSfx(),
});
session.start();

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");
createRoot(root).render(
  <StrictMode>
    <App session={session} />
  </StrictMode>,
);
