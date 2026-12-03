import { NativeAudioProjectionV2 } from './native-audio-projection-v2.ts';
import type { NativeRenderProjectionFactories } from '../contracts/native-render-project.ts';
import { NativeWorldProjection } from './native-world-projection.ts';
import { NativeRenderProjection } from './native-render-projection.ts';
import { NativeAudioProjection } from './native-audio-projection.ts';
import { NativeUiStateProjection } from './native-ui-state-projection.ts';
import { NativeControllerRenderProjection } from './native-controller-render-projection.ts';

export const sessionProjectionFactories: NativeRenderProjectionFactories = {
  controllerRender: (scene, world, resources, rendering, catalog, bindings, attachments) =>
    new NativeControllerRenderProjection(scene, world, resources, rendering, catalog, bindings, undefined, attachments),
  preparedWorld: (initial, selection) =>
    NativeWorldProjection.fromPreparedDefinition(initial, selection),
  transferredWorld: (checkpoint, selection) =>
    NativeWorldProjection.fromTransferredCheckpoint(checkpoint, selection),
  render: (scene, world, resources) =>
    new NativeRenderProjection(scene, world, resources),
  selectedRender: (scene, world, resources, rendering) =>
    new NativeRenderProjection(scene, world, resources, rendering),
  audio: (world, source, resources) =>
    (source?.version === 'native-audio-controls/2' || (source?.version === 'native-audio-controls/3' || source?.version === 'native-audio-controls/4')) ? new NativeAudioProjectionV2(world, source, resources) : new NativeAudioProjection(world, source, resources),
  uiState: (world, documents) => new NativeUiStateProjection(world, documents),
};
