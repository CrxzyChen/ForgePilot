import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import { createHash } from 'node:crypto';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { ANIMATION_MORPH_PREVIEW_SCHEMA, previewAnimationMorph } from './animation-morph-command.ts';
import { parseSceneAnimationMorphBinding } from '../resource-validation/animation-morph-retarget-binding.ts';
import { ANIMATION_MORPH_RETARGET_SCHEMA } from './animation-morph-retarget-parser.ts';
import type { AnimationMorphRetargetProfile } from './animation-morph-retarget.ts';
import type { scanAnimationReferences } from './animation-reference-scan.ts';

export const ANIMATION_MORPH_MIGRATION_SCHEMA = {
  ...ANIMATION_MORPH_PREVIEW_SCHEMA,
  required: [...ANIMATION_MORPH_PREVIEW_SCHEMA.required, 'targetMap'],
  properties: {
    ...ANIMATION_MORPH_PREVIEW_SCHEMA.properties,
    expectedMorphHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
    targetMap: {
      type: 'object',
      maxProperties: 64,
      propertyNames: {
        pattern: '^morph-target:[A-Za-z0-9_.:/-]+$',
        maxLength: 160,
      },
      additionalProperties: {
        anyOf: [
          { type: 'null' },
          {
            type: 'string',
            pattern: '^morph-target:[A-Za-z0-9_.:/-]+$',
            maxLength: 160,
          },
        ],
      },
    },
  },
};
export const ANIMATION_MORPH_MIGRATION_WRITE_SCHEMA = {
  ...ANIMATION_MORPH_MIGRATION_SCHEMA,
  required: [
    ...ANIMATION_MORPH_MIGRATION_SCHEMA.required,
    'expectedReferenceRevision',
  ],
  properties: {
    ...ANIMATION_MORPH_MIGRATION_SCHEMA.properties,
    expectedReferenceRevision: { type: 'string', pattern: '^[a-f0-9]{64}$' },
  },
};
const validate = deferredSchemaValidator(() => new Ajv2020().compile(ANIMATION_MORPH_MIGRATION_SCHEMA));
const validateProfile = deferredSchemaValidator(() => new Ajv2020().compile<AnimationMorphRetargetProfile>(
  ANIMATION_MORPH_RETARGET_SCHEMA,
));
const validateWrite = deferredSchemaValidator(() => new Ajv2020().compile(
  ANIMATION_MORPH_MIGRATION_WRITE_SCHEMA,
));
type Reader = Parameters<typeof previewAnimationMorph>[1];
type Scanner = (
  ids: readonly string[],
) => ReturnType<typeof scanAnimationReferences>;
/** Authoritative replacement resource plus an explicit policy for every removed
 * target. Never guess how colliding instance overrides should be combined. */
