# MotionFlow
One Device. Infinite Interactions.

MotionFlow is an open-source framework that turns a smartphone into a wireless controller for a desktop or browser application. A desktop page shows a QR code, the phone scans it and joins a session through a small WebSocket relay, and the page receives what the user does on the phone: taps, joystick drags, sliders, typed text, and the phone's own tilt and turn.

The page decides what the phone looks like. It sends a **layout** (buttons, joysticks, sliders, dials, keypads, a drag-and-drop board, a text field, a radar and more), the phone draws it, and the page can swap it for another at any time. The page can also buzz the phone, flash its screen, play a tone and draw radar dots on it. Nothing is installed on the phone: it opens a web page.

Want to **aim a shotgun by turning your phone**? **Decorate a 3D gift box** by dragging stickers onto it from your phone? **Control a slide deck from the couch**? Build the page, send a layout, listen for named events.

**Contents:** [Why MotionFlow](#-why-motionflow) · [What you can build](#-what-you-can-build) · [Try it live](#-try-it-live) · [Get started](#-get-started) · [Pair a phone](#-pair-a-phone) · [Build your own app](#-build-your-own-app) · [Reference](#-reference) · [How it works](#-how-it-works) · [Deploy](#-deploy) · [Built with Kiro](#-built-with-kiro) · [Configuration](#-configuration) · [Testing](#-testing) · [Troubleshooting](#-troubleshooting) · [Roadmap](#-roadmap) · [Credits](#-credits)

---

## ꩜ Why MotionFlow

- **Nothing to install on the phone.** The controller is a web page. Scan, open, play.
- **Layouts are data.** A layout is a small JSON object: swap it at runtime and the phone changes shape, with no phone-side code.
- **Real sensors.** Gyroscope turn rates, tilt, and a compass-style heading, with the iOS permission step handled for you.
- **Two-way.** The page can vibrate the phone, flash its screen, play a tone and draw a radar.
- **Secure by default.** Pairing tokens live only in the URL fragment, every message is validated with Zod, secrets are compared in constant time, and sessions are rate limited.
- **Many players at once.** Every page gets its own session, and a phone's input only ever reaches the page whose QR code it scanned.
- **Small and tested.** 584 tests in 108 files: unit, property-based and integration tests, including real WebSocket runs.

---

## ꩜ What you can build

| Haunted Survival | Midnight Wrap 🎁 | Demo |
| --- | --- | --- |
| A first-person zombie shooter. The phone is the weapon. | A 3D gift-box designer. The phone is the toolbox. | The smallest app: one page, five phone screens. |

### 1. Haunted Survival (a motion-controlled zombie game) 🧟

A first-person zombie shooter in React Three Fiber where **the phone is the weapon**.

| On the phone | What happens in the game |
|--------------|--------------------------|
| Turn the phone | The view turns. A turn of the phone is tripled on screen, so you can look behind you without spinning round. |
| Tilt the phone up or down | You aim up or down. |
| Joystick | Walk through rolling hills of wind-blown grass, a river, fenced graveyards and crypts. |
| Fire, Reload, Recenter | Shoot, reload, or level the view. |
| Weapon dial | Pistol, shotgun (wide spread, strong up close), rifle (three-round bursts) or bow. Each has its own phone screen. |
| Bow pull pad | Drag back and let go. The angle of the pull aims the arrow, which kills one zombie. Push the pad to walk. |
| Radar | Shows the zombies around you, with a letter for each special kind. The phone buzzes for shots, kills and damage. |

- **Six zombie types:** a walker in a torn dress, a hulking brute, a gaunt runner, a robed priest (the stalker), an armored soldier and a huge bloater. Each has its own health, size and speed, and they all drag and lurch with a zombie walk.
- **Weather by wave:** wave 1 is a clear blue day with drifting clouds, wave 2 brings rain, wave 3 is night with a moon and stars, and then it repeats. Bats circle overhead the whole time.

The 3D models (zombies, guns, trees, gravestones, crypts, mountains) and the zombie walk were generated with [Meshy](https://www.meshy.ai/). The sound effects can be generated with [ElevenLabs](https://elevenlabs.io/) by running `pnpm sfx`. Without them the game plays built-in synthesized sounds.

### 2. Midnight Wrap (a Halloween gift-box designer) 🎃

Design a Halloween gift package from the phone and watch it on the desktop.

- **Entrance screen:** it shows the QR code and goes away when a phone connects.
- **Five steps, one phone screen each:**
  - **Box:** gift box, tall box, flat box, tube or round box.
  - **Color:** box and lid, from a Halloween palette.
  - **Wrap:** Halloween wrapping paper with bats, pumpkins, ghosts, skulls, cobwebs, spiders, moons or candy, or stripes, dots and checks.
  - **Stickers:** 12 Halloween stickers and your own text, on any face: front, right, back, left or top.
  - **Ribbon:** cross, belt, or cross with a bow.
- **Minimal phone:** icon tabs, flat buttons and color swatches. It shows no text when you pick something. The current choice is drawn as selected instead.
- **Recenter and snapshot:** a **recenter** button at the top of every phone screen puts the camera, rotation and zoom back to the start. Next to it, a **snapshot** button saves a PNG of the current view on the computer. Picking a face turns the box so that face is toward you.
- **Sticker pad:** the Stickers screen shows a **pad of the chosen face** with its stickers on it, and a row of stickers above it.
  - Tap a sticker in the row to add it, or drag it onto the pad and let go where it should go.
  - Drag a sticker on the pad to move it.
  - Tap one to select it. The dial along the bottom then sets its size, and ⟲ ⟳ turn it.
- **Text stickers:** the **Aa** key in the sticker row opens a text screen. Tap the field and type with the phone's own keyboard. Five font keys and a row of color swatches style the text, and the words appear on the box as you type.
- **Camera:** a round **orbit pad**, **gyroscope rotation** and a continuous **zoom dial** move it. The phone has no sound button here, because the decorator plays no sound.
- **No model files:** the package is built in code, with no model or texture files. Your design is saved in the browser.

### 3. Demo (the smallest app)

One desktop page that tries out the phone screens: a **Fire** button, a joystick, motion, a slider, and a keypad with a radar. Start here to see how little code a connection takes.

---

## ꩜ Try it live

Both apps run on Google Cloud Run in Mumbai. Open one on a computer and scan its QR code with a phone. No certificate is needed, because Cloud Run serves real HTTPS.

| App | Link |
| --- | --- |
| Haunted Survival | https://haunted-survival-562529372315.asia-south1.run.app |
| Midnight Wrap | https://midnight-wrap-562529372315.asia-south1.run.app |

---

## ꩜ Get started

### 1. Install

```sh
git clone <this repository>
cd motionflow
pnpm install
```

### 2. Make a certificate (for a real phone)

Motion sensors only work on secure pages, and iPhones also ask for permission. Run this once (needs OpenSSL), then trust the certificate on the phone as described in `docs/dev-tls.md`:

```sh
pnpm certs
```

### 3. Start everything

```sh
pnpm dev
```

This builds the relay and starts the relay, the phone controller app, the demo page, the game and Midnight Wrap together, then prints your LAN address and one line per app. You can also run it from inside an app's folder, for example `cd apps/haunted-survival && pnpm dev`. It starts the same stack.

### 4. Open an app and scan

Put your phone on the same Wi-Fi as your computer, open the address printed for an app on your computer, and scan its QR code. The next section has the full steps.

## ꩜ Prerequisites

- Node.js 20 or later
- pnpm 9.15 or later (if `pnpm` is not found, run it as `corepack pnpm`)
- OpenSSL on your `PATH`, only if you want HTTPS for a real phone (`pnpm certs`)
- The Google Cloud CLI (`gcloud`), only if you want to deploy

## ꩜ Commands

```sh
pnpm install   # install dependencies
pnpm dev       # start the relay, controller app, demo page, game and Midnight Wrap
pnpm build     # build the relay bundle and the apps
pnpm test      # run all tests
```

| Command | What it does |
|---------|--------------|
| `pnpm typecheck` | Checks every workspace with TypeScript in strict mode. |
| `pnpm lint` | Checks the import rules and the rule that framework code has no game or theme words. |
| `pnpm certs` | Creates the dev TLS certificates (see `docs/dev-tls.md`). |
| `pnpm sfx` | Generates the game's sound effects with ElevenLabs. Needs `ELEVENLABS_API_KEY`. |
| `node scripts/deploy-web.mjs` | Builds and deploys the phone controller and both apps to Cloud Run (see [Deploy](#-deploy)). |

## ꩜ Pair a phone

1. Start the dev stack with `pnpm dev`. When it is ready it prints your LAN address and the controller app URL. Put your phone on the same Wi-Fi network as your computer. For HTTPS, run `pnpm certs` first and trust the certificate on the phone (`docs/dev-tls.md`).
2. Open the Demo page in a desktop browser. The launcher prints its URL, by default `http://<your LAN address>:5174/`. The game and Midnight Wrap work the same way on their own ports.
3. Scan the QR code on the Demo page with the phone camera and open the link.
4. Press the "Fire" button on the phone.
5. On the Demo page the phone appears in the device list, and the fire counter goes up by one with a short flash for every press.

The QR code expires after 120 seconds and the page replaces it automatically. Each code works for one phone only. A session accepts up to 4 phones by default.

---

## ꩜ Build your own app

A page needs only the host SDK. This is a complete controller: one joystick, one button, and a buzz when you press it.

```ts
import { createMotion } from "@motionflow/core";
import { qrSvg } from "@motionflow/core/qr";

const motion = createMotion({
  relayUrl: "wss://192.168.1.20:8787",
  controllerUrl: "https://192.168.1.20:5173/",
});

// What the phone shows. Positions and sizes are fractions of the screen.
motion.setLayout({
  components: [
    { type: "joystick", id: "move", x: 0.04, y: 0.5, width: 0.44, height: 0.46 },
    { type: "button", id: "fire", label: "FIRE", color: "#c0392b", x: 0.54, y: 0.55, width: 0.42, height: 0.36 },
  ],
});

// What the phone sends back: named events.
motion.on("move", (e) => console.log("stick", e.payload)); // { x: -1..1, y: -1..1 }
motion.on("fire.down", (e) => {
  motion.feedback({ kind: "haptic", deviceId: e.deviceId, pattern: [30] });
});

const pairingUrl = await motion.start(); // show this as a QR code
document.body.innerHTML = qrSvg(pairingUrl);
```

Apps in this repo import only from the public exports of the packages: `@motionflow/core`, `@motionflow/core/controller`, `@motionflow/core/qr` and `@motionflow/protocol`. `pnpm lint` enforces that.

### Switching screens

Register several layouts, then switch between them. Every connected phone follows.

```ts
motion.registerMode("lobby", lobbyLayout);
motion.registerMode("play", playLayout);

motion.setMode("lobby");
motion.on("start.down", () => motion.setMode("play"));
```

Inputs are tagged with the screen they came from. If a late input from the old screen arrives after a switch, the host drops it.

---

## ꩜ Reference

### Host SDK (`@motionflow/core`)

`createMotion(options)` returns a `Motion` object.

| Option | Meaning |
|--------|---------|
| `relayUrl` | `ws://` or `wss://` address of the relay. |
| `controllerUrl` | Address of the controller app, `http(s)://`. A phone cannot reach `localhost`, so use your LAN address when the relay is on one. |
| `startTimeoutMs` | How long `start()` may take to connect and create a session. Default 10000. |
| `webSocketFactory` | A custom WebSocket constructor, mainly for tests and Node. |

| Member | Meaning |
|--------|---------|
| `start()` | Creates a session. Resolves with the pairing URL to show as a QR code. |
| `refreshPairing()` | Asks for a new token. Earlier unused tokens stop working. |
| `stop()` | Closes the session connection. Safe to call twice. |
| `state` | `idle`, `connecting`, `waiting_for_device`, `active`, `reconnecting` or `closed`. |
| `pairing` | The current pairing URL and when it expires, or `null`. |
| `setLayout(layout)` | Checks a layout and sends it to every phone. Throws a `MotionError` whose `path` names the first bad field. |
| `registerMode(name, layout)` | Stores a named layout without sending it. |
| `setMode(name)` / `activeMode` | Sends a stored layout, and reports which one is active. |
| `feedback(message)` | Sends vibration, a flash, a tone or radar points to the phones. |
| `on(name, handler)` | Subscribes to an event. Returns a function that unsubscribes. |

Events you can subscribe to:

| Event | When |
|-------|------|
| `device.connected`, `device.disconnected` | A phone joined or left. Carries its `deviceId`. |
| `mode.changed` | The active screen changed. |
| `layout.rejected` | A phone could not use a layout you sent. |
| `error` | Something failed, as a `MotionError` with a `code`. |
| Any input name | A phone sent that input. The event has `name`, `payload`, `timestamp` and `deviceId`. |

### Layout components

A layout holds 1 to 16 components, at most 16384 bytes of JSON. Every component except `motion` has `x`, `y`, `width` and `height`, as fractions of the screen. Components may not overlap in an app that checks for it, and `pnpm test` covers this for the apps here. A layout may also set a `title` for the phone's top bar, and `sound: false` to hide the phone's sound toggle.

| Component | Sends | Notes |
|-----------|-------|-------|
| `button` | `<id>.down`, `<id>.up` | Optional `label` and `color`. `variant: "flat"` makes a quiet outlined button that `color` fills to show it is selected. The id `button.fire` is the one exception: it sends `button.fire` on press. |
| `joystick` | `<id>` with `{ x, y }` | Values from -1 to 1. Optional `deadZone` and `label`. `variant: "pull"` makes a drag-back-and-release pad. |
| `slider` | `<id>` with `{ value }` | Optional `min`, `max`, `step`, `label` and starting `value`. `variant: "dial"` is a wheel and `"swipe"` is a swipe panel. Both take `labels`. A dial with no `step` turns continuously and reports as you drag. |
| `keypad` | `<id>` with `{ componentId, keyId }` | A grid of named keys. A key with a `color` is a swatch. Optional `columns` and a `selected` key drawn with a ring. |
| `board` | `<id>` with `{ op, ... }` | A surface you put things on. Tap or drag a `palette` entry onto it (`add`), drag an item to move it (`move`), tap one to select it (`select`). Optional `aspect` and `color`. |
| `textfield` | `<id>` with `{ value }` | A text field that opens the phone's own keyboard. `value` is everything it holds. Optional `label` (a hint), starting `value` and `maxLength`. |
| `radar` | nothing | Draws the points you send with `feedback`. A point with a label is drawn larger and orange. |
| `motion` | `<id>` with the sensor reading | `source: "gyroscope"` sends turn rates in degrees per second as `{ x, y, z }`. `source: "tilt"` sends `{ pitch, roll, heading? }` in degrees. `rate` is 1 to 30 samples a second. |

### Feedback (page to phone)

| Kind | Fields |
|------|--------|
| `haptic` | `pattern`: 1 to 16 vibration lengths, 1 to 1000 ms each. |
| `visual` | `effect`: `flash`, `pulse` or `text`, each with a `#rrggbb` `color` and a `durationMs` of 50 to 5000. `text` also takes `text` (up to 64 characters). Optional `componentId` aims it at one component. |
| `audio` | A tone: `frequency` 50 to 5000 Hz, `durationMs` 20 to 2000, `volume` 0 to 1. |
| `radar` | `componentId` and up to 64 `points`, each with `angle` (0 is the top, clockwise), `distance` (0 to 1) and an optional `label`. |

All of them take an optional `deviceId`. Leave it out to reach every phone. The `radarPoints(...)` helper in `@motionflow/core` turns world positions around the player into radar points.

### Sensors (`@motionflow/sensors`)

- **Availability:** `detectEnvironment`, `getMotionAvailability` and `requestMotionPermission` tell you whether motion works (secure page, supported, or needs a tap on iOS) and ask for it inside a tap.
- **Sampling:** `createMotionSampler` reads tilt or gyroscope events at a fixed rate, drops bad samples and pauses while the page is hidden.
- **Angles:** `normalizeTilt` turns raw angles into a pitch from -90 to 90 and a roll from -180 to 180.

### Supported browsers

| Browser | Minimum version |
|---------|-----------------|
| Safari on iOS | 15.4 |
| Chrome on Android | 100 |
| Samsung Internet | 18 |
| Firefox on Android | 100 |

---

## ꩜ How it works

```
 desktop page                relay                    phone
 ------------           -------------           ---------------
 createMotion()  ---->   session.create
                 <----   session id, token
 show QR code
                                    <---- scan: open controller URL
                                    <---- session.join (token from the # part)
 device.connected <----  validates, registers
 layout.set      ---->            ---->  draws the layout
 handlers run    <----  input.event  <----  touch and sensor input
 feedback        ---->            ---->  vibrate, flash, radar
```

1. The page calls `motion.start()`, which sends `session.create` to the relay.
2. The relay replies with the session id, a host credential, a pairing token and an expiry.
3. The SDK builds the pairing URL with the token after the `#`, and the page shows it as a QR code.
4. The phone opens the URL. The controller app reads the fragment, removes it from the address bar, and sends `session.join`.
5. The relay checks the token, registers the phone, tells the phone it joined and tells the page a device connected.
6. The page sends a layout. The phone draws it and sends `input.event` messages as you use it.
7. The relay checks each input comes from a registered phone and forwards it to the host of that session only. The SDK runs every handler for that name, in the order you added them.

### Design rules

- **Pure relay core.** The relay's session rules are pure functions. They take the time and a random source as inputs and return effects (send, close, log), so tests drive them with no sockets or timers.
- **Forward by name.** The relay forwards `input.event` by name without reading it, so new input names need no relay change.
- **Token in the fragment.** The pairing token is only in the URL fragment, which browsers never send to a server. Secrets are compared in constant time and never logged.
- **Send-rate cap.** Controller input goes through a cap of 40 messages a second. Button presses keep their order, and a stream of joystick or sensor values is merged so only the latest is sent.
- **Separate sessions.** Each page gets its own session, and the relay keeps sessions in memory, so a page and its phone must reach the same running relay. The relay runs as one instance.

### What is in the repo

```
packages/
  protocol/        message schemas, encode and decode, pairing URL helpers
  core/            host SDK, controller client, input engine, QR rendering
  sensors/         tilt and gyroscope sampling, iOS permission
  controller-ui/   the controls the phone draws
services/
  relay/           the WebSocket relay (pure core, a thin ws adapter, and its Dockerfile)
controller/        the web app the phone opens
demo/              the demo page
apps/
  haunted-survival/ the zombie game
  midnight-wrap/   Midnight Wrap
deploy/static/     the nginx container that serves the web apps on Cloud Run
scripts/           dev launcher, certificates, sound effects, import lint, deploy
docs/              protocol, dev TLS, manual smoke test, deploy
tests/             integration and property tests
```

Framework folders (`packages/` and `services/`) contain no game or theme words, and `packages/` never imports from `apps/`, `controller/` or `demo/`. `pnpm lint` fails when either rule is broken.

---

## ꩜ Deploy

The live apps run on Google Cloud Run in `asia-south1` (Mumbai), as four services:

| Service | What it is |
| --- | --- |
| `motionflow-relay` | The relay, as a Node container. One instance, a 60-minute connection timeout, and only the three sites below allowed to connect. |
| `motionflow-controller` | The phone page the QR codes open. |
| `haunted-survival`, `midnight-wrap` | The two desktop apps. |

```sh
node scripts/build-relay.mjs     # bundle the relay, then deploy it with the gcloud command in docs/deploy.md
node scripts/deploy-web.mjs      # build and deploy the controller and both apps, controller first
```

- **Relay distance:** every phone press crosses the relay twice, so put the relay close to the players. Measured from India, a press took about 290 ms through a relay in Iowa and about 70 ms through Mumbai.
- **Model sizes:** the game's 3D models were shrunk from 69 MB to 8.7 MB so they load quickly, and the zombies load first.
- **Full steps:** `docs/deploy.md` has every setting and how to change the allowed origins.

---

## ꩜ Built with Kiro

MotionFlow was built in the Kiro IDE, and the repo carries the setup that made that work.

#### 🌀 Specs (`.kiro/specs`)

A requirements document, a design and a task list for each feature: the core pairing system, the controller input modes, the zombie game and Midnight Wrap.

#### 🌀 Steering (`.kiro/steering`)

Short documents for the product purpose, the architecture, the coding standards, the test rules and the supported browsers. Kiro reads them in every session, and the test and browser rules load only when Kiro edits matching files.

#### 🌀 Hooks (`.kiro/hooks`)

Checks that run as you work.

| Hook | What it does |
|------|--------------|
| Boundary Lint on Save | Runs the import and theme-word lint when source is saved. |
| Typecheck on Source Save | Runs the repository typecheck after TypeScript changes. |
| Relay Core Purity Check | Flags `node:` imports, clock, random and timer use, and logging in the relay core. |
| Relay Test on Save | Runs the relay core tests after relay changes. |
| Secret Guard | Looks for credentials left in code, without printing them. |
| Pairing URL Security Check | Reviews pairing-token handling after pairing changes. |
| Protocol Change Sync and Guard | After protocol edits, updates docs and property tests and checks compatibility. |
| Public API Doc Sync and Documentation Drift Check | Keeps the README and docs examples matching the code. |
| Lockfile Consistency | Checks the manifests match the pnpm lockfile. |
| Relay Environment Validation | Reviews relay configuration changes for validation and secret safety. |

#### 🌀 MCP and powers

- **Meshy:** [Meshy](https://www.meshy.ai/), connected through its MCP server, generated the 3D models and images. It also rigged the zombies and generated their zombie walk from a text prompt.
- **ElevenLabs:** the sound effects script (`scripts/gen-sfx.mjs`) follows the ElevenLabs power's sound-generation guide.

---

## ꩜ Configuration

The dev launcher and the relay read these environment variables. Empty values use the defaults.

| Variable | Default | Meaning |
|----------|---------|---------|
| `RELAY_PORT`, `CONTROLLER_PORT`, `DEMO_PORT`, `GAME_PORT`, `PRODUCT_PORT` | 8787, 5173, 5174, 5175, 5176 | Ports. |
| `PORT` | none | The relay's port when `RELAY_PORT` is not set. Hosts such as Cloud Run set it. |
| `RELAY_HOST` | all interfaces | Address the relay listens on. |
| `ALLOWED_ORIGINS` | the dev pages on your LAN address | Web origins the relay accepts connections from. |
| `PAIRING_TTL_SECONDS` | 120 | How long a QR code works. |
| `SESSION_TTL_SECONDS` | 1800 | How long a session lasts. |
| `HOST_GRACE_SECONDS` | 30 | How long a session survives without its host page. |
| `MAX_SESSIONS` | 1000 | Sessions at once. |
| `MAX_CONTROLLERS` | 4 | Phones per session. |
| `RATE_LIMIT_PER_SECOND` | 60 | Messages a connection may send each second. |
| `MAX_FRAME_BYTES`, `SWEEP_INTERVAL_MS` | see `docs/protocol.md` | Message size and cleanup interval. |
| `DEV_TLS` | on when certificates exist | `1` requires TLS, `0` turns it off. |
| `ELEVENLABS_API_KEY` | none | Used only by `pnpm sfx`. |

| Port | Used by |
|------|---------|
| 8787 | Relay (HTTP health check and WebSocket) |
| 5173 | Controller app (the page the phone opens) |
| 5174 | Demo page |
| 5175 | Haunted Survival game |
| 5176 | Midnight Wrap |

## ꩜ Testing

```sh
pnpm test        # everything: unit, property and integration tests
pnpm typecheck
pnpm lint
```

- **Unit tests** sit next to the code they cover.
- **Property tests** (fast-check, at least 100 cases each) check rules such as the message round trip, input filtering, rate limiting, session capacity, that no log line contains a secret, and the game rules from spawning and scoring to the weather cycle.
- **Integration tests** connect the host SDK and the controller client over a fake network or real `ws` sockets. One of them checks that a button press reaches the host in a median of under 50 ms on loopback.
- **`docs/smoke-test.md`** is a checklist for a real phone. Scanning with a real camera and iOS permission prompts cannot be automated.

## ꩜ Troubleshooting

**Phone and desktop are on different networks.** Symptom: the phone page never loads, or the Controller shows "Disconnected". Put both on the same Wi-Fi network, turn off any VPN, and check that the guest or client-isolation setting on your router is off. Use the address printed by `pnpm dev`, not `localhost`.

**A firewall blocks the ports.** Symptom: the page opens on the desktop but not on the phone, or the phone page loads and then stays on "Connecting…". Allow incoming connections for Node on TCP ports 5173 (controller app), 5174 (demo page) and 8787 (relay).

**The certificate is not trusted.** Symptom: the phone shows a certificate warning, or the page loads but the WebSocket never connects. Install and trust `.certs/ca.pem` on the phone as described in `docs/dev-tls.md`, and run `pnpm certs` again if your LAN address changed.

**The QR code expired.** Symptom: the phone shows "This QR code has expired" (`token_expired`). Scan the new code on the Demo page. If the Demo page shows a refresh error, press Retry.

**`session_full`.** Symptom: the phone shows that the session already has the maximum number of phones. A session accepts 4 phones by default. Close one phone's page, or raise `MAX_CONTROLLERS`. A phone that was already registered can rejoin with its own saved device id.

**WebSocket connection failures.** Symptom: the phone stays on "Connecting…" or shows "Disconnected" with a connection-lost message, or the Demo page reports that no QR code could be created. Check that the relay is running (`http://<address>:8787/health` should answer `{"activeSessions":0}`, or use `https` when TLS is on), that port 8787 is open, that the page and relay both use TLS or both do not, and that `ALLOWED_ORIGINS` includes the origin of the page. On Cloud Run, the relay answers a page that is not in `ALLOWED_ORIGINS` with HTTP 403.

**The phone says to scan the QR code on the desktop.** Symptom: the phone opens the controller but shows "Scan the QR code shown on the desktop page" instead of connecting. The controller page was opened without the pairing code, for example from an old tab, after a reload, or from a link copied without the part after `#`. The page removes the code from the address as soon as it has read it, so a reload cannot reuse it. Scan the current code again. If it happens on the first scan after starting `pnpm dev`, a dev server re-bundled a dependency and reloaded the page: add the new library to that app's `optimizeDeps.include` list in its `vite.config.ts`.

## ꩜ Roadmap

- Phase 1, Core and Session Pairing: done. The monorepo, protocol, relay, QR pairing, host SDK and the demo.
- Phase 2, Controller Renderer and Input Engine: done. Layouts, the controls above and input handling with a send-rate cap.
- Phase 3, Motion Sensors and Adaptive Modes: done. Gyroscope and tilt, iOS permission, `registerMode` and `setMode`.
- Phase 4, Bidirectional Feedback: done. Haptics, visual flashes, tones and radar points from the page to the phone.
- Phase 5, Haunted Survival demo: done, and Midnight Wrap was added alongside it.
- Phase 6, Testing and Developer Experience: partly done. Unit, property and integration tests exist, and the apps deploy to Cloud Run with one script. Continuous integration, a docs site and app generators do not.

Not yet: `packages/react` is a placeholder, and the framework packages are not published to npm.

## ꩜ More documentation

- `docs/protocol.md`: every message kind, field and error code.
- `docs/smoke-test.md`: manual checklist for a real phone.
- `docs/dev-tls.md`: dev certificates for iOS and Android.
- `docs/deploy.md`: deploying the relay and the apps to Cloud Run.

## ꩜ Credits

- 3D models, images and the zombie walk generated with [Meshy](https://www.meshy.ai/).
- Sound effects generated with [ElevenLabs](https://elevenlabs.io/).
- The Haunted Survival title font is [Creepster](https://fonts.google.com/specimen/Creepster), under the SIL Open Font License.
- 3D rendering with [three.js](https://threejs.org/) and [React Three Fiber](https://r3f.docs.pmnd.rs/).
- Hosted on [Google Cloud Run](https://cloud.google.com/run).
- The README's shape follows [Kiro InteractionKit](https://github.com/Harpita-P/Kiro-InteractionKit), the Kiroween 2025 grand prize winner.
