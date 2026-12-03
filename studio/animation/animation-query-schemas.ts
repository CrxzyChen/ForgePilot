import { ANIMATION_BONE_LOD_PREVIEW_SCHEMA, ANIMATION_BONE_LOD_READ_SCHEMA } from './animation-bone-lod-authoring.ts';
import { ANIMATION_BONE_LOD_INSPECT_SCHEMA } from './animation-bone-lod-command.ts';
import { ANIMATION_LOD_PREVIEW_SCHEMA, ANIMATION_LOD_READ_SCHEMA } from './animation-lod-authoring.ts';
import { ANIMATION_LOD_SCHEMA } from './animation-lod.ts';
import { ANIMATION_MORPH_RETARGET_PREVIEW_SCHEMA, ANIMATION_MORPH_RETARGET_SAMPLE_SCHEMA } from './animation-morph-retarget-command.ts';
import { ANIMATION_MORPH_MIGRATION_SCHEMA } from './animation-morph-migration.ts';
import { ANIMATION_MORPH_SAMPLE_SCHEMA, ANIMATION_MORPH_PREVIEW_SCHEMA } from './animation-morph-command.ts';
import { ANIMATION_RETARGET_SAMPLE_SCHEMA } from './animation-retarget-command.ts';
import { ANIMATION_RETARGET_PREVIEW_SCHEMA } from './animation-retarget-authoring.ts';
import { ANIMATION_CONSTRAINTS_SAMPLE_SCHEMA } from './animation-constraints-command.ts';
import { ANIMATION_CONSTRAINTS_PREVIEW_SCHEMA } from './animation-constraints-authoring.ts';
import { ANIMATION_WEIGHT_BRUSH_SCHEMA } from './animation-weight-brush.ts';
import { ANIMATION_AUTO_WEIGHTS_SCHEMA } from './animation-auto-weights.ts';
import { ANIMATION_WEIGHT_EDIT_SCHEMA } from './animation-weight-edit.ts';
import { ANIMATION_SKELETON_EDIT_SCHEMA } from './animation-skeleton-edit.ts';
import { ANIMATION_LAYER_EDIT_SCHEMA } from './animation-layer-edit.ts';
import { ANIMATION_MACHINE_EDIT_SCHEMA } from './animation-machine-edit.ts';
import { ANIMATION_CLIP_TRIM_SCHEMA } from './animation-clip-trim.ts';
import { ANIMATION_KEY_EDIT_SCHEMA } from './animation-key-edit.ts';
import { ANIMATION_ROOT_MOTION_QUERY_SCHEMA } from './animation-root-motion-command.ts';
import { ANIMATION_EVENTS_PREVIEW_SCHEMA } from './animation-events-authoring.ts';
import { ANIMATION_EVENTS_QUERY_SCHEMA } from './animation-events-command.ts';
import { ANIMATION_SOCKET_PREVIEW_SCHEMA } from './animation-socket-authoring.ts';
import { ANIMATION_SOCKET_SAMPLE_SCHEMA } from './animation-socket-command.ts';
import { ANIMATION_MACHINE_PREVIEW_SCHEMA } from './animation-machine-authoring.ts';
import { ANIMATION_MACHINE_SAMPLE_SCHEMA } from './animation-machine-command.ts';
import { ANIMATION_LAYER_STACK_PREVIEW_SCHEMA } from './animation-layer-stack-authoring.ts';
import { ANIMATION_LAYER_STACK_SAMPLE_SCHEMA } from './animation-layer-stack-command.ts';
import { ANIMATION_BLEND_TREE_SAMPLE_SCHEMA } from './animation-blend-tree-command.ts';
import { ANIMATION_INSTANCE_SCHEMA } from './animation-instance.ts';

