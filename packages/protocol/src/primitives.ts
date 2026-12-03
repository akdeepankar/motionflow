import { z } from "zod";

/** Maximum UTF-8 size of one encoded message. */
export const MAX_MESSAGE_BYTES = 16384;
/** Maximum UTF-8 size of the JSON-encoded `input.event` user payload. */
export const MAX_INPUT_PAYLOAD_BYTES = 8192;
/** Maximum epoch-millisecond timestamp (ECMAScript Date limit). */
export const MAX_TIMESTAMP = 8_640_000_000_000_000;

const utf8 = new TextEncoder();

/** UTF-8 byte length of a string. */
export function utf8ByteLength(text: string): number {
  return utf8.encode(text).length;
}

/** Dot-separated lowercase input name, such as `button.fire`. */
export const InputNameSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)*$/);
