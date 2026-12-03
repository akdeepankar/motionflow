import { createMotion } from "@motionflow/core";
import { qrSvg } from "@motionflow/core/qr";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { createPhoneLink } from "./link/phone-link";
import { createStore, type StorageDeps } from "./store";
import { StoreProvider } from "./ui/store-context";
import "./styles.css";

/** localStorage may be missing or throw (private mode, blocked); then there is no persistence. */
function getStorage(): StorageDeps | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const store = createStore({
  storage: getStorage(),
  setTimer: (fn, ms) => window.setTimeout(fn, ms),
  clearTimer: (handle) => window.clearTimeout(handle as number),
  now: Date.now,
});

const link = createPhoneLink(
  {
    createHost: () =>
      createMotion({
        relayUrl: import.meta.env.VITE_RELAY_URL ?? "",
        controllerUrl: import.meta.env.VITE_CONTROLLER_URL ?? "",
      }),
    qrSvg: (text) => qrSvg(text),
    now: Date.now,
    setTimer: (fn, ms) => window.setTimeout(fn, ms),
    clearTimer: (handle) => window.clearTimeout(handle as number),
    setTicker: (fn, ms) => window.setInterval(fn, ms),
    clearTicker: (handle) => window.clearInterval(handle as number),
  },
  {
    getState: store.getState,
    layoutFor: store.layoutFor,
    onLinkChange: (s) =>
      store.setLink({ connection: s.connection, qrSvg: s.qrSvg, secondsLeft: s.secondsLeft, error: s.error }),
    onRejected: (names) => store.setRejectedWires(names),
    tick: store.tick,
    flushEchoes: store.flushEchoes,
    nextEchoDueAt: store.nextEchoDueAt,
    subscribe: store.subscribe,
  },
);

store.attach({ setWire: link.setWire, sendEchoes: link.sendEchoes });
window.addEventListener("pagehide", () => store.flushConfig());

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");
createRoot(root).render(
  <StrictMode>
    <StoreProvider store={store}>
      <App store={store} link={link} />
    </StoreProvider>
  </StrictMode>,
);

// Started once, after the first render is scheduled; `start` is idempotent.
link.start();