export const ANIMATION_CAPABILITY = {
  contractVersion: '1.0.0',
  sourceVersions: ['1.0.0', '1.1.0', '1.2.0', '1.3.0'],
  status: 'experimental-import-and-skeletal-playback',
  capabilityRevision: 'p49-root-motion-layer-1',
  eventDispatchPolicy: {
    interval: '(previousTick,currentTick]',
    phase: 'before-script-updates-and-snapshot-transitions',
    stateMachine: 'logical-active-playback-only; outgoing-fade-is-visual-only',
    activation: 'tick-zero-markers-do-not-fire-on-activation',
    layers:
      'base-plus-active-masked-layers; dominant-aggregate-leaf-per-tree; semantic-id-ties; deduplicated; no-reference-events',
  },
  discoveryTool: 'animation.describe',
  supported: [
    'fixed-tick-clip-batch-pose-sampling-and-runtime-palette-reuse',
    'versioned-source-and-instance-schemas',
    'morph-resource-first-import-semantic-identity-preview-native-apply-and-rollback',
    'read-only-fixed-tick-morph-weights-and-authoring-position-sampling',
    'morph-reimport-three-way-semantic-merge-revision-guards-and-exact-rollback',
    'morph-target-explicit-remapping-scene-prefab-binding-refresh-and-exact-inverse',
    'scene-direct-clip-morph-binding-overrides-studio-and-native-rendering',
    'script-morph-target-overrides-captured-resources-and-json-restore',
    'state-machine-morph-crossfade-script-restore-and-cross-renderer-viewport',
    'layer-morph-override-additive-script-restore-and-cross-renderer-viewport',
    'read-only-revision-bound-clip-root-motion-rigid-delta',
    'scene-clip-machine-layer-root-motion-preview-native-apply-detach-and-rollback',
    'source-local-validation',
    'registered-editable-mesh-dependencies',
    'fixed-tick-cpu-poses-and-skin-palettes',
    'source-preview-through-shared-changesets',
    'bounded-glb-first-import-through-shared-changesets',
    'identity-preserving-reimport-preview-and-merge',
    'scene-mesh-animation-binding-and-persisted-playback-controls',
    'script-fixed-tick-animation-controls',
    'studio-webgl2-and-native-player-gpu-skinning',
    'independent-instances-and-animated-bounds',
    'source-clip-track-and-key-time-inspection',
    'read-only-fixed-tick-machine-cpu-sampling',
    'versioned-machine-binding-and-crossfade-rendering',
    'script-machine-parameters-fixed-tick-and-checkpoint-restore',
    'studio-machine-binding-and-parameter-preview-apply-rollback',
    'read-only-versioned-1d-blend-tree-cpu-sampling',
    'layer-stack-cpu-sampling-and-revision-guarded-authoring',
    'versioned-layer-bindings-override-additive-and-semantic-bone-masks',
    'script-layer-parameters-independent-leaf-controls-and-checkpoint-restore',
    'studio-and-native-player-layer-gpu-rendering',
    'studio-layer-binding-parameter-preview-apply-rollback',
    'read-only-revision-bound-clip-machine-and-layer-bone-socket-sampling',
    'socket-definition-preview-native-apply-and-rollback',
    'scene-socket-binding-preview-native-apply-detach-and-rollback',
    'studio-socket-inspector-owner-selection-local-position-and-editor-preview',
    'read-only-revision-bound-clip-animation-event-interval-query',
    'timeline-keyframe-trim-state-machine-and-layer-form-editing',
    'persistent-animation-inverse-transaction-undo-redo',
    'skeleton-weight-bounds-and-source-root-trajectory-observation',
    'semantic-skeleton-edit-and-explicit-skin-rebinding',
    'studio-weight-brush-mirror-normalize-and-influence-limits',
    'versioned-two-bone-ik-constraints-script-overrides-and-final-pose-sockets',
    'revision-bound-retarget-profile-preview-apply-rollback-and-studio-mapping-editor',
    'retarget-binding-1.4-donor-clock-target-skin-studio-and-native-rendering',
    'retarget-events-root-motion-kinematic-collision-ik-and-socket-composition',
    'animation-event-resource-preview-native-apply-and-rollback',
    'scene-clip-event-binding-preview-native-apply-detach-and-rollback',
    'state-machine-active-state-event-dispatch-with-visual-only-outgoing-fade',
  ],
  unavailable: [
    'morph-import-ownership-migration',
    'two-dimensional-blend-trees-and-freeform-node-canvas',
    'live-session-control-command',
    'animation-lod-and-performance-acceptance',
    'dedicated-socket-script-query',
  ],
  limitations: [
    'Compression preview supports bounded local LINEAR key reduction and exact STEP plateau removal, with per-track error/key/byte reports. Cubic vector and rotation keys use continuous Bernstein error bounds, including normalization safety; morph resources are retained. LINEAR rotation errors are sampled on an explicit grid and original keys, not certified between samples; local tolerances do not bound world-space or skinned-vertex error. No quantized codec, LOD or performance acceptance is claimed.',
    'Import supports skinned triangles, TRS and versioned morph resources including weight-only clips. Unsupported channels and materials are rejected. Unskinned node meshes support TRS and morph-only animation without fabricated skeletons.',
    'Morph resources support MCP preview/create/edit/rollback, CPU authoring-position sampling, three-way reimport and clip/machine/layer rendering in Studio and native Player. Unmasked layers affect morph channels; explicit bone/node masks exclude them. ctx.setMorphWeight overrides the blended weight; null resumes sampling. Captured revisions and JSON restoration are deterministic. CPU corner deformation precedes GPU skinning. Studio creates morph resources/targets and edits weights, stable-vertex deltas and clip keys with persistent undo/redo, including creation deletion/restoration. The scene Inspector previews binding, revision refresh and detach, preserving same-resource overrides and playback. Full Workbench creation, file discovery, edit, scene binding/refresh and project reopen pass on technical fixtures. Explicit target migration updates scene/prefab override keys and resource revisions with exact inverse; resource relocation uses create/rebind/trash transactions. Studio target removal previews explicit override remapping and removes target tracks; full Workbench migration, automatic scene revision update, project reopen and multi-file undo/redo pass on technical fixtures. Explicit scale/bias morph retarget mappings, reference migration and node clip/layer/machine bindings are supported through shared transactions, Studio and native Player. Import ownership migration remains unavailable.',
    'GUI import uses project-staged GLB with embedded images; external image mappings use shared commands.',
    'Reimport preserves identities and rejects unresolved conflicts or identity deletion requiring migration.',
    'Scene control persists playback anchors; running scripts use ctx.controlAnimation. Source sampling returns no rendered frame.',
    'Machine bindings use ctx.setAnimationParameters before engine:snapshot; transitions evaluate once per tick. Initial checkpoint tick updates parameters for the next transition evaluation. Active fades complete before another transition starts.',
    'Machine definitions and checkpoints are revision-bound. Active fades finish before the next transition; trigger parameters and interruption policies are not implemented.',
    'Studio animated bounds currently read GPU output; large-asset and performance acceptance remain pending.',
    'Layer bindings use nested one-dimensional blend trees with numeric parameters, ordered override/additive layers and explicit semantic target masks. Studio definition forms are supported; two-dimensional blend trees and freeform node canvas are not implemented.',
    'Layer scripts use ctx.setAnimationParameters, ctx.controlAnimation and ctx.controlAnimationLeaf. Each layer checkpoint is source/definition revision-bound; running scripts do not persist authoring changes.',
    'Root motion supports revision-bound clip, machine, layer and retarget bindings, one unit-scale actor and an optional kinematic world-axis box collider. Dynamic pushing, OBB collision and moving-obstacle relative CCD remain unsupported.',
    'Retargeting uses explicit one-to-one semantic bone mappings, compatible coordinate units, positive uniform rest scales and an explicit translation scale per mapping. Animated bone scale is rejected. Binding 1.4 plays a donor clip; retargeting an entire state machine or layer stack is not implemented. Target root extraction precedes target IK and sockets; events use donor clip timing.',
    'Implemented preview features do not imply completed R8 acceptance or a released build.',
  ],
  writeWorkflow: [
    'animation.preview',
    'change.propose',
    'native-approval',
    'change.apply',
    'change.propose_rollback',
  ],
};