export function previewAnimationMorphMigration(
  input: unknown,
  read: Reader,
  scan: Scanner,
  write = false,
) {
  const check = write ? validateWrite.validate : validate.validate;
  if (!check(input))
    throw Error(
      `ANIMATION_MORPH_MIGRATION_ARGUMENT: ${check.errors?.[0]?.message}`,
    );
  const { targetMap, expectedReferenceRevision, ...args } = input as Record<
    string,
    unknown
  > & {
    targetMap: Record<string, string | null>;
    expectedReferenceRevision?: string;
  };
  const plan = previewAnimationMorph(args, read);
  const prior = JSON.parse(plan.prior!) as {
    id: string;
    targets: { id: string }[];
  };
  const next = JSON.parse(plan.content) as { targets: { id: string }[] };
  const retained = new Set(next.targets.map((t) => t.id));
  const priorIds = new Set(prior.targets.map((t) => t.id));
  const removed = prior.targets
    .map((t) => t.id)
    .filter((id) => !retained.has(id));
  if (
    !removed.length ||
    removed.length !== Object.keys(targetMap).length ||
    removed.some((id) => !Object.hasOwn(targetMap, id)) ||
    Object.values(targetMap).some((id) => id !== null && !retained.has(id))
  )
    throw Error(
      'ANIMATION_MORPH_MIGRATION_MAP: map every removed target to a surviving target or null',
    );
  const inventory = scan([plan.path, prior.id]);
  if (!inventory.complete)
    throw Error('ANIMATION_MORPH_MIGRATION_SCAN: incomplete reference scan');
  const profiles = [
    ...new Set(
      inventory.references
        .filter(
          (r) => r.id === prior.id && r.path.endsWith('.morph-retarget.json'),
        )
        .map((r) => r.path),
    ),
  ];
  const report = profiles.length
    ? scan([plan.path, prior.id, ...profiles])
    : inventory;
  if (!report.complete)
    throw Error('ANIMATION_MORPH_MIGRATION_SCAN: incomplete reference scan');
  if (write && report.revision !== expectedReferenceRevision)
    throw Error('ANIMATION_MORPH_MIGRATION_STALE: reference inventory changed');
  const hash = createHash('sha256').update(plan.content).digest('hex');
  const documents = new Map<
    string,
    { path: string; prior: string; value: unknown }
  >();
  const documentAt = (path: string) => {
    let document = documents.get(path);
    if (!document) {
      const file = read(path);
      if (
        !file ||
        file.hash !== report.documents.find((d) => d.path === path)?.sha256
      )
        throw Error(
          'ANIMATION_MORPH_MIGRATION_STALE: reference document changed',
        );
      document = { path, prior: file.source, value: JSON.parse(file.source) };
      documents.set(path, document);
    }
    return document;
  };
  const profileRevisions = new Map<string, { before: string; after: string }>();
  for (const path of profiles) {
    const document = documentAt(path),
      profile = document.value;
    if (!validateProfile.validate(profile))
      throw Error('ANIMATION_MORPH_MIGRATION_PROFILE: invalid mapping profile');
    const oldHash = createHash('sha256').update(document.prior).digest('hex');
    const mapping: AnimationMorphRetargetProfile['mapping'] = [];
    for (const entry of profile.mapping) {
      const row = { ...entry };
      let drop = false;
      for (const [owner, key] of [
        ['sourceMorphId', 'sourceTargetId'],
        ['targetMorphId', 'targetTargetId'],
      ] as const) {
        if (profile[owner] !== prior.id) continue;
        if (!priorIds.has(row[key]))
          throw Error(
            'ANIMATION_MORPH_MIGRATION_PROFILE: unknown original mapped target',
          );
        if (Object.hasOwn(targetMap, row[key])) {
          const destination = targetMap[row[key]];
          if (destination === null) drop = true;
          else row[key] = destination;
        }
      }
      if (!drop) mapping.push(row);
    }
    if (!mapping.length)
      throw Error(
        'ANIMATION_MORPH_MIGRATION_PROFILE_EMPTY: detach and remove an empty profile explicitly',
      );
    if (new Set(mapping.map((m) => m.targetTargetId)).size !== mapping.length)
      throw Error(
        'ANIMATION_MORPH_MIGRATION_COLLISION: multiple mappings drive one target',
      );
    profile.mapping = mapping;
    const content = JSON.stringify(profile, null, 2) + '\n';
    profileRevisions.set(path, {
      before: oldHash,
      after: createHash('sha256').update(content).digest('hex'),
    });
  }
  const references = report.references.filter((r) => r.id !== prior.id);
  for (const reference of references.filter((r) => r.id === plan.path)) {
    if (!reference.pointer.endsWith('/morphPath'))
      throw Error(
        `ANIMATION_MORPH_MIGRATION_REFERENCE: unsupported reference ${reference.path}${reference.pointer}`,
      );
    const document = documentAt(reference.path);
    let object = document.value as Record<string, unknown>;
    const donor = reference.pointer.endsWith('/retarget/morphPath');
    for (const token of reference.pointer.split('/').slice(1, donor ? -2 : -1))
      object = object[
        token.replaceAll('~1', '/').replaceAll('~0', '~')
      ] as Record<string, unknown>;
    const envelope = parseSceneAnimationMorphBinding(object);
    if (donor && envelope.schemaVersion !== '1.1.0')
      throw Error(
        'ANIMATION_MORPH_MIGRATION_REFERENCE: invalid donor envelope',
      );
    const binding =
      donor && envelope.schemaVersion === '1.1.0'
        ? envelope.retarget
        : envelope;
    if (
      binding.morphHash !== plan.baseHash ||
      binding.sourceHash !== args.expectedSourceHash ||
      binding.modelHash !== args.expectedModelHash
    )
      throw Error(
        'ANIMATION_MORPH_MIGRATION_STALE: binding revisions must match the replaced resource',
      );
    if (donor) {
      (object.retarget as Record<string, unknown>).morphHash = hash;
      continue;
    }
    const weights: Record<string, number> = {};
    for (const [id, weight] of Object.entries(envelope.weights)) {
      if (!priorIds.has(id))
        throw Error(
          'ANIMATION_MORPH_MIGRATION_TARGET: unknown original override target',
        );
      const destination = Object.hasOwn(targetMap, id) ? targetMap[id] : id;
      if (destination === null) continue;
      if (!retained.has(destination))
        throw Error(
          'ANIMATION_MORPH_MIGRATION_TARGET: unknown override target',
        );
      if (Object.hasOwn(weights, destination))
        throw Error(
          'ANIMATION_MORPH_MIGRATION_COLLISION: multiple overrides map to one target',
        );
      weights[destination] = weight;
    }
    object.morphHash = hash;
    object.weights = weights;
  }
  for (const reference of references.filter((r) =>
    profileRevisions.has(r.id),
  )) {
    if (!reference.pointer.endsWith('/retarget/profilePath'))
      throw Error(
        'ANIMATION_MORPH_MIGRATION_REFERENCE: unsupported profile reference',
      );
    let object = documentAt(reference.path).value as Record<string, unknown>;
    for (const token of reference.pointer.split('/').slice(1, -2))
      object = object[
        token.replaceAll('~1', '/').replaceAll('~0', '~')
      ] as Record<string, unknown>;
    const binding = parseSceneAnimationMorphBinding(object),
      revision = profileRevisions.get(reference.id)!;
    if (
      binding.schemaVersion !== '1.1.0' ||
      binding.retarget.profileHash !== revision.before
    )
      throw Error(
        'ANIMATION_MORPH_MIGRATION_STALE: profile binding revision changed',
      );
    const profile = documentAt(reference.id)
      .value as AnimationMorphRetargetProfile;
    if (
      (profile.sourceMorphId === prior.id &&
        binding.retarget.morphPath !== plan.path) ||
      (profile.targetMorphId === prior.id && binding.morphPath !== plan.path)
    )
      throw Error(
        'ANIMATION_MORPH_MIGRATION_AMBIGUOUS_RESOURCE: shared profile also binds another copy of this resource identity',
      );
    (object.retarget as Record<string, unknown>).profileHash = revision.after;
  }
  return {
    valid: true,
    path: plan.path,
    removedTargetIds: removed,
    targetMap,
    referenceRevision: report.revision,
    references,
    files: [
      ...plan.guards.map((f) => ({
        path: f.path,
        prior: f.source,
        content: f.source,
      })),
      { path: plan.path, prior: plan.prior, content: plan.content },
      ...[...documents.values()].map((d) => ({
        path: d.path,
        prior: d.prior,
        content: JSON.stringify(d.value, null, 2) + '\n',
      })),
    ],
    operations: [
      {
        command: 'animation.morph.migrate',
        input: {
          ...args,
          targetMap,
          expectedReferenceRevision: report.revision,
        },
      },
    ],
    scope:
      'Explicit target migration across JSON morph bindings and retarget profiles; empty profiles require explicit removal. Dynamic script references and import ownership are not migrated.',
  };
}
