# MotionFlow protocol reference (version 1)

Source of truth: `packages/protocol/src/schemas.ts` and `packages/protocol/src/routes.ts`. A test (`tests/integration/docs-drift.test.ts`) fails when a message kind, payload field or error code in the source is missing from this file. Update both in the same change.

## Envelope

Every message is one JSON text frame:

```json
{ "v": 1, "type": "<kind>", "payload": { } }
```

| Field | Type | Required | Meaning |
|-------|------|----------|---------|
| `v` | number (must be `1`) | yes | Protocol version. Other integers are rejected as an unsupported version. |
| `type` | string | yes | One of the fifteen message kinds below. |
| `payload` | object | yes | Fields depend on `type`. Unknown keys are dropped. |

Limits: a message is at most 16384 bytes of UTF-8. Binary frames are invalid. The relay answers an invalid frame with `session.error` code `invalid_message` and closes the connection with WebSocket code 1008 on the sixth invalid frame within 10 seconds. More than 60 messages per second (configurable) are answered with `rate_limited`.

## Message kinds

### `session.create`

- **Direction:** host to relay.
- **Purpose:** creates a session, or (with `refresh`) issues a new pairing token for an existing session.

| Field | Type | Required | Meaning |
|-------|------|----------|---------|
| `refresh` | object | no | Present to refresh the pairing token instead of creating a session. |
| `refresh.sessionId` | string (1 to 256 chars) | yes, inside `refresh` | Session to refresh. |
| `refresh.hostCredential` | string (1 to 256 chars) | yes, inside `refresh` | The Host_Credential of that session. Must be sent from the host's own connection. |

Error codes:

- `capacity_exceeded`: the relay holds the maximum number of sessions.
- `unauthorized`: a refresh with a wrong credential, an unknown session, or from a connection that is not the session's host.
- `invalid_message`: the message is malformed, or the connection is already in a session.
- `rate_limited`: too many messages on this connection in one second.

### `session.created`

- **Direction:** relay to host.
- **Purpose:** reply to `session.create`, for both a new session and a refresh.

| Field | Type | Required | Meaning |
|-------|------|----------|---------|
| `sessionId` | string | yes | Public session identifier. |
| `hostCredential` | string | yes | Secret that proves the host. Never put it in a URL. |
| `pairingToken` | string | yes | Single-use token for one controller to join. |
| `pairingExpiresAt` | number (epoch ms) | yes | When the pairing token expires. |

Error codes: none. This message is only sent on success.

### `session.join`

- **Direction:** controller to relay.
- **Purpose:** joins a session with the pairing token from the Pairing_URL.

| Field | Type | Required | Meaning |
|-------|------|----------|---------|
| `sessionId` | string (1 to 256 chars) | yes | Session to join. |
| `pairingToken` | string (1 to 256 chars) | yes | Token from the QR code. |
| `deviceId` | string (1 to 64 chars) | yes | Stable id of this phone's browser. |

Error codes:

- `invalid_pairing`: unknown session, or a token that does not belong to it. Both causes give the identical reply.
- `token_used`: the token was already used by a successful join.
- `token_expired`: the token is past its expiry time.
- `session_full`: the session already has the maximum number of devices. The token is not consumed.
- `invalid_message`: the message is malformed, or the connection is already in a session.
- `rate_limited`: too many messages on this connection in one second.

### `session.joined`

- **Direction:** relay to controller (after join or reconnect), and relay to host (after a host resume).
- **Purpose:** confirms a join or reconnect.

| Field | Type | Required | Meaning |
|-------|------|----------|---------|
| `sessionId` | string | yes | The session. |
| `role` | `"controller"` or `"host"` | yes | Role of the receiver. |
| `deviceId` | string | no | The registered device id (controllers). |
| `reconnectSecret` | string | no | Secret for `session.reconnect` (controllers). |
| `deviceIds` | string[] | no | Devices currently connected (host resume). |

Error codes: none. This message is only sent on success.

### `session.reconnect`

- **Direction:** host to relay, and controller to relay.
- **Purpose:** resumes a session after a dropped connection. Two shapes, chosen by `role`.

