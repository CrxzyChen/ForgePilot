import { resourcePreparationOwners, type NativeResourcePreparationCostObserver } from './native-resource-preparation-cost.ts';
import audioBusSchema from '../../schemas/native-audio-bus-component.json' with { type: 'json' };
import audioListenerSchema from '../../schemas/native-audio-listener-component.json' with { type: 'json' };
import audioEmitterSchema from '../../schemas/native-audio-emitter-component.json' with { type: 'json' };
import { installAudioSchema } from './native-audio.ts';
import { createHash } from 'node:crypto';
import type { Key, NativeOpenCommand } from '../contracts/compiled-project.ts';
import type { NativeAudioSourceV2 } from '../contracts/native-audio-v2.ts';
import type { RuntimeAssetReference } from '../contracts/runtime-session-protocol.ts';
import { ProjectError } from '../contracts/project.ts';
import {
  validNativeAudioBindingsV2,
  validNativeAudioBusV2,
  validNativeAudioListenerV2,
  validNativeAudioEmitterV2,
} from '../resource-validation/native-audio-v2.ts';
import { validateNativeAudioVoices } from './native-audio.ts';
import {
  decodeNativeAudioWave,
  nativeAudioWaveMetadata,
} from './native-audio-wave.ts';

const token = (key: Key) => JSON.stringify([key.object, key.component]);
function fail(message: string): never {
  throw new ProjectError('NATIVE_AUDIO_INVALID', message);
}

/** Cold controls2 compiler selected by Project10. Runtime and each output host
 * independently admit their source, committed state and resource boundaries. */
export function compileNativeAudioV2(
  value: unknown,
  components: NativeOpenCommand['components'],
  resources: readonly RuntimeAssetReference[],
  read: (path: string, limit: number) => Buffer,
  preparationCost?: NativeResourcePreparationCostObserver,
): NativeAudioSourceV2 {
  if (!validNativeAudioBindingsV2(value))
    fail('Expected exact native-audio-bindings/2.');
  const byKey = new Map<string, NativeOpenCommand['components'][number][1]>();
  for (const [key, component] of components) {
    const id = token(key);
    if (byKey.has(id)) fail('Duplicate scene component key.');
    byKey.set(id, component);
  }
  const bound = (key: Key, type: string) => {
    const component = byKey.get(token(key));
    if (
      !component ||
      component.enabled === false ||
      component.component_type !== type
    )
      fail(`Missing, disabled or mismatched ${type} binding.`);
    return component.value;
  };
  const buses = new Set<string>(),
    busKeys = new Set<string>();
  for (const binding of value.buses) {
    const state = bound(binding.key, 'audio:bus');
    if (
      buses.has(binding.id) ||
      busKeys.has(token(binding.key)) ||
      !validNativeAudioBusV2(state) ||
      state.busId !== binding.id
    )
      fail('Invalid or duplicate audio bus binding.');
    buses.add(binding.id);
    busKeys.add(token(binding.key));
  }
  if (!buses.has('bus:master')) fail('Exactly one bus:master is required.');
  if (!validNativeAudioListenerV2(bound(value.listener, 'audio:listener')))
    fail('Invalid audio listener.');
  const emitterKeys = new Set<string>();
  for (const voice of value.voices) {
    if (voice.emitter !== null && !emitterKeys.has(token(voice.emitter))) {
      if (!validNativeAudioEmitterV2(bound(voice.emitter, 'audio:emitter')))
        fail('Invalid audio emitter or distance interval.');
      emitterKeys.add(token(voice.emitter));
    }
  }

  const audioResources = resources.filter((r) => r.kind === 'audio');
  if (!audioResources.length || audioResources.length > 1024)
    fail('Audio requires 1–1024 declared WAV clips.');
  const owners = preparationCost ? resourcePreparationOwners(audioResources, r => r.derivedHash ?? r.sourceHash) : undefined;
  const ids = new Set<string>();
  const paths = new Map<string, string>();
  // Every distinct physical path is hash-verified; aliases of admitted content
  // share one decode. Both caches die with this compilation, retaining no PCM.
  const content = new Map<
    string,
    Omit<NativeAudioSourceV2['clips'][number], 'id'>
  >();
  const clips: NativeAudioSourceV2['clips'] = [];
  let decodedBytes = 0;
  for (const resource of audioResources) {
    const expected = resource.derivedHash ?? resource.sourceHash;
    if (
      !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(resource.id) ||
      Buffer.byteLength(resource.id) > 256 ||
      ids.has(resource.id) ||
      !/^[a-f0-9]{64}$/u.test(expected)
    )
      fail('Invalid or duplicate clip identity/hash.');
    ids.add(resource.id);
    let parsed = content.get(expected);
    if (!paths.has(resource.projectPath)) {
      const bytes = read(resource.projectPath, 25 * 1024 * 1024);
      if (createHash('sha256').update(bytes).digest('hex') !== expected)
        fail(`Audio content changed: ${resource.id}`);
      if (!parsed) {
        const header = nativeAudioWaveMetadata(bytes);
        const decode = () => decodeNativeAudioWave(bytes, 256 * 1024 * 1024 - decodedBytes);
        const decoded = preparationCost ? preparationCost.measure({
          phase: 'audio-pcm-decode', inputPath: resource.projectPath, inputBytes: bytes.length,
          references: owners!.get(expected)!,
        }, decode, value => ({ outputBytes: value.samples.byteLength, elementCount: value.samples.length })) : decode();
        if (
          decoded.sampleRate !== header.sampleRate ||
          decoded.channels !== header.channels ||
          decoded.frames !== header.frames ||
          decoded.decodedBytes !== header.decodedBytes ||
          decoded.samples.length !== header.frames * header.channels
        )
          fail('Decoded PCM differs from header metadata.');
        decodedBytes += decoded.decodedBytes;
        parsed = {
          sha256: expected,
          sample_rate: decoded.sampleRate,
          channels: decoded.channels,
          frames: decoded.frames,
          decodedBytes: decoded.decodedBytes,
        };
        content.set(expected, parsed);
      }
      paths.set(resource.projectPath, expected);
    } else if (paths.get(resource.projectPath) !== expected) {
      fail('Conflicting hashes for one audio path.');
    }
    if (!parsed) fail('Audio content not decoded.');
    clips.push({ id: resource.id, ...parsed });
  }
  validateNativeAudioVoices(
    { buses: [...buses], voices: value.voices },
    components,
    clips,
  );
  return {
    version: 'native-audio-controls/2',
    clips,
    buses: structuredClone(value.buses),
    listener: structuredClone(value.listener),
    voices: structuredClone(value.voices),
  };
}

/** Selected source2 engine descriptors; registration alone does not admit a project or host. */
export function installAudioSchemaV2(registry: Record<string, unknown>) {
  const components = registry.components;
  if (
    !Array.isArray(components) ||
    components.some((c) =>
      ['audio:voice', 'audio:bus', 'audio:listener', 'audio:emitter'].includes(
        c?.type,
      ),
    )
  )
    throw new ProjectError(
      'NATIVE_AUDIO_V2_INVALID',
      'Project cannot override engine audio2 component schemas.',
    );
  const installed = installAudioSchema(registry);
  return {
    ...installed,
    components: [
      ...installed.components,
      structuredClone(audioBusSchema),
      structuredClone(audioListenerSchema),
      structuredClone(audioEmitterSchema),
    ],
  };
}
