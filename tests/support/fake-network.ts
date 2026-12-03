import { encode } from "../../packages/protocol/src";
import {
  DEFAULT_LIMITS,
  SessionManager,
  type Effect,
  type RelayLimits,
} from "../../services/relay/src/core";
import { FakeClock } from "./fake-clock";
import { SeededRandom } from "./seeded-random";

/** In-memory WebSocket that talks to a `SessionManager` through a `FakeNetwork`. */
export class FakeWebSocket {
  readyState = 0;
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  readonly sent: string[] = [];
  connId = "";

  constructor(
    readonly url: string,
    private readonly net: FakeNetwork,
  ) {}

  send(data: string): void {
    this.sent.push(data);
    this.net.fromClient(this, data);
  }

  close(code = 1000, reason = ""): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.net.clientClosed(this);
    this.onclose?.({ code, reason });
  }
}

/** Wires fake sockets to a real pure `SessionManager`, delivering effects synchronously. */
export class FakeNetwork {
  readonly clock = new FakeClock();
  readonly manager: SessionManager;
  readonly sockets: FakeWebSocket[] = [];
  private readonly byConn = new Map<string, FakeWebSocket>();
  private n = 0;
  /** When true, new sockets stay in CONNECTING until `openPending()` is called. */
  holdOpen = false;
  /** When true, new sockets close with 1006 without ever opening (relay unreachable). */
  failOpen = false;

  constructor(limits: Partial<RelayLimits> = {}, seed = 1) {
    this.manager = new SessionManager(
      { ...DEFAULT_LIMITS, ...limits },
      { clock: this.clock, random: new SeededRandom(seed) },
    );
  }

  readonly factory = (url: string): FakeWebSocket => {
    const ws = new FakeWebSocket(url, this);
    ws.connId = `c${++this.n}`;
    this.sockets.push(ws);
    this.byConn.set(ws.connId, ws);
    if (this.failOpen) queueMicrotask(() => this.drop(ws));
    else if (!this.holdOpen) queueMicrotask(() => this.open(ws));
    return ws;
  };

  open(ws: FakeWebSocket): void {
    if (ws.readyState !== 0) return;
    ws.readyState = 1;
    this.run(this.manager.openConnection(ws.connId));
    ws.onopen?.({});
  }

  fromClient(ws: FakeWebSocket, text: string): void {
    this.run(this.manager.receive(ws.connId, { data: new TextEncoder().encode(text), isBinary: false }));
  }

  clientClosed(ws: FakeWebSocket): void {
    this.run(this.manager.closeConnection(ws.connId));
  }

  /** Simulates the network dropping a socket without a client-side close call. */
  drop(ws: FakeWebSocket, code = 1006): void {
    if (ws.readyState === 3) return;
    ws.readyState = 3;
    this.run(this.manager.closeConnection(ws.connId));
    ws.onclose?.({ code });
  }

  sweep(): void {
    this.run(this.manager.sweep());
  }

  private run(effects: Effect[]): void {
    for (const e of effects) {
      const ws = "conn" in e ? this.byConn.get(e.conn) : undefined;
      if (e.kind === "send" && ws && ws.readyState === 1) {
        ws.onmessage?.({ data: encode(e.message) });
      } else if (e.kind === "close" && ws && ws.readyState !== 3) {
        ws.readyState = 3;
        ws.onclose?.({ code: e.code, reason: e.reason });
      }
    }
  }
}
