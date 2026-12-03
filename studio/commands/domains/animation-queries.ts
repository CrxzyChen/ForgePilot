import type { AnimationCommandResults } from '../../contracts/commands/animation-command-results.ts';
import type { AnimationCommandInputs } from '../../contracts/commands/animation-inputs.generated.ts';
import type { AnimationSourcePreview } from '../../contracts/commands/animation-results.ts';
import { assertAnimationSourcePath } from '../../animation/animation-source-path.ts';
import { ANIMATION_BONE_LOD_PREVIEW_SCHEMA, previewAnimationBoneLod, readAnimationBoneLod } from '../../animation/animation-bone-lod-authoring.ts';
import { ANIMATION_MORPH_RETARGET_SCHEMA } from '../../animation/animation-morph-retarget-parser.ts';
import { inspectAnimationBoneLod } from '../../animation/animation-bone-lod-command.ts';
import { ANIMATION_LOD_PREVIEW_SCHEMA, readAnimationLod, previewAnimationLod } from '../../animation/animation-lod-authoring.ts';
import { sampleAnimationLod } from '../../animation/animation-lod.ts';
import { compressAnimationSource } from '../../animation/animation-compression.ts';
import { ANIMATION_MORPH_RETARGET_PREVIEW_SCHEMA, previewAnimationMorphRetarget, sampleAnimationMorphRetarget } from '../../animation/animation-morph-retarget-command.ts';
import { ANIMATION_MORPH_MIGRATION_WRITE_SCHEMA, previewAnimationMorphMigration } from '../../animation/animation-morph-migration.ts';
import { ANIMATION_MORPH_PREVIEW_SCHEMA, previewAnimationMorph, sampleAnimationMorphCommand } from '../../animation/animation-morph-command.ts';
import { ANIMATION_MORPH_SCHEMA } from '../../animation/animation-morph-parser.ts';
import { sampleAnimationRetargetCommand } from '../../animation/animation-retarget-command.ts';
import { ANIMATION_RETARGET_SCHEMA } from '../../animation/animation-retarget-parser.ts';
import { ANIMATION_RETARGET_PREVIEW_SCHEMA, previewAnimationRetarget } from '../../animation/animation-retarget-authoring.ts';
import { sampleAnimationConstraintsCommand } from '../../animation/animation-constraints-command.ts';
import { previewAnimationConstraints } from '../../animation/animation-constraints-authoring.ts';
import { brushAnimationWeights } from '../../animation/animation-weight-brush.ts';
import { autoAnimationWeights } from '../../animation/animation-auto-weights.ts';
import { animationMirrorPairs } from '../../animation/animation-mirror-pairs.ts';
import { linkAnimationMesh } from '../../animation/animation-mesh-link.ts';
import { editAnimationWeights } from '../../animation/animation-weight-edit.ts';
import type { scanAnimationReferences } from '../../animation/animation-reference-scan.ts';
import { editAnimationSkeleton } from '../../animation/animation-skeleton-edit.ts';
import { previewAnimationLayerEdit } from '../../animation/animation-layer-edit.ts';
import { previewAnimationMachineEdit } from '../../animation/animation-machine-edit.ts';
import { trimAnimationClip } from '../../animation/animation-clip-trim.ts';
import { editAnimationKeys } from '../../animation/animation-key-edit.ts';
import { queryAnimationRootMotion } from '../../animation/animation-root-motion-command.ts';
import eventPayloadSchema from '../../../schemas/animation-event-payload.schema.json' with { type: 'json' };
import { ANIMATION_EVENTS_PREVIEW_SCHEMA, previewAnimationEvents } from '../../animation/animation-events-authoring.ts';
import { queryAnimationEvents } from '../../animation/animation-events-command.ts';
import { ANIMATION_EVENTS_SCHEMA } from '../../animation/animation-events-parser.ts';
import { ANIMATION_SOCKET_PREVIEW_SCHEMA, previewAnimationSockets } from '../../animation/animation-socket-authoring.ts';
import { sampleAnimationSocketCommand } from '../../animation/animation-socket-command.ts';
import { ANIMATION_SOCKET_SCHEMA } from '../../animation/animation-socket-parser.ts';
import { ANIMATION_MACHINE_PREVIEW_SCHEMA, previewAnimationMachine } from '../../animation/animation-machine-authoring.ts';
import { sampleAnimationMachineCommand } from '../../animation/animation-machine-command.ts';
import { ANIMATION_MACHINE_SCHEMA } from '../../animation/animation-machine-parser.ts';
import { ANIMATION_MACHINE_STATE_SCHEMA } from '../../animation/animation-machine-state-parser.ts';
import { ANIMATION_BLEND_TREE_SCHEMA } from '../../animation/animation-blend-tree-parser.ts';
import { ANIMATION_LAYER_STACK_SCHEMA } from '../../animation/animation-layer-stack-parser.ts';
import { previewAnimationLayerStack } from '../../animation/animation-layer-stack-authoring.ts';
import { sampleAnimationLayerStackCommand } from '../../animation/animation-layer-stack-command.ts';
import { sampleAnimationBlendTreeCommand } from '../../animation/animation-blend-tree-command.ts';
import { ANIMATION_SCENE_COMMAND_SCHEMAS } from '../../animation/animation-scene-schemas.ts';
import { animationDiagnosticPath } from '../../resource-validation/animation-diagnostic.ts';
import { ANIMATION_IMPORT_SCHEMA, ANIMATION_IMPORT_INSPECT_SCHEMA, ANIMATION_IMPORT_QUERY_SCHEMA, ANIMATION_REIMPORT_PREVIEW_SCHEMA, ANIMATION_REIMPORT_SCHEMA } from '../../animation/animation-import-schema.ts';
import { ANIMATION_INSTANCE_SCHEMA, parseAnimationInstance } from '../../animation/animation-instance.ts';
import { sampleAnimationInstanceBatch } from '../../animation/animation-batch.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../../../schemas/animation-source.schema.json' with { type: 'json' };
import schema11 from '../../../schemas/animation-source-v1.1.schema.json' with { type: 'json' };
import schema12 from '../../../schemas/animation-source-v1.2.schema.json' with { type: 'json' };
import schema13 from '../../../schemas/animation-source-v1.3.schema.json' with { type: 'json' };
import { parseAnimationSource, ANIMATION_SOURCE_LIMITS } from '../../resource-validation/animation-source.ts';
import { sampleAnimationClip, sampleAnimationSourceTick } from '../../animation/animation-sampler.ts';
import { animationSkinPalette } from '../../animation/animation-skinning.ts';
import { animationWorldMatrices } from '../../engine-math/animation-math.ts';
import { AnimationSourceError } from '../../contracts/animation-source.ts';
import { animationProjectDependencies } from '../../animation/animation-project-dependencies.ts';
import { ANIMATION_COMMAND_SCHEMAS, ANIMATION_CAPABILITY, ANIMATION_READ_COMMANDS } from '../../animation/animation-query-schemas.ts';
import { CommandRegistry } from '../registry.ts';