| Field | Type | Required | Meaning |
|-------|------|----------|---------|
| `role` | `"controller"` or `"host"` | yes | Which shape follows. |
| `sessionId` | string | yes | Session to resume. |
| `deviceId` | string | yes for `controller` | Device being restored. |
| `reconnectSecret` | string | yes for `controller` | Secret from `session.joined`. |
| `hostCredential` | string | yes for `host` | The Host_Credential. |

Error codes:

- `unauthorized`: unknown session or device, or a wrong secret or credential. The reply is the same for all causes and nothing changes.
- `invalid_message`: the message is malformed, or the connection is already in a session.
- `rate_limited`: too many messages on this connection in one second.

### `session.error`

- **Direction:** relay to host, and relay to controller.
- **Purpose:** reports a rejected message or a closed session. It never contains secrets.

| Field | Type | Required | Meaning |
|-------|------|----------|---------|
| `code` | error code | yes | One of the codes listed under "Error codes". |
| `message` | string (max 1024 chars) | no | Short human-readable text. |
| `path` | string (max 256 chars) | no | Field that caused the error, such as `payload.name`. |

Error codes: this message carries the codes. `session_closed` is sent just before the relay closes a connection because the session ended.

### `device.connected`

- **Direction:** relay to host.
- **Purpose:** a controller joined or reconnected.

| Field | Type | Required | Meaning |
|-------|------|----------|---------|
| `deviceId` | string | yes | The device that connected. |

Error codes: none.

### `device.disconnected`

- **Direction:** relay to host.
- **Purpose:** a controller's connection closed.

| Field | Type | Required | Meaning |
|-------|------|----------|---------|
| `deviceId` | string | yes | The device that disconnected. |

Error codes: none.

### `input.event`

- **Direction:** controller to relay. The relay forwards the validated message unchanged to the host of the sender's own session (relay to host).
- **Purpose:** carries one user input, such as `button.fire`.

| Field | Type | Required | Meaning |
|-------|------|----------|---------|
| `name` | string | yes | Lowercase dotted name, 1 to 64 chars, matching `^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)*$`. |
| `payload` | object of JSON values | yes | Input data. At most 8192 bytes when encoded. |
| `timestamp` | integer (epoch ms) | yes | When the input happened on the phone. |
| `deviceId` | string (1 to 64 chars) | yes | Must equal the device id registered for this connection. |
| `mode` | string (1 to 64 chars) | no | Name of the Mode that was active when the input was produced. Phase 1 messages without it stay valid. |

Error codes:

- `not_joined`: the connection has not joined a session.
- `device_mismatch`: `deviceId` differs from the one registered for this connection.
- `unauthorized`: sent from the host connection.
- `invalid_message`: the message is malformed.
- `rate_limited`: too many messages on this connection in one second.

### `layout.set`

- **Direction:** host to relay. The relay forwards the validated message unchanged to the device named by `deviceId`, or to every connected device when `deviceId` is absent (relay to controllers).
- **Purpose:** replaces the controller Layout.

| Field | Type | Required | Meaning |
|-------|------|----------|---------|
| `deviceId` | string (1 to 64 chars) | no | Send to this device only. |
| `layout` | Layout object | yes | `components`: 1 to 16 items. Every component has `type`, `id` (1 to 64 chars), `x`, `y`, `width` and `height` (fractions of the screen). Optional `label` on `button`, `slider` and `joystick`. `button` adds optional `color` (`#rrggbb`) and optional `variant` (`solid`, the default glossy button, or `flat`, a quiet outlined button that `color` fills to show it is selected). `joystick` adds optional `deadZone` and optional `variant` (`stick`, the default, or `pull`, a drag-back-and-release pad). `slider` adds `min`, `max` and optional `step`, `value` (where it starts, from `min` to `max`), `variant` (`bar`, the default, `dial`, a wheel along the bottom of the box, or `swipe`, a panel you swipe sideways to step through the choices) and `labels` (1 to 8 names for the choices of a dial or swipe panel). `keypad` adds `keys`, each with `id` and optional `label` and `color` (a key needs at least one, and a `color` makes it a swatch), optional `columns` (the grid width) and optional `selected` (the id of the key to show with a ring). `motion` has `source` and optional `rate` and no box. `board` is a surface you put things on: it has `items` (at most 32, each with `id`, `label` of 1 to 8 chars, `x` and `y` as fractions of the surface, `size` as a fraction of its height, and optional `rotation` in degrees), optional `palette` (1 to 20 entries with `id` and `label`, shown in one row above the surface: tap one to add it or drag it on), optional `selected` (an item id), optional `aspect` (width over height of the surface, 0.1 to 10) and optional `color` (`#rrggbb`). `textfield` is a single-line field that opens the phone's own keyboard: it has optional `label` (a hint while empty, 1 to 32 chars), optional `value` (the starting text) and optional `maxLength` (1 to 64). The Layout may also set `sound` to `false` to say the page sends no sound, so the controller hides its sound toggle. It may set `title` (1 to 32 chars), a heading the controller shows in its top bar. Strict: unknown keys are rejected. At most 16384 bytes of JSON. |

