import { deferredSchemaValidator } from './deferred-schema-validator.ts';
import { animationDiagnosticPath } from './animation-diagnostic.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../../schemas/animation-source.schema.json' with { type: 'json' };
import schema11 from '../../schemas/animation-source-v1.1.schema.json' with { type: 'json' };
import schema12 from '../../schemas/animation-source-v1.2.schema.json' with { type: 'json' };
import schema13 from '../../schemas/animation-source-v1.3.schema.json' with { type: 'json' };
import { animationWorldMatrices, invertAnimationMatrix, multiplyAnimationMatrices, animationIdentity } from '../engine-math/animation-math.ts';
import { AnimationSourceError, type AnimationSource, type AnimationNode } from '../contracts/animation-source.ts';
import { ANIMATION_RESOURCE_SAFETY } from '../contracts/animation-resource-safety.ts';

const validateShape = deferredSchemaValidator(() => new Ajv2020({
  allErrors: false,
  strictNumbers: true,
}).compile<AnimationSource>(schema));
const validateShape11 = deferredSchemaValidator(() => new Ajv2020({
  allErrors: false,
  strictNumbers: true,
}).compile<AnimationSource>(schema11));
const validateShape12 = deferredSchemaValidator(() => new Ajv2020({
  allErrors: false,
  strictNumbers: true,
}).compile<AnimationSource>(schema12));
const validateShape13 = deferredSchemaValidator(() => new Ajv2020({
  allErrors: false,
  strictNumbers: true,
}).compile<AnimationSource>(schema13));
export const ANIMATION_SOURCE_LIMITS = Object.freeze({
  bytes: ANIMATION_RESOURCE_SAFETY.sourceBytes,
  totalKeys: 1_000_000,
  totalVertices: 1_000_000,
  totalBones: 16_384,
  normalizedTolerance: 1e-5,
});
const fail = (code: string, path: string, message: string): never => {
  throw new AnimationSourceError([{ code, path, message }]);
};

