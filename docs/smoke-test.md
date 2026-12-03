# Manual smoke test (real phone)

Automated tests cover the protocol and relay. Scanning a QR code with a real camera cannot be automated, so run this checklist on a real phone before a release. Use a phone on the same Wi-Fi network as your computer.

Setup: run `pnpm certs` once and trust the CA on the phone (`docs/dev-tls.md`), then start `pnpm dev`.

| # | Step | Expected result |
|---|------|-----------------|
| 1 | Open the Demo page URL printed by `pnpm dev` in a desktop browser. | Within 3 seconds a QR code, the Pairing_URL text and a countdown appear. Fire count is 0 and the device list is empty. This is session creation. |
| 2 | Scan the QR code with the phone camera and open the link (or type the Pairing_URL into the phone browser). | The Controller app loads and shows "Connecting…". The address bar no longer shows the `#s=…&t=…` part. |
| 3 | Wait for the join to finish. | Within 3 seconds the phone shows "Connected" and an enabled "Fire" button. The Demo page lists one device within 3 seconds after that. |
| 4 | Press "Fire" once. | The Demo page flashes within 500 ms and the counter shows 1. |
| 5 | Press "Fire" 9 more times, about once per second. | The counter shows 10 after the last press. Each press adds exactly 1. |
| 6 | Re-scan the original QR code, or reopen the original link, on the phone. | The phone shows the "already used" message (`token_used`) within 3 seconds, never shows "Connected", and the Demo page keeps one device and its counter. |
| 7 | Turn the phone's Wi-Fi off for 5 seconds, then on again. | The phone shows "Disconnected" while offline. After Wi-Fi returns it shows "Connected" again without rescanning, and the Demo page shows the device again. |
| 8 | Press "Fire" once more. | The counter goes up by exactly 1. |
| 9 | Leave the Demo page open without pressing anything until the countdown reaches 0. | Within 2 seconds the QR code and URL are replaced by a new code. The phone stays connected. |
| 10 | Stop the dev stack (Ctrl+C), or start it with `SESSION_TTL_SECONDS=60` and wait 60 seconds without any input. | The session ends. The phone shows "Disconnected" with a message that the session ended, and its Fire button is disabled. |
| 11 | Restart `pnpm dev`, open the Demo page and scan the new code. | A new session pairs as in steps 1 to 4. |

## iPhone Safari: modes, motion and feedback

Run this after the checklist above, on a real iPhone with Safari. The Demo page has a mode selector with the Modes `joystick`, `motion`, `slider`, `keypad-radar` and `fire`. Each selection makes one `setMode` call. Safari only exposes motion sensors and audio on a secure page after a user gesture, so these steps cannot be automated.

Setup: run `pnpm certs`, install and trust the generated CA on the iPhone (`docs/dev-tls.md`), then start `pnpm dev`. Pair through the HTTPS Controller URL, not a plain `http://` one.

| # | Step | Expected result |
|---|------|-----------------|
| 12 | Pair the iPhone over HTTPS. Open the Demo page and pick the `motion` Mode. | The phone shows one "Enable motion" button and no tilt or gyroscope values arrive on the Demo page yet. No permission dialog has appeared. |
| 13 | Open the Controller URL over plain HTTP instead (or an address the certificate does not cover) and pick the `motion` Mode. | The phone shows a message that motion needs HTTPS. It does not show a permission dialog. Other Modes still work. |
| 14 | Back on the HTTPS page, tap "Enable motion" once and choose "Allow" in the Safari dialog. | The dialog appears directly from that one tap. The button disappears and values start arriving on the Demo page within 1 second. |
| 15 | Tilt the phone forward, back, left and right, then hold it flat. | `pitch` is between -90 and 90 degrees and `roll` follows the sideways tilt. Both are near 0 when the phone lies flat. Tilting the other way flips the sign. |
| 16 | Rotate the phone quickly around each axis. | The gyroscope `x`, `y` and `z` values change in degrees per second and return near 0 when the phone is still. |
| 17 | Reload the controller page, pick the `motion` Mode, tap "Enable motion" and choose "Don't Allow". | The phone shows a message that motion access was denied, with steps to allow it in the Safari settings. No values arrive. The `fire` Mode still works. |
| 18 | Follow the steps in the message: allow motion and orientation access for the site in Safari settings, reload the page and tap "Enable motion" again. | The permission is requested again only after this tap. After "Allow", values arrive as in step 14. |
| 19 | Switch from `motion` to `fire` or `joystick`. | Values stop arriving on the Demo page within 100 ms. |
| 20 | Press "Fire" on the phone. | The phone vibrates if the browser supports vibration. iPhone Safari does not support the Vibration API, so the whole screen flashes for about 150 ms instead. |
| 21 | Switch the feedback toggle on the phone off, then press "Fire". | There is neither vibration nor flash. Switch the toggle back on afterwards. |
| 22 | Load the controller page fresh and do not tap anything. Trigger audio feedback from the Demo page or a host script. | The phone shows an "Enable sound" prompt and plays no tone. Tones sent now are skipped and are not played later. |
| 23 | Tap anywhere on the controller page, or tap "Enable sound", then trigger audio feedback again. | The prompt disappears within 100 ms. A tone plays, and a second tone sent while the first plays replaces it. |
| 24 | Pick the `keypad-radar` Mode. | The Demo page's radar sweep appears on the phone's Radar. |
| 25 | Press and hold a Button, or drag the Joystick in the `joystick` Mode, and with the other hand (or from the Demo page) select a different Mode. | The held Component is released before the new Layout appears and the phone shows the released style. The phone stays "Connected" with no new pairing. The release events carry the previous Mode name, so the Demo page normally discards them (Requirement 11.9 and 11.15). The Demo page shows no stuck press. |
