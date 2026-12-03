import { randomBytes } from "node:crypto";
import http from "node:http";
import https from "node:https";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { encode, PROTOCOL_VERSION } from "@motionflow/protocol";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import type { RelayConfig } from "./config";
import { SessionManager, type Clock, type Effect, type LogEvent, type RandomSource } from "./core";

export interface Logger {
  log(event: LogEvent): void;
}

export interface RelayOptions extends RelayConfig {
  clock?: Clock;
  random?: RandomSource;
  logger?: Logger;
  /** Serve HTTPS/WSS when set. */
  tls?: { key: string | Buffer; cert: string | Buffer };
}

export interface Relay {
  listen(): Promise<{ host: string; port: number }>;
  close(): Promise<void>;
  /** Runs one sweep immediately. Used by tests with `sweepIntervalMs: 0`. */
  sweep(): void;
  readonly sessionCount: number;
}

const SHUTDOWN_TERMINATE_MS = 2000;

const systemClock: Clock = { now: () => Date.now() };
const cryptoRandom: RandomSource = { bytes: (n) => new Uint8Array(randomBytes(n)) };
const consoleLogger: Logger = { log: (event) => console.log(JSON.stringify(event)) };

function toBytes(data: RawData): Uint8Array {
  if (Array.isArray(data)) return new Uint8Array(Buffer.concat(data));
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

export function createRelay(opts: RelayOptions): Relay {
  const logger = opts.logger ?? consoleLogger;
  const core = new SessionManager(opts.limits, {
    clock: opts.clock ?? systemClock,
    random: opts.random ?? cryptoRandom,
  });
  const sockets = new Map<string, WebSocket>();
  let nextId = 0;

  const handler: http.RequestListener = (req, res) => {
    const path = (req.url ?? "").split("?")[0];
    if (req.method === "GET" && path === "/health") {
      const body = JSON.stringify({ activeSessions: core.activeSessionCount });
      res.writeHead(200, { "content-type": "application/json", "content-length": Buffer.byteLength(body) });
      res.end(body);
      return;
    }
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("Not found");
  };
  const server = opts.tls ? https.createServer(opts.tls, handler) : http.createServer(handler);
  const wss = new WebSocketServer({ noServer: true, maxPayload: opts.maxFrameBytes, skipUTF8Validation: true });

  const run = (effects: Effect[]): void => {
    for (const effect of effects) {
      if (effect.kind === "log") {
        logger.log(effect.event);
      } else if (effect.kind === "send") {
        const ws = sockets.get(effect.conn);
        if (ws && ws.readyState === WebSocket.OPEN) ws.send(encode(effect.message));
      } else {
        sockets.get(effect.conn)?.close(effect.code, effect.reason);
      }
    }
  };

  const guarded = (conn: string, fn: () => Effect[]): void => {
    try {
      run(fn());
    } catch {
      logger.log({ event: "internal_error", conn });
      const ws = sockets.get(conn);
      try {
        ws?.send(
          encode({
            v: PROTOCOL_VERSION,
            type: "session.error",
            payload: { code: "invalid_message", message: "message rejected" },
          }),
        );
      } catch {
        // socket already unusable
      }
    }
  };

  server.on("upgrade", (req: http.IncomingMessage, socket: Duplex, head: Buffer) => {
    if (opts.allowedOrigins.length > 0) {
      const origin = req.headers.origin;
      if (origin === undefined || !opts.allowedOrigins.includes(origin)) {
        socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
        socket.destroy();
        return;
      }
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const conn = `c${++nextId}`;
      sockets.set(conn, ws);
      ws.on("error", () => {
        // Oversize frames and protocol errors surface here; 'close' follows.
      });
      ws.on("message", (data, isBinary) => {
        guarded(conn, () => core.receive(conn, { data: toBytes(data), isBinary }));
      });
      ws.on("close", () => {
        sockets.delete(conn);
        guarded(conn, () => core.closeConnection(conn));
      });
      guarded(conn, () => core.openConnection(conn));
    });
  });

  const sweep = (): void => {
    try {
      run(core.sweep());
    } catch {
      logger.log({ event: "internal_error" });
    }
  };

  let timer: ReturnType<typeof setInterval> | undefined;
  if (opts.sweepIntervalMs > 0) {
    timer = setInterval(sweep, opts.sweepIntervalMs);
    timer.unref();
  }

  return {
    listen() {
      return new Promise((resolve, reject) => {
        const onError = (error: NodeJS.ErrnoException): void => {
          reject(new Error(`Relay could not listen on ${opts.host}:${opts.port}: ${error.code ?? error.message}`));
        };
        server.once("error", onError);
        server.listen(opts.port, opts.host, () => {
          server.off("error", onError);
          const addr = server.address() as AddressInfo;
          resolve({ host: opts.host, port: addr.port });
        });
      });
    },

    async close() {
      if (timer) clearInterval(timer);
      const open = [...sockets.values()];
      for (const ws of open) {
        try {
          ws.close(1001, "server shutting down");
        } catch {
          // ignore
        }
      }
      const closed = Promise.all(
        open.map(
          (ws) =>
            new Promise<void>((resolve) => {
              if (ws.readyState === WebSocket.CLOSED) resolve();
              else ws.once("close", () => resolve());
            }),
        ),
      );
      const killer = setTimeout(() => {
        for (const ws of open) if (ws.readyState !== WebSocket.CLOSED) ws.terminate();
      }, SHUTDOWN_TERMINATE_MS);
      await closed;
      clearTimeout(killer);
      await new Promise<void>((resolve) => {
        wss.close(() => resolve());
      });
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      });
    },

    sweep,

    get sessionCount() {
      return core.activeSessionCount;
    },
  };
}