Error codes:

- `unauthorized`: the sender is not the host of a session.
- `device_mismatch`: `deviceId` names a device that is not connected.
- `invalid_message`: the message is malformed.
- `rate_limited`: too many messages on this connection in one second.

### `mode.set`

- **Direction:** host to relay. Forwarded unchanged like `layout.set` (relay to controllers).
- **Purpose:** switches to a named Mode, which is a named Layout.

| Field | Type | Required | Meaning |
|-------|------|----------|---------|
| `deviceId` | string (1 to 64 chars) | no | Send to this device only. |
| `name` | string (1 to 64 chars) | yes | Mode name. |
| `layout` | Layout object | yes | `components`: 1 to 16 items. Every component has `type`, `id` (1 to 64 chars), `x`, `y`, `width` and `height` (fractions of the screen). Optional `label` on `button`, `slider` and `joystick`. `button` adds optional `color` (`#rrggbb`) and optional `variant` (`solid`, the default glossy button, or `flat`, a quiet outlined button that `color` fills to show it is selected). `joystick` adds optional `deadZone` and optional `variant` (`stick`, the default, or `pull`, a drag-back-and-release pad). `slider` adds `min`, `max` and optional `step`, `value` (where it starts, from `min` to `max`), `variant` (`bar`, the default, `dial`, a wheel along the bottom of the box, or `swipe`, a panel you swipe sideways to step through the choices) and `labels` (1 to 8 names for the choices of a dial or swipe panel). `keypad` adds `keys`, each with `id` and optional `label` and `color` (a key needs at least one, and a `color` makes it a swatch), optional `columns` (the grid width) and optional `selected` (the id of the key to show with a ring). `motion` has `source` and optional `rate` and no box. `board` is a surface you put things on: it has `items` (at most 32, each with `id`, `label` of 1 to 8 chars, `x` and `y` as fractions of the surface, `size` as a fraction of its height, and optional `rotation` in degrees), optional `palette` (1 to 20 entries with `id` and `label`, shown in one row above the surface: tap one to add it or drag it on), optional `selected` (an item id), optional `aspect` (width over height of the surface, 0.1 to 10) and optional `color` (`#rrggbb`). `textfield` is a single-line field that opens the phone's own keyboard: it has optional `label` (a hint while empty, 1 to 32 chars), optional `value` (the starting text) and optional `maxLength` (1 to 64). The Layout may also set `sound` to `false` to say the page sends no sound, so the controller hides its sound toggle. It may set `title` (1 to 32 chars), a heading the controller shows in its top bar. Strict: unknown keys are rejected. At most 16384 bytes of JSON. |

Error codes:

- `unauthorized`: the sender is not the host of a session.
- `device_mismatch`: `deviceId` names a device that is not connected.
- `invalid_message`: the message is malformed.
- `rate_limited`: too many messages on this connection in one second.

### `feedback`

- **Direction:** host to relay. Forwarded unchanged like `layout.set` (relay to controllers).
- **Purpose:** asks the phone for haptic, visual, audio or radar output. The payload is one object chosen by `kind`. Strict: unknown keys are rejected.

