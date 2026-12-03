import { MotionError, type MotionOptions } from "./types.js";

function parseUrl(name: string, value: unknown, protocols: string[]): URL {
  if (typeof value !== "string" || value === "") {
    throw new MotionError("invalid_option", `Invalid option ${name}: expected a non-empty URL string`);
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new MotionError("invalid_option", `Invalid option ${name}: not an absolute URL`);
  }
  if (!protocols.includes(url.protocol) || url.hostname === "") {
    throw new MotionError(
      "invalid_option",
      `Invalid option ${name}: protocol must be ${protocols.join(" or ")}`,
    );
  }
  return url;
}

/** Throws `MotionError("invalid_option")` naming the offending option. */
export function validateOptions(options: MotionOptions): void {
  if (typeof options !== "object" || options === null) {
    throw new MotionError("invalid_option", "Invalid option: options must be an object");
  }
  parseUrl("relayUrl", options.relayUrl, ["ws:", "wss:"]);
  parseUrl("controllerUrl", options.controllerUrl, ["http:", "https:"]);
  const t = options.startTimeoutMs;
  if (t !== undefined && (typeof t !== "number" || !Number.isFinite(t) || t <= 0)) {
    throw new MotionError("invalid_option", "Invalid option startTimeoutMs: expected a positive number");
  }
  const f = options.webSocketFactory;
  if (f !== undefined && typeof f !== "function") {
    throw new MotionError("invalid_option", "Invalid option webSocketFactory: expected a function");
  }
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/**
 * A relay reached over a LAN address cannot be paired with a controller URL on
 * `localhost` or `127.0.0.1`, because the phone could not reach it.
 */
export function assertPairingBase(relayUrl: string, controllerUrl: string): void {
  const relayHost = new URL(relayUrl).hostname.toLowerCase();
  const controllerHost = new URL(controllerUrl).hostname.toLowerCase();
  if (!LOOPBACK.has(relayHost) && (controllerHost === "localhost" || controllerHost === "127.0.0.1")) {
    throw new MotionError(
      "invalid_controller_url",
      "controllerUrl uses localhost or 127.0.0.1 while the relay is on a LAN address; use the LAN address of the controller app",
    );
  }
}
