/**
 * React access to the external store. Panels read the store through
 * `useSyncExternalStore` and write through `dispatch`. No three.js here.
 */
import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";
import type { Store, StoreState } from "../store";

const StoreContext = createContext<Store | null>(null);

export function StoreProvider({ store, children }: { store: Store; children: ReactNode }) {
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export function useStore(): Store {
  const store = useContext(StoreContext);
  if (store === null) throw new Error("StoreProvider is missing");
  return store;
}

/** Current store snapshot. Re-renders on every store change. */
export function useStoreState(): StoreState {
  const store = useStore();
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}
