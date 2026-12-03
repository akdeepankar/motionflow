import { useState } from "react";
import { DESKTOP_TIPS } from "../core/tips";
import { useStore, useStoreState } from "./store-context";

const PAGE_SIZE = 3;

export function TipsCard() {
  const store = useStore();
  const { ui } = useStoreState();
  const [page, setPage] = useState(0);

  // While connected without motion samples, the motion notice replaces the card (Requirement 16.8).
  const replaced = ui.connection === "connected" && !ui.motion.hasSample;
  if (!ui.tipsVisible || replaced) return null;

  const pages = Math.ceil(DESKTOP_TIPS.length / PAGE_SIZE);
  const current = Math.min(page, pages - 1);
  const tips = DESKTOP_TIPS.slice(current * PAGE_SIZE, current * PAGE_SIZE + PAGE_SIZE);

  return (
    <aside className="tips-card" aria-label="Tips">
      <ul>
        {tips.map((tip) => (
          <li key={tip}>{tip}</li>
        ))}
      </ul>
      <div className="tips-card__actions">
        {pages > 1 ? (
          <button type="button" onClick={() => setPage((current + 1) % pages)}>
            More tips
          </button>
        ) : null}
        <button type="button" onClick={() => store.dismissTips()}>
          Got it
        </button>
      </div>
    </aside>
  );
}
