import {
  MAX_MESSAGE_BYTES,
  MESSAGE_KINDS,
  MessageSchema,
  PROTOCOL_VERSION,
  utf8ByteLength,
  type Message,
} from "./schemas";

export interface ValidationIssue {
  path: string;
  message: string;
}

export type DecodeError =
  | { code: "invalid_json" }
  | { code: "invalid_message"; issues: ValidationIssue[] }
  | { code: "unsupported_version"; version: number }
  | { code: "message_too_large"; bytes: number };

export type DecodeResult =
  | { ok: true; message: Message }
  | { ok: false; error: DecodeError };

export function encode(message: Message): string {
  return JSON.stringify(message);
}

function fail(error: DecodeError): DecodeResult {
  return { ok: false, error };
}

/** Decodes and validates a message. Never throws. */
export function decode(text: string): DecodeResult {
  try {
    if (typeof text !== "string") {
      return fail({ code: "invalid_message", issues: [{ path: "", message: "expected text" }] });
    }
    // 1. Size check (before parsing).
    const bytes = utf8ByteLength(text);
    if (bytes > MAX_MESSAGE_BYTES) return fail({ code: "message_too_large", bytes });

    // 2. JSON parse.
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      return fail({ code: "invalid_json" });
    }

    // 3. Version check, before any other validation.
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      const v = (value as Record<string, unknown>).v;
      if (typeof v === "number" && Number.isInteger(v) && v !== PROTOCOL_VERSION) {
        return fail({ code: "unsupported_version", version: v });
      }
      // Unknown kind: report the `type` path only.
      const type = (value as Record<string, unknown>).type;
      if (!(MESSAGE_KINDS as readonly unknown[]).includes(type)) {
        return fail({
          code: "invalid_message",
          issues: [{ path: "type", message: "unknown message type" }],
        });
      }
    }

    // 4. Schema validation.
    const parsed = MessageSchema.safeParse(value);
    if (parsed.success) return { ok: true, message: parsed.data };
    return fail({
      code: "invalid_message",
      issues: parsed.error.issues.map((i) => ({
        path: i.path.map(String).join("."),
        message: i.message,
      })),
    });
  } catch {
    return fail({ code: "invalid_message", issues: [{ path: "", message: "unreadable message" }] });
  }
}