export const ANIMATION_COMMAND_DESCRIPTIONS: Record<string, string> = {
  'animation.bone_lod.preview':
    'Preview a revision-pinned bone LOD recipe after sampled quality validation. Returned write requires native ChangeSet approval; no renderer activation.',
  'animation.bone_lod.read':
    'Read a pinned bone LOD recipe and reconstruct its derived source after dependency and sampled quality validation.',
  'animation.bone_lod.inspect':
    'Measure reduced skeleton/skin deformation against registered editable mesh sources across all clips with an explicit sampled position-error limit. Returns a derived source only when accepted; read-only, not continuous certification or renderer activation.',
  'animation.lod.read':
    'Read and validate a saved animation LOD policy at an exact resource revision.',
  'animation.lod.preview':
    'Validate and preview a versioned animation LOD policy resource; returned write operation requires native ChangeSet approval. Does not enable renderer LOD.',
  'animation.lod.sample':
    'Read-only distance-tier visual hold sampling at an exact source revision, with explicit versioned policy and instance. Reports selected level, original/held clocks and measured local/world-origin errors. Does not persist a policy, reduce bones, change gameplay events/root motion or enable renderer LOD.',
  'animation.sample_batch':
    'Read-only batch of validated clip instances at one fixed tick and exact source revision. Reuses equal clip/source-time poses within this call, returns independent semantic pose results and work counts. No event dispatch, root motion, machine/layer advancement, rendering or persistent cache.',
  'animation.compress.preview':
    'Preview deterministic local key reduction at an exact source revision. Explicit translation/scale Euclidean and rotation angular tolerances; reports key counts, bytes, sampled errors and worst ticks. Cubic vector/rotation reduction uses continuous Bernstein bounds and normalization lower bounds; exact STEP boundaries are retained. LINEAR rotation bounds are sampled; no skinned-space guarantee. Returns existing source ChangeSet operations without writes.',
  'animation.layer_stack.edit_preview':
    'Preview semantic tree/layer upserts and removals, base-tree selection and complete layer ordering at exact source/stack revisions. Layer payloads include mode, weight and mask. Validates final references without implicit deletion. Returns audited layer write operations; does not migrate live checkpoints.',
  'animation.machine.edit_preview':
    'Preview an atomic batch of semantic state, transition, parameter and entry-state edits at exact source and machine revisions. No implicit cascading deletion; final references must validate. Returns the existing approved/audited/rollback-capable machine write operation. Does not migrate live checkpoints.',
  'animation.clip.trim_preview':
    'Preview a source-time subclip at an exact revision. Rebase time to zero, preserve vector/STEP curves and resample rotations to LINEAR with bounded sampled angular error and a report. Returns normal source ChangeSet operations; dependent event markers/machine checkpoints are not rewritten. No direct writes.',
  'animation.weights.brush_preview':
    'Preview ordered mesh-local spherical weight brush dabs with explicit vertex mask, smooth falloff, target weight and influence limit. Proportionally redistributes other weights; lowering sole influence requires explicit fallback bone. No writes.',
  'animation.weights.auto_preview':
    'Preview deterministic inverse-square bone-segment distance weights for selected stable vertices and bound bones. Explicit mesh-local distance floor and 1..8 influence limit. Reports discarded weight and geometry guards; no volume/heat solver or writes.',
  'animation.weights.mirror_pairs':
    'Query deterministic mesh-local vertex mirror pairs from registered geometry with explicit axis, offset, tolerance and direction. Returns stable IDs, unmatched/ambiguous diagnostics and dependency guards; no writes or guessed bone mappings.',
  'animation.weights.edit_preview':
    'Preview stable vertex weight replacement, explicit simultaneous vertex/bone-map mirroring, or selected-vertex normalization and strongest-N influence reduction (1..8). Reports discarded weight fraction; rejects zero sums and unknown bindings. Returns source operations without writing.',
  'animation.skeleton.references':
    'Read project JSON references to selected current skeleton, bone or skin IDs at an exact source revision. Returns document hashes, JSON pointers, scan revision and completeness diagnostics. Does not scan script-computed references; incomplete scans are never proof of no dependencies.',
  'animation.skeleton.edit_preview':
    'Preview atomic skeleton/bone edits, explicit rest-pose rebind and cross-skeleton binding with a complete one-to-one bone ID map. Weight values and clip targets are preserved; this does not retarget animation. Stable IDs; no implicit cascading deletion. Preserves weights and keys, rejects cycles and invalid source references. Deleting IDs also requires a complete project JSON reference scan and rejects external references at preview time. Workspace writes recheck removed-ID references during proposal and approved-file validation; project revision changes invalidate pending proposals. Returns guarded ChangeSet source operations without writing.',
  'animation.keys.preview':
    'Preview semantic key upsert/removal or track interpolation changes at a source revision. New cubic handles use zero slopes; existing handles are retained. Returns validated source write operations for ChangeSet approval, audit and rollback; no direct writes.',
  'animation.events.preview':
    'Validate creation or replacement of a versioned event resource; apply returned animation.events.write via ChangeSet native approval, audit and rollback. Does not write during preview.',
  'animation.root_motion.query':
    'Read a revision-bound continuous clip root-motion rigid delta, including looping translation and rotation. No actor or scene mutation.',
  'animation.events.query':
    'Read revision-bound animation events crossed by one continuous clip playback interval (fromTick,toTick]. Enumerates loop crossings with fixed-tick timestamps; no script dispatch or scene mutation.',
  'animation.sockets.preview':
    'Validate socket resource changes; apply returned animation.sockets.write through ChangeSet native approval and rollback.',
  'animation.constraints.preview':
    'Validate versioned IK constraints and source revisions; apply returned animation.constraints.write through native ChangeSet approval and rollback.',
  'animation.constraints.sample':
    'Read revision-bound clip poses after ordered IK constraints at a fixed simulation tick, including endpoint diagnostics. No scene mutation.',
  'animation.retarget.sample':
    'Read source clip motion on a different target skeleton using a versioned explicit bone map and revision guards for both sources and profile. Fixed-tick CPU poses only; no writes or rendering.',
  'animation.retarget.preview':
    'Validate creation or replacement of a retarget profile against both animation revisions. Apply returned animation.retarget.write through native ChangeSet approval, audit and rollback.',
  'animation.morph.preview':
    'Validate a morph resource against animation and model revisions. Submit returned animation.morph.write through ChangeSet native approval, audit and rollback.',
  'animation.morph.migrate_preview':
    'Preview target removal with explicit override remapping and binding revision updates. Apply returned migration through ChangeSet.',
  'animation.morph.retarget.preview':
    'Preview a revision-pinned donor-to-receiver expression mapping resource. Apply through ChangeSet.',
  'animation.morph.retarget.sample':
    'Sample donor clip weights and explicitly map them to receiver expression targets. Read-only; no scene playback.',
  'animation.morph.sample':
    'Read deterministic expression weights and mesh-local authoring positions before skinning. Does not certify derived directions or rendering.',
  'animation.sockets.sample':
    'Read revision-bound bone socket matrices for a clip or final machine/layer checkpoint at a fixed tick; skeleton coordinates only, no scene write.',
  'animation.layer_stack.preview':
    'Validate a layer stack and source revisions without writing. Apply returned animation.layer_stack.write via change.propose and native approval, retaining audit and rollback.',
  'animation.layer_stack.sample':
    'Read-only layered blend tree sampling with source/stack hash guards, explicit masks, override/additive layers and numeric parameters. Returns CPU poses and skin palettes, not a rendered frame.',
  'animation.blend_tree.sample':
    'Read-only nested 1D blend tree CPU sampling with strict source/tree hashes, graph validation and numeric parameters. Returns local poses and skin palettes, not a rendered frame.',
  'animation.machine.preview':
    'Validate a machine definition without writes; submit returned animation.machine.write operation via change.propose and native approval.',
  'animation.machine.sample':
    'Read-only fixed-tick machine CPU sampling with source/definition revision guards and checkpoint validation. Does not write files or render a frame.',
  'animation.describe':
    'Discover frozen source/instance schemas, command schemas, limits and implemented animation scope. No project input required.',
  'animation.query':
    'Read one versioned animation source at expectedSourceHash. Does not validate external mesh dependencies.',
  'animation.validate':
    'Validate source-local hierarchy, keys, weights and bind matrices at expectedSourceHash. Use animation.dependencies for registered editable mesh references.',
  'animation.dependencies':
    'Resolve registered editable model sources, verify source revisions, parts and all weighted vertices. Returns dependency revision guards; does not validate published GLB or material/texture closure.',
  'animation.preview':
    'Validate a candidate source and its editable model dependencies without writes. expectedSourceHash=null creates a new source. Submit returned operations to change.propose and native approval; rollback uses change.propose_rollback.',
  'animation.sample':
    'Sample one clip at an absolute fixed simulation tick and expectedSourceHash. Returns local poses, world matrices and CPU skin palettes. No rendered frame or GPU/Player playback is produced.',
};

