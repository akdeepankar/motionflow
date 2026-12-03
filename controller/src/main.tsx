import { getOrCreateDeviceId } from "@motionflow/core/controller";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { MissingPairing } from "./ControllerView";
import { resolveRelayUrl, takePairingParams } from "./pairing";

const root = createRoot(document.getElementById("root")!);
// Read and strip the fragment first, before anything else can leak it.
const pairing = takePairingParams(window.location, window.history);

if (!pairing) {
  root.render(<MissingPairing />);
} else {
  const relayUrl = resolveRelayUrl(import.meta.env, window.location);
  root.render(<App pairing={pairing} relayUrl={relayUrl} deviceId={getOrCreateDeviceId(window.localStorage)} />);
}
