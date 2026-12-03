import { useStoreState } from "./store-context";

/** Transient notice line. The live region stays mounted so changes are announced. */
export function Notice() {
  const { notice } = useStoreState().ui;
  return (
    <div className="notice-line" role="status" aria-live="polite">
      {notice === null ? null : <p className="notice">{notice.text}</p>}
    </div>
  );
}
