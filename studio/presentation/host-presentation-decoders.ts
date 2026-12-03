import type { HostPresentationDecoders } from '../contracts/host-presentation.ts';
import { NativeRenderDecoder } from './native-render-bridge.ts';
import { NativeAudioDeliveryDecoder } from './native-audio-delivery-bridge.ts';
import { NativeUiStateDecoder } from './native-ui-state-bridge.ts';

export function createHostPresentationDecoders(): HostPresentationDecoders {
  return {
    render: new NativeRenderDecoder('native-worker-transfer/1'),
    audio: new NativeAudioDeliveryDecoder(),
    uiState: new NativeUiStateDecoder(),
  };
}
