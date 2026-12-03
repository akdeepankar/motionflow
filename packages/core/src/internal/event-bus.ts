export type Unsubscribe = () => void;

/**
 * Ordered, named handler lists. Handlers run in registration order. A throwing
 * handler never stops the remaining ones: its error is re-emitted on `error`,
 * or sent to `console.error` when no `error` handler exists (or when the
 * failing handler is itself an `error` handler).
 */
export class EventBus {
  private readonly handlers = new Map<string, Array<(event: any) => void>>();

  on(name: string, handler: (event: any) => void): Unsubscribe {
    let list = this.handlers.get(name);
    if (!list) {
      list = [];
      this.handlers.set(name, list);
    }
    // Wrap so the same function registered twice gets two independent entries.
    const entry = (event: any): void => handler(event);
    list.push(entry);
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      const current = this.handlers.get(name);
      if (!current) return;
      const index = current.indexOf(entry);
      if (index !== -1) {
        // Copy-on-write so an in-flight emit keeps iterating its snapshot.
        this.handlers.set(name, [...current.slice(0, index), ...current.slice(index + 1)]);
      }
    };
  }

  emit(name: string, event?: unknown): void {
    const snapshot = this.handlers.get(name);
    if (!snapshot) return;
    for (const handler of snapshot) {
      try {
        handler(event);
      } catch (error) {
        this.report(name, error);
      }
    }
  }

  listenerCount(name: string): number {
    return this.handlers.get(name)?.length ?? 0;
  }

  private report(sourceName: string, error: unknown): void {
    if (sourceName !== "error" && this.listenerCount("error") > 0) {
      try {
        this.emit("error", error);
        return;
      } catch {
        // fall through to console
      }
    }
    console.error(error);
  }
}
