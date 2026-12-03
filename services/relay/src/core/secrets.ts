import type { RandomSource } from "./types";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

export const SECRET_BYTES = 16;
export const HOST_CREDENTIAL_BYTES = 32;

/** Unpadded base64url encoding. No Node APIs. */
export function base64urlEncode(bytes: Uint8Array): string {
  let out = "";
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!;
    out += ALPHABET[(n >> 18) & 63]! + ALPHABET[(n >> 12) & 63]! + ALPHABET[(n >> 6) & 63]! + ALPHABET[n & 63]!;
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i]! << 16;
    out += ALPHABET[(n >> 18) & 63]! + ALPHABET[(n >> 12) & 63]!;
  } else if (rest === 2) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8);
    out += ALPHABET[(n >> 18) & 63]! + ALPHABET[(n >> 12) & 63]! + ALPHABET[(n >> 6) & 63]!;
  }
  return out;
}

/** Decoded byte length of an unpadded base64url string. */
export function base64urlDecodedLength(s: string): number {
  return Math.floor((s.length * 6) / 8);
}

/** One secret from its own `random.bytes` call. `byteLength` must be >= 16. */
export function generateSecret(random: RandomSource, byteLength: number = SECRET_BYTES): string {
  const n = Math.max(byteLength, SECRET_BYTES);
  const bytes = random.bytes(n);
  if (bytes.length < n) throw new Error("random source returned too few bytes");
  return base64urlEncode(bytes.subarray(0, n));
}

export const generateSessionId = (r: RandomSource): string => generateSecret(r, SECRET_BYTES);
export const generatePairingToken = (r: RandomSource): string => generateSecret(r, SECRET_BYTES);
export const generateReconnectSecret = (r: RandomSource): string => generateSecret(r, SECRET_BYTES);
export const generateHostCredential = (r: RandomSource): string => generateSecret(r, HOST_CREDENTIAL_BYTES);

/**
 * Constant-time string compare (XOR accumulate over UTF-16 code units).
 * The loop length depends only on the longer input, and a length
 * difference is folded into the accumulator.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}