/** Validate without mutating or normalizing authored values. Unknown versions fail closed. */
export function parseAnimationSource(source: string): AnimationSource {
  if (
    source.length > ANIMATION_SOURCE_LIMITS.bytes ||
    new TextEncoder().encode(source).byteLength > ANIMATION_SOURCE_LIMITS.bytes
  )
    fail('ANIMATION_BUDGET', '/', 'Source exceeds 64 MiB.');
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    return fail('ANIMATION_JSON', '/', 'Invalid JSON.');
  }
  const validator =
    value &&
    typeof value === 'object' &&
    'schemaVersion' in value &&
    value.schemaVersion === '1.3.0'
      ? validateShape13.validate
      : value &&
          typeof value === 'object' &&
          'schemaVersion' in value &&
          value.schemaVersion === '1.2.0'
        ? validateShape12.validate
        : value &&
            typeof value === 'object' &&
            'schemaVersion' in value &&
            value.schemaVersion === '1.1.0'
          ? validateShape11.validate
          : validateShape.validate;
  if (!validator(value)) {
    const error = validator.errors![0];
    return fail(
      'ANIMATION_SHAPE',
      animationDiagnosticPath(error),
      error.message ?? 'Invalid animation source.',
    );
  }
  if (
    value.skeletons.reduce((sum, skeleton) => sum + skeleton.bones.length, 0) >
    ANIMATION_SOURCE_LIMITS.totalBones
  )
    fail('ANIMATION_BUDGET', '/skeletons', 'Combined bone budget exceeded.');
  if (
    value.skins.reduce((sum, skin) => sum + skin.vertices.length, 0) +
      (value.meshes ?? []).reduce(
        (sum, mesh) => sum + mesh.vertexIds.length,
        0,
      ) >
    ANIMATION_SOURCE_LIMITS.totalVertices
  )
    fail('ANIMATION_BUDGET', '/skins', 'Combined vertex budget exceeded.');
  if (
    value.clips.reduce(
      (sum, clip) =>
        sum +
        clip.tracks.reduce((count, track) => count + track.keys.length, 0),
      0,
    ) > ANIMATION_SOURCE_LIMITS.totalKeys
  )
    fail('ANIMATION_BUDGET', '/clips', 'Combined key budget exceeded.');
  const ids = new Set<string>();
  const claim = (id: string, path: string) => {
    if (ids.has(id))
      fail('ANIMATION_DUPLICATE_ID', path, `Duplicate semantic ID ${id}.`);
    ids.add(id);
  };
  claim(value.animationId, '/animationId');
  const normalized = (q: number[], path: string) => {
    if (
      Math.abs(Math.hypot(...q) - 1) >
      ANIMATION_SOURCE_LIMITS.normalizedTolerance
    )
      fail('ANIMATION_QUATERNION', path, 'Rotation must be a unit quaternion.');
  };
  const hierarchy = (nodes: AnimationNode[], path: string) => {
    const parents = new Map(nodes.map((n) => [n.id, n.parentId]));
    const complete = new Set<string>();
    nodes.forEach((node, index) => {
      const p = `${path}/${index}`;
      claim(node.id, `${p}/id`);
      normalized(node.pose.rotation, `${p}/pose/rotation`);
      if (node.pose.scale.some((n) => Math.abs(n) < 1e-8))
        fail(
          'ANIMATION_SCALE',
          `${p}/pose/scale`,
          'Bind scale must be nonsingular.',
        );
      const visited = new Set([node.id]);
      let parent = node.parentId;
      while (parent !== null && !complete.has(parent)) {
        if (!parents.has(parent))
          fail(
            'ANIMATION_REFERENCE',
            `${p}/parentId`,
            `Missing parent ${parent}.`,
          );
        if (visited.has(parent))
          fail(
            'ANIMATION_CYCLE',
            `${p}/parentId`,
            'Hierarchy contains a cycle.',
          );
        visited.add(parent);
        parent = parents.get(parent)!;
      }
      for (const id of visited) complete.add(id);
    });
    return new Set(nodes.map((n) => n.id));
  };
  const nodes = hierarchy(value.nodes, '/nodes');
  const boundParts = new Set(
    value.skins.map((s) => JSON.stringify([s.meshResourceId, s.meshPartId])),
  );
  (value.meshes ?? []).forEach((mesh, index) => {
    const path = `/meshes/${index}`;
    claim(mesh.id, `${path}/id`);
    if (!nodes.has(mesh.nodeId))
      fail('ANIMATION_REFERENCE', `${path}/nodeId`, 'Unknown mesh node.');
    invertAnimationMatrix(mesh.bindMatrix, `${path}/bindMatrix`);
    const key = JSON.stringify([mesh.meshResourceId, mesh.meshPartId]);
    if (boundParts.has(key))
      fail(
        'ANIMATION_DUPLICATE_BINDING',
        path,
        'Part already has a skin or mesh binding.',
      );
    boundParts.add(key);
  });
  const skeletons = new Map<string, Set<string>>();
  const bones = new Set<string>();
  value.skeletons.forEach((s, i) => {
    claim(s.id, `/skeletons/${i}/id`);
    const set = hierarchy(s.bones, `/skeletons/${i}/bones`);
    skeletons.set(s.id, set);
    for (const id of set) bones.add(id);
  });
  let vertexCount = 0;
  const worldCache = new Map<
    string,
    ReturnType<typeof animationWorldMatrices>
  >();
  const identity = animationIdentity();
  value.skins.forEach((skin, i) => {
    const path = `/skins/${i}`;
    claim(skin.id, `${path}/id`);
    const skeleton = skeletons.get(skin.skeletonId);
    if (!skeleton)
      fail('ANIMATION_REFERENCE', `${path}/skeletonId`, 'Unknown skeleton.');
    invertAnimationMatrix(skin.bindMatrix, `${path}/bindMatrix`);
    let bindWorld = worldCache.get(skin.skeletonId);
    if (!bindWorld) {
      bindWorld = animationWorldMatrices(
        value.skeletons.find((s) => s.id === skin.skeletonId)!.bones,
      );
      worldCache.set(skin.skeletonId, bindWorld);
    }
    const bindings = new Set<string>();
    skin.bindings.forEach((binding, j) => {
      if (!skeleton!.has(binding.boneId))
        fail(
          'ANIMATION_REFERENCE',
          `${path}/bindings/${j}/boneId`,
          'Bone is outside the skin skeleton.',
        );
      if (bindings.has(binding.boneId))
        fail(
          'ANIMATION_DUPLICATE_BINDING',
          `${path}/bindings/${j}`,
          'Bone bound more than once.',
        );
      bindings.add(binding.boneId);
      const matrixPath = `${path}/bindings/${j}/inverseBindMatrix`;
      invertAnimationMatrix(binding.inverseBindMatrix, matrixPath);
      const residual = multiplyAnimationMatrices(
        bindWorld.get(binding.boneId)!,
        binding.inverseBindMatrix,
      );
      if (
        skin.bindingMode !== 'mesh-to-joint' &&
        residual.some(
          (component, index) => Math.abs(component - identity[index]) > 1e-5,
        )
      )
        fail(
          'ANIMATION_BIND_POSE',
          matrixPath,
          'Inverse bind matrix must invert the bone world bind transform.',
        );
    });
    vertexCount += skin.vertices.length;
    if (vertexCount > ANIMATION_SOURCE_LIMITS.totalVertices)
      fail(
        'ANIMATION_BUDGET',
        `${path}/vertices`,
        'Combined vertex budget exceeded.',
      );
    const vertices = new Set<string>();
    skin.vertices.forEach((vertex, j) => {
      const p = `${path}/vertices/${j}`;
      if (vertices.has(vertex.vertexId))
        fail(
          'ANIMATION_DUPLICATE_ID',
          `${p}/vertexId`,
          'Duplicate vertex in skin.',
        );
      vertices.add(vertex.vertexId);
      const influenced = new Set<string>();
      let sum = 0;
      vertex.influences.forEach((influence, k) => {
        if (!bindings.has(influence.boneId))
          fail(
            'ANIMATION_REFERENCE',
            `${p}/influences/${k}/boneId`,
            'Bone has no inverse bind matrix.',
          );
        if (influenced.has(influence.boneId))
          fail(
            'ANIMATION_DUPLICATE_INFLUENCE',
            `${p}/influences/${k}`,
            'Duplicate influence.',
          );
        influenced.add(influence.boneId);
        sum += influence.weight;
      });
      if (Math.abs(sum - 1) > ANIMATION_SOURCE_LIMITS.normalizedTolerance)
        fail(
          'ANIMATION_WEIGHT_SUM',
          `${p}/influences`,
          'Weights must sum to one.',
        );
    });
  });
  let keys = 0;
  value.clips.forEach((clip, i) => {
    const p = `/clips/${i}`;
    claim(clip.id, `${p}/id`);
    const channels = new Set<string>();
    clip.tracks.forEach((track, j) => {
      const t = `${p}/tracks/${j}`;
      claim(track.id, `${t}/id`);
      if (!(track.target.kind === 'bone' ? bones : nodes).has(track.target.id))
        fail(
          'ANIMATION_REFERENCE',
          `${t}/target/id`,
          'Unknown animation target.',
        );
      const channel = `${track.target.id}/${track.path}`;
      if (channels.has(channel))
        fail(
          'ANIMATION_DUPLICATE_CHANNEL',
          t,
          'A clip may contain only one track per target property.',
        );
      channels.add(channel);
      keys += track.keys.length;
      if (keys > ANIMATION_SOURCE_LIMITS.totalKeys)
        fail('ANIMATION_BUDGET', `${t}/keys`, 'Combined key budget exceeded.');
      let previous = -1;
      track.keys.forEach((key, k) => {
        const q = `${t}/keys/${k}`;
        claim(key.id, `${q}/id`);
        if (key.tick <= previous || key.tick > clip.durationTicks)
          fail(
            'ANIMATION_KEY_TIME',
            `${q}/tick`,
            'Key times must increase and stay within clip duration.',
          );
        previous = key.tick;
        const width = track.path === 'rotation' ? 4 : 3;
        if (key.value.length !== width)
          fail(
            'ANIMATION_KEY_WIDTH',
            `${q}/value`,
            'Key width does not match target property.',
          );
        if (track.path === 'rotation') normalized(key.value, `${q}/value`);
        for (const field of ['inTangent', 'outTangent'] as const) {
          if (
            track.interpolation === 'CUBICSPLINE'
              ? key[field]?.length !== width
              : key[field] !== undefined
          )
            fail(
              'ANIMATION_TANGENT',
              `${q}/${field}`,
              'Cubic keys require matching derivatives per source tick; other modes forbid tangents.',
            );
        }
      });
    });
  });
  return value;
}
