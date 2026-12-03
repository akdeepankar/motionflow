/**
 * One full-screen Scene with the pairing panel floating over it and the decorating panel
 * on the right. Below 1024 px the pairing panel moves into a Drawer.
 * The Pairing_Panel lives outside the Scene, so it keeps working when the Scene fails.
 */
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import type { PhoneLink } from "./link/phone-link";
import { Scene } from "./scene/Scene";
import type { Store } from "./store";
import { DecorPanel } from "./ui/DecorPanel";
import { Gate } from "./ui/Gate";
import { Drawer } from "./ui/Drawer";
import { Notice } from "./ui/Notice";
import { PairingPanel } from "./ui/PairingPanel";
import { useStoreState } from "./ui/store-context";
import { TipsCard } from "./ui/TipsCard";
import { TopBar } from "./ui/TopBar";

export interface AppProps {
  store: Store;
  link: Pick<PhoneLink, "drainInputs" | "connectedDeviceId" | "retry">;
}

const WIDE_QUERY = "(min-width: 1024px)";

function subscribeWide(listener: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const mq = window.matchMedia(WIDE_QUERY);
  mq.addEventListener("change", listener);
  return () => mq.removeEventListener("change", listener);
}

function isWide(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return true;
  return window.matchMedia(WIDE_QUERY).matches;
}

function useIsWide(): boolean {
  return useSyncExternalStore(subscribeWide, isWide, () => true);
}

export function App({ store, link }: AppProps): ReactNode {
  const wide = useIsWide();
  const { ui } = useStoreState();
  // The gate stays up until a phone connects, then swings open and is removed for good.
  const connected = ui.connection === "connected";
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    if (!connected) return;
    const t = window.setTimeout(() => setEntered(true), 1000);
    return () => window.clearTimeout(t);
  }, [connected]);
  const gate = entered ? null : <Gate onRetry={link.retry} />;
  const pairing = <PairingPanel onRetry={link.retry} />;
  // The pairing panel hides itself once a phone is connected, unless the Phone button opens it.
  // Without this the empty glass column would stay on screen.
  const pairingVisible = ui.phonePanelOpen || ui.connection !== "connected";
  const scene = (
    <main className="stage" aria-label="Product scene">
      <Scene store={store} link={link} />
      <TipsCard />
      <Notice />
      <DecorPanel />
    </main>
  );
  if (wide) {
    return (
      <div className="app app--wide">
        {gate}
        <TopBar />
        <div className="layout">
          {pairingVisible ? (
            <aside className="column column--left" aria-label="Pairing">
              {pairing}
            </aside>
          ) : null}
          {scene}
        </div>
      </div>
    );
  }
  return (
    <div className="app app--narrow">
      {gate}
      <TopBar />
      {scene}
      <Drawer open={ui.drawerOpen} onToggle={() => store.setDrawer(!ui.drawerOpen)}>
        {pairing}
      </Drawer>
    </div>
  );
}
