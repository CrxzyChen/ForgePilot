import type { NativeAudioDeliveryPatch, NativeAudioDeliveryPayload } from './native-audio-delivery.ts';
import type { NativeUiStatePatch, NativeUiStateFields, Journal, Identity } from './session-data.ts';
import type { NativeWorkerRenderDelivery } from './native-worker-render-delivery.ts';
import type { RuntimeRenderSnapshot } from './runtime-session-protocol.ts';
import type { SessionObservation, RenderProjectionDiagnostic, RenderProjectionWork } from './session-projection-ports.ts';

export type NativeHostPresentation = {
  uiState?: NativeUiStatePatch | null;
  uiStateWork?: { sentNodes: number };
  identity: SessionObservation;
  render?: NativeWorkerRenderDelivery | null;
  audio?: NativeAudioDeliveryPatch | null;
  audioWork?: { comparedVoices: number; sentVoices: number } | { comparedRows: number; sentRows: number };
  diagnostic: RenderProjectionDiagnostic | undefined;
  work: RenderProjectionWork;
};
export type HostPresentationDecoders = {
  render: {
    readonly payload: RuntimeRenderSnapshot['payload'] | undefined;
    apply(patch: NativeWorkerRenderDelivery | null | undefined, identity?: Identity): void;
  };
  audio: {
    readonly payload: NativeAudioDeliveryPayload | undefined;
    clear(): void;
    apply(patch: NativeAudioDeliveryPatch | null | undefined, identity: Identity): void;
  };
  uiState: {
    clear(): void;
    snapshot(
      document: string,
    ):
      | ReadonlyArray<Readonly<{ node: string; fields: NativeUiStateFields }>>
      | undefined;
    drain(): Journal | undefined;
    accept(
      patch: NativeUiStatePatch | null | undefined,
      identity: Identity,
    ): void;
  };
};
export type HostSaveReceipt = {
  version: 'native-save-receipt/1';
  status: 'saved';
  slot: string;
  tick: number;
  sha256: string;
};
export type HostLoadReceipt =
  | {
      version: 'native-save-receipt/1';
      status: 'loaded';
      slot: string;
      tick: number;
      sha256: string;
    }
  | {
      version: 'native-save-receipt/1';
      status: 'missing';
      slot: string;
      tick: number;
    };