type Reader = (
  path: string,
) => { path: string; source: string; hash: string } | null;
export type AnimationQueryContext = {
  read: Reader;
  scanReferences?: (
    ids: readonly string[],
  ) => ReturnType<typeof scanAnimationReferences>;
  imports?: {
    inspect(
      input: AnimationCommandInputs['animation.import.inspect'],
    ): AnimationCommandResults['animation.import.inspect'];
    query(
      input: AnimationCommandInputs['animation.import.query'],
    ): AnimationCommandResults['animation.import.query'];
    previewReimport(
      input: AnimationCommandInputs['animation.import.preview_reimport'],
    ): AnimationCommandResults['animation.import.preview_reimport'];
  };
};
type RevisionInput = { path: string; expectedSourceHash: string | null };
function readRevision(input: RevisionInput, read: Reader) {
  assertAnimationSourcePath(input.path);
  const file = read(input.path);
  if ((file?.hash ?? null) !== input.expectedSourceHash)
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_SOURCE_STALE',
        path: '/expectedSourceHash',
        message: 'Source changed; read the current revision before sampling.',
      },
    ]);
  return file;
}
function requiredFile(input: RevisionInput, read: Reader) {
  const file = readRevision(input, read);
  if (!file)
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_REFERENCE',
        path: '/path',
        message: 'Animation source does not exist.',
      },
    ]);
  return file;
}
function loadSource(input: RevisionInput, read: Reader) {
  const file = requiredFile(input, read);
  return {
    file,
    source: parseAnimationSource(file.source),
    revision: { path: file.path, sourceHash: file.hash },
  };
}
const schemas = {
  ...ANIMATION_COMMAND_SCHEMAS,
  'animation.import.inspect': ANIMATION_IMPORT_INSPECT_SCHEMA,
  'animation.import.query': ANIMATION_IMPORT_QUERY_SCHEMA,
  'animation.import.preview_reimport': ANIMATION_REIMPORT_PREVIEW_SCHEMA,
};
const ajv = new Ajv2020();
function parser<C extends keyof AnimationCommandInputs>(command: C) {
  let validate: ReturnType<typeof ajv.compile> | undefined;
  return (input: unknown): AnimationCommandInputs[C] => {
    validate ??= ajv.compile(schemas[command]);
    if (!validate(input))
      throw new AnimationSourceError([
        {
          code: 'ANIMATION_ARGUMENT',
          path: animationDiagnosticPath(validate.errors?.[0]),
          message: validate.errors?.[0]?.message ?? 'Invalid animation query.',
        },
      ]);
    return input as AnimationCommandInputs[C];
  };
}
function importPort(context: AnimationQueryContext) {
  if (!context.imports)
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_IMPORT_CONTEXT',
        path: '/',
        message: 'A project-bound import reader is required.',
      },
    ]);
  return context.imports;
}
export const animationQueries: CommandRegistry<
  keyof AnimationCommandInputs,
  AnimationQueryContext
