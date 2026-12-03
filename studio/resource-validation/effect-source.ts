import type {
  EffectSource,
  EffectVec3,
  EffectResourceDependency,
} from '../contracts/effect-source.ts';
import { EFFECT_SOURCE_LIMITS } from '../contracts/effect-source.ts';
import { ProjectError } from '../contracts/project.ts';
import { parseBurst3D } from './native-burst3d.ts';
import { selectedParticleMedium } from './native-particle-medium.ts';
import { validateNativePointLightAuthoring } from './native-render-policy.ts';
import { validateNativeAudio2Authoring } from './native-audio-v2.ts';

function fail(message: string, code = 'EFFECT_SOURCE_INVALID'): never {
  throw new ProjectError(code, message);
}
function record(
  value: unknown,
  required: readonly string[],
  optional: readonly string[] = [],
): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    required.some((key) => !Object.hasOwn(value, key)) ||
    Object.keys(value).some(
      (key) => !required.includes(key) && !optional.includes(key),
    )
  )
    fail('Effect source fields do not match effect-source/1.');
  return value as Record<string, unknown>;
}
function number(value: unknown, minimum: number, maximum: number): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    !Number.isFinite(Math.fround(value)) ||
    value < minimum ||
    value > maximum
  )
    fail('Expected a bounded finite effect number.');
  return value;
}
function integer(value: unknown, minimum: number, maximum: number): number {
  const parsed = number(value, minimum, maximum);
  if (!Number.isSafeInteger(parsed))
    fail('Effect Tick and count values must be integers.');
  return parsed;
}
function semantic(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length > 160 ||
    !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/.test(value)
  )
    fail('Expected an effect semantic identity.');
  return value;
}
function vector(value: unknown, minimum: number, maximum: number): EffectVec3 {
  const v = record(value, ['x', 'y', 'z']);
  return {
    x: number(v.x, minimum, maximum),
    y: number(v.y, minimum, maximum),
    z: number(v.z, minimum, maximum),
  };
}
function list(value: unknown, minimum: number, maximum: number): unknown[] {
  if (!Array.isArray(value) || value.length < minimum || value.length > maximum)
    fail(
      'Effect cue count exceeds the selected bounded source contract.',
      'EFFECT_SOURCE_LIMIT',
    );
  return value;
}

