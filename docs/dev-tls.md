# Dev TLS for phones

Phone browsers expect HTTPS for pages that open WebSockets and, in later phases, read sensors. For local development MotionFlow creates its own certificate authority (CA) and a server certificate signed by it. You install the CA on your phone once.

## Create the certificates

Prerequisite: `openssl` on your `PATH`.

```sh
pnpm certs
```

This writes four files to `.certs/` (ignored by git): `ca.pem` (the CA, public), `ca-key.pem` (CA private key), `server.pem` and `server-key.pem`. The server certificate lists `localhost`, `127.0.0.1` and your LAN IPv4 address as subject alternative names, is for server authentication only, and is valid for 825 days (the longest iOS accepts). Run `pnpm certs` again if your LAN address changes.

Then start the stack with `pnpm dev`. When `.certs/` exists, the relay, controller app and demo page all use TLS (`DEV_TLS` unset). `DEV_TLS=1` makes the launcher fail if a file is missing, and `DEV_TLS=0` turns TLS off.

Only install `ca.pem` on your own test devices. Never share `ca-key.pem`. Remove the CA from the phone when you are done.

## iOS

1. Get `.certs/ca.pem` onto the phone, for example with AirDrop or by emailing it to yourself. Safari offers to download a configuration profile.
2. Open Settings. Tap "Profile Downloaded" near the top, then Install, and confirm with your passcode.
3. Open Settings, General, About, Certificate Trust Settings. Under "Enable full trust for root certificates", switch on "MotionFlow Dev CA".
4. Verify: open the controller URL printed by `pnpm dev` (`https://<LAN address>:5173/`) in Safari. The page loads with no warning and the address bar shows a lock icon. If Safari shows "This Connection Is Not Private", the CA is not trusted yet, or the address is not in the certificate.

## Android

1. Copy `.certs/ca.pem` to the phone (USB, cloud drive or email).
2. Open Settings, Security (or "Security and privacy"), More security settings, Encryption and credentials, Install a certificate, CA certificate. Confirm the warning and pick the file. Menu names differ between vendors; searching Settings for "CA certificate" finds it.
3. Verify: open `https://<LAN address>:5173/` in Chrome. The page loads with no warning and shows a lock icon. Chrome on Android trusts user-installed CAs for browsing. If you see "Your connection is not private", the CA install did not complete or the address differs from the certificate's.

## Verify without a phone

```sh
curl --cacert .certs/ca.pem https://localhost:8787/health
```

This should print `{"activeSessions":0}` with no certificate error.

## Alternative: mkcert

[mkcert](https://github.com/FiloSottile/mkcert) creates a trusted local CA for you.

```sh
mkcert -install
mkcert -cert-file .certs/server.pem -key-file .certs/server-key.pem localhost 127.0.0.1 <your LAN address>
```

Install the CA from `mkcert -CAROOT` (file `rootCA.pem`) on the phone with the steps above. The launcher only needs `.certs/server.pem` and `.certs/server-key.pem`.
