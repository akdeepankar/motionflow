import { useLayoutEffect, useRef, useState } from "react";
import type { ReactElement, ReactNode } from "react";

/**
 * Fills its box and centres a square child as large as the shorter side, so round controls stay
 * perfect circles whatever the box's aspect ratio. Before the first measurement (and in
 * server rendering) the child fills the box.
 */
export function Square({ children }: { children: ReactNode }): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = (): void => {
      const r = el.getBoundingClientRect();
      setSize(Math.max(0, Math.floor(Math.min(r.width, r.height))));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div
      ref={ref}
      style={{ position: "relative", width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center" }}
    >
      <div style={size === null ? { width: "100%", height: "100%" } : { width: size, height: size, flex: "none" }}>
        {children}
      </div>
    </div>
  );
}
