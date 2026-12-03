## ꩜ Inspiration & Problem

Browser games and interactive pages are fun to build, but input is stuck on a keyboard and a mouse. Phones already have a touch screen, a gyroscope, an accelerometer and a speaker, and nearly everyone owns one. Still, using a phone as a controller usually means writing all of this from scratch:

- a WebSocket server and a session model,
- a pairing flow that is safe and quick,
- a mobile web app with touch widgets,
- sensor permission handling (iOS asks for a tap before it gives out motion data),
- a message format both sides agree on.
  
Each project repeats that work, and the sensor part eats the most time: axis and heading quirks, permission prompts, and self-signed TLS on a local network (phones refuse sensor access on plain HTTP).

We wanted that to be a solved problem. A developer opens a page, shows a QR code, a phone scans it, and the page starts receiving input events. For Kiroween we also wanted to prove the framework is general, so we built two very different experiences on top of it: a horror shooter and a gift-box designer.

## ꩜ What it does

Turn any phone into a wireless controller for a browser app. Scan a QR code and the phone becomes a joystick, a gyro aimer, a swipe pad, a keyboard or whatever the page asks for. No app install, no typing, no cables.

**MotionFlow** is an **open-source framework** with three runtime parts.

**Host SDK (`@motionflow/core`).** The desktop page calls `motion.start()`, renders the QR code and registers handlers such as `motion.on("button.fire", ...)`. Handlers run in registration order. The page can also send layouts and feedback (buzz, flash, tone, radar) back to the phone.

**Relay (`services/relay`).** A small WebSocket server. It creates sessions, validates pairing tokens, registers devices and forwards each input event to the host of that session only. It forwards events by name without interpreting them, so new input names need no relay change.

**Controller app (`controller`).** The phone web app. It reads the pairing token from the URL, joins the session and renders whatever layout the page sends, from buttons and joysticks to a drag-and-drop board, a text field and motion sensing.

### Try it live

Both apps run on Google Cloud Run in Mumbai. Open one on a computer and scan its QR code with a phone.

| App | Link |
| --- | --- |
| Haunted Survival | https://haunted-survival-562529372315.asia-south1.run.app |
| Midnight Wrap | https://midnight-wrap-562529372315.asia-south1.run.app |

### The flow

1. The page calls `motion.start()` and the relay creates a session.
2. The page shows a QR code that encodes the pairing URL.
3. The phone scans it, opens the controller app and joins the session. The page learns that a device connected.
4. The page sends a layout. The phone draws it.
5. The user touches or moves the phone. The page receives named events and reacts.

### Controller widgets

| Widget | Variants and options |
| --- | --- |
| Button | `solid` (glossy) or `flat` (outlined, filled when selected), custom color, shrink-to-fit label, a main Fire/Start button |
| Joystick | `stick` and `pull` (a drag-back-and-release pad, used to draw the bow), optional label |
| Slider | `bar`, `dial` (a wheel along the bottom, continuous or stepped) and `swipe`, with `labels` and a start `value` |
| Keypad | A grid of labelled keys or color swatches, with one key shown as selected |
| Board | A surface you drag items onto from a palette row, then move, select and arrange |
| Text field | Opens the phone's own keyboard and sends the whole text as it changes |
| Radar | Points around the player, angle 0 at the top |
| Motion | Tilt (with an optional compass `heading`) or gyroscope, enabled by a tap |

### Two apps built on it

| Haunted Survival | Midnight Wrap 🎁 |
| --- | --- |
| A first-person zombie shooter. The phone is the weapon: turn it to aim, a joystick to walk, a red Fire button, a bow you pull back and release, and a dial to switch between pistol, shotgun, rifle and bow. | A 3D gift-box designer. Pick a box type, paint the box and lid, choose a wrapping pattern, place stickers and text, and tie a ribbon, all from the phone, while the desktop shows the box. |
| Six zombie types made with Meshy (a walker in a torn dress, a hulking brute, a gaunt runner, a robed priest, an armored soldier and a bloater), all with a dragging, lurching zombie walk. Each wave changes the weather: clear day, then rain, then night with a moon and stars, and around again. Bats circle overhead. | Five steps, one phone screen each: Box, Color, Wrap, Stickers, Ribbon. An entrance screen shows the QR code until a phone connects. |
| An endless world of wind-blown grass, fenced graveyards, crypts, trees, a river and mountains, with a radar on the phone that shows where zombies are. | Five box types, 12 colors, 12 wrapping patterns, 12 emoji stickers, text stickers in 5 fonts, 4 ribbon styles, a snapshot button that saves a PNG of the view, and a design saved in the browser. |

