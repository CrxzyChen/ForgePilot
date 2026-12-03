import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { animationProjectDependencies, type AnimationDependencyReader } from './animation-project-dependencies.ts';
import { deriveAnimationBoneLod, measureAnimationBoneLod } from './animation-bone-lod.ts';
import { linkAnimationMesh } from './animation-mesh-link.ts';
import { skinAnimationPositions } from './animation-skinning.ts';
export const ANIMATION_BONE_LOD_INSPECT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'path',
    'expectedSourceHash',
    'skeletonId',
    'keepBoneIds',
    'maxPositionError',
    'sampleStepTicks',
  ],
  properties: {
    path: { type: 'string', pattern: '^animations/.+\\.animation\\.json$' },
    expectedSourceHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
    skeletonId: { type: 'string', maxLength: 160 },
    keepBoneIds: {
      type: 'array',
      maxItems: 4096,
      uniqueItems: true,
      items: { type: 'string', maxLength: 160 },
    },
    maxPositionError: { type: 'number', minimum: 0, maximum: 1e9 },
    sampleStepTicks: { type: 'number', minimum: 0.0001, maximum: 1 },
  },
};
const validate = deferredSchemaValidator(() => new Ajv2020().compile(ANIMATION_BONE_LOD_INSPECT_SCHEMA));
export function inspectAnimationBoneLod(
  input: unknown,
  read: AnimationDependencyReader,
) {
  if (!validate.validate(input))
    throw Error('ANIMATION_BONE_LOD_ARGUMENT: invalid inspection input');
  const args = input as {
    path: string;
    expectedSourceHash: string;
    skeletonId: string;
    keepBoneIds: string[];
    maxPositionError: number;
    sampleStepTicks: number;
  };
  const file = read(args.path);
  if (!file || file.hash !== args.expectedSourceHash)
    throw Error('ANIMATION_BONE_LOD_STALE: source changed');
  const source = parseAnimationSource(file.source),
    derived = deriveAnimationBoneLod(source, args.skeletonId, args.keepBoneIds);
  const skins = source.skins.filter((s) => s.skeletonId === args.skeletonId);
  if (!skins.length || !source.clips.length)
    throw Error(
      'ANIMATION_BONE_LOD_COVERAGE: requires skinned geometry and clips',
    );
  const grids = source.clips.map((clip) => {
    const count = Math.ceil(clip.durationTicks / args.sampleStepTicks);
    if (count > 4095)
      throw Error('ANIMATION_BONE_LOD_BUDGET: sample grid exceeds budget');
    const ticks = [
      ...new Set([
        0,
        clip.durationTicks,
        ...Array.from({ length: count }, (_, i) =>
          Math.min(clip.durationTicks, i * args.sampleStepTicks),
        ),
        ...clip.tracks.flatMap((t) => t.keys.map((k) => k.tick)),
      ]),
    ].sort((a, b) => a - b);
    if (ticks.length > 4096)
      throw Error(
        'ANIMATION_BONE_LOD_BUDGET: merged sample grid exceeds budget',
      );
    return { clipId: clip.id, ticks };
  });
  if (
    skins.reduce((sum, s) => sum + s.vertices.length, 0) *
      (1 + grids.reduce((sum, g) => sum + g.ticks.length, 0)) >
    1_000_000
  )
    throw Error('ANIMATION_BONE_LOD_BUDGET: total deformation work');
  const dependencies = animationProjectDependencies(source, read);
  const reports = skins.map((skin) => {
    const mesh = dependencies.meshes.find((m) => m.skinId === skin.id)!;
    const file = read(mesh.sourcePath);
    if (!file || file.hash !== mesh.sourceHash)
      throw Error('ANIMATION_BONE_LOD_STALE: model changed');
    const vertices = linkAnimationMesh(source, skin.id, {
      id: skin.meshResourceId,
      source: file.source,
    });
    const a = skinAnimationPositions(source, skin.id, vertices),
      b = skinAnimationPositions(derived.source, skin.id, vertices);
    let restError = 0;
    for (const [id, p] of a)
      restError = Math.max(
        restError,
        Math.hypot(...p.map((v, i) => v - b.get(id)![i])),
      );
    const clips = grids.map((g) => ({
      clipId: g.clipId,
      ...measureAnimationBoneLod(
        source,
        derived.source,
        skin.id,
        g.clipId,
        vertices,
        g.ticks,
      ),
    }));
    return { skinId: skin.id, restError, clips };
  });
  const maxError = Math.max(
    ...reports.flatMap((r) => [r.restError, ...r.clips.map((c) => c.maxError)]),
  );
  const guards = [
    { path: file.path, sha256: file.hash },
    ...dependencies.guards,
  ];
  for (const guard of guards)
    if (read(guard.path)?.hash !== guard.sha256)
      throw Error(
        'ANIMATION_BONE_LOD_STALE: dependency changed during measurement',
      );
  const accepted = maxError <= args.maxPositionError;
  return {
    accepted,
    maxPositionError: args.maxPositionError,
    maxMeasuredError: maxError,
    reduction: derived.report,
    reports,
    guards,
    ...(accepted ? { derivedSource: derived.source } : {}),
    scope:
      'Read-only sampled position-error gate across every clip and affected skin, including rest pose, endpoints and authored keys. Not a continuous error bound or final morph/world/normal/tangent guarantee. No authoring writes or renderer activation.',
  };
}