/** No filesystem, execution state, resource decoding or capability installation. */
export function parseEffectSource(text: string): EffectSource {
  if (typeof text !== 'string') fail('Expected an effect source JSON string.');
  if (Buffer.byteLength(text, 'utf8') > EFFECT_SOURCE_LIMITS.bytes)
    fail('Effect source exceeds 256 KiB.', 'EFFECT_SOURCE_LIMIT');
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return fail('Effect source is not valid JSON.');
  }
  const source = record(value, [
    'version',
    'effectId',
    'name',
    'ticksPerSecond',
    'durationTicks',
    'layers',
    'audio',
    'lights',
    'preview',
  ]);
  if (source.version !== 'effect-source/1' || source.ticksPerSecond !== 60)
    fail('Expected effect-source/1 with an explicit 60 Hz Tick timebase.');
  const effectId = semantic(source.effectId);
  if (
    typeof source.name !== 'string' ||
    !source.name.trim() ||
    source.name.length > 256
  )
    fail('Expected a nonempty effect name of at most 256 characters.');
  const durationTicks = integer(
    source.durationTicks,
    1,
    EFFECT_SOURCE_LIMITS.durationTicks,
  );
  const identities = new Set<string>();
  const cue = (row: Record<string, unknown>) => {
    const id = semantic(row.id);
    if (identities.has(id))
      fail('Effect cue identities must be unique across all cue types.');
    identities.add(id);
    return {
      id,
      delayTicks: integer(row.delayTicks, 0, EFFECT_SOURCE_LIMITS.delayTicks),
    };
  };
  let particles = 0;
  const layers = list(source.layers, 1, EFFECT_SOURCE_LIMITS.layers).map(
    (value) => {
      const row = record(
        value,
        [
          'id',
          'delayTicks',
          'meshResourceId',
          'offset',
          'rotation',
          'scale',
          'orientToNormal',
          'burst',
        ],
        ['medium'],
      );
      const timing = cue(row);
      const meshResourceId = semantic(row.meshResourceId);
      const offset = vector(row.offset, -1_000_000, 1_000_000);
      const rotation = vector(row.rotation, -360_000, 360_000);
      const scale = vector(row.scale, 2 ** -126, 1_000_000);
      if (typeof row.orientToNormal !== 'boolean')
        fail('Effect orientation must be explicit.');
      // Preserve original capability errors before checking the template-only sentinels.
      const burst = parseBurst3D(row.burst);
      if (
        burst.startTick !== -1 ||
        burst.seed !== 0 ||
        burst.delayTicks !== 0 ||
        burst.worldSpace ||
        !burst.detachOnTrigger ||
        [burst.origin.x, burst.origin.y, burst.origin.z].some((n) => n !== 0)
      )
        fail(
          'Effect burst templates require inactive independent trigger sentinels and cue-owned delay.',
        );
      particles += burst.count * burst.maxBursts;
      if (particles > EFFECT_SOURCE_LIMITS.reservedParticles)
        fail(
          'Effect definition reserves more than 256 particles.',
          'EFFECT_SOURCE_LIMIT',
        );
      if (timing.delayTicks + burst.durationTicks > durationTicks)
        fail('Effect duration must cover every particle layer.');
      if (
        Object.hasOwn(row, 'medium') &&
        (!row.medium ||
          typeof row.medium !== 'object' ||
          Array.isArray(row.medium))
      )
        fail(
          'Particle medium must be an authored record.',
          'NATIVE_PARTICLE_MEDIUM_INVALID',
        );
      const medium = Object.hasOwn(row, 'medium')
        ? selectedParticleMedium({
            components: [
              {
                id: 'effect:mesh',
                type: 'render:mesh3d',
                enabled: true,
                data: { mesh: meshResourceId },
              },
              {
                id: 'effect:burst',
                type: 'render:burst3d',
                enabled: true,
                data: { ...burst },
              },
              {
                id: 'effect:medium',
                type: 'render:particle-medium',
                enabled: true,
                data: row.medium as Record<string, unknown>,
              },
            ],
          })
        : undefined;
      return {
        ...timing,
        meshResourceId,
        offset,
        rotation,
        scale,
        orientToNormal: row.orientToNormal,
        burst,
        ...(medium ? { medium } : {}),
      };
    },
  );
  const audio = list(source.audio, 0, EFFECT_SOURCE_LIMITS.audio).map(
    (value) => {
      const row = record(value, [
        'id',
        'delayTicks',
        'clipResourceId',
        'volume',
        'referenceDistance',
        'maximumDistance',
      ]);
      const timing = cue(row),
        clipResourceId = semantic(row.clipResourceId);
      const volume = number(row.volume, 0, 1);
      validateNativeAudio2Authoring('audio:emitter', {
        schemaVersion: 'native-audio-emitter/1',
        position: { x: 0, y: 0, z: 0 },
        referenceDistance: row.referenceDistance,
        maximumDistance: row.maximumDistance,
      });
      if (timing.delayTicks >= durationTicks)
        fail('Effect duration must leave time for its audio cue.');
      return {
        ...timing,
        clipResourceId,
        volume,
        referenceDistance: row.referenceDistance as number,
        maximumDistance: row.maximumDistance as number,
      };
    },
  );
  const lights = list(source.lights, 0, EFFECT_SOURCE_LIMITS.lights).map(
    (value) => {
      const row = record(value, [
        'id',
        'delayTicks',
        'durationTicks',
        'offset',
        'light',
        'intensityCurve',
      ]);
      const timing = cue(row),
        length = integer(
          row.durationTicks,
          1,
          EFFECT_SOURCE_LIMITS.durationTicks,
        );
      const offset = vector(row.offset, -1_000_000, 1_000_000);
      const light = record(row.light, ['color', 'intensity', 'radius']);
      validateNativePointLightAuthoring('render:point-light', light);
      const intensityCurve = vector(row.intensityCurve, 0, 1);
      if (intensityCurve.z !== 0 || timing.delayTicks + length > durationTicks)
        fail(
          'Light cue must finish within the effect duration with zero final intensity.',
        );
      return {
        ...timing,
        durationTicks: length,
        offset,
        light: {
          color: light.color as string,
          intensity: light.intensity as number,
          radius: light.radius as number,
        },
        intensityCurve,
      };
    },
  );
  const preview = record(source.preview, ['sampleTicks']);
  let previous = -1;
  const sampleTicks = list(
    preview.sampleTicks,
    1,
    EFFECT_SOURCE_LIMITS.samples,
  ).map((value) => {
    const tick = integer(value, 0, durationTicks);
    if (tick <= previous)
      fail('Effect preview sample Ticks must be strictly increasing.');
    previous = tick;
    return tick;
  });
  const result: EffectSource = {
    version: 'effect-source/1',
    effectId,
    name: source.name,
    ticksPerSecond: 60,
    durationTicks,
    layers,
    audio,
    lights,
    preview: { sampleTicks },
  };
  effectResourceDependencies(result);
  return result;
}

/** Only typed root edges. Materials and images remain the mesh publication's closure. */
export function effectResourceDependencies(
  source: EffectSource,
): EffectResourceDependency[] {
  const result = new Map<string, 'mesh' | 'audio'>();
  const add = (id: string, kind: 'mesh' | 'audio') => {
    semantic(id);
    const previous = result.get(id);
    if (previous && previous !== kind)
      fail(
        'An effect resource identity cannot be both mesh and audio.',
        'EFFECT_SOURCE_DEPENDENCY_CONFLICT',
      );
    result.set(id, kind);
  };
  for (const layer of source.layers) add(layer.meshResourceId, 'mesh');
  for (const cue of source.audio) add(cue.clipResourceId, 'audio');
  return [...result].map(([id, kind]) => ({ id, kind }));
}

/** Input metadata must come from the existing complete WAV admission, not a filename. */
export function validateEffectAudioDurations(
  source: EffectSource,
  clips: ReadonlyMap<string, { sampleRate: number; frames: number }>,
): void {
  for (const cue of source.audio) {
    const clip = clips.get(cue.clipResourceId);
    if (
      !clip ||
      !Number.isSafeInteger(clip.sampleRate) ||
      clip.sampleRate < 8000 ||
      clip.sampleRate > 192000 ||
      !Number.isSafeInteger(clip.frames) ||
      clip.frames < 1 ||
      clip.frames > clip.sampleRate * 601
    )
      fail(
        'Effect audio requires admitted nonempty WAV metadata for every cue.',
        'EFFECT_SOURCE_AUDIO_INVALID',
      );
    // Cross multiplication is exact for these integer bounds; one extra PCM frame must fail.
    if (
      clip.frames * 60 >
      (source.durationTicks - cue.delayTicks) * clip.sampleRate
    )
      fail(
        'Effect duration does not cover the complete audio cue.',
        'EFFECT_SOURCE_AUDIO_INVALID',
      );
  }
}
