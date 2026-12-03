# Deploying

The relay runs on Google Cloud Run. The desktop apps and the phone controller are static Vite builds that need the relay's address when they are built.

## Relay on Cloud Run

Live service: `motionflow-relay` in project `insight-live-app`, region `asia-south1` (Mumbai).

- URL: `https://motionflow-relay-562529372315.asia-south1.run.app`
- WebSocket address for the apps: `wss://motionflow-relay-562529372315.asia-south1.run.app`
- Health check: `GET /health` returns `{"activeSessions":<n>}`

### Deploy or update

```sh
node scripts/build-relay.mjs
gcloud run deploy motionflow-relay \
  --source services/relay \
  --project insight-live-app --region asia-south1 \
  --allow-unauthenticated \
  --min-instances=0 --max-instances=1 \
  --concurrency=1000 --timeout=3600 \
  --cpu=1 --memory=512Mi --port=8080
```

The first command bundles the relay into `services/relay/dist`. The second uploads `services/relay` (the `Dockerfile` and `dist/`, see `.gcloudignore`), builds the image with Cloud Build and deploys it.

### Why Mumbai

Every phone press goes phone → relay → game page, so the relay's distance counts twice. Measured from Bhubaneswar, a press took about 290 ms through `us-central1` (Iowa) and about 70 ms through `asia-south1`. Put the relay close to the players.

### Why these settings

- `--max-instances=1`: sessions live in the relay's memory, so a desktop page and its phone must reach the same instance. A second instance would split them.
- `--min-instances=0`: the relay scales to zero only when nobody is connected, which is also when there are no sessions to lose. The first player after a quiet spell waits a second or two for a cold start.
- `--timeout=3600`: Cloud Run closes every WebSocket when the request timeout ends. 60 minutes is the maximum. The phone and the host SDK reconnect on their own.
- `--concurrency=1000`: one instance holds many open connections.
- TLS: Cloud Run serves HTTPS and `wss://`, so the container runs with `DEV_TLS=0` and listens on the `PORT` that Cloud Run sets.

### Settings you can add

Pass them with `--set-env-vars` (or `--update-env-vars` to change one).

| Variable | Default | Meaning |
| --- | --- | --- |
| `ALLOWED_ORIGINS` | not set, so every origin may connect | Comma-separated page origins allowed to connect, such as `https://game.example.com`. Set it once the apps have their final URLs. |
| `MAX_SESSIONS` | 1000 | Sessions at once. |
| `MAX_CONTROLLERS` | 4 | Phones per session. |
| `RATE_LIMIT_PER_SECOND` | 60 | Messages per connection per second. |
| `PAIRING_TTL_SECONDS` | 120 | Lifetime of a QR code. |
| `SESSION_TTL_SECONDS` | 1800 | Lifetime of a session. |

### Logs

```sh
gcloud run services logs read motionflow-relay --project insight-live-app --region asia-south1 --limit 50
```

## Desktop apps and the phone controller

Three more Cloud Run services, each a built Vite app served by nginx (`deploy/static/`):

| Service | What it is | URL |
| --- | --- | --- |
| `motionflow-controller` | The phone page the QR codes open | `https://motionflow-controller-562529372315.asia-south1.run.app` |
| `haunted-survival` | The zombie game | `https://haunted-survival-562529372315.asia-south1.run.app` |
| `midnight-wrap` | Midnight Wrap | `https://midnight-wrap-562529372315.asia-south1.run.app` |

The controller is needed even though players only open the games: the QR code on each game sends the phone to it.

### Deploy or update

```sh
node scripts/deploy-web.mjs                    # all three, controller first
node scripts/deploy-web.mjs haunted-survival   # just one
```

The script builds each app with the addresses it needs, then deploys it:

| Variable | Used by | Value |
| --- | --- | --- |
| `VITE_RELAY_URL` | controller, haunted-survival, midnight-wrap | `wss://motionflow-relay-562529372315.asia-south1.run.app` |
| `VITE_CONTROLLER_URL` | haunted-survival, midnight-wrap | `https://motionflow-controller-562529372315.asia-south1.run.app/` |

Cloud Run gives every service the address `https://<service>-<project number>.<region>.run.app`, so the script knows the controller's address before it exists. Override the defaults with `GCP_PROJECT`, `GCP_REGION`, `GCP_PROJECT_NUMBER` or `RELAY_URL`.

The static services scale from 0 to 3 instances. They hold no state, so several instances are fine.

### Allowed origins

The relay only accepts connections from the three pages above:

```sh
gcloud run services update motionflow-relay --project insight-live-app --region asia-south1 \
  --update-env-vars="^@^ALLOWED_ORIGINS=https://motionflow-controller-562529372315.asia-south1.run.app,https://haunted-survival-562529372315.asia-south1.run.app,https://midnight-wrap-562529372315.asia-south1.run.app"
```

The `^@^` prefix makes `@` the separator, so the commas stay inside the one value. Add an origin here when you deploy a new app or a custom domain, or the relay answers it with HTTP 403.

## Model sizes

The zombie game downloads its 3D models when it opens, and the real zombies only appear once the zombie models are in (a START pressed earlier waits for them). The Meshy files came with 2048 px textures and added up to 69 MB, which took minutes on a slow connection. Their textures were re-encoded to 1024 px (zombies and guns) and 512 px (scenery), which brings the game to 8.7 MB with the geometry, skins and animations unchanged. The original files are in `apps/haunted-survival/models-original/`, outside `public/`, so they are not deployed. Shrink any new Meshy model the same way before adding it to `public/models/`.
