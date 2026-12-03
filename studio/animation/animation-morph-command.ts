import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { parseAnimationMorph } from './animation-morph-parser.ts';
import { parseAnimationInstance } from './animation-instance.ts';
import { deformAnimationMorph, sampleAnimationMorphWeights } from './animation-morph.ts';
import { linkAnimationMesh, linkAnimationNodeMesh } from './animation-mesh-link.ts';
import { AnimationSourceError } from '../contracts/animation-source.ts';
import { animationDiagnosticPath } from '../resource-validation/animation-diagnostic.ts';
const hash = { type: 'string', pattern: '^[a-f0-9]{64}$' };
const fields = {
  sourcePath: {
    type: 'string',
    pattern: '^animations/.+\\.animation\\.json$',
    maxLength: 240,
  },
  modelPath: {
    type: 'string',
    pattern: '^models/.+\\.model\\.json$',
    maxLength: 240,
  },
  morphPath: {
    type: 'string',
    pattern: '^animations/morphs/[a-z0-9][a-z0-9_-]*\\.morph\\.json$',
    maxLength: 240,
  },
  skinId: {
    type: 'string',
    pattern: '^skin:[a-z0-9][a-z0-9_./-]*$',
    maxLength: 160,
  },
  meshBindingId: {
    type: 'string',
    pattern: '^mesh-binding:[a-z0-9][a-z0-9_./-]*$',
    maxLength: 160,
  },
  expectedSourceHash: hash,
  expectedModelHash: hash,
  expectedMorphHash: hash,
};
const commonRequired = Object.keys(fields).filter(
  (k) => k !== 'skinId' && k !== 'meshBindingId',
);
const bindingChoice = [
  { required: ['skinId'] },
  { required: ['meshBindingId'] },
];
export const ANIMATION_MORPH_PREVIEW_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [...commonRequired, 'morph'],
  oneOf: bindingChoice,
  properties: {
    ...fields,
    expectedMorphHash: { anyOf: [hash, { type: 'null' }] },
    morph: { type: 'object' },
  },
};
export const ANIMATION_MORPH_SAMPLE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [...commonRequired, 'state', 'simulationTick'],
  oneOf: bindingChoice,
  properties: {
    ...fields,
    state: { type: 'object' },
    simulationTick: {
      type: 'integer',
      minimum: 0,
      maximum: Number.MAX_SAFE_INTEGER,
    },
  },
};
const validatePreview = deferredSchemaValidator(() => new Ajv2020().compile(ANIMATION_MORPH_PREVIEW_SCHEMA)),
  validateSample = deferredSchemaValidator(() => new Ajv2020().compile(ANIMATION_MORPH_SAMPLE_SCHEMA));
type Reader = (
  path: string,
) => { path: string; source: string; hash: string } | null;
type Args = {
  sourcePath: string;
  modelPath: string;
  morphPath: string;
  skinId?: string;
  meshBindingId?: string;
  expectedSourceHash: string;
  expectedModelHash: string;
  expectedMorphHash: string | null;
  morph?: ReturnType<typeof parseAnimationMorph>;
  state?: ReturnType<typeof parseAnimationInstance>;
  simulationTick?: number;
};
const fail = (path: string, message: string): never => {
  throw new AnimationSourceError([
    { code: 'ANIMATION_MORPH_ARGUMENT', path, message },
  ]);
};
function resolve(input: unknown, read: Reader, preview: boolean) {
  const validate = preview ? validatePreview.validate : validateSample.validate;
  if (!validate(input))
    fail(
      animationDiagnosticPath(validate.errors?.[0]),
      validate.errors?.[0]?.message ?? 'Invalid morph arguments',
    );
  const args = input as Args;
  for (const path of [args.sourcePath, args.modelPath, args.morphPath])
    if (
      /[\\:]/u.test(path) ||
      path.split('/').some((p) => !p || p === '.' || p === '..')
    )
      fail('/path', 'Expected project-relative authoring path');
  const sourceFile = read(args.sourcePath),
    modelFile = read(args.modelPath),
    prior = read(args.morphPath);
  if (!sourceFile || sourceFile.hash !== args.expectedSourceHash)
    fail('/expectedSourceHash', 'Source changed or missing');
  if (!modelFile || modelFile.hash !== args.expectedModelHash)
    fail('/expectedModelHash', 'Model changed or missing');
  if ((prior?.hash ?? null) !== args.expectedMorphHash)
    fail('/expectedMorphHash', 'Morph changed or missing');
  const source = parseAnimationSource(sourceFile!.source),
    skin = args.meshBindingId
      ? source.meshes?.find((s) => s.id === args.meshBindingId)
      : source.skins.find((s) => s.id === args.skinId);
  if (!skin)
    return fail(
      args.meshBindingId ? '/meshBindingId' : '/skinId',
      'Unknown mesh binding',
    );
  const vertices = (
    args.meshBindingId ? linkAnimationNodeMesh : linkAnimationMesh
  )(source, skin.id, {
    id: skin.meshResourceId,
    source: modelFile!.source,
  });
  const morph = parseAnimationMorph(
    preview ? JSON.stringify(args.morph) : prior!.source,
    source,
    {
      resourceId: skin.meshResourceId,
      partId: skin.meshPartId,
      sourceHash: modelFile!.hash,
      vertexIds: [...vertices.keys()],
    },
  );
  if (prior && preview) {
    const old = parseAnimationMorph(prior.source, source, {
      resourceId: skin.meshResourceId,
      partId: skin.meshPartId,
      sourceHash: modelFile!.hash,
      vertexIds: [...vertices.keys()],
    });
    if (old.id !== morph.id)
      fail('/morph/id', 'Replacing a resource must preserve its identity');
  }
  return {
    args,
    sourceFile: sourceFile!,
    modelFile: modelFile!,
    prior,
    source,
    vertices,
    morph,
  };
}
export function previewAnimationMorph(input: unknown, read: Reader) {
  const r = resolve(input, read, true);
  return {
    path: r.args.morphPath,
    baseHash: r.prior?.hash ?? null,
    prior: r.prior?.source ?? null,
    content: JSON.stringify(r.morph, null, 2) + '\n',
    valid: true,
    guards: [r.sourceFile, r.modelFile],
    operations: [{ command: 'animation.morph.write', input: r.args }],
    scope:
      'Revision-validated morph resource preview. Apply through ChangeSet native approval, audit and rollback; no rendered acceptance.',
  };
}
export function sampleAnimationMorphCommand(input: unknown, read: Reader) {
  const r = resolve(input, read, false),
    state = parseAnimationInstance(JSON.stringify(r.args.state), r.source);
  const sample = sampleAnimationMorphWeights(
    r.morph,
    r.source,
    state,
    r.args.simulationTick!,
  );
  // This query reports authoring vertex positions. Normals/tangents are corner
  // attributes of derived draw geometry and are not fabricated here.
  const positionSet = {
    ...r.morph,
    targets: r.morph.targets.map((t) => ({
      ...t,
      deltas: t.deltas.map((d) => ({
        vertexId: d.vertexId,
        position: d.position,
      })),
    })),
  };
  const vertices = deformAnimationMorph(
    positionSet,
    [...r.vertices].map(([id, position]) => ({ id, position })),
    sample.weights,
  );
  return {
    sourceHash: r.sourceFile.hash,
    modelHash: r.modelFile.hash,
    morphHash: r.prior!.hash,
    simulationTick: r.args.simulationTick,
    ...sample,
    vertices,
    scope:
      'Read-only mesh-local authoring positions before skinning or node transforms; not derived normals, tangents or rendered acceptance.',
  };
}