| Field | Type | Required | Meaning |
|-------|------|----------|---------|
| `kind` | `haptic`, `visual`, `audio` or `radar` | yes | Selects the variant. |
| `deviceId` | string (1 to 64 chars) | no | Send to this device only. |
| `pattern` | array of 1 to 16 integers (1 to 1000) | yes for `haptic` | Vibration durations in ms. |
| `componentId` | string (1 to 64 chars) | no for `visual`, yes for `radar` | Target component. |
| `effect` | object | yes for `visual` | `type` is `flash`, `pulse` or `text`. All have `color` (`#rrggbb`) and `durationMs` (integer 50 to 5000). `text` adds `text` (1 to 64 chars). |
| `frequency` | number (50 to 5000) | yes for `audio` | Tone in Hz. |
| `durationMs` | integer (20 to 2000) | yes for `audio` | Tone length in ms. |
| `volume` | number (0 to 1) | yes for `audio` | Tone volume. |
| `points` | array of at most 64 points | yes for `radar` | Each point has `angle` (0 up to, not including, 360), `distance` (0 to 1) and optional `label` (1 to 16 chars). |

Error codes:

- `unauthorized`: the sender is not the host of a session.
- `device_mismatch`: `deviceId` names a device that is not connected.
- `invalid_message`: the message is malformed.
- `rate_limited`: too many messages on this connection in one second.

### `layout.rejected`

- **Direction:** controller to relay. The relay forwards the validated message unchanged to the host of the sender's own session (relay to host).
- **Purpose:** reports that the phone refused a Layout. It carries no Layout content.

| Field | Type | Required | Meaning |
|-------|------|----------|---------|
| `deviceId` | string (1 to 64 chars) | yes | Must equal the device id registered for this connection. |
| `path` | string (at most 256 chars) | yes | Path of the first failing field. |
| `message` | string (at most 256 chars) | yes | Short reason. |

Error codes:

- `not_joined`: the connection has not joined a session.
- `device_mismatch`: `deviceId` differs from the one registered for this connection.
- `unauthorized`: sent from the host connection.
- `invalid_message`: the message is malformed.
- `rate_limited`: too many messages on this connection in one second.

### `ping`

- **Direction:** host to relay, and controller to relay.
- **Purpose:** keep-alive. Counts as session activity.

| Field | Type | Required | Meaning |
|-------|------|----------|---------|
| `ts` | number | yes | Any finite number. Echoed in the `pong`. |

Error codes:

- `invalid_message`: the message is malformed.
- `rate_limited`: too many messages on this connection in one second.

### `pong`

- **Direction:** relay to host, and relay to controller.
- **Purpose:** reply to `ping`.

| Field | Type | Required | Meaning |
|-------|------|----------|---------|
| `ts` | number | yes | The `ts` from the `ping`. |

Error codes: none.

## Layout and feedback limits

Layout (`layout.set`, `mode.set`):

| Limit | Value |
|-------|-------|
| Components per Layout | 1 to 16 |
| Encoded Layout size | at most 16384 bytes of UTF-8 JSON |
| Component `x`, `y` | 0 to 1 |
| Component `width`, `height` | greater than 0, at most 1. `x + width` and `y + height` must not exceed 1. |
| `button` and `slider` `label` | 1 to 32 chars |
| `button` `color` | optional, `#rrggbb` |
| `button` `variant` | `solid` or `flat` |
| `joystick` `deadZone` | 0 to 0.9 |
| `joystick` `variant` | `stick` or `pull` |
| `slider` `variant` | `bar`, `dial` or `swipe` |
| `slider` `labels` | 1 to 8 names of 1 to 12 characters |
| `slider` `value` | `min` to `max` |
| `slider` | `min` less than `max`. `step`, when present, is greater than 0 and at most `max - min`. |
| `keypad` `keys` | 1 to 20 keys. `id` 1 to 32 chars and unique within the keypad. `label` 1 to 8 chars. `color` `#rrggbb`. Each key has a `label`, a `color` or both. |
| `keypad` `columns` | optional integer 1 to 20 |
| `keypad` `selected` | optional, the `id` of one of the keys |
| `board` `items` | at most 32. `id` 1 to 32 chars and unique within the board. `label` 1 to 8 chars. `x`, `y` 0 to 1. `size` greater than 0, at most 2. `rotation` -360 to 360. |
| `board` `palette` | 1 to 20 entries with unique `id` (1 to 32 chars) and `label` (1 to 8 chars) |
| `board` `selected` | optional, the `id` of one of the items |
| `board` `aspect` | 0.1 to 10 |
| `textfield` `value` | optional, at most 64 chars and at most `maxLength` |
| `textfield` `maxLength` | optional integer 1 to 64 |
| `motion` `source` | `tilt` or `gyroscope` |
| `motion` `rate` | integer 1 to 30 samples per second |
| Component `id` | unique within the Layout. Non-button ids must be valid input names. |

