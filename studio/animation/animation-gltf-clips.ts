import { createHash } from 'node:crypto';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { readAnimationGltfAccessor } from './animation-gltf-accessor.ts';
import type { AnimationMorphSet } from './animation-morph.ts';
import type { AnimationClip, AnimationKey, AnimationTrack } from '../contracts/animation-source.ts';

/** Internal adapter: source indices resolve through an explicit semantic identity map. */
export function readAnimationGltfClips(input: {
  document: Record<string, unknown>;
  buffers: readonly Uint8Array[];
  ticksPerSecond: number;
  clipIds: ReadonlyMap<number, string>;
  nodeTargets: ReadonlyMap<number, readonly AnimationTrack['target'][]>;
  /** Already decoded and validated weight channels, keyed by internal node index. */
  morphTracks?: ReadonlyMap<number, AnimationMorphSet['tracks']>;
}): { clips: AnimationClip[]; conversions: string[] } {
  const { document, buffers, ticksPerSecond, clipIds, nodeTargets } = input;
  const fail = (path: string, message: string): never => {
    throw new ModelDocumentError('ANIMATION_GLTF_CLIP_INVALID', path, message);
  };
  const object = (value: unknown, path: string): Record<string, unknown> => {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      return fail(path, 'Expected an object.');
    const record = value as Record<string, unknown>;
    if (record.extensions !== undefined)
      fail(
        `${path}/extensions`,
        'Animation extensions require a supported conversion.',
      );
    return record;
  };
  const table = (value: unknown, path: string, max: number): unknown[] => {
    if (!Array.isArray(value) || !value.length || value.length > max)
      return fail(path, 'Missing, empty or oversized table.');
    return value;
  };
  const semantic = /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u;
  const identity = (value: unknown, path: string): string => {
    if (
      typeof value !== 'string' ||
      value.length > 160 ||
      !semantic.test(value)
    )
      return fail(path, 'Missing or invalid semantic identity.');
    return value;
  };
  const makeId = (kind: string, parts: unknown[]) =>
    `${kind}:${createHash('sha256').update(JSON.stringify(parts)).digest('hex')}`;
  if (
    !Number.isSafeInteger(ticksPerSecond) ||
    ticksPerSecond < 1 ||
    ticksPerSecond > 48000
  )
    fail('/ticksPerSecond', 'Expected an integer tick rate in [1, 48000].');
  if (document.animations === undefined) return { clips: [], conversions: [] };
  const animations = table(document.animations, '/animations', 1024);
  const nodes = table(document.nodes, '/nodes', 4096);
  const conversions: string[] = [];
  let totalKeys = 0;
  const usedClipIds = new Set<string>();
  const clips = animations.map((value, animationIndex): AnimationClip => {
    const path = `/animations/${animationIndex}`;
    const animation = object(value, path);
    const id = identity(clipIds.get(animationIndex), `${path}/identity`);
    if (usedClipIds.has(id))
      fail(`${path}/identity`, 'Duplicate clip identity.');
    usedClipIds.add(id);
    const samplers = table(animation.samplers, `${path}/samplers`, 4096);
    const channels = table(animation.channels, `${path}/channels`, 4096);
    const tracks: AnimationTrack[] = [];
    const usedTargets = new Set<string>();
    const usedSourceTargets = new Set<string>();
    let durationTicks = 0;
    let hasMorph = false;
    channels.forEach((channelValue, channelIndex) => {
      const channelPath = `${path}/channels/${channelIndex}`;
      const channel = object(channelValue, channelPath);
      const target = object(channel.target, `${channelPath}/target`);
      if (target.node === undefined) {
        conversions.push(`${channelPath}:IGNORED_CHANNEL_WITHOUT_NODE`);
        return;
      }
      if (
        typeof target.node !== 'number' ||
        !Number.isSafeInteger(target.node) ||
        target.node < 0 ||
        target.node >= nodes.length
      )
        fail(`${channelPath}/target/node`, 'Invalid node reference.');
      const sourceNode = object(
        nodes[target.node as number],
        `/nodes/${target.node as number}`,
      );
      if (sourceNode.matrix !== undefined)
        fail(
          `${channelPath}/target/node`,
          'Animated nodes must use TRS rather than matrix.',
        );
      const property = target.path;
      if (property === 'weights' && input.morphTracks) {
        const sourceKey = `${target.node as number}/weights`;
        if (usedSourceTargets.has(sourceKey))
          fail(`${channelPath}/target`, 'Duplicate morph weights channel.');
        usedSourceTargets.add(sourceKey);
        const mapped = input.morphTracks
          .get(target.node as number)
          ?.filter((track) => track.clipId === id);
        if (!mapped?.length)
          return fail(
            `${channelPath}/target`,
            'Missing admitted morph channel mapping.',
          );
        hasMorph = true;
        for (const track of mapped)
          durationTicks = Math.max(
            durationTicks,
            track.keys[track.keys.length - 1].tick,
          );
        return;
      }
      if (
        property !== 'translation' &&
        property !== 'rotation' &&
        property !== 'scale'
      )
        return fail(
          `${channelPath}/target/path`,
          'Only TRS tracks are supported; morph weights require a versioned conversion.',
        );
      const sourceKey = `${target.node as number}/${property}`;
      if (usedSourceTargets.has(sourceKey))
        fail(
          `${channelPath}/target`,
          'Duplicate source node/property channel.',
        );
      usedSourceTargets.add(sourceKey);
      const destinations = nodeTargets.get(target.node as number);
      if (!destinations?.length || destinations.length > 129)
        return fail(
          `${channelPath}/target`,
          'Node must have a bounded semantic target mapping.',
        );
      if (
        typeof channel.sampler !== 'number' ||
        !Number.isSafeInteger(channel.sampler) ||
        channel.sampler < 0 ||
        channel.sampler >= samplers.length
      )
        fail(`${channelPath}/sampler`, 'Invalid sampler reference.');
      const sampler = object(
        samplers[channel.sampler as number],
        `${path}/samplers/${String(channel.sampler)}`,
      );
      const interpolation =
        sampler.interpolation === undefined ? 'LINEAR' : sampler.interpolation;
      if (
        interpolation !== 'STEP' &&
        interpolation !== 'LINEAR' &&
        interpolation !== 'CUBICSPLINE'
      )
        return fail(`${channelPath}/sampler`, 'Unsupported interpolation.');
      const times = readAnimationGltfAccessor(
        document,
        buffers,
        sampler.input,
        'time',
      );
      if (
        times.count > 65536 ||
        (interpolation === 'CUBICSPLINE' && times.count < 2)
      )
        fail(
          `${channelPath}/sampler/input`,
          'Key count exceeds track budget or cubic interpolation has fewer than two keys.',
        );
      totalKeys += times.count * destinations.length;
      if (totalKeys > 1000000 || tracks.length + destinations.length > 4096)
        fail(path, 'Expanded semantic tracks exceed the source budget.');
      const output = readAnimationGltfAccessor(
        document,
        buffers,
        sampler.output,
        property,
      );
      const cubic = interpolation === 'CUBICSPLINE';
      if (output.count !== times.count * (cubic ? 3 : 1))
        fail(`${channelPath}/sampler/output`, 'Input/output count mismatch.');
      const end = times.values[times.count - 1] * ticksPerSecond;
      if (end > 1e9)
        fail(
          `${channelPath}/sampler/input`,
          'Duration exceeds source tick budget.',
        );
      durationTicks = Math.max(durationTicks, end);
      for (const destination of destinations) {
        const targetId = identity(
          destination.id,
          `${channelPath}/target/identity`,
        );
        if (destination.kind !== 'node' && destination.kind !== 'bone')
          fail(`${channelPath}/target`, 'Unsupported semantic target kind.');
        const targetKey = `${destination.kind}/${targetId}/${property}`;
        if (usedTargets.has(targetKey))
          fail(
            `${channelPath}/target`,
            'Multiple channels resolve to the same semantic target/property.',
          );
        usedTargets.add(targetKey);
        const trackId = makeId('track', [
          id,
          destination.kind,
          targetId,
          property,
        ]);
        const keys = times.values.map((seconds, keyIndex): AnimationKey => {
          const vector = (
            row: number,
            tangent = false,
          ): AnimationKey['value'] => {
            const values = output.values.slice(
              row * output.width,
              (row + 1) * output.width,
            );
            if (tangent)
              return values.map(
                (value) => value / ticksPerSecond,
              ) as AnimationKey['value'];
            if (
              property === 'rotation' &&
              Math.abs(Math.hypot(...values) - 1) > 1e-5
            )
              fail(
                `${channelPath}/sampler/output`,
                'Rotation keys must be unit quaternions.',
              );
            return values as AnimationKey['value'];
          };
          return {
            id: makeId('key', [trackId, seconds]),
            tick: seconds * ticksPerSecond,
            value: vector(keyIndex * (cubic ? 3 : 1) + (cubic ? 1 : 0)),
            ...(cubic
              ? {
                  inTangent: vector(keyIndex * 3, true),
                  outTangent: vector(keyIndex * 3 + 2, true),
                }
              : {}),
          };
        });
        tracks.push({
          id: trackId,
          target: { ...destination },
          path: property,
          interpolation,
          keys,
        });
      }
    });
    if (!tracks.length && !hasMorph)
      fail(path, 'Animation has no mapped TRS or morph channels.');
    // v1 clips require positive duration. Preserve the constant pose and report padding.
    if (durationTicks === 0) {
      durationTicks = 1;
      conversions.push(`${path}:PADDED_ZERO_DURATION_TO_ONE_SOURCE_TICK`);
    }
    return { id, durationTicks, tracks };
  });
  return { clips, conversions };
}
