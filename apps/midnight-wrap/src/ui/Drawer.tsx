import type { ReactNode } from "react";

export interface DrawerProps {
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}

/** Single scrollable drawer for narrow windows, opened and closed with a button. */
export function Drawer({ open, onToggle, children }: DrawerProps) {
  return (
    <div className="drawer">
      <button type="button" className="drawer__toggle" aria-expanded={open} aria-controls="drawer-body" onClick={onToggle}>
        {open ? "Close panels" : "Open panels"}
      </button>
      <div id="drawer-body" className="drawer__body" hidden={!open}>
        {children}
      </div>
    </div>
  );
}