The Haunted Survival 3D models and home wallpaper were generated with Meshy. Midnight Wrap needs no 3D models: the box, lid, ribbon, patterns and stickers are built and painted in code.

## ꩜ How we built it

We built MotionFlow in layers, from the message format outward: protocol first, then the relay, the host SDK, the phone controller, and only then the two apps. Each layer could be tested before the next one existed. When an app needed something new on the phone, such as a drag-and-drop board or a text field, we added it to the framework as a general widget with no game or theme words, and both apps could use it.

### Architecture at a glance

```
 Desktop page                      Relay (ws)                     Phone
┌─────────────────┐  session.create  ┌──────────────────┐  session.join  ┌──────────────────┐
│ Host SDK        │ ───────────────▶ │ SessionManager   │ ◀───────────── │ Controller app   │
│ motion.start()  │ ◀─ created ───── │ (pure: clock +   │ ── joined ───▶ │ reads #token,    │
│ shows QR code   │                  │  random in,      │                │ renders layout   │
│                 │ ◀─ input.event ─ │  effects out)    │ ◀─ input.event │ sends touch and  │
│ motion.on(...)  │ ── layout ─────▶ │ forwards by name │ ── layout ───▶ │ motion events    │
└─────────────────┘                  └──────────────────┘                └──────────────────┘
        all messages are Zod schemas from one shared package: @motionflow/protocol
```
### 1. One protocol for everything

`@motionflow/protocol` holds a Zod schema for every message, `encode` and `decode`, the route table and the pairing-URL helpers. It runs in browsers and Node and depends only on `zod`. The host SDK, the relay and the phone all import the same schemas, so a malformed message is rejected at the same boundary on every side.

The protocol grew with the apps. We added the keypad, board, text field and radar widgets, button `variant` and `color`, slider `variant` (`bar`, `dial`, `swipe`), `labels` and `value`, a joystick `label` and `pull` variant, an optional `heading` on the tilt payload, and a layout `title`. A docs-drift test requires every payload field to be documented in `docs/protocol.md`, so the docs could not fall behind.

### 2. A relay with no I/O in its core

All session rules live in a pure `SessionManager`. It takes a clock and a random source as inputs and returns effects (`send`, `close`, `log`). It has no timers and no `node:` imports. A thin `ws` adapter runs the effects. Tests drive the core directly with a fake clock, so expiry and reconnect cases are deterministic.

The relay forwards `input.event` by name without interpreting it. That is why new inputs, such as `zoom.level`, `text.input` or `weapon`, needed no relay change.

### 3. Pairing that keeps the token out of logs

1. The relay creates a session and returns a session id, a host credential, a pairing token and an expiry.
2. The host SDK builds the pairing URL with the token in the **fragment** (after `#`). Browsers never send fragments to servers, so the token cannot land in an access log.
3. The phone reads the fragment, removes it from the address bar and sends `session.join`.
4. The relay validates the token, registers the device and tells the host.
5. Every forwarded input is checked against the registered connection and its `deviceId`, and goes to the host of that session only.

Secrets are compared in constant time. Log events have no field that can hold a secret.

**Many players at once.** Every desktop page that opens an app gets its own session, with its own QR code and pairing token. A phone can only join the session it scanned, and the relay forwards its input to the host of that session and nobody else. So twenty people playing at the same time are twenty separate sessions that never see each other's input. Property tests check this isolation, and also check that the relay never holds more sessions than its limit.