Input names a Component produces: a `button` other than `button.fire` produces `<id>.down` and `<id>.up`. Every other Component produces its `id`. These names must be unique in the Layout and must not be `error`, `device.connected`, `device.disconnected`, `mode.changed` or `layout.rejected`.

Input payloads (inside `input.event`, strict):

| Source | Payload |
|--------|---------|
| joystick | `x` and `y`, each -1 to 1 |
| keypad | `componentId` (1 to 64 chars) and `keyId` (1 to 32 chars) |
| textfield | `value`: the whole text the field holds, at most 64 chars and at most the field's `maxLength` |
| board | `op`, then for `add`: `key` (a palette id) and optional `x` and `y` (0 to 1, where it was dropped); for `move`: `item` and `x` and `y`; for `select`: optional `item` (missing for a tap on the empty surface) |
| tilt | `pitch` in degrees, -90 to 90, and `roll` in degrees |
| gyroscope | `x`, `y` and `z` in degrees per second |

Feedback (`feedback`):

| Limit | Value |
|-------|-------|
| Haptic `pattern` | 1 to 16 integers, each 1 to 1000 ms |
| Visual `durationMs` | integer 50 to 5000 |
| Visual `color` | `#` and six hexadecimal digits |
| Visual `text` | 1 to 64 chars |
| Audio `frequency` | 50 to 5000 Hz |
| Audio `durationMs` | integer 20 to 2000 |
| Audio `volume` | 0 to 1 |
| Radar `points` | at most 64. `angle` 0 up to, not including, 360 (0 is up, clockwise). `distance` 0 to 1. `label` 1 to 16 chars. |

A `feedback` message counts once toward the host connection's rate limit, however many devices receive it. The phone discards feedback or a Layout that fails validation, keeps the connection open, and reports a refused Layout with `layout.rejected`.

## Error codes

| Code | Meaning |
|------|---------|
| `invalid_message` | The frame is binary, is not valid JSON, has the wrong shape, or is not allowed in the current state. |
| `unauthorized` | The sender lacks the required role, credential or secret. |
| `capacity_exceeded` | The relay holds the maximum number of sessions. |
| `token_used` | The pairing token was already used. |
| `token_expired` | The pairing token has expired. |
| `invalid_pairing` | The session is unknown or the pairing token does not match it. |
| `session_full` | The session has the maximum number of devices. |
| `device_mismatch` | The `deviceId` in an input event differs from the one registered for the connection. |
| `session_closed` | The session ended (host grace period or idle time ran out). The relay then closes the connection with code 1000. |
| `rate_limited` | The connection sent more messages per second than allowed. |
| `not_joined` | The connection has not joined a session. |

## WebSocket close codes

| Code | Meaning |
|------|---------|
| 1000 | The session ended normally. |
| 1001 | The relay is shutting down. |
| 1008 | Policy: no handshake within 10 seconds, or more than 5 invalid messages in 10 seconds. |
| 1009 | A frame exceeded the relay's maximum frame size. |
| 4001 | A newer connection for the same device or host replaced this one. |

## Pairing URL

`<controller base URL>#s=<sessionId>&t=<pairingToken>`. The token is only in the fragment, so it is never sent to the web server. The Host_Credential is never part of the URL.
