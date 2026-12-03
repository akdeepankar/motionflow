import type { PairingParams } from "@motionflow/protocol";
import { ControllerView } from "./ControllerView";
import { useControllerClient } from "./useControllerClient";

export interface AppProps {
  pairing: PairingParams;
  relayUrl: string;
  deviceId: string;
}

export function App({ pairing, relayUrl, deviceId }: AppProps) {
  const c = useControllerClient({ relayUrl, deviceId, ...pairing });
  return (
    <ControllerView
      status={c.status}
      errorCode={c.errorCode}
      onFire={c.fire}
      onRetry={c.retry}
      layout={c.layout}
      radarPoints={c.radarPoints}
      effects={c.effects}
      onComponentEvent={c.onComponentEvent}
      motionView={c.motionView}
      onEnableMotion={c.enableMotion}
      showAudioPrompt={c.showAudioPrompt}
      audioUnlocked={c.audioUnlocked}
      onEnableAudio={c.enableAudio}
      feedbackEnabled={c.feedbackEnabled}
      onFeedbackChange={c.setFeedbackEnabled}
    />
  );
}