| Limit | Default | Setting |
| --- | --- | --- |
| Sessions at once | 1,000 | `MAX_SESSIONS` |
| Phones per session | 4 | `MAX_CONTROLLERS` |
| Messages per connection | 60 per second | `RATE_LIMIT_PER_SECOND` |
| Pairing code lifetime | 2 minutes, then a new QR code | `PAIRING_TTL_SECONDS` |
| Session lifetime | 30 minutes | `SESSION_TTL_SECONDS` |

Sessions live in the relay's memory, so a desktop page and its phone have to reach the same running relay. We run the relay as a single instance. Spreading it across several instances would need a shared store for sessions.

### 4. Host SDK and phone controller

- **Host SDK (`@motionflow/core`):** `motion.start()` creates the session and the QR code, and `motion.on(name, handler)` registers handlers that run in registration order. A page registers named modes (`registerMode`, `setMode`) to switch the phone between screens, and sends `feedback` to buzz it, flash it, play a tone or update its radar.
- **Controller app (`controller`):** a React and Vite app. It renders the layout it receives with the widgets from `packages/controller-ui`. `packages/sensors` samples tilt, compass heading and gyroscope.
- **Layout is data.** Pages describe a screen as a layout, and the phone draws it. A new phone screen needs no phone-side code.
- **Input engine:** continuous input such as a joystick or motion is coalesced to its latest value, button presses keep their order, and sending is capped at 40 messages a second, so a busy phone stays under the relay's rate limit.
- **Sensors:** iOS only gives motion data after a tap, so the main button doubles as "Enable motion", and layouts without a main button get a full-screen enable screen. Phones need HTTPS for sensors, so `pnpm certs` creates local TLS certificates for development.

### 5. Haunted Survival

A first-person zombie shooter in React Three Fiber, controlled entirely by the phone.

| Area | How it works |
| --- | --- |
| Aiming | Compass `alpha` heading for left and right, pitch (`beta`) for up and down, a yaw gain of 3 and light smoothing so the aim does not jitter. |
| Movement | A joystick for walking. On the bow screen one big `pull` pad does both: push to walk, drag back and let go to shoot. |
| Weapons | Pistol, shotgun and rifle with different stats, and a bow. A dial at the bottom of the phone switches between them, and each has its own phone screen. |
| Enemies | Six kinds with their own health, size, speed and points: walker, brute, runner, stalker (the priest), soldier and bloater. Every wave opens with a mix of kinds. The bodies come from a fixed pool, so nothing is created or cloned while playing. |
| Weather | Wave 1 is a clear day with drifting clouds, wave 2 brings rain, wave 3 is night with a moon and stars, and then it repeats. The sky, light, fog and clouds fade from one to the next. Bats circle overhead the whole time. |
| World | Endless and chunked, with about 2,600 instanced grass blades per chunk bending in a rolling gust, fenced graveyards, crypts, trees, a river and mountains. The world shifts around the player so floating-point precision stays stable. |
| Feedback | A radar on the phone with a letter for each special zombie kind, a buzz for shots, hits, kills, damage, each new wave and game over (one per frame, the most important wins), and sound. `scripts/gen-sfx.mjs` calls the ElevenLabs sound-effects API (`pnpm sfx`), and the game falls back to synthesized sounds without the files. |

### 6. Midnight Wrap

A gift-box designer with the phone as the toolbox.

- **One design object** holds the box type, body and lid colors, pattern and its color, ribbon and its color, and up to 12 stickers. A pure reducer is the single source of truth, so the phone, the desktop panel and the saved config all dispatch the same actions.
- **Five phone screens**, one per step (`box`, `color`, `pattern`, `sticker`, `ribbon`), each a registered layout with a row of icon tabs, a recenter button and a snapshot button along the top. The phone shows the current choice as selected, so the layout is rebuilt when the choice changes. The `box.touch` variant adds a spin pad for phones that send no motion.
- **Inputs:** a `box.pick` swipe panel, `color.pick`, `pattern.pick` and `ribbon.pick` keypads, a `face.pick` keypad for the side of the box, the `sticker.board` board to drag stickers onto that side, buttons to rotate, remove and clear stickers, and the `zoom.level` dial along the bottom. With a sticker selected, the dial sizes it.
- **Text stickers:** the **Aa** key opens a text screen. Its text field uses the phone's own keyboard, five font keys and a row of color swatches style the text, and the words appear on the box as you type.
- **Snapshot:** the snapshot button redraws the view and saves it as a PNG on the computer.
- **Built in code:** the body and lid are Three.js boxes or cylinders. Patterns, stickers and text are painted on canvas textures. Moving a sticker repaints only that texture and does not rebuild the box.
- **Feedback to the phone:** adding a sticker, hitting the sticker limit and taking a snapshot each buzz the phone.