> = new CommandRegistry({
  'animation.describe': {
    parse: parser('animation.describe'),
    execute() {
      return {
        schema,
        sourceSchemas: {
          '1.0.0': schema,
          '1.1.0': schema11,
          '1.2.0': schema12,
          '1.3.0': schema13,
        },
        capability: ANIMATION_CAPABILITY,
        instanceSchema: ANIMATION_INSTANCE_SCHEMA,
        machineSchema: ANIMATION_MACHINE_SCHEMA,
        machineStateSchema: ANIMATION_MACHINE_STATE_SCHEMA,
        blendTreeSchema: ANIMATION_BLEND_TREE_SCHEMA,
        layerStackSchema: ANIMATION_LAYER_STACK_SCHEMA,
        socketSchema: ANIMATION_SOCKET_SCHEMA,
        retargetSchema: ANIMATION_RETARGET_SCHEMA,
        morphSchema: ANIMATION_MORPH_SCHEMA,
        morphRetargetSchema: ANIMATION_MORPH_RETARGET_SCHEMA,
        eventSchema: ANIMATION_EVENTS_SCHEMA,
        eventPayloadSchema,
        commands: {
          'animation.retarget.write': ANIMATION_RETARGET_PREVIEW_SCHEMA,
          'animation.morph.write': ANIMATION_MORPH_PREVIEW_SCHEMA,
          'animation.morph.migrate': ANIMATION_MORPH_MIGRATION_WRITE_SCHEMA,
          'animation.morph.retarget.write':
            ANIMATION_MORPH_RETARGET_PREVIEW_SCHEMA,
          ...ANIMATION_COMMAND_SCHEMAS,
          ...ANIMATION_SCENE_COMMAND_SCHEMAS,
          'animation.import.inspect': ANIMATION_IMPORT_INSPECT_SCHEMA,
          'animation.import.create': ANIMATION_IMPORT_SCHEMA,
          'animation.machine.write': ANIMATION_MACHINE_PREVIEW_SCHEMA,
          'animation.bone_lod.write': ANIMATION_BONE_LOD_PREVIEW_SCHEMA,
          'animation.lod.write': ANIMATION_LOD_PREVIEW_SCHEMA,
          'animation.sockets.write': ANIMATION_SOCKET_PREVIEW_SCHEMA,
          'animation.events.write': ANIMATION_EVENTS_PREVIEW_SCHEMA,
          'animation.import.query': ANIMATION_IMPORT_QUERY_SCHEMA,
          'animation.import.preview_reimport':
            ANIMATION_REIMPORT_PREVIEW_SCHEMA,
          'animation.import.reimport': ANIMATION_REIMPORT_SCHEMA,
        },
        invocation: {
          readTools: [
            ...ANIMATION_READ_COMMANDS,
            'animation.import.inspect',
            'animation.import.query',
            'animation.import.preview_reimport',
          ],
          proposalTools: Object.keys(ANIMATION_SCENE_COMMAND_SCHEMAS),
          changeSetOperations: [
            'animation.bone_lod.write',
            'animation.lod.write',
            'animation.machine.write',
            'animation.sockets.write',
            'animation.events.write',
            'animation.import.create',
            'animation.import.reimport',
          ],
          note: 'ChangeSet operations are submitted inside change.propose; they are not standalone MCP tools. Scene proposal tools create reviewed proposals, not direct writes.',
        },
        limits: {
          ...ANIMATION_SOURCE_LIMITS,
          workspaceReadBytes: 4 * 1024 * 1024,
        },
        scope:
          'Schemas and implemented preview scope for source authoring, bounded GLB import/reimport, scene bindings and fixed-tick controls. Studio/native Player render bound sources with GPU skinning. Source sampling itself returns no rendered frame; dependency queries cover registered editable sources. AI writes retain shared preview, native approval, audit and rollback. Full R8 acceptance remains pending.',
      } satisfies AnimationCommandResults['animation.describe'];
    },
  },
  'animation.clip.trim_preview': {
    parse: parser('animation.clip.trim_preview'),
    execute(input, context) {
      const { read } = context;
      const args =
        input as AnimationCommandInputs['animation.clip.trim_preview'];
      assertAnimationSourcePath(args.path);
      const file = read(args.path);
      if (!file || file.hash !== args.expectedSourceHash)
        throw Error('ANIMATION_SOURCE_STALE');
      const trimmed = trimAnimationClip(
        parseAnimationSource(file.source),
        args.clipId,
        args.startTick,
        args.endTick,
        args.rotationToleranceRadians,
      );
      const preview = animationQueries.execute(
        'animation.preview',
        {
          path: args.path,
          expectedSourceHash: args.expectedSourceHash,
          source: trimmed.source,
        },
        { read: read },
      );
      return {
        ...preview,
        trim: {
          startTick: args.startTick,
          endTick: args.endTick,
          rotationToleranceRadians: args.rotationToleranceRadians,
          reports: trimmed.reports,
          samples: trimmed.samples,
          scope:
            'Angular error is measured at seven interior samples per adaptive segment, not a continuous mathematical bound. External events and checkpoints are unchanged and require revalidation.',
        },
      } satisfies AnimationCommandResults['animation.clip.trim_preview'];
    },
  },
  'animation.weights.edit_preview': {
    parse: parser('animation.weights.edit_preview'),
    execute(input, context) {
      const { read } = context;
      const args =
        input as AnimationCommandInputs['animation.weights.edit_preview'];
      assertAnimationSourcePath(args.path);
      const file = read(args.path);
      if (!file || file.hash !== args.expectedSourceHash)
        throw Error('ANIMATION_SOURCE_STALE: source missing or changed');
      const result = editAnimationWeights(
        parseAnimationSource(file.source),
        args.skinId,
        args.edits,
      );
      const preview = animationQueries.execute(
        'animation.preview',
        {
          path: args.path,
          expectedSourceHash: args.expectedSourceHash,
          source: result.source,
        },
        { read: read },
      );
      return {
        ...preview,
        weightReports: result.reports,
      } satisfies AnimationCommandResults['animation.weights.edit_preview'];
    },
  },
  'animation.skeleton.edit_preview': {
    parse: parser('animation.skeleton.edit_preview'),
    execute(input, context) {
      const { read, scanReferences } = context;
      const args =
        input as AnimationCommandInputs['animation.skeleton.edit_preview'];
      assertAnimationSourcePath(args.path);
      const file = read(args.path);
      if (!file || file.hash !== args.expectedSourceHash)
        throw Error('ANIMATION_SOURCE_STALE: source missing or changed');
      const original = parseAnimationSource(file.source);
      const candidate = editAnimationSkeleton(original, args.edits);
      const skeletonIds = (value: typeof original) =>
        value.skeletons.flatMap((s) => [s.id, ...s.bones.map((b) => b.id)]);
      const retained = new Set(skeletonIds(candidate));
      const removedIds = skeletonIds(original).filter(
        (id) => !retained.has(id),
      );
      let removedReferences: ReturnType<typeof scanAnimationReferences> | null =
        null;
      if (removedIds.length) {
        if (!scanReferences)
          throw Error(
            'ANIMATION_REFERENCE_SCAN_UNAVAILABLE: deletion requires project scanner',
          );
        removedReferences = scanReferences(removedIds);
        const scannedSource = removedReferences.documents.find(
          (d) => d.path === file.path,
        );
        if (!scannedSource || scannedSource.sha256 !== file.hash)
          throw Error(
            'ANIMATION_SOURCE_STALE: source changed during reference scan',
          );
        if (!removedReferences.complete)
          throw new AnimationSourceError(
            removedReferences.diagnostics.map((d) => ({
              code: 'ANIMATION_REFERENCE_SCAN_INCOMPLETE',
              path: d.path,
              message: d.message,
            })),
          );
        const external = removedReferences.references.filter(
          (r) => r.path !== file.path,
        );
        if (external.length)
          throw new AnimationSourceError(
            external.map((r) => ({
              code: 'ANIMATION_REFERENCE_IN_USE',
              path: r.path + '#' + r.pointer,
              message: 'Cannot remove referenced semantic ID: ' + r.id,
            })),
          );
      }
      const preview = animationQueries.execute(
        'animation.preview',
        {
          path: args.path,
          expectedSourceHash: args.expectedSourceHash,
          source: candidate,
        },
        { read: read },
      );
      return {
        ...preview,
        removedIds,
        removedReferences,
      } satisfies AnimationCommandResults['animation.skeleton.edit_preview'];
    },
  },
  'animation.keys.preview': {
    parse: parser('animation.keys.preview'),
    execute(input, context) {
      const { read } = context;
      const args = input as AnimationCommandInputs['animation.keys.preview'];
      assertAnimationSourcePath(args.path);
      const file = read(args.path);
      if (!file || file.hash !== args.expectedSourceHash)
        throw new Error('ANIMATION_SOURCE_STALE: source missing or changed');
      const candidate = editAnimationKeys(
        parseAnimationSource(file.source),
        args.clipId,
        args.trackId,
        args.edit,
      );
      return animationQueries.execute(
        'animation.preview',
        {
          path: args.path,
          expectedSourceHash: args.expectedSourceHash,
          source: candidate,
        },
        { read: read },
      ) satisfies AnimationCommandResults['animation.keys.preview'];
    },
  },
  'animation.machine.edit_preview': {
    parse: parser('animation.machine.edit_preview'),
    execute(input, context) {
      const { read } = context;
      assertAnimationSourcePath(
        (input as AnimationCommandInputs['animation.machine.edit_preview'])
          .path,
      );
      return previewAnimationMachineEdit(
        input,
        read,
      ) satisfies AnimationCommandResults['animation.machine.edit_preview'];
    },
  },
  'animation.machine.preview': {
    parse: parser('animation.machine.preview'),
    execute(input, context) {
      const { read } = context;
      assertAnimationSourcePath(
        (input as AnimationCommandInputs['animation.machine.preview']).path,
      );
      return previewAnimationMachine(
        input,
        read,
      ) satisfies AnimationCommandResults['animation.machine.preview'];
    },
  },
  'animation.machine.sample': {
    parse: parser('animation.machine.sample'),
    execute(input, context) {
      const { read } = context;
      assertAnimationSourcePath(
        (input as AnimationCommandInputs['animation.machine.sample']).path,
      );
      return sampleAnimationMachineCommand(
        input,
        read,
      ) satisfies AnimationCommandResults['animation.machine.sample'];
    },
  },
  'animation.blend_tree.sample': {
    parse: parser('animation.blend_tree.sample'),
    execute(input, context) {
      const { read } = context;
      assertAnimationSourcePath(
        (input as AnimationCommandInputs['animation.blend_tree.sample']).path,
      );
      return sampleAnimationBlendTreeCommand(
        input,
        read,
      ) satisfies AnimationCommandResults['animation.blend_tree.sample'];
    },
  },
  'animation.layer_stack.sample': {
    parse: parser('animation.layer_stack.sample'),
    execute(input, context) {
      const { read } = context;
      assertAnimationSourcePath(
        (input as AnimationCommandInputs['animation.layer_stack.sample']).path,
      );
      return sampleAnimationLayerStackCommand(
        input,
        read,
      ) satisfies AnimationCommandResults['animation.layer_stack.sample'];
    },
  },
  'animation.root_motion.query': {
    parse: parser('animation.root_motion.query'),
    execute(input, context) {
      const { read } = context;
      assertAnimationSourcePath(
        (input as AnimationCommandInputs['animation.root_motion.query']).path,
      );
      return queryAnimationRootMotion(
        input,
        read,
      ) satisfies AnimationCommandResults['animation.root_motion.query'];
    },
  },
  'animation.events.query': {
    parse: parser('animation.events.query'),
    execute(input, context) {
      const { read } = context;
      assertAnimationSourcePath(
        (input as AnimationCommandInputs['animation.events.query']).path,
      );
      return queryAnimationEvents(
        input,
        read,
      ) satisfies AnimationCommandResults['animation.events.query'];
    },
  },
  'animation.events.preview': {
    parse: parser('animation.events.preview'),
    execute(input, context) {
      const { read } = context;
      assertAnimationSourcePath(
        (input as AnimationCommandInputs['animation.events.preview']).path,
      );
      return previewAnimationEvents(
        input,
        read,
      ) satisfies AnimationCommandResults['animation.events.preview'];
    },
  },
  'animation.sockets.preview': {
    parse: parser('animation.sockets.preview'),
    execute(input, context) {
      const { read } = context;
      assertAnimationSourcePath(
        (input as AnimationCommandInputs['animation.sockets.preview']).path,
      );
      return previewAnimationSockets(
        input,
        read,
      ) satisfies AnimationCommandResults['animation.sockets.preview'];
    },
  },
  'animation.constraints.preview': {
    parse: parser('animation.constraints.preview'),
    execute(input, context) {
      const { read } = context;
      assertAnimationSourcePath(
        (input as AnimationCommandInputs['animation.constraints.preview']).path,
      );
      return previewAnimationConstraints(
        input,
        read,
      ) satisfies AnimationCommandResults['animation.constraints.preview'];
    },
  },
  'animation.bone_lod.preview': {
    parse: parser('animation.bone_lod.preview'),
    execute(input, context) {
      const { read } = context;
      return previewAnimationBoneLod(
        input,
        read,
      ) satisfies AnimationCommandResults['animation.bone_lod.preview'];
    },
  },
  'animation.bone_lod.read': {
    parse: parser('animation.bone_lod.read'),
    execute(input, context) {
      const { read } = context;
      return readAnimationBoneLod(
        input,
        read,
      ) satisfies AnimationCommandResults['animation.bone_lod.read'];
    },
  },
  'animation.lod.preview': {
    parse: parser('animation.lod.preview'),
    execute(input, context) {
      const { read } = context;
      assertAnimationSourcePath(
        (input as AnimationCommandInputs['animation.lod.preview']).path,
      );
      return previewAnimationLod(
        input,
        read,
      ) satisfies AnimationCommandResults['animation.lod.preview'];
    },
  },
  'animation.lod.read': {
    parse: parser('animation.lod.read'),
    execute(input, context) {
      const { read } = context;
      return readAnimationLod(
        input,
        read,
      ) satisfies AnimationCommandResults['animation.lod.read'];
    },
  },
  'animation.bone_lod.inspect': {
    parse: parser('animation.bone_lod.inspect'),
    execute(input, context) {
      const { read } = context;
      assertAnimationSourcePath(
        (input as AnimationCommandInputs['animation.bone_lod.inspect']).path,
      );
      return inspectAnimationBoneLod(
        input,
        read,
      ) satisfies AnimationCommandResults['animation.bone_lod.inspect'];
    },
  },
  'animation.constraints.sample': {
    parse: parser('animation.constraints.sample'),
    execute(input, context) {
      const { read } = context;
      assertAnimationSourcePath(
        (input as AnimationCommandInputs['animation.constraints.sample']).path,
      );
      return sampleAnimationConstraintsCommand(
        input,
        read,
      ) satisfies AnimationCommandResults['animation.constraints.sample'];
    },
  },
  'animation.retarget.preview': {
    parse: parser('animation.retarget.preview'),
    execute(input, context) {
      const { read } = context;
      const args = input as { sourcePath: string; targetPath: string };
      assertAnimationSourcePath(args.sourcePath);
      assertAnimationSourcePath(args.targetPath);
      return previewAnimationRetarget(
        input,
        read,
      ) satisfies AnimationCommandResults['animation.retarget.preview'];
    },
  },
  'animation.retarget.sample': {
    parse: parser('animation.retarget.sample'),
    execute(input, context) {
      const { read } = context;
      const args = input as { sourcePath: string; targetPath: string };
      assertAnimationSourcePath(args.sourcePath);
      assertAnimationSourcePath(args.targetPath);
      return sampleAnimationRetargetCommand(
        input,
        read,
      ) satisfies AnimationCommandResults['animation.retarget.sample'];
    },
  },
  'animation.morph.migrate_preview': {
    parse: parser('animation.morph.migrate_preview'),
    execute(input, context) {
      const { read, scanReferences } = context;
      if (!scanReferences)
        throw Error('ANIMATION_MORPH_MIGRATION_SCAN: scanner required');
      return previewAnimationMorphMigration(
        input,
        read,
        scanReferences,
      ) satisfies AnimationCommandResults['animation.morph.migrate_preview'];
    },
  },
  'animation.morph.retarget.preview': {
    parse: parser('animation.morph.retarget.preview'),
    execute(input, context) {
      const { read } = context;
      return previewAnimationMorphRetarget(
        input,
        read,
      ) satisfies AnimationCommandResults['animation.morph.retarget.preview'];
    },
  },
  'animation.morph.retarget.sample': {
    parse: parser('animation.morph.retarget.sample'),
    execute(input, context) {
      const { read } = context;
      return sampleAnimationMorphRetarget(
        input,
        read,
      ) satisfies AnimationCommandResults['animation.morph.retarget.sample'];
    },
  },
  'animation.sockets.sample': {
    parse: parser('animation.sockets.sample'),
    execute(input, context) {
      const { read } = context;
      assertAnimationSourcePath(
        (input as AnimationCommandInputs['animation.sockets.sample']).path,
      );
      return sampleAnimationSocketCommand(
        input,
        read,
      ) satisfies AnimationCommandResults['animation.sockets.sample'];
    },
  },
  'animation.morph.preview': {
    parse: parser('animation.morph.preview'),
    execute(input, context) {
      const { read } = context;
      assertAnimationSourcePath((input as { sourcePath: string }).sourcePath);
      return previewAnimationMorph(
        input,
        read,
      ) satisfies AnimationCommandResults['animation.morph.preview'];
    },
  },
  'animation.morph.sample': {
    parse: parser('animation.morph.sample'),
    execute(input, context) {
      const { read } = context;
      assertAnimationSourcePath((input as { sourcePath: string }).sourcePath);
      return sampleAnimationMorphCommand(
        input,
        read,
      ) satisfies AnimationCommandResults['animation.morph.sample'];
    },
  },
  'animation.layer_stack.edit_preview': {
    parse: parser('animation.layer_stack.edit_preview'),
    execute(input, context) {
      const { read } = context;
      assertAnimationSourcePath(
        (input as AnimationCommandInputs['animation.layer_stack.edit_preview'])
          .path,
      );
      return previewAnimationLayerEdit(
        input,
        read,
      ) satisfies AnimationCommandResults['animation.layer_stack.edit_preview'];
    },
  },
  'animation.layer_stack.preview': {
    parse: parser('animation.layer_stack.preview'),
    execute(input, context) {
      const { read } = context;
      assertAnimationSourcePath(
        (input as AnimationCommandInputs['animation.layer_stack.preview']).path,
      );
      return previewAnimationLayerStack(
        input,
        read,
      ) satisfies AnimationCommandResults['animation.layer_stack.preview'];
    },
  },
  'animation.preview': {
    parse: parser('animation.preview'),
    execute(input, context) {
      const { read } = context;
      const args = input;
      const file = readRevision(input, read);
      const candidate = parseAnimationSource(JSON.stringify(args.source));
      const dependencies: AnimationSourcePreview['dependencies'] =
        candidate.skins.length || candidate.meshes?.length
          ? animationProjectDependencies(candidate, read)
          : { meshes: [], guards: [] };
      const content = JSON.stringify(candidate, null, 2) + '\n';
      if (new TextEncoder().encode(content).byteLength > 4 * 1024 * 1024)
        throw new AnimationSourceError([
          {
            code: 'ANIMATION_BUDGET',
            path: '/source',
            message:
              'Workspace animation writes currently support up to 4 MiB.',
          },
        ]);
      return {
        path: args.path,
        baseHash: file?.hash ?? null,
        valid: true,
        dependencies,
        operations: [
          file
            ? {
                command: 'project.file.write',
                input: { path: args.path, content, baseHash: file.hash },
              }
            : {
                command: 'project.file.create',
                input: { path: args.path, content },
              },
        ],
        scope:
          'Animation and registered editable mesh sources validated. Published GLB and material/texture closure are not checked.',
      } satisfies AnimationSourcePreview satisfies AnimationCommandResults['animation.preview'];
    },
  },
  'animation.lod.sample': {
    parse: parser('animation.lod.sample'),
    execute(input, context) {
      const { read } = context;
      const { source, revision } = loadSource(input, read);
      const query = input as AnimationCommandInputs['animation.lod.sample'];
      return {
        ...revision,
        ...sampleAnimationLod(
          source,
          parseAnimationInstance(JSON.stringify(query.state), source),
          query.tick,
          query.policy,
          query.distance,
        ),
      } satisfies AnimationCommandResults['animation.lod.sample'];
    },
  },
  'animation.sample_batch': {
    parse: parser('animation.sample_batch'),
    execute(input, context) {
      const { read } = context;
      const { source, revision } = loadSource(input, read);
      const query = input as AnimationCommandInputs['animation.sample_batch'];
      return {
        ...revision,
        ...sampleAnimationInstanceBatch(
          source,
          query.instances.map((state) =>
            parseAnimationInstance(JSON.stringify(state), source),
          ),
          query.tick,
        ),
      } satisfies AnimationCommandResults['animation.sample_batch'];
    },
  },
  'animation.compress.preview': {
    parse: parser('animation.compress.preview'),
    execute(input, context) {
      const { read } = context;
      const { file, source } = loadSource(input, read);
      const query =
        input as AnimationCommandInputs['animation.compress.preview'];
      const result = compressAnimationSource(source, {
        translationError: query.translationError,
        rotationErrorRadians: query.rotationErrorRadians,
        scaleError: query.scaleError,
        sampleStepTicks: query.sampleStepTicks,
      });
      const preview = animationQueries.execute(
        'animation.preview',
        {
          path: file.path,
          expectedSourceHash: file.hash,
          source: result.source,
        },
        { read: read },
      );
      return {
        ...preview,
        compressionReport: result.report,
      } satisfies AnimationCommandResults['animation.compress.preview'];
    },
  },
  'animation.weights.brush_preview': {
    parse: parser('animation.weights.brush_preview'),
    execute(input, context) {
      const { read } = context;
      const { file, source } = loadSource(input, read);
      const query =
        input as AnimationCommandInputs['animation.weights.brush_preview'];
      const dependencies = animationProjectDependencies(source, read);
      const mesh = dependencies.meshes.find((m) => m.skinId === query.skinId);
      if (!mesh) throw Error('ANIMATION_WEIGHT_TARGET: unknown skin');
      const model = read(mesh.sourcePath);
      if (!model || model.hash !== mesh.sourceHash)
        throw Error('ANIMATION_DEPENDENCY: mesh changed during query');
      const result = brushAnimationWeights(
        source,
        linkAnimationMesh(source, query.skinId, {
          id: mesh.resourceId,
          source: model.source,
        }),
        query,
      );
      const preview = animationQueries.execute(
        'animation.preview',
        {
          path: file.path,
          expectedSourceHash: file.hash,
          source: result.source,
        },
        { read: read },
      );
      return {
        ...preview,
        weightReports: result.reports,
        brushScope: result.scope,
      } satisfies AnimationCommandResults['animation.weights.brush_preview'];
    },
  },
  'animation.weights.auto_preview': {
    parse: parser('animation.weights.auto_preview'),
    execute(input, context) {
      const { read } = context;
      const { file, source } = loadSource(input, read);
      const query =
        input as AnimationCommandInputs['animation.weights.auto_preview'];
      const dependencies = animationProjectDependencies(source, read);
      const mesh = dependencies.meshes.find((m) => m.skinId === query.skinId);
      if (!mesh) throw Error('ANIMATION_WEIGHT_TARGET: unknown skin');
      const model = read(mesh.sourcePath);
      if (!model || model.hash !== mesh.sourceHash)
        throw Error('ANIMATION_DEPENDENCY: mesh changed during query');
      const vertices = linkAnimationMesh(source, query.skinId, {
        id: mesh.resourceId,
        source: model.source,
      });
      const result = autoAnimationWeights(source, vertices, query);
      const preview = animationQueries.execute(
        'animation.preview',
        {
          path: file.path,
          expectedSourceHash: file.hash,
          source: result.source,
        },
        { read: read },
      );
      return {
        ...preview,
        weightReports: result.reports,
        method: result.method,
      } satisfies AnimationCommandResults['animation.weights.auto_preview'];
    },
  },
  'animation.weights.mirror_pairs': {
    parse: parser('animation.weights.mirror_pairs'),
    execute(input, context) {
      const { read } = context;
      const { source, revision } = loadSource(input, read);
      const query =
        input as AnimationCommandInputs['animation.weights.mirror_pairs'];
      const dependencies = animationProjectDependencies(source, read);
      const mesh = dependencies.meshes.find((m) => m.skinId === query.skinId);
      if (!mesh) throw Error('ANIMATION_WEIGHT_TARGET: unknown skin');
      const model = read(mesh.sourcePath);
      if (!model || model.hash !== mesh.sourceHash)
        throw Error('ANIMATION_DEPENDENCY: mesh changed during query');
      const vertices = linkAnimationMesh(source, query.skinId, {
        id: mesh.resourceId,
        source: model.source,
      });
      return {
        ...revision,
        skinId: query.skinId,
        plane: {
          axis: query.axis,
          offset: query.offset,
          tolerance: query.tolerance,
          direction: query.direction,
        },
        dependencies,
        ...animationMirrorPairs(vertices, query),
      } satisfies AnimationCommandResults['animation.weights.mirror_pairs'];
    },
  },
  'animation.skeleton.references': {
    parse: parser('animation.skeleton.references'),
    execute(input, context) {
      const { read, scanReferences } = context;
      const { file, source, revision } = loadSource(input, read);
      const ids = (
        input as AnimationCommandInputs['animation.skeleton.references']
      ).ids;
      const known = new Set([
        ...source.skeletons.flatMap((s) => [s.id, ...s.bones.map((b) => b.id)]),
        ...source.skins.map((s) => s.id),
      ]);
      if (ids.some((id) => !known.has(id)))
        throw Error('ANIMATION_REFERENCE: unknown skeleton, bone or skin ID');
      if (!scanReferences)
        throw Error(
          'ANIMATION_REFERENCE_SCAN_UNAVAILABLE: project scanner required',
        );
      const report = scanReferences(ids);
      const scannedSource = report.documents.find(
        (document) => document.path === file.path,
      );
      if (scannedSource && scannedSource.sha256 !== file.hash)
        throw Error(
          'ANIMATION_SOURCE_STALE: source changed during reference scan',
        );
      return {
        ...revision,
        ids,
        ...report,
      } satisfies AnimationCommandResults['animation.skeleton.references'];
    },
  },
  'animation.dependencies': {
    parse: parser('animation.dependencies'),
    execute(input, context) {
      const { read } = context;
      const { source, revision } = loadSource(input, read);
      return {
        ...revision,
        ...animationProjectDependencies(source, read),
      } satisfies AnimationCommandResults['animation.dependencies'];
    },
  },
  'animation.query': {
    parse: parser('animation.query'),
    execute(input, context) {
      const { read } = context;
      const { source, revision } = loadSource(input, read);
      return {
        ...revision,
        source,
      } satisfies AnimationCommandResults['animation.query'];
    },
  },
  'animation.validate': {
    parse: parser('animation.validate'),
    execute(input, context) {
      const { read } = context;
      const file = requiredFile(input, read);
      try {
        parseAnimationSource(file.source);
        return {
          path: file.path,
          sourceHash: file.hash,
          valid: true,
          diagnostics: [],
          scope:
            'Source-local integrity only; external mesh resources are not validated.',
        } satisfies AnimationCommandResults['animation.validate'];
      } catch (error) {
        if (!(error instanceof AnimationSourceError)) throw error;
        return {
          path: file.path,
          sourceHash: file.hash,
          valid: false,
          diagnostics: error.diagnostics,
        } satisfies AnimationCommandResults['animation.validate'];
      }
    },
  },
  'animation.sample': {
    parse: parser('animation.sample'),
    execute(input, context) {
      const { read } = context;
      const args = input;
      const { source, revision } = loadSource(input, read);
      const sample =
        args.sourceTick !== undefined
          ? sampleAnimationSourceTick(
              source,
              args.clipId,
              args.sourceTick,
              args.loop,
            )
          : sampleAnimationClip(
              source,
              args.clipId,
              args.simulationTick!,
              args.simulationTicksPerSecond!,
              args.loop,
            );
      const poses = new Map(
        sample.poses.map((entry) => [entry.id, entry.pose]),
      );
      return {
        ...revision,
        sample,
        nodeMatrices: [...animationWorldMatrices(source.nodes, poses)].map(
          ([id, matrix]) => ({ id, matrix }),
        ),
        skeletons: source.skeletons.map((skeleton) => ({
          id: skeleton.id,
          bones: [...animationWorldMatrices(skeleton.bones, poses)].map(
            ([id, matrix]) => ({ id, matrix }),
          ),
        })),
        skins: source.skins.map((skin) => ({
          id: skin.id,
          bones: [...animationSkinPalette(source, skin.id, poses)].map(
            ([id, matrix]) => ({ id, matrix }),
          ),
        })),
      } satisfies AnimationCommandResults['animation.sample'];
    },
  },
  'animation.import.inspect': {
    parse: parser('animation.import.inspect'),
    execute: (input, context) => importPort(context).inspect(input),
  },
  'animation.import.query': {
    parse: parser('animation.import.query'),
    execute: (input, context) => importPort(context).query(input),
  },
  'animation.import.preview_reimport': {
    parse: parser('animation.import.preview_reimport'),
    execute: (input, context) => importPort(context).previewReimport(input),
  },
});
