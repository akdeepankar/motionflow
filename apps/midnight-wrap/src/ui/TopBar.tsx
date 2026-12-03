import { TABS, TAB_LABELS } from "../core/state";
import { CONNECTION_LABELS } from "./labels";
import { useStore, useStoreState } from "./store-context";

export function TopBar() {
  const store = useStore();
  const { product, ui } = useStoreState();
  const status = `Phone ${CONNECTION_LABELS[ui.connection]}.`;
  return (
    <header className="top-bar">
      <h1 className="top-bar__title">🎁 MIDNIGHT WRAP</h1>
      <nav className="tabs" aria-label="Step">
        {TABS.map((tab, i) => (
          <button
            key={tab}
            type="button"
            className="tabs__item"
            aria-pressed={product.tab === tab}
            onClick={() => store.dispatch({ type: "setTab", tab })}
          >
            <span className="tabs__num" aria-hidden="true">
              {i + 1}
            </span>
            {TAB_LABELS[tab]}
          </button>
        ))}
      </nav>
      <div className="top-bar__right">
        <span className={`chip chip--${ui.connection}`} data-testid="connection-chip">
          {CONNECTION_LABELS[ui.connection]}
        </span>
        <div className="top-bar__actions">
          <button
            type="button"
            aria-expanded={ui.phonePanelOpen}
            onClick={() => store.setPhonePanel(!ui.phonePanelOpen)}
          >
            Phone
          </button>
          <button type="button" onClick={() => store.dispatch({ type: "snapshot" })}>
            Snapshot
          </button>
          <button type="button" onClick={() => store.showTips()}>
            Show tips
          </button>
        </div>
      </div>
      <p className="sr-only" role="status" aria-live="polite" data-testid="status-text">
        {status}
      </p>
    </header>
  );
}