### 7. Assets and tooling

- **Meshy** generated the 3D models, the game wallpaper and the entrance image. It also rigged the zombies and generated their zombie walk from a text prompt.
- **Model sizes:** the Meshy files came with 2048 px textures and added up to 69 MB. We re-encoded the textures at 1024 px for zombies and guns and 512 px for scenery, which brought the game to 8.7 MB with the geometry, skeletons and animations unchanged. Zombies load first, and a run starts only once they are in.
- **ElevenLabs** powers the sound-effect script.
- **`pnpm dev`** starts the relay, controller, demo, game and Midnight Wrap together, using ports 8787, 5173, 5174, 5175 and 5176, and passes the right environment variables so each QR code points at the relay.
- **Boundary lint** keeps apps on the public exports of packages and fails if framework packages contain game or theme words.

### 8. Deployment

Everything runs on Google Cloud Run in `asia-south1` (Mumbai).

| Service | What it is |
| --- | --- |
| `motionflow-relay` | The relay, as a Node container with only `ws` installed. One instance, a 60-minute connection timeout, and only the three sites below allowed to connect. |
| `motionflow-controller` | The phone page the QR codes open, served by nginx. |
| `haunted-survival`, `midnight-wrap` | The two desktop apps, served by nginx. |

`node scripts/deploy-web.mjs` builds each app with the relay and controller addresses it needs and deploys it. Cloud Run serves real HTTPS, so phones get motion sensors without installing a certificate. The full steps are in `docs/deploy.md`.

### Package map

| Path | Role |
| --- | --- |
| `packages/protocol` | Schemas, codec, routes, pairing-URL helpers. |
| `packages/core` | Host SDK, controller client, input engine, QR rendering. |
| `packages/sensors` | Motion sampling and the iOS permission flow for the phone. |
| `packages/controller-ui` | Touch widgets the phone renders. |
| `packages/react` | Placeholder for React bindings. |
| `services/relay` | Pure `SessionManager` plus the `ws` adapter, and its container. |
| `controller` | The phone app. |
| `demo` | A minimal desktop page that tries out the phone modes: joystick, motion, slider, keypad with radar, and Fire. |
| `apps/haunted-survival` | The zombie game. |
| `apps/midnight-wrap` | Midnight Wrap, the gift-box designer. |
| `deploy/static` | The nginx container for the web apps. |

## ꩜ How we used Kiro

MotionFlow was built inside the Kiro IDE. Everything below is in the repository under `.kiro/`.

#### 🌀 Specs (`.kiro/specs`, 4 specs)

Each spec has `requirements.md`, `design.md` and `tasks.md`, and Kiro implemented the tasks one by one.

| Spec | What it covers |
| --- | --- |
| `motionflow-core-session-pairing` | Phase 1: the monorepo, shared protocol, session relay, QR pairing, host SDK and the one Fire button. |
| `controller-input-modes` | The controller renderer and input engine: layouts, joystick, sliders, gestures, motion sensors, modes and feedback to the phone. |
| `zombie-survival-game` | The Haunted Survival game: gameplay, weapons, enemies, world and the phone controls. |
| `product-viewer-configurator` | Midnight Wrap. It began as a spec for a 3D product viewer, and the app grew from there into the gift-box designer. |

Why it mattered: the design was reviewable before code existed, and the protocol stayed stable while two apps grew on top of it.

#### 🌀 Steering (`.kiro/steering`, 5 files)