const pathProperties = {
  path: { type: 'string', pattern: '^animations/.+\\.animation\\.json$' },
  expectedSourceHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
};

const pathSchema = {
  type: 'object',
  properties: pathProperties,
  required: ['path', 'expectedSourceHash'],
  additionalProperties: false,
};

export const ANIMATION_COMMAND_SCHEMAS = {
  'animation.bone_lod.inspect': ANIMATION_BONE_LOD_INSPECT_SCHEMA,
  'animation.bone_lod.preview': ANIMATION_BONE_LOD_PREVIEW_SCHEMA,
  'animation.bone_lod.read': ANIMATION_BONE_LOD_READ_SCHEMA,
  'animation.lod.read': ANIMATION_LOD_READ_SCHEMA,
  'animation.lod.preview': ANIMATION_LOD_PREVIEW_SCHEMA,
  'animation.lod.sample': {
    type: 'object',
    additionalProperties: false,
    required: [
      'path',
      'expectedSourceHash',
      'state',
      'tick',
      'policy',
      'distance',
    ],
    properties: {
      ...pathProperties,
      state: {
        type: 'object',
        additionalProperties: false,
        properties: ANIMATION_INSTANCE_SCHEMA.properties,
        required: ANIMATION_INSTANCE_SCHEMA.required,
      },
      tick: { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
      policy: ANIMATION_LOD_SCHEMA,
      distance: { type: 'number', minimum: 0, maximum: 1e9 },
    },
  },
  'animation.sample_batch': {
    type: 'object',
    additionalProperties: false,
    required: ['path', 'expectedSourceHash', 'instances', 'tick'],
    properties: {
      ...pathProperties,
      instances: {
        type: 'array',
        maxItems: 4096,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: ANIMATION_INSTANCE_SCHEMA.properties,
          required: ANIMATION_INSTANCE_SCHEMA.required,
        },
      },
      tick: { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
    },
  },
  'animation.layer_stack.edit_preview': ANIMATION_LAYER_EDIT_SCHEMA,
  'animation.machine.edit_preview': ANIMATION_MACHINE_EDIT_SCHEMA,
  'animation.clip.trim_preview': ANIMATION_CLIP_TRIM_SCHEMA,
  'animation.keys.preview': ANIMATION_KEY_EDIT_SCHEMA,
  'animation.weights.mirror_pairs': {
    type: 'object',
    additionalProperties: false,
    required: [
      'path',
      'expectedSourceHash',
      'skinId',
      'axis',
      'offset',
      'tolerance',
      'direction',
    ],
    properties: {
      ...pathProperties,
      skinId: { type: 'string', minLength: 1, maxLength: 160 },
      axis: { enum: ['x', 'y', 'z'] },
      offset: { type: 'number' },
      tolerance: { type: 'number', exclusiveMinimum: 0 },
      direction: { enum: ['positive-to-negative', 'negative-to-positive'] },
    },
  },
  'animation.weights.brush_preview': ANIMATION_WEIGHT_BRUSH_SCHEMA,
  'animation.weights.auto_preview': ANIMATION_AUTO_WEIGHTS_SCHEMA,
  'animation.compress.preview': {
    type: 'object',
    additionalProperties: false,
    required: [
      'path',
      'expectedSourceHash',
      'translationError',
      'rotationErrorRadians',
      'scaleError',
      'sampleStepTicks',
    ],
    properties: {
      ...pathProperties,
      translationError: { type: 'number', minimum: 0 },
      rotationErrorRadians: { type: 'number', minimum: 0, maximum: Math.PI },
      scaleError: { type: 'number', minimum: 0 },
      sampleStepTicks: { type: 'number', exclusiveMinimum: 0, maximum: 1 },
    },
  },
  'animation.weights.edit_preview': ANIMATION_WEIGHT_EDIT_SCHEMA,
  'animation.skeleton.edit_preview': ANIMATION_SKELETON_EDIT_SCHEMA,
  'animation.skeleton.references': {
    type: 'object',
    additionalProperties: false,
    required: ['path', 'expectedSourceHash', 'ids'],
    properties: {
      ...pathProperties,
      ids: {
        type: 'array',
        minItems: 1,
        maxItems: 256,
        uniqueItems: true,
        items: { type: 'string', minLength: 1, maxLength: 160 },
      },
    },
  },
  'animation.events.preview': ANIMATION_EVENTS_PREVIEW_SCHEMA,
  'animation.events.query': ANIMATION_EVENTS_QUERY_SCHEMA,
  'animation.root_motion.query': ANIMATION_ROOT_MOTION_QUERY_SCHEMA,
  'animation.machine.sample': ANIMATION_MACHINE_SAMPLE_SCHEMA,
  'animation.blend_tree.sample': ANIMATION_BLEND_TREE_SAMPLE_SCHEMA,
  'animation.layer_stack.sample': ANIMATION_LAYER_STACK_SAMPLE_SCHEMA,
  'animation.sockets.sample': ANIMATION_SOCKET_SAMPLE_SCHEMA,
  'animation.sockets.preview': ANIMATION_SOCKET_PREVIEW_SCHEMA,
  'animation.constraints.preview': ANIMATION_CONSTRAINTS_PREVIEW_SCHEMA,
  'animation.constraints.sample': ANIMATION_CONSTRAINTS_SAMPLE_SCHEMA,
  'animation.retarget.sample': ANIMATION_RETARGET_SAMPLE_SCHEMA,
  'animation.morph.sample': ANIMATION_MORPH_SAMPLE_SCHEMA,
  'animation.morph.preview': ANIMATION_MORPH_PREVIEW_SCHEMA,
  'animation.morph.migrate_preview': ANIMATION_MORPH_MIGRATION_SCHEMA,
  'animation.morph.retarget.preview': ANIMATION_MORPH_RETARGET_PREVIEW_SCHEMA,
  'animation.morph.retarget.sample': ANIMATION_MORPH_RETARGET_SAMPLE_SCHEMA,
  'animation.retarget.preview': ANIMATION_RETARGET_PREVIEW_SCHEMA,
  'animation.layer_stack.preview': ANIMATION_LAYER_STACK_PREVIEW_SCHEMA,
  'animation.machine.preview': ANIMATION_MACHINE_PREVIEW_SCHEMA,
  'animation.describe': {
    type: 'object',
    properties: {},
    additionalProperties: false,
  },
  'animation.query': pathSchema,
  'animation.validate': pathSchema,
  'animation.dependencies': pathSchema,
  'animation.preview': {
    type: 'object',
    properties: {
      path: pathProperties.path,
      expectedSourceHash: {
        anyOf: [pathProperties.expectedSourceHash, { type: 'null' }],
      },
      source: { type: 'object' },
    },
    required: ['path', 'expectedSourceHash', 'source'],
    additionalProperties: false,
  },
  'animation.sample': {
    type: 'object',
    properties: {
      ...pathProperties,
      clipId: { type: 'string', minLength: 1 },
      simulationTick: {
        type: 'integer',
        minimum: 0,
        maximum: Number.MAX_SAFE_INTEGER,
      },
      simulationTicksPerSecond: { type: 'integer', minimum: 1, maximum: 48000 },
      sourceTick: { type: 'number', minimum: 0, maximum: 1000000000 },
      loop: { type: 'boolean' },
    },
    required: ['path', 'expectedSourceHash', 'clipId'],
    oneOf: [
      {
        required: ['simulationTick', 'simulationTicksPerSecond'],
        not: { required: ['sourceTick'] },
      },
      {
        required: ['sourceTick'],
        not: {
          anyOf: [
            { required: ['simulationTick'] },
            { required: ['simulationTicksPerSecond'] },
          ],
        },
      },
    ],
    additionalProperties: false,
  },
};

export const ANIMATION_READ_COMMANDS = Object.keys(ANIMATION_COMMAND_SCHEMAS);
