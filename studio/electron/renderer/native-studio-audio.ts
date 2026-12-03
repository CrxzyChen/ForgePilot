import { NativeStudioAudioSession } from './native-studio-audio-session.ts';
import {
  NativeStudioAudioOutput,
  webAudioDevice,
} from './native-audio-output.ts';
import { NativeStudioAudioOutputV2 } from './native-audio-output-v2.ts';
import {
  decodeWebAudioV2,
  webAudioBackendV2,
} from './native-audio-web-device-v2.ts';
import type { RuntimeAssetReference } from '../../contracts/runtime-session-protocol.ts';
import { NativeAudioPcmCache } from './native-audio-pcm-cache.ts';

const resourceLoader =
  (root: string) => async (resource: RuntimeAssetReference) => {
    const result = await window.aiGameStudio.workspace.nativeAudioResource(
      resource.projectPath,
      resource.derivedHash ?? resource.sourceHash,
      root,
    );
    if (!result.ok) throw Error(result.error.message);
    return result.value;
  };

// Keep failed retirement owned across Workbench unmounts and StrictMode leases.
const pcmCache = new NativeAudioPcmCache(decodeWebAudioV2);
export const nativeStudioAudio = new NativeStudioAudioSession({
  selectProject: root => pcmCache.selectProject(root),
  legacy: (root, report) =>
    new NativeStudioAudioOutput(resourceLoader(root), webAudioDevice(), report),
  output: (root, report) =>
    new NativeStudioAudioOutputV2(
      resourceLoader(root),
      pcmCache.forProject(root),
      report,
    ),
  backend: () => webAudioBackendV2(),
});