| File | Inclusion | Rule it gives Kiro |
| --- | --- | --- |
| `architecture.md` | always | Package layout, the import rule (apps use only public exports), the pure relay core, and the Phase 1 message flow. |
| `coding-standards.md` | always | TypeScript strict, Zod at every trust boundary, an allowed-dependency list, constant-time secret comparison, no secrets in logs. |
| `product.md` | always | Purpose, tagline, the scope rule (no game or theme words in framework packages) and the roadmap. |
| `browser-compatibility.md` | file match: `controller/**/*` | Sensor APIs need HTTPS and, on iOS, a user permission, so LAN pairing needs the dev TLS certificate. |
| `testing.md` | file match: `**/*.test.{ts,tsx}` | Vitest conventions and how to write property tests. |

Two of them load only for matching files, so the testing and browser rules appear exactly when Kiro edits those files.

#### 🌀 Agent hooks (`.kiro/hooks`, 12 hooks)

All 12 run on file save. Seven run a command and five hand the change to a Kiro agent with a prompt.

| Hook | Type | What it does |
| --- | --- | --- |
| Boundary Lint on Save | command | Runs `pnpm lint` (import boundaries and forbidden theme words) when source in `packages`, `services`, `apps`, `controller` or `demo` is saved. |
| Typecheck on Source Save | command | Runs `pnpm typecheck` after any TypeScript source change. |
| Relay Test on Save | command | Runs the relay `session-manager` unit test when relay source changes. |
| Relay Core Purity Check | command | Greps `services/relay/src/core` for `node:` imports, `Date.now`, `Math.random`, timers, `console` and `process`. |
| Secret Guard | command | Looks for literal credentials (API-key patterns and secret variable assignments) and reports files without printing the values. |
| Documentation Drift Check | command | Runs the docs-drift test when `README.md`, `docs/*.md` or the public entry points of `core` change. |
| Lockfile Consistency | command | Checks that `package.json` files still match `pnpm-lock.yaml`. |
| Protocol Change Guard | agent | After a protocol edit, checks that schemas, codec, routes, property tests, relay handling and docs agree. |
| Protocol Change Sync | agent | After schema, route or codec edits, updates `docs/protocol.md` and the fast-check property tests. |
| Public API Doc Sync | agent | When `@motionflow/core` entry points change, updates README and docs examples that no longer match. |
| Pairing URL Security Check | agent | Reviews pairing files to keep the Pairing_Token only in the URL fragment and treat URL input as untrusted. |
| Relay Environment Validation | agent | When relay config or startup changes, checks environment values are validated, defaults are kept and no secret is logged. |

Why it mattered: a secret in a log, an undocumented protocol field or an impure relay core was flagged as it was saved. When we added the text field and the slider and joystick variants, the protocol hooks pushed the matching `docs/protocol.md` updates.

#### 🌀 Powers (`.kiro/powers/elevenlabs`)

We installed the ElevenLabs power (a `POWER.md` plus 12 steering guides covering text to speech, speech to text, agents, music and sound effects). Kiro read its `sound-effects-generation` guide to write `scripts/gen-sfx.mjs` (`pnpm sfx`), which generates gunshots, groans and ambience for Haunted Survival. It needs an `ELEVENLABS_API_KEY`. Until the key is set, the game falls back to synthesized sounds.

#### 🌀 MCP (Meshy)

The Meshy MCP server generated the 3D models and images from inside Kiro:

- Haunted Survival zombies: five bodies (walker, brute, runner, priest and soldier), each generated as a mesh, textured, then rigged. One text-to-motion clip ("a zombie shambles forward slowly, dragging one stiff leg…") gives all of them the same lurching walk, and the runner uses Meshy's free run animation.
- Haunted Survival scenery and weapons: pistol, shotgun, rifle, gravestone, two trees, crypt, mountain, plus the home wallpaper.
- Midnight Wrap: the entrance image.
- Kiro checked the credit balance and named the cost of each step before running it, then downloaded the GLB files into the app's `public/models`.

#### 🌀 Property-based testing (fast-check)

Property tests check invariants over random inputs, not fixed examples:

