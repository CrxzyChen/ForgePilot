import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import type { NativeAudioSource } from '../contracts/compiled-project.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { createHash } from 'node:crypto';
import sourceSchema from '../../schemas/native-audio-source.schema.json' with { type: 'json' };
import voiceSchema from '../../schemas/native-audio-voice-component.json' with { type: 'json' };
import { ProjectError } from '../contracts/project.ts';
import type { NativeOpenCommand } from '../contracts/compiled-project.ts';
import type { RuntimeAssetReference } from '../contracts/runtime-session-protocol.ts';
import { nativeAudioWaveMetadata } from './native-audio-wave.ts';
const validate = deferredSchemaValidator(() => new Ajv2020({ allErrors: true, strict: true }).compile(
  sourceSchema,
));
function fail(message: string): never {
  throw new ProjectError('NATIVE_AUDIO_INVALID', message);
}
export function nativeAudioSelection(value: unknown, version: unknown) {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value))
    fail('Expected explicit audio selection.');
  const selection = value as Record<string, unknown>;
  if (
    typeof version !== 'string' ||
    !['game-project/6', 'game-project/7', 'game-project/8', 'game-project/9', 'game-project/10'].includes(version) ||
    !(version === 'game-project/10' ? ['native-scene-audio/2','native-scene-audio/3','native-scene-audio/4'] : ['native-scene-audio/1']).includes(String(selection.version)) ||
    Object.keys(selection).some((k) => !['version', 'source'].includes(k)) ||
    typeof selection.source !== 'string' ||
    selection.source.length > 256 ||
    !selection.source.endsWith('.json') ||
    /[\\:\p{Cc}]/u.test(selection.source) ||
    selection.source
      .split('/')
      .some((part) => !part || part === '../runtime' || part === '..')
  )
    fail(
      'Audio requires native-scene-audio/1 in project6–9, or audio2 in project10, and a portable JSON source path.',
    );
  return { version: selection.version as 'native-scene-audio/1' | 'native-scene-audio/2' | 'native-scene-audio/3' | 'native-scene-audio/4', source: selection.source };
}
export function compileNativeAudio(
  value: unknown,
  components: NativeOpenCommand['components'],
  resources: readonly RuntimeAssetReference[],
  read: (path: string, limit: number) => Buffer,
): NativeAudioSource {
  if (!validate.validate(value)) fail(JSON.stringify(validate.validate.errors));
  const source = value as Omit<NativeAudioSource, 'version' | 'clips'> & {
    version: 'native-audio-bindings/1';
  };
  if (new Set(source.buses).size !== source.buses.length)
    fail('Duplicate audio bus.');
  const metadata = new Map<string, { sample_rate: number; frames: number }>();
  const clips: NativeAudioSource['clips'] = [];
  let decodedBytes = 0;
  for (const resource of resources.filter((r) => r.kind === 'audio')) {
    const expected = resource.derivedHash ?? resource.sourceHash;
    const key = JSON.stringify([resource.projectPath, expected]);
    let parsed = metadata.get(key);
    if (!parsed) {
      const bytes = read(resource.projectPath, 25 * 1024 * 1024);
      if (createHash('sha256').update(bytes).digest('hex') !== expected)
        fail(`Audio content changed: ${resource.id}`);
      const wave = nativeAudioWaveMetadata(bytes);
      decodedBytes += wave.decodedBytes;
      if (decodedBytes > 256 * 1024 * 1024)
        fail('Audio decoded output budget exceeded.');
      parsed = { sample_rate: wave.sampleRate, frames: wave.frames };
      metadata.set(key, parsed);
    }
    clips.push({ id: resource.id, ...parsed });
  }
  if (!clips.length) fail('Audio selection requires declared WAV resources.');
  validateNativeAudioVoices(source, components, clips);
  return {
    version: 'native-audio-controls/1',
    clips,
    buses: source.buses,
    voices: source.voices,
  };
}
/** Shared original ten-field/clock-zero admission; audio2 changes bindings,
 * not voice clock semantics. */
export function validateNativeAudioVoices(
  source: Pick<NativeAudioSource, 'buses' | 'voices'>,
  components: NativeOpenCommand['components'],
  clips: NativeAudioSource['clips'],
) {
  const byClip = new Map(clips.map((clip) => [clip.id, clip]));
  const voices = new Map(
    components
      .filter(([, c]) => c.component_type === 'audio:voice')
      .map(([key, component]) => [JSON.stringify(key), component]),
  );
  const ids = new Set<string>(),
    keys = new Set<string>();
  if (voices.size !== source.voices.length)
    fail('Voice binding set differs from scene.');
  const fields = new Set(voiceSchema.fields.map((field) => field.name));
  for (const binding of source.voices) {
    const key = JSON.stringify({
      object: binding.key.object,
      component: binding.key.component,
    });
    const component = voices.get(key);
    const data = component?.value;
    if (
      ids.has(binding.id) ||
      keys.has(key) ||
      !component ||
      component.enabled === false ||
      !data ||
      Object.keys(data).length !== fields.size ||
      Object.keys(data).some((field) => !fields.has(field)) ||
      data.schemaVersion !== 'native-audio-voice/1' ||
      data.voiceId !== binding.id ||
      typeof data.clipId !== 'string' ||
      !byClip.has(data.clipId) ||
      typeof data.busId !== 'string' ||
      !source.buses.includes(data.busId) ||
      data.anchorTick !== 0 ||
      data.positionUnits !== 0 ||
      data.playSequence !== 0 ||
      typeof data.playing !== 'boolean' ||
      typeof data.loop !== 'boolean' ||
      typeof data.volume !== 'number' ||
      !Number.isFinite(data.volume) ||
      data.volume < 0 ||
      data.volume > 1
    )
      fail(
        'Invalid or duplicate initial voice; authored clocks start at Tick zero.',
      );
    ids.add(binding.id);
    keys.add(key);
  }
}
export function installAudioSchema(registry: Record<string, unknown>) {
  const components = registry.components;
  if (
    !Array.isArray(components) ||
    components.some((c) => c?.type === 'audio:voice')
  )
    fail('Project cannot override the engine audio voice schema.');
  return {
    ...registry,
    components: [...components, structuredClone(voiceSchema)],
  };
}
