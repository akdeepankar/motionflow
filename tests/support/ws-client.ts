import WebSocket from "ws";
import { decode, encode, PROTOCOL_VERSION, type Message } from "../../packages/protocol/src";
import { parseRelayConfig } from "../../services/relay/src/config";
import { createRelay, type Relay, type RelayOptions } from "../../services/relay/src/relay";

export async function startRelay(
  env: Record<string, string> = {},
  extra: Partial<RelayOptions> = {},
): Promise<{ relay: Relay; url: string; port: number }> {
  const parsed = parseRelayConfig({ RELAY_HOST: "127.0.0.1", DEV_TLS: "0", ...env });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
  const relay = createRelay({ ...parsed.config, port: 0, logger: { log: () => {} }, ...extra });
  const { port } = await relay.listen();
  return { relay, url: `ws://127.0.0.1:${port}`, port };
}

export async function until(cond: () => boolean, ms = 2000): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error("timed out waiting for condition");
    await new Promise((r) => setTimeout(r, 2));
  }
}

/** Minimal protocol-level test client over a real WebSocket. */
export class TestClient {
  readonly ws: WebSocket;
  readonly messages: Message[] = [];
  closeCode: number | undefined;
  closed = false;

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.on("message", (data) => {
      const r = decode(data.toString());
      if (r.ok) this.messages.push(r.message);
    });
    ws.on("close", (code) => {
      this.closed = true;
      this.closeCode = code;
    });
    ws.on("error", () => {});
  }

  static async connect(url: string, headers?: Record<string, string>): Promise<TestClient> {
    const ws = new WebSocket(url, { headers });
    const client = new TestClient(ws);
    await new Promise<void>((resolve, reject) => {
      ws.once("open", () => resolve());
      ws.once("error", reject);
      ws.once("unexpected-response", (_req, res) => reject(new Error(`HTTP ${res.statusCode}`)));
    });
    return client;
  }

  send(message: Message): void {
    this.ws.send(encode(message));
  }

  sendRaw(data: string | Uint8Array, binary = false): void {
    this.ws.send(data, { binary });
  }

  async waitFor<T extends Message["type"]>(type: T, from = 0): Promise<Extract<Message, { type: T }>> {
    await until(() => this.messages.slice(from).some((m) => m.type === type));
    return this.messages.slice(from).find((m) => m.type === type) as Extract<Message, { type: T }>;
  }

  async nextError(from = 0): Promise<string> {
    await until(() => this.messages.slice(from).some((m) => m.type === "session.error"));
    const m = this.messages.slice(from).find((m) => m.type === "session.error")!;
    return m.type === "session.error" ? m.payload.code : "";
  }

  async waitClosed(): Promise<number | undefined> {
    await until(() => this.closed);
    return this.closeCode;
  }

  close(): void {
    this.ws.close();
  }
}

export async function createHost(url: string) {
  const client = await TestClient.connect(url);
  client.send({ v: PROTOCOL_VERSION, type: "session.create", payload: {} });
  const created = await client.waitFor("session.created");
  return { client, ...created.payload };
}

export async function joinDevice(url: string, sessionId: string, pairingToken: string, deviceId: string) {
  const client = await TestClient.connect(url);
  client.send({ v: PROTOCOL_VERSION, type: "session.join", payload: { sessionId, pairingToken, deviceId } });
  await until(() => client.messages.some((m) => m.type === "session.joined" || m.type === "session.error"));
  return client;
}