- Protocol: `encode` then `decode` returns the original message, and invalid data is rejected with named errors.
- Relay: session rules hold for any order of joins, reconnects, expiries and forwards. This works because the relay core is pure and takes a fake clock and random source.
- Input engine: the send rate stays under its cap, button presses keep their order, and continuous values are coalesced.
- Games: spawning, hit detection, damage, scoring, waves, the weather cycle, the zombie mix and the radar mapping in Haunted Survival, and the reducer, layouts and saved config in Midnight Wrap. The radar property once failed now and then: its reference model measured distance with a different formula from the game, so two zombies at almost the same distance could swap places. fast-check's shrunk counterexample pointed straight at it.

#### 🌀 Vibe coding

Most game and Midnight Wrap iteration was done in chat: "the bow pulls back to aim", "make it day with grass blowing in the wind", "rain on the next wave, night after that", "use the phone's own keyboard", "scanning should connect at once". Kiro also debugged real problems this way, such as the pairing failures on the first scan and the lag from a far-away relay.

### Tests and quality gates

584 tests in 108 files:

- unit tests for the protocol, controller client, widgets and both apps,
- property tests with fast-check for protocol round trips, relay session rules, the input engine and the game rules,
- integration tests that start the relay adapter and pair a host and a phone over real WebSockets,
- a docs-drift test that fails when the README or `docs/protocol.md` stops matching the code.

`pnpm lint` also enforces the import boundary and fails if `packages/core`, `packages/protocol` or `services/relay` contain game or theme words.

## ꩜ Challenges we ran into

- **Gyro aiming.** Phone orientation axes change with how the phone is held. A first version used tilt on both axes and felt wrong. We switched to compass heading for left and right and pitch for up and down, tuned the gain, and added smoothing. A flat-phone case needed its own handling of `alpha`.
- **The phone would not connect on the first scan.** The phone said "Scan the QR code shown on the desktop page" even though it had just scanned one. There were two causes. First, the Vite live-reload client failed on the phone because of the self-signed certificate, then reloaded the page after the pairing token had already been removed from the address bar, so we stripped it from the controller dev page. Second, on the first page load after starting the dev servers, Vite found a dependency it had missed, bundled again and reloaded the page, which also gave the desktop a new QR code. Listing every dependency up front fixed it. We rejected storing the token in session storage, because the architecture says it lives only in the URL fragment.
- **Lag.** With the relay in Iowa, a press took about 290 ms from a phone in India to the game, because every input crosses the relay twice. Moving the relay to Mumbai cut it to about 70 ms.
- **Motion permission.** iOS gives sensor data only after a user tap. The game's Fire button doubles as "Enable motion", and Midnight Wrap shows a full-screen enable screen.
- **Performance in the game.** Zombies re-rendering, thousands of grass blades and graveyard props needed pooling and instancing.
- **Generated assets.** Models arrive with different scales and orientations, and the zombie walk clip carried the body forward several metres per loop, so we kept the clip on the spot and let the game move the zombie. The first set of zombies blended into the bright meadow, so we generated new ones with stronger, more horrific looks. At 69 MB the models took minutes to load on a slow connection, which is why we shrank the textures.
- **Keeping the framework clean.** A lint rule bans game words from `packages/*`, so every game-specific idea had to live in an app.
- **Dev setup.** Launching the relay, controller, demo and both apps together needed fixes for stale processes (`EADDRINUSE`), VITE environment variables for the QR code and a relay build that works from any folder.

## ꩜ Accomplishments that we're proud of

- One framework runs two very different apps: a real-time shooter and a gift-box designer with drag-and-drop stickers and typed text.
- Pairing needs one scan: no typing, no app install, and the token never touches a server log.
- Both apps are live on the internet, and many people can play at once in separate sessions.

## ꩜ What we learned

- Writing the spec first, then steering and hooks, means the AI follows the architecture instead of drifting away from it.
- Small enforced rules (a lint for forbidden words, a test for docs drift, a hook for secrets) are worth more than long guidelines.
- For a phone controller, the network matters as much as the code: where the relay runs decided whether the game felt instant or sluggish.
