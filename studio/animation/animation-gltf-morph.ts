import { createHash } from 'node:crypto';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { readAnimationGltfAccessor } from './animation-gltf-accessor.ts';
import type { AnimationMorphSet } from './animation-morph.ts';
import type { AnimationVector3 } from '../contracts/animation-bindings.ts';

/** Internal glTF addresses are converted to caller-assigned stable target/vertex IDs.
 * The complete import must admit the resulting resource against its mesh revision. */
export function readAnimationGltfMorph(input: {
  document: Record<string, unknown>;
  buffers: readonly Uint8Array[];
  nodeIndex: number;
  primitiveIndex: number;
  vertexIds: readonly string[];
  targets: readonly { id: string; name: string }[];
  clipIds: ReadonlyMap<number, string>;
  ticksPerSecond: number;
}): Pick<AnimationMorphSet, 'targets' | 'tracks'> {
  const fail = (path: string, message: string): never => {
    throw new ModelDocumentError('ANIMATION_GLTF_MORPH_INVALID', path, message);
  };
  const obj = (v: unknown, p: string): Record<string, unknown> => {
    if (!v || typeof v !== 'object' || Array.isArray(v))
      return fail(p, 'Expected object');
    const r = v as Record<string, unknown>;
    if (r.extensions !== undefined) fail(p, 'Unsupported extension');
    return r;
  };
  const entry = (v: unknown, i: unknown, p: string) => {
    if (
      !Array.isArray(v) ||
      typeof i !== 'number' ||
      !Number.isSafeInteger(i) ||
      i < 0 ||
      i >= v.length
    )
      return fail(p, 'Invalid table reference');
    return obj(v[i], `${p}/${i}`);
  };
  const identity = (id: string, p: string) => {
    if (
      !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(id) ||
      id.length > 160
    )
      fail(p, 'Invalid semantic ID');
  };
  if (
    !Number.isSafeInteger(input.ticksPerSecond) ||
    input.ticksPerSecond < 1 ||
    input.ticksPerSecond > 48000
  )
    fail('/ticksPerSecond', 'Invalid tick rate');
  if (
    !input.vertexIds.length ||
    input.vertexIds.length > 250000 ||
    new Set(input.vertexIds).size !== input.vertexIds.length
  )
    fail('/vertexIds', 'Invalid vertex inventory');
  input.vertexIds.forEach((id) => identity(id, '/vertexIds'));
  const node = entry(input.document.nodes, input.nodeIndex, '/nodes');
  const mesh = entry(input.document.meshes, node.mesh, '/meshes');
  const primitive = entry(mesh.primitives, input.primitiveIndex, '/primitives');
  const targetTable = primitive.targets;
  if (
    !Array.isArray(targetTable) ||
    !targetTable.length ||
    targetTable.length > 64 ||
    targetTable.length !== input.targets.length
  )
    return fail('/targets', 'Morph target mapping/count mismatch');
  if (new Set(input.targets.map((t) => t.id)).size !== input.targets.length)
    fail('/targets', 'Duplicate target identity');
  const base = obj(primitive.attributes, '/attributes');
  const defaults =
    node.weights ?? mesh.weights ?? Array(targetTable.length).fill(0);
  if (
    !Array.isArray(defaults) ||
    defaults.length !== targetTable.length ||
    defaults.some(
      (w) => typeof w !== 'number' || !Number.isFinite(w) || Math.abs(w) > 1e6,
    )
  )
    return fail('/weights', 'Invalid default weights');
  let totalDeltas = 0;
  const targets: AnimationMorphSet['targets'] = targetTable.map((v, i) => {
    const target = obj(v, `/targets/${i}`),
      mapped = input.targets[i];
    identity(mapped.id, '/targets/identity');
    if (
      !mapped.id.startsWith('morph-target:') ||
      !mapped.name ||
      mapped.name.length > 160
    )
      fail('/targets/identity', 'Invalid target identity/name');
    const semantics = Object.keys(target);
    if (
      !semantics.length ||
      semantics.some((k) => !['POSITION', 'NORMAL', 'TANGENT'].includes(k))
    )
      fail(`/targets/${i}`, 'Unsupported morph attribute');
    const channels = new Map<string, number[]>();
    for (const key of semantics) {
      if (base[key] === undefined)
        fail(
          `/targets/${i}/${key}`,
          'Morph attribute requires corresponding base attribute',
        );
      const a = readAnimationGltfAccessor(
        input.document,
        input.buffers,
        target[key],
        'morph-delta',
      );
      if (a.count !== input.vertexIds.length)
        fail(`/targets/${i}/${key}`, 'Morph/base vertex count mismatch');
      channels.set(key, a.values);
    }
    const deltas: AnimationMorphSet['targets'][number]['deltas'] = [];
    input.vertexIds.forEach((vertexId, index) => {
      const vec = (k: string) =>
        channels.get(k)?.slice(index * 3, index * 3 + 3) as
          AnimationVector3 | undefined;
      const position = vec('POSITION') ?? [0, 0, 0],
        normal = vec('NORMAL'),
        tangent = vec('TANGENT');
      if (
        [...position, ...(normal ?? []), ...(tangent ?? [])].every(
          (n) => n === 0,
        )
      )
        return;
      deltas.push({
        vertexId,
        position,
        ...(normal ? { normal } : {}),
        ...(tangent ? { tangent } : {}),
      });
    });
    totalDeltas += deltas.length;
    if (totalDeltas > 1000000) fail('/targets', 'Delta budget exceeded');
    return {
      id: mapped.id,
      name: mapped.name,
      defaultWeight: defaults[i] as number,
      deltas,
    };
  });
  const tracks: AnimationMorphSet['tracks'] = [];
  const animations = input.document.animations ?? [];
  if (!Array.isArray(animations) || animations.length > 1024)
    return fail('/animations', 'Invalid animation table');
  const makeId = (prefix: string, parts: unknown[]) =>
    `${prefix}:${createHash('sha256').update(JSON.stringify(parts)).digest('hex')}`;
  let totalKeys = 0;
  animations.forEach((v, ai) => {
    const animation = obj(v, `/animations/${ai}`);
    let seen = false;
    if (!Array.isArray(animation.channels) || animation.channels.length > 4096)
      fail('/channels', 'Invalid channel table');
    for (const cv of animation.channels as unknown[]) {
      const channel = obj(cv, '/channels'),
        target = obj(channel.target, '/target');
      if (target.path !== 'weights' || target.node !== input.nodeIndex)
        continue;
      if (seen) fail('/channels', 'Duplicate morph weights channel');
      seen = true;
      const clipId = input.clipIds.get(ai);
      if (!clipId) return fail('/clips', 'Missing clip identity');
      identity(clipId, '/clips');
      const sampler = entry(animation.samplers, channel.sampler, '/samplers');
      const interpolation = sampler.interpolation ?? 'LINEAR';
      if (
        interpolation !== 'LINEAR' &&
        interpolation !== 'STEP' &&
        interpolation !== 'CUBICSPLINE'
      )
        return fail('/samplers', 'Unsupported interpolation');
      const time = readAnimationGltfAccessor(
        input.document,
        input.buffers,
        sampler.input,
        'time',
      );
      const output = readAnimationGltfAccessor(
        input.document,
        input.buffers,
        sampler.output,
        'morph-weight',
      );
      const cubic = interpolation === 'CUBICSPLINE',
        width = targets.length;
      if (
        time.count > 4096 ||
        (cubic && time.count < 2) ||
        output.count !== time.count * width * (cubic ? 3 : 1)
      )
        fail('/samplers', 'Morph key count mismatch/budget');
      totalKeys += time.count * width;
      if (totalKeys > 65536 || tracks.length + width > 4096)
        fail('/tracks', 'Expanded morph track budget exceeded');
      for (let ti = 0; ti < width; ti++) {
        const id = makeId('track', [clipId, targets[ti].id, 'weight']);
        const keys = time.values.map((seconds, ki) => {
          const tick = seconds * input.ticksPerSecond;
          if (tick > 1e9) fail('/time', 'Duration budget exceeded');
          const start = ki * width * (cubic ? 3 : 1);
          const value = output.values[start + (cubic ? width : 0) + ti];
          if (Math.abs(value) > 1e6) fail('/weights', 'Weight budget exceeded');
          return {
            id: makeId('key', [id, seconds]),
            tick,
            value,
            ...(cubic
              ? {
                  inTangent: output.values[start + ti] / input.ticksPerSecond,
                  outTangent:
                    output.values[start + 2 * width + ti] /
                    input.ticksPerSecond,
                }
              : {}),
          };
        });
        tracks.push({
          id,
          clipId,
          targetId: targets[ti].id,
          interpolation,
          keys,
        });
      }
    }
  });
  return { targets, tracks };
}
