import { z } from "zod";
import { FeedbackPayloadSchema } from "./feedback";
import { LayoutSchema } from "./layout";
import {
  InputNameSchema,
  MAX_INPUT_PAYLOAD_BYTES,
  MAX_MESSAGE_BYTES,
  MAX_TIMESTAMP,
  utf8ByteLength,
} from "./primitives";

export {
  InputNameSchema,
  MAX_INPUT_PAYLOAD_BYTES,
  MAX_MESSAGE_BYTES,
  MAX_TIMESTAMP,
  utf8ByteLength,
};

export const PROTOCOL_VERSION = 1 as const;

export const ErrorCode = z.enum([
  "invalid_message",
  "unauthorized",
  "capacity_exceeded",
  "token_used",
  "token_expired",
  "invalid_pairing",
  "session_full",
  "device_mismatch",
  "session_closed",
  "rate_limited",
  "not_joined",
]);
export type ErrorCode = z.infer<typeof ErrorCode>;

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export const JsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number().finite(),
    z.boolean(),
    z.null(),
    z.array(JsonValueSchema),
    z.record(JsonValueSchema),
  ]),
);

const id = z.string().min(1).max(256);
const deviceId = z.string().min(1).max(64);

export const InputPayloadSchema = z
  .record(JsonValueSchema)
  .superRefine((value, ctx) => {
    if (utf8ByteLength(JSON.stringify(value)) > MAX_INPUT_PAYLOAD_BYTES) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `payload exceeds ${MAX_INPUT_PAYLOAD_BYTES} bytes`,
      });
    }
  });

const envelope = <T extends string, P extends z.ZodTypeAny>(type: T, payload: P) =>
  z.object({ v: z.literal(PROTOCOL_VERSION), type: z.literal(type), payload });

export const SessionCreateSchema = envelope(
  "session.create",
  z.object({
    // Token refresh: re-issue a pairing token for an existing session.
    refresh: z.object({ sessionId: id, hostCredential: id }).optional(),
  }),
);

export const SessionCreatedSchema = envelope(
  "session.created",
  z.object({
    sessionId: id,
    hostCredential: id,
    pairingToken: id,
    pairingExpiresAt: z.number().int().min(0).max(MAX_TIMESTAMP),
  }),
);

export const SessionJoinSchema = envelope(
  "session.join",
  z.object({ sessionId: id, pairingToken: id, deviceId }),
);

export const SessionJoinedSchema = envelope(
  "session.joined",
  z.object({
    sessionId: id,
    role: z.enum(["controller", "host"]),
    deviceId: deviceId.optional(),
    reconnectSecret: id.optional(),
    // Host resume: devices currently connected.
    deviceIds: z.array(deviceId).optional(),
  }),
);

export const SessionReconnectSchema = envelope(
  "session.reconnect",
  z.discriminatedUnion("role", [
    z.object({
      role: z.literal("controller"),
      sessionId: id,
      deviceId,
      reconnectSecret: id,
    }),
    // Host resume.
    z.object({ role: z.literal("host"), sessionId: id, hostCredential: id }),
  ]),
);

export const SessionErrorSchema = envelope(
  "session.error",
  z.object({
    code: ErrorCode,
    message: z.string().max(1024).optional(),
    path: z.string().max(256).optional(),
  }),
);

export const DeviceConnectedSchema = envelope(
  "device.connected",
  z.object({ deviceId }),
);

export const DeviceDisconnectedSchema = envelope(
  "device.disconnected",
  z.object({ deviceId }),
);

export const InputEventSchema = envelope(
  "input.event",
  z.object({
    name: InputNameSchema,
    payload: InputPayloadSchema,
    timestamp: z.number().int().min(0).max(MAX_TIMESTAMP),
    deviceId,
    // Name of the Mode that was active when the event was produced.
    mode: z.string().min(1).max(64).optional(),
  }),
);

export const LayoutSetSchema = envelope(
  "layout.set",
  z.object({ deviceId: deviceId.optional(), layout: LayoutSchema }).strict(),
);

export const ModeSetSchema = envelope(
  "mode.set",
  z
    .object({
      deviceId: deviceId.optional(),
      name: z.string().min(1).max(64),
      layout: LayoutSchema,
    })
    .strict(),
);

// The payload is the feedback union itself, so `kind` sits beside `deviceId`.
export const FeedbackSchema = envelope("feedback", FeedbackPayloadSchema);

export const LayoutRejectedSchema = envelope(
  "layout.rejected",
  z
    .object({
      deviceId,
      path: z.string().max(256),
      message: z.string().max(256),
    })
    .strict(),
);

export const PingSchema = envelope("ping", z.object({ ts: z.number().finite() }));
export const PongSchema = envelope("pong", z.object({ ts: z.number().finite() }));

export const MessageSchema = z.discriminatedUnion("type", [
  SessionCreateSchema,
  SessionCreatedSchema,
  SessionJoinSchema,
  SessionJoinedSchema,
  SessionReconnectSchema,
  SessionErrorSchema,
  DeviceConnectedSchema,
  DeviceDisconnectedSchema,
  InputEventSchema,
  LayoutSetSchema,
  ModeSetSchema,
  FeedbackSchema,
  LayoutRejectedSchema,
  PingSchema,
  PongSchema,
]);

export type Message = z.infer<typeof MessageSchema>;
export type MessageKind = Message["type"];
export type MessageOf<K extends MessageKind> = Extract<Message, { type: K }>;

export type SessionCreate = z.infer<typeof SessionCreateSchema>;
export type SessionCreated = z.infer<typeof SessionCreatedSchema>;
export type SessionJoin = z.infer<typeof SessionJoinSchema>;
export type SessionJoined = z.infer<typeof SessionJoinedSchema>;
export type SessionReconnect = z.infer<typeof SessionReconnectSchema>;
export type SessionError = z.infer<typeof SessionErrorSchema>;
export type DeviceConnected = z.infer<typeof DeviceConnectedSchema>;
export type DeviceDisconnected = z.infer<typeof DeviceDisconnectedSchema>;
export type InputEvent = z.infer<typeof InputEventSchema>;
export type LayoutSet = z.infer<typeof LayoutSetSchema>;
export type ModeSet = z.infer<typeof ModeSetSchema>;
export type Feedback = z.infer<typeof FeedbackSchema>;
export type LayoutRejected = z.infer<typeof LayoutRejectedSchema>;
export type Ping = z.infer<typeof PingSchema>;
export type Pong = z.infer<typeof PongSchema>;

export const MESSAGE_KINDS = [
  "session.create",
  "session.created",
  "session.join",
  "session.joined",
  "session.reconnect",
  "session.error",
  "device.connected",
  "device.disconnected",
  "input.event",
  "layout.set",
  "mode.set",
  "feedback",
  "layout.rejected",
  "ping",
  "pong",
] as const satisfies readonly MessageKind[];
