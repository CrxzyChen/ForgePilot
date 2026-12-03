import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { ANIMATION_MORPH_PREVIEW_SCHEMA, previewAnimationMorph } from './animation-morph-command.ts';
import { parseAnimationMorphRetarget } from './animation-morph-retarget-parser.ts';
import { retargetAnimationMorphWeights } from './animation-morph-retarget.ts';
import { sampleAnimationMorphWeights, type AnimationMorphSet } from './animation-morph.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { parseAnimationInstance } from './animation-instance.ts';
const hash = { type: 'string', pattern: '^[a-f0-9]{64}$' };
const { morph: _morph, ...referenceProperties } =
  ANIMATION_MORPH_PREVIEW_SCHEMA.properties;
export const ANIMATION_MORPH_REFERENCE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ANIMATION_MORPH_PREVIEW_SCHEMA.required.filter(
    (key) => key !== 'morph',
  ),
  properties: { ...referenceProperties, expectedMorphHash: hash },
};
const fields = {
  source: ANIMATION_MORPH_REFERENCE_SCHEMA,
  target: ANIMATION_MORPH_REFERENCE_SCHEMA,
  profilePath: {
    type: 'string',
    pattern:
      '^animations/morph-retarget/[a-z0-9][a-z0-9_-]*\\.morph-retarget\\.json$',
    maxLength: 240,
  },
  expectedProfileHash: hash,
};
export const ANIMATION_MORPH_RETARGET_PREVIEW_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [...Object.keys(fields), 'profile'],
  properties: {
    ...fields,
    expectedProfileHash: { anyOf: [hash, { type: 'null' }] },
    profile: { type: 'object' },
  },
};
export const ANIMATION_MORPH_RETARGET_SAMPLE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [...Object.keys(fields), 'state', 'simulationTick'],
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
type Reference = {
  sourcePath: string;
  modelPath: string;
  morphPath: string;
  skinId: string;
  expectedSourceHash: string;
  expectedModelHash: string;
  expectedMorphHash: string;
};
type Reader = Parameters<typeof previewAnimationMorph>[1];
const previewCheck = deferredSchemaValidator(() => new Ajv2020().compile(
  ANIMATION_MORPH_RETARGET_PREVIEW_SCHEMA,
));
const sampleCheck = deferredSchemaValidator(() => new Ajv2020().compile(
  ANIMATION_MORPH_RETARGET_SAMPLE_SCHEMA,
));
function resolve(input: unknown, read: Reader, preview: boolean) {
  const check = preview ? previewCheck.validate : sampleCheck.validate;
  if (!check(input))
    throw Error(
      `ANIMATION_MORPH_RETARGET_ARGUMENT: ${check.errors?.[0]?.message}`,
    );
  const args = input as {
    source: Reference;
    target: Reference;
    profilePath: string;
    expectedProfileHash: string | null;
    profile?: ReturnType<typeof parseAnimationMorphRetarget>;
    state?: ReturnType<typeof parseAnimationInstance>;
    simulationTick?: number;
  };
  const resource = (reference: Reference) => {
    const file = read(reference.morphPath);
    if (!file || file.hash !== reference.expectedMorphHash)
      throw Error('ANIMATION_MORPH_RETARGET_STALE: morph resource changed');
    const plan = previewAnimationMorph(
      { ...reference, morph: JSON.parse(file.source) },
      read,
    );
    return {
      morph: JSON.parse(plan.content) as AnimationMorphSet,
      source: parseAnimationSource(plan.guards[0].source),
      guards: [...plan.guards, file],
    };
  };
  const source = resource(args.source),
    target = resource(args.target),
    prior = read(args.profilePath);
  if ((prior?.hash ?? null) !== args.expectedProfileHash)
    throw Error('ANIMATION_MORPH_RETARGET_STALE: profile changed');
  const profile = parseAnimationMorphRetarget(
    preview ? JSON.stringify(args.profile) : prior!.source,
    source.morph,
    target.morph,
  );
  if (preview && prior && JSON.parse(prior.source).id !== profile.id)
    throw Error(
      'ANIMATION_MORPH_RETARGET_IDENTITY: replacement must preserve profile identity',
    );
  return { args, source, target, prior, profile };
}
export function previewAnimationMorphRetarget(input: unknown, read: Reader) {
  const r = resolve(input, read, true);
  return {
    path: r.args.profilePath,
    prior: r.prior?.source ?? null,
    baseHash: r.prior?.hash ?? null,
    content: JSON.stringify(r.profile, null, 2) + '\n',
    valid: true,
    guards: [
      ...new Map(
        [...r.source.guards, ...r.target.guards].map((f) => [f.path, f]),
      ).values(),
    ],
    operations: [{ command: 'animation.morph.retarget.write', input: r.args }],
    scope:
      'Revision-pinned expression mapping authoring; no scene binding or rendered acceptance.',
  };
}
export function sampleAnimationMorphRetarget(input: unknown, read: Reader) {
  const r = resolve(input, read, false);
  const state = parseAnimationInstance(
    JSON.stringify(r.args.state),
    r.source.source,
  );
  const donor = sampleAnimationMorphWeights(
    r.source.morph,
    r.source.source,
    state,
    r.args.simulationTick!,
  );
  return {
    sourceTick: donor.sourceTick,
    sourceWeights: donor.weights,
    weights: retargetAnimationMorphWeights(
      r.source.morph,
      r.target.morph,
      donor.weights,
      r.profile,
    ),
    scope:
      'Donor clip sampling followed by receiver expression mapping; not geometry or rendered validation.',
  };
}
