import { MCP_BUILD_COST_SCHEMA, selectMcpBuildCost, withMcpBuildCost, type McpBuildCostObserver } from './mcp-build-cost.ts';
import { RESTRICTED_PLATFORM_REQUEST_SCHEMA } from '../contracts/restricted-platform.ts';
import { readInstalledSdkContract } from '../capabilities/installed-sdk-contract.ts';
import {NATIVE_DEBUG_CAPABILITIES} from '../contracts/native-debug-capabilities.ts';
import {SCRIPT_DEBUG_TOOLS} from '../contracts/commands/script-debug-schemas.ts';
import { callNativeRuntimeBridge } from './native-runtime-bridge-client.ts';
import { hasStudioRuntimeConnection, runtimeToolView } from './native-runtime-tool-view.ts';
import { NATIVE_LIVE_TOOLS } from '../commands/native-live-tools.ts';
import { runtimeReportView, RUNTIME_TRACE_VIEW_PROPERTIES } from '../workspace/runtime-report-view.ts';
import { testReportView, TEST_REPORT_VIEW_PROPERTIES } from '../workspace/runtime-test-report-view.ts';
import { modelJobCommands } from '../commands/domains/model-jobs.ts';
import { mcpErrorResult } from './mcp-error-result.ts';
import { admitMcpToolEnvelope, validMcpRequestMetadata } from './mcp-wire-admission.ts';
import { prepareAdmittedMcpMediaFrame } from './mcp-media-frame.ts';
import { MCP_RUNTIME_TRACE_COMPONENTS_SCHEMA, parseMcpRuntimeTraceRequest } from './mcp-runtime-trace.ts';
import { McpOutput } from './mcp-output.ts';
import { createMcpOutputStream } from './mcp-output-stream.ts';
import { McpInput } from './mcp-input.ts';
import { NATIVE_UI_TOOLS } from '../commands/native-ui-tool-descriptors.ts';
import { linkRuntimeObservation } from './runtime-observation-completion.ts';
import { assetCommands, bridgedAssetCommands } from '../commands/domains/asset-jobs.ts';
import { animationQueries } from '../commands/domains/animation-queries.ts';
import type { ChangeFilePage, StudioChangeSet } from '../contracts/commands/changesets.ts';
import { mcpJsonResult, mcpResponseBytes, reviewFileResult, REVIEW_ENVELOPE_BYTES } from './mcp-review-page.ts';
import { McpChangeReview, parseReviewApply, sendReviewPage } from './mcp-change-review.ts';
import { changeCommands, type ChangeSetContext } from '../commands/domains/changesets.ts';
import { executeChangeTool } from './change-command-adapter.ts';

import { ANIMATION_BACKGROUND_COMMANDS } from '../animation/animation-background-commands.ts';
import { SCENE_ANIMATION_CONTROL_PROPERTIES, SCENE_MESH_ANIMATION_PROPERTIES, SCENE_MESH_SOCKET_PROPERTIES, SCENE_MESH_EVENTS_PROPERTIES, SCENE_MESH_ROOT_MOTION_PROPERTIES, SCENE_MESH_CONSTRAINTS_PROPERTIES, SCENE_MESH_MORPH_PROPERTIES, SCENE_MESH_LOD_PROPERTIES, SCENE_MESH_BONE_LOD_PROPERTIES, SCENE_MESH_BONE_LOD_BATCH_PROPERTIES, SCENE_MESH_LOD_BATCH_PROPERTIES, ANIMATION_SCENE_COMMAND_SCHEMAS } from '../animation/animation-scene-schemas.ts';
import { createHash } from 'node:crypto';
import { assertGameSdkProject } from '../compiler/game-sdk-contract.ts';
import { ANIMATION_COMMAND_SCHEMAS, ANIMATION_COMMAND_DESCRIPTIONS, ANIMATION_CAPABILITY } from '../animation/animation-query-schemas.ts';

import { ANIMATION_IMPORT_INSPECT_SCHEMA, ANIMATION_IMPORT_QUERY_SCHEMA, ANIMATION_REIMPORT_PREVIEW_SCHEMA, ANIMATION_IMPORT_DESCRIPTION } from '../animation/animation-import-schema.ts';
import { modelPreviewSettingsHash } from '../model/model-preview-settings.ts';
import workspacePackage from '../../package.json' with { type: 'json' };
import { readPackageVerificationWithImage } from '../workspace/game-package-verification.ts';
import { runtimeObservationImage, type RuntimeObservation } from '../workspace/runtime-observation-service.ts';
import { DIRECTIONAL_SHADOW_SETTINGS_SCHEMA } from '../contracts/render-settings.ts';
import { MODEL_OBSERVATION_FOCUS_SCHEMA, modelObservationFocus } from '../model/model-observation-focus.ts';
import { modelObservationDiagnostic } from '../model/model-observation-diagnostic.ts';
import { MODEL_OBSERVATION_VIEW_NAMES, modelObservationSelection } from '../model/model-observation-views.ts';
import { MODEL_OBSERVATION_LIGHTING_SCHEMA, modelObservationLighting } from '../model/model-observation-lighting.ts';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { ProjectError } from '../contracts/project.ts';

import { MODEL_PREVIEW_INPUT_SCHEMA } from '../model/model-authoring-schema.ts';
import { ModelBuildJobs } from '../model/model-build-jobs.ts';
import { runOwnedModelObservation, listModelObservations } from '../model/model-observation-jobs.ts';
import { MODEL_JOB_COMMANDS, MODEL_JOB_TOOLS } from '../contracts/commands/model-job-schemas.ts';
import { StudioChangeSetService } from '../workspace/changesets/index.ts';
import { candidateInspectionResult, summarizeChange, summarizeTest } from './mcp-result-projections.ts';
import { StudioCommandRegistry } from '../workspace/studio-command-registry.ts';
import { StudioAssetJobBroker } from '../workspace/asset-jobs/index.ts';
import { StudioGameBuildService } from '../workspace/studio-game-build-service.ts';
import { CompletionRunService } from '../workspace/completion-run-service.ts';
import { mcpCompletionContext, captureMcpCompletionLink, mcpCompletionRun } from '../workspace/mcp-completion-context.ts';

const MCP_PROTOCOL_VERSION = '2025-06-18';

type JsonRpcRequest = {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: unknown;
};

type ToolDescriptor = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean };
};

const emptySchema = {
  type: 'object',
  properties: {},
  additionalProperties: false,
};
const pathSchema = {
  type: 'object',
  properties: { path: { type: 'string' } },
  required: ['path'],
  additionalProperties: false,
};
const importSourceProperties = {
  sourceRef: { type: 'string', pattern: '^model-input:[a-f0-9]{64}$' },
  missingNormals: { type: 'string', enum: ['reject', 'generate-flat'] },
  materialPolicy: { type: 'string', enum: ['strict', 'base-color-only'] },
  objSettings: {
    type: 'object',
    properties: {
      metersPerUnit: { type: 'number', exclusiveMinimum: 0, maximum: 1e6 },
      upAxis: { type: 'string', enum: ['Y', 'Z'] },
    },
    required: ['metersPerUnit', 'upAxis'],
    additionalProperties: false,
  },
};
const importSourceChoice = [
  {
    required: ['sourceRef'],
    not: { anyOf: [{ required: ['sourcePath'] }, { required: ['files'] }] },
  },
  { required: ['sourcePath', 'files'], not: { required: ['sourceRef'] } },
];
const tools: ToolDescriptor[] = [
  [
    'runtime.connection.describe',
    'Describe standalone ownership or verify the configured Studio native owner without starting or advancing it. Returns no connection credentials.',
    emptySchema,
  ],
  [
    'model.import.inspect',
    'Inspect the supported static GLB/glTF/OBJ subset using project-relative sourcePath/files or an existing immutable sourceRef (never both). No arbitrary disk/network access. OBJ requires objSettings with explicit metersPerUnit and Y/Z upAxis. missingNormals may explicitly generate-flat; materialPolicy base-color-only permits only reported lossy conversions, not arbitrary unsupported features. Review compatibility diagnostics before proceeding. To persist, propose model.import.create with the same input, expectedSnapshotHash=report.snapshotHash, expectedSettingsHash=report.settingsHash and an explicit license. Editing and model.resource.publish are separate shared workflows; inspect success is not proof of complete format fidelity.',
    {
      type: 'object',
      properties: {
        ...importSourceProperties,
        importId: { type: 'string' },
        modelId: { type: 'string' },
        resourceId: { type: 'string' },
        sourcePath: { type: 'string' },
        files: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          maxItems: 256,
        },
      },
      required: ['importId', 'modelId', 'resourceId'],
      oneOf: importSourceChoice,
      additionalProperties: false,
    },
  ],
  [
    'model.import.query',
    'Reconstruct an imported model from project-owned snapshots, verify hashes, apply editing overlays and return stable IDs. Does not require original staging files. Use model.import.preview_edit then change.propose with command model.import.edit. To publish the edited model as a game resource, use the shared model.resource publication workflow; editing alone does not update published runtime artifacts.',
    {
      type: 'object',
      properties: { importId: { type: 'string' } },
      required: ['importId'],
      additionalProperties: false,
    },
  ],
  [
    'model.import.preview_retire_inputs',
    'Preview retirement of explicitly selected duplicate original GLB inputs after verifying the complete project-owned import snapshot and all author references. Preserves exact generated provenance and review metadata in versioned origin receipts; does not delete owned sources or published models. Supply importId and expectedDescriptorHash from model.import.query, plus original assetId/expectedHash pairs. This read-only plan is not complete compiler admission. Apply through change.propose using model.import.retire_inputs with the same input; the original ChangeSet performs full candidate compilation, review, guarded commit and undo. Ambiguous, referenced, changed or non-identical inputs are refused.',
    {
      type: 'object',
      properties: {
        importId: { type: 'string' },
        expectedDescriptorHash: { type: 'string', pattern: '^[0-9a-f]{64}$' },
        inputs: { type: 'array', minItems: 1, maxItems: 256, items: {
          type: 'object', properties: {
            assetId: { type: 'string' },
            expectedHash: { type: 'string', pattern: '^[0-9a-f]{64}$' },
          }, required: ['assetId', 'expectedHash'], additionalProperties: false,
        } },
      },
      required: ['importId', 'expectedDescriptorHash', 'inputs'],
      additionalProperties: false,
    },
  ],
  [
    'model.import.preview_duplicate',
    'Preview an independent copy of an imported model without writing. Read sourceImportId and expectedDescriptorHash from model.import.query; supply fresh importId, modelId and resourceId. Copies owned source and image snapshots plus edit overlays, preserves document-local part/material IDs and provenance, and rejects occupied identities or paths. Apply the same input through change.propose with command model.import.duplicate and configured approval. The copy is unpublished: publish it separately and bind only intended instances; existing source instances are unchanged.',
    {
      type: 'object',
      properties: {
        sourceImportId: { type: 'string' },
        expectedDescriptorHash: { type: 'string', pattern: '^[0-9a-f]{64}$' },
        importId: { type: 'string' },
        modelId: { type: 'string' },
        resourceId: { type: 'string' },
      },
      required: [
        'sourceImportId',
        'expectedDescriptorHash',
        'importId',
        'modelId',
        'resourceId',
      ],
      additionalProperties: false,
    },
  ],
  [
    'model.import.preview_reimport',
    'Preview replacement of an imported static GLB/glTF/OBJ model using project sourcePath/files or an existing immutable sourceRef. Copy expectedDescriptorHash from model.import.query. Omitted settings inherit persisted import settings; provide explicit objSettings when switching to OBJ. Preserves unambiguous semantic IDs and local overlays. Resolve conflicts explicitly with same-kind {previousId,sourceKey} from the returned identity candidates; never use array indices. Nothing is written. When ready, propose model.import.reimport with the same input plus expectedSnapshotHash=report.snapshotHash and expectedSettingsHash=report.settingsHash. This updates authoring snapshots only; published artifacts remain unchanged until a separate model.resource.publish transaction.',
    {
      type: 'object',
      properties: {
        importId: { type: 'string' },
        expectedDescriptorHash: { type: 'string' },
        sourcePath: { type: 'string' },
        ...importSourceProperties,
        files: {
          type: 'array',
          minItems: 1,
          maxItems: 256,
          items: { type: 'string' },
        },
        resolutions: {
          type: 'array',
          maxItems: 266,
          items: {
            type: 'object',
            properties: {
              previousId: { type: 'string' },
              sourceKey: { type: 'string' },
            },
            required: ['previousId', 'sourceKey'],
            additionalProperties: false,
          },
        },
      },
      required: ['importId', 'expectedDescriptorHash'],
      oneOf: importSourceChoice,
      additionalProperties: false,
    },
  ],
  [
    'model.import.preview_edit',
    'material.alpha {id,value:{alphaMode:"OPAQUE"|"MASK"|"BLEND",alphaCutoff?:number}} sets alpha behavior; cutoff is only for MASK in [0,1]. BLEND preserves factor/texture alpha, uses per-part depth sorting and has no opaque shadow casting. Intersecting translucent surfaces can sort incorrectly; BLEND with outline is rejected. material.color can set alpha in [0,1] for MASK/BLEND. ' +
      'Normal-map support: material.texture also accepts channel normalTexture with the same exact image resourceId/sha256 snapshot. It preserves existing strength and sampler, prepares missing Mikk tangents from valid UV0, and rejects degenerate UVs. material.normal-scale {id,value:number} sets strength 0–4 on an assigned normal texture; zero disables shading detail. Normal RGB is linear and alpha ignored. material.pbr {id,value:{metallic,roughness}} enables direct-light PBR with both factors in 0–1 and removes mutually exclusive Toon; value:null removes PBR and its texture and restores legacy diffuse factors. material.texture channel metallicRoughnessTexture requires PBR mode and UV0, uses the same verified image resourceId/sha256 snapshot, preserves sampler, and samples linear G times roughness / B times metallic (R/A ignored). material.texture channel occlusionTexture uses the same verified snapshot and UV0, preserves sampler and AO strength (default 1). material.occlusion-strength {id,value:number} changes assigned AO strength in 0–1; zero disables it. AO samples linear R, ignores G/B/A and attenuates only ambient fill, not direct light/emission. Texture value:null removes the channel. Environment reflection is not supported. These operations never change original model bytes or silhouette. ' +
      'Preview imported-model overlays without writing. Every operation includes kind. Supported: node.rename/material.rename {id,value}; node.transform {id,translation:[x,y,z],rotation:[x,y,z,w],scale:[x,y,z]}; material.color {id,value:[r,g,b,1]}; material.emissive {id,value:[r,g,b]} sets bounded linear emission RGB [0,1]; material.texture {id,channel?:baseColorTexture|emissiveTexture,value:null|{resourceId,sha256}} (channel defaults to baseColorTexture) to remove or snapshot a ready project PNG/JPEG at its exact hash (UV0 required); node.duplicate {id,value:{name,ids:[{sourceId,id}]}} with fresh semantic IDs for the entire subtree; node.delete {id}; node.group {id,value:{name,children:[semanticId]}} for disjoint subtrees under a fresh group ID. node.add-parametric {id,value:{name,parentId,materialId,geometry,parameters}} adds one local Model Recipe geometry under an existing parent or null, using an existing material and a fresh part ID. geometry supports box, plane, sphere, cylinder and extrusion; parameters are scoped to this local part and use the Model Recipe scalar grammar. node.geometry {id,value:{geometry,parameters}} changes only locally authored geometry (nodes with localParametric), never reverse-engineers imported meshes. Copy expectedDescriptorHash and semantic targets from model.import.query. Read image IDs/hashes from the project asset manifest. Submit the same input through change.propose using command model.import.edit; preserve configured approval and audit. Original files are not overwritten. Arbitrary mesh topology editing remains unsupported.',
    {
      type: 'object',
      properties: {
        importId: { type: 'string' },
        expectedDescriptorHash: { type: 'string' },
        operations: {
          type: 'array',
          minItems: 1,
          maxItems: 128,
          items: { type: 'object' },
        },
      },
      required: ['importId', 'expectedDescriptorHash', 'operations'],
      additionalProperties: false,
    },
  ],
  [
    'model.resource.query',
    'Inspect a model resource: publication state, current source/manifest/artifact hashes, integrity diagnostics and versioned exportCompatibility. This report describes current resolved authoring materials, not a stale published artifact; use status and publishedSourceHash to distinguish them. Material-ID warnings explain external GLB viewer downgrades; ForgePilot extras are not standard-viewer fidelity guarantees. Invalid sources may return a null report. To publish, use change.propose with command model.resource.publish and input {path, resourceId, expectedSourceHash, expectedManifestHash, expectedArtifactHash}; copy current hashes from this query, use null artifact hash only for an unpublished resource. Publication includes the report in its plan and persisted import settings. To bind a ready resource, propose model.resource.bind with the same resource/hash fields plus {scene, objectId, componentId, expectedSceneHash}; target an existing render:mesh3d component and read the saved scene hash first. Apply through configured approval, never write resource files directly.',
    {
      type: 'object',
      properties: { path: { type: 'string' }, resourceId: { type: 'string' } },
      required: ['path', 'resourceId'],
      additionalProperties: false,
    },
  ],
  [
    'model.describe',
    'Discover the bounded model recipe schema and shared semantic commands. Propose model.create/model.edit through change.propose; never write model files directly.',
    emptySchema,
  ],
  [
    'model.resource.references',
    'Read exact stable resource ID references in scene/Prefab render:mesh3d.mesh fields. Returns document/object/component IDs and source hashes, including disabled objects. Inspect complete and diagnostics: malformed files, links and scan limits must not be mistaken for zero references. Before model.resource.publish, require complete=true, review the impact and pass revision as expectedReferenceRevision to reject changed references. Does not scan script strings, legacy path references or runtime memory.',
    {
      type: 'object',
      properties: { resourceId: { type: 'string' } },
      required: ['resourceId'],
      additionalProperties: false,
    },
  ],
  [
    'model.query',
    'Read a model recipe and source hash. Optional selection returns a control-mesh element and bounded incident IDs, a uv-island anchored by a source face ID, a sweep path-node/profile-point with ordered neighbors, or a loft-section with source points. No generated handles. Never edit a truncated island as if complete; read full source. Query again after edits. Does not change UI selection or authorize writes.',
    {
      type: 'object',
      properties: {
        path: { type: 'string' },
        selection: {
          type: 'object',
          properties: {
            partId: { type: 'string' },
            kind: {
              enum: [
                'vertex',
                'edge',
                'face',
                'path-node',
                'profile-point',
                'loft-section',
                'uv-island',
              ],
            },
            id: { type: 'string' },
          },
          required: ['partId', 'kind', 'id'],
          additionalProperties: false,
        },
      },
      required: ['path'],
      additionalProperties: false,
    },
  ],
  [
    'project.model_knowledge.preview',
    'Preview installed engine modeling knowledge for an older project. Returns exact revision, missing/current/conflicting files. Never overwrites custom AGENTS or Skills. Propose project.model_knowledge.install with expectedRevision through change.propose, review its missing-file diff and use the configured approval/apply path. Conflicts remain untouched and must not be reported as upgraded.',
    { type: 'object', properties: {}, additionalProperties: false },
  ],
  [
    'model.context.references',
    'Resolve a saved model recipe or canonical import descriptor to its resource IDs and exact scene/Prefab mesh references. Pass the saved source SHA-256. Inspect complete and diagnostics; this excludes unsaved buffers and runtime/script references, and is not write authorization or proof of valid published geometry.',
    {
      type: 'object',
      properties: {
        path: { type: 'string' },
        expectedSourceHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
      },
      required: ['path', 'expectedSourceHash'],
      additionalProperties: false,
    },
  ],
  [
    'model.observe',
    'Observe a model at its exact source hash without publishing. Defaults to front/side/perspective PNGs; optional views selects 1–5 distinct names from front, side, perspective, back, left-perspective. Goal-owned failures return details.observationId. Retry with the same model path and views plus freshly queried source hash; original Goal/Plan ownership is retained.',
    {
      type: 'object',
      properties: {
        path: { type: 'string' },
        expectedSourceHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
        retryObservationId: {
          type: 'string',
          pattern: '^model-observation:[a-f0-9-]{36}$',
        },
        views: {
          type: 'array',
          minItems: 1,
          maxItems: 5,
          uniqueItems: true,
          items: { enum: MODEL_OBSERVATION_VIEW_NAMES },
        },
        lighting: MODEL_OBSERVATION_LIGHTING_SCHEMA,
        previewSettingsHash: {
          type: 'string',
          pattern: '^[a-f0-9]{64}$',
          description:
            'Read settings/model-preview.json at this exact SHA-256. Uses its view/focus/lighting; cannot combine with inline views, lighting or focus. File revision is guarded through capture and retry.',
        },
        focus: MODEL_OBSERVATION_FOCUS_SCHEMA,
        diagnostic: {
          type: 'string',
          enum: ['uv-checker'],
          description:
            'Read-only 16-cell UV0 checker override. Uses emission, opaque double-sided surfaces; not authored appearance or an asset write.',
        },
      },
      required: ['path', 'expectedSourceHash'],
      additionalProperties: false,
    },
  ],
  [
    'model.validate',
    'Validate and headlessly build model geometry without publishing a game resource.',
    pathSchema,
  ],
  [
    'model.preview',
    'Preview model.create/model.edit/model.duplicate or material.create/material.edit without writes. Shared material mutations update source and registration atomically. Apply through change.propose and configured approval.',
    MODEL_PREVIEW_INPUT_SCHEMA,
  ],
  ['project.get_info', 'Read the versioned project manifest.', emptySchema],
  [
    'material.query',
    'Read a registered shared material source and optimistic source/manifest hashes. Use model.preview with material.create/material.edit, then change.propose and configured approval.',
    pathSchema,
  ],
  [
    'project.list_files',
    'List project-relative source and asset files.',
    emptySchema,
  ],
  ['project.read_file', 'Read a project text file and its hash. Pass that hash as baseHash when proposing edits based on this content.', pathSchema],
  [
    'script.api',
    'Read the installed engine TypeScript SDK contract, including audio and Prefab APIs. Detect outdated project typings; refreshing them must use a reviewed ChangeSet, never a direct write.',
    emptySchema,
  ],
  [
    'completion.run_current',
    'Read the durable Completion Run after reconciling linked media jobs and ChangeSets. Returns null when no Goal run is active.',
    emptySchema,
  ],
  [
    'completion.run_list',
    'List durable Completion Runs, including stopped terminal runs but excluding presentation-removed runs.',
    emptySchema,
  ],
  [
    'source_control.diff',
    'Read the HEAD-to-workspace text Diff for one project file.',
    pathSchema,
  ],
  [
    'source_control.status',
    'Read Git branch and working-tree status.',
    emptySchema,
  ],
  ['source_control.history', 'Read recent Git commit history.', emptySchema],
  ['source_control.branches', 'List local Git branches.', emptySchema],
  ['source_control.stashes', 'List Git stash entries.', emptySchema],
  [
    'source_control.remotes',
    'List Git remotes without reading credentials.',
    emptySchema,
  ],
  [
    'source_control.commit',
    'Commit the already staged files with an explicit message.',
    {
      type: 'object',
      properties: { message: { type: 'string', minLength: 1, maxLength: 200 } },
      required: ['message'],
      additionalProperties: false,
    },
  ],
  [
    'source_control.branch_create',
    'Create and switch to a validated local Git branch.',
    {
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
      additionalProperties: false,
    },
  ],
  [
    'source_control.branch_switch',
    'Switch to an existing local Git branch.',
    {
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
      additionalProperties: false,
    },
  ],
  [
    'source_control.stash_push',
    'Stash tracked and untracked project changes.',
    {
      type: 'object',
      properties: { message: { type: 'string' } },
      additionalProperties: false,
    },
  ],
  [
    'source_control.stash_pop',
    'Apply one Git stash and report conflicts.',
    {
      type: 'object',
      properties: { ref: { type: 'string' } },
      additionalProperties: false,
    },
  ],
  [
    'source_control.remote_fetch',
    'Fetch and prune a configured remote using the system Git credential manager.',
    {
      type: 'object',
      properties: { remote: { type: 'string' } },
      additionalProperties: false,
    },
  ],
  [
    'project.search',
    'Search project text and return exact file, line, and column locations.',
    {
      type: 'object',
      properties: { query: { type: 'string', minLength: 1 } },
      required: ['query'],
      additionalProperties: false,
    },
  ],
  [
    'project.references',
    'Read the bidirectional Scene object, Component, script, System, Command, Event and Schema reference index.',
    {
      type: 'object',
      properties: { id: { type: 'string' }, path: { type: 'string' } },
      additionalProperties: false,
    },
  ],
  ['scene.list', 'List scene files and the current entry scene.', emptySchema],
  ['scene.inspect', 'Read one scene by project-relative path.', pathSchema],
  [
    'scene.sockets.read',
    'Read validated saved-checkpoint socket poses and attachments for editor preview. Includes resource revisions; does not advance animation or write files.',
    pathSchema,
  ],
  [
    'object.inspect',
    'Inspect one Scene object by stable semantic ID.',
    {
      type: 'object',
      properties: { id: { type: 'string' }, scene: { type: 'string' } },
      required: ['id'],
      additionalProperties: false,
    },
  ],
  [
    'component.types',
    'List Component schemas for a scene. Defaults to the project entry scene.',
    {type: 'object', properties: {scene: {type: 'string'}}, additionalProperties: false},
  ],
  [
    'runtime.sdk.describe',
    'Read the selected runtime SDK operations, algorithmic costs, limits and visibility rules. Selection and declaration are not runtime or performance qualification.',
    emptySchema,
  ],
  [
    'resource.dependencies',
    'Read incoming and outgoing resource dependencies.',
    pathSchema,
  ],
  [
    'resource.missing',
    'Scan all Scene, Prefab, script, setting, and capability files for missing project references.',
    emptySchema,
  ],
  ['prefab.inspect', 'Read one prefab file.', pathSchema],
  [
    'prefab.overrides',
    'Compare one Prefab instance with its versioned source and list overrides.',
    {
      type: 'object',
      properties: { scene: { type: 'string' }, objectId: { type: 'string' } },
      required: ['objectId'],
      additionalProperties: false,
    },
  ],
  ['asset.list', 'List project assets and provenance metadata.', emptySchema],
  [
    'asset.job_list',
    'List provider-neutral generation jobs and review states.',
    emptySchema,
  ],
  [
    'asset.register_tool_output',
    'Register one hash-bound output already produced by a Codex media tool into the Studio candidate-review queue. The file must already be in the controlled project candidate directory. This does not select or import it and does not infer provider authorization.',
    {
      type: 'object',
      properties: {
        kind: {
          type: 'string',
          enum: ['image', 'soundEffect', 'music', 'speechGeneration'],
        },
        providerId: { type: 'string' },
        modelId: { type: 'string' },
        prompt: { type: 'string' },
        outputName: { type: 'string' },
        sourcePath: { type: 'string' },
        expectedSha256: { type: 'string', pattern: '^[a-f0-9]{64}$' },
        toolCallId: { type: 'string' },
        idempotencyKey: {
          type: 'string',
          pattern: '^idem:[a-z0-9][a-z0-9_-]*$',
        },
        parameters: { type: 'object', additionalProperties: true },
      },
      required: [
        'kind',
        'providerId',
        'modelId',
        'prompt',
        'outputName',
        'sourcePath',
        'expectedSha256',
        'toolCallId',
        'idempotencyKey',
      ],
      additionalProperties: false,
    },
  ],
  [
    'asset.register_model_revision',
    'Register a local repaired GLB as a new awaiting-review candidate in the same job. Does not call a provider, select, import, overwrite or discard the original. sourcePath must be a project-relative forward-slash path under .aigame/local/asset-candidates/ ending in .glb; original and derived files are hash-bound and limited to 32 MiB each. The derived model must pass ordinary candidate model worker admission, including validated static geometry or supported skeleton/node animation; unsupported morph targets and invalid authored normals remain rejected. Use the original candidate as parent for every revised version; a model revision cannot itself be revised. Repeating the same parent/source/derived hashes returns the existing revision. Maximum 16 candidates per job. The existing Studio-owned broker handles live-project writes; do not create another broker or edit jobs.json. Workspace closure cancels preparation; a completed durable revision remains review-only.',
    {
      type: 'object',
      properties: {
        id: { type: 'string', minLength: 1, maxLength: 256 },
        candidateId: { type: 'string', minLength: 1, maxLength: 256 },
        expectedSha256: { type: 'string', pattern: '^[a-f0-9]{64}$' },
        sourcePath: { type: 'string', minLength: 1, maxLength: 4096 },
        derivedSha256: { type: 'string', pattern: '^[a-f0-9]{64}$' },
        reason: { type: 'string', minLength: 1, maxLength: 1000 },
      },
      required: ['id', 'candidateId', 'expectedSha256', 'sourcePath', 'derivedSha256', 'reason'],
      additionalProperties: false,
    },
  ],
  [
    'asset.provider_health',
    'Read provider availability, pricing and test-only status.',
    emptySchema,
  ],
  [
    'asset.estimate',
    'Resolve the project capability route and estimate maximum generation cost. Provider and model overrides are optional.',
    {
      type: 'object',
      properties: {
        kind: {
          type: 'string',
          enum: [
            'image',
            'soundEffect',
            'music',
            'speechGeneration',
            'threeD',
            'audio',
          ],
        },
        providerId: { type: 'string' },
        modelId: { type: 'string' },
        variants: { type: 'integer', minimum: 1, maximum: 4 },
      },
      additionalProperties: false,
    },
  ],
  [
    'asset.cancel',
    'Cancel one queued or running provider job.',
    {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
      additionalProperties: false,
    },
  ],
  [
    'test.list',
    'Discover project tests without treating an empty suite as success.',
    emptySchema,
  ],
  [
    'capability.test.list',
    'List fixed engine test recipes actually delivered with this runtime. A recipe name is not passing evidence or complete capability qualification.',
    emptySchema,
  ],
  [
    'capability.test.run',
    'Execute one installed engine test recipe in isolated native worlds. Accepts only an ID from capability.test.list, never script paths, executables or arguments. Does not mutate the active game or preview; persists a report retrievable through test.result. Failure remains visible; this is not performance or full capability qualification.',
    {
      type: 'object',
      properties: { id: { type: 'string', minLength: 1 } },
      required: ['id'],
      additionalProperties: false,
    },
  ],
  [
    'test.run',
    'Run one discovered project test. Native projects require version native-project-test/1 with seed (uint32), ticks (1..3600), nonempty assertions and optional inputs [{tick,action,phase,value}]. Runs in an isolated native world; no preview mutation. Assertion Tick 0 is initial state; input Tick 0 is applied before the first update. Native v1 supports component/field equals, notEquals, lessThan, greaterThan, exists, absent, compareTick, and object existence. Rejects legacy definitions, empty assertions, fitsUiContent, and scene/save transitions; never silently falls back. Native reports include selected observations and assertion outcomes, accessible via test.result sections observations/assertions. Remaining replay and fitsUiContent semantics below apply only to legacy projects. Returns a compact passed/status/diagnostics summary; failures are tool errors. Use test.result with testRunId to read durable evidence without rerunning; large reports return a summary and paged sections. Test-file assertions are executable objects: {id:"assertion:example",tick:0,target:{objectId:"game:player",componentId:"game:player/transform",field:"position"},operator:"equals",compareTick:1}; use expected instead of compareTick for a literal. Operators: equals/notEquals/lessThan/greaterThan/exists/absent/fitsUiContent. fitsUiContent checks every rendered UI text line or button label against an authored panel interior, using actual projected text, font and position, not the label layout size. Example: {id:"assertion:text-fit",tick:1,target:{objectId:"game:copy",componentId:"game:copy/text"},operator:"fitsUiContent",expected:{container:{objectId:"game:panel",componentId:"game:panel/image"},inset:{left:0.1,right:0.1,top:0.15,bottom:0.15},viewport:{width:1280,height:720},minimumMargin:8}}. Insets are fractions of the panel bounds; minimumMargin is viewport pixels. For the exact same ui:button as target and container, a transparent background is allowed: only visible label containment within its own hit area is checked, not clickability or decorative artwork. Transparent containers for other targets still fail. Use authored semantic component IDs, not drawable handles. No field/compareTick for this operator; hidden/missing/empty/rotated targets fail. Repeat per viewport and screen state. Artwork interior insets require visual review; this check does not infer decorative borders, resource health or subjective quality. Plain prose is rejected; no assertions/hashes is smoke-only. The replay scene is honored unless explicitly overridden.',
    {
      type: 'object',
      properties: { path: { type: 'string' } },
      required: ['path'],
      additionalProperties: false,
    },
  ],
  [
    'test.result',
    'Read durable test evidence without rerunning. Small reports are returned whole; large reports return a summary with counts. Select section snapshots/timeline/systemTrace/diagnostics/watches/audioEvents/physicsEvents/saveRequests and paginate offset/limit (max100, 2MiB reply). tick filters an exact tick; objectId filters snapshot scene objects or matching event objects. nextOffset=null means complete. Use section=all only for small reports.',
    {
      type: 'object',
      properties: { id: { type: 'string' }, ...TEST_REPORT_VIEW_PROPERTIES },
      required: ['id'],
      additionalProperties: false,
    },
  ],
  [
    'asset.recommend',
    'Compare generated candidates and record an evidence-backed Copilot recommendation. This does not select or import a candidate.',
    {
      type: 'object',
      properties: {
        id: { type: 'string' },
        candidateId: { type: 'string' },
        reasons: { type: 'array', items: { type: 'string' }, minItems: 1 },
        evidenceIds: { type: 'array', items: { type: 'string' } },
      },
      required: ['id', 'candidateId', 'reasons'],
      additionalProperties: false,
    },
  ],
  [
    'asset.generate',
    'Generate image, sound-effect, music, speech, or threeD assets by capability. For Tripo use providerId tripo, modelId v3.1-20260211, variants 1, and an outputName ending in .glb. Optional parameters.imagePath uploads a project-local PNG/JPEG; omit for text-to-model. Supported parameters: texture, pbr, face_limit (500–100000). Tripo prompt limit is 1024. Review the GLB candidate before transactional asset import; use the model import workflow afterward for editable model resources. Supplier image previews do not prove runtime quality. Project routing selects provider/model unless explicitly overridden; Codex controls tool approval using the active native permission mode and keeps candidates outside project authority for review. Read promptMaxCharacters from asset.estimate/provider model metadata; ElevenLabs sound effects allow at most 450 trimmed Unicode characters, including regeneration instructions. Overlong prompts fail locally before creating a new Job or calling the provider; shorten explicitly, never silently truncate. Read failure.category, code and retryable before recovery. ElevenLabs failures retain only allowlisted error categories and fixed guidance, not private response text. A legacy or unrecognized HTTP 400 alone cannot distinguish parameters, quota or other causes; do not infer a cause or blindly repeat a paid request.',
    {
      type: 'object',
      properties: {
        kind: {
          type: 'string',
          enum: [
            'image',
            'soundEffect',
            'music',
            'speechGeneration',
            'threeD',
            'audio',
          ],
        },
        providerId: { type: 'string' },
        modelId: { type: 'string' },
        parameters: { type: 'object', additionalProperties: true },
        prompt: { type: 'string' },
        outputName: { type: 'string' },
        variants: { type: 'integer', minimum: 1, maximum: 4 },
      },
      required: ['kind', 'prompt', 'outputName'],
      additionalProperties: false,
    },
  ],
  [
    'asset.regenerate',
    'Create a new media job from a rejected candidate and a revision instruction while preserving ancestry.',
    {
      type: 'object',
      properties: {
        id: { type: 'string' },
        candidateId: { type: 'string' },
        instruction: { type: 'string' },
      },
      required: ['id', 'candidateId', 'instruction'],
      additionalProperties: false,
    },
  ],
  [
    'asset.retry',
    'Retry one failed asset provider job; candidates still require human selection.',
    {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
      additionalProperties: false,
    },
  ],
  [
    'asset.resume',
    'Resume an existing queued or awaiting-approval media job after Codex admits this tool call under the active native permission mode. Does not create a new job. Active running or completed candidates are returned without repeating a provider call. A Tripo task interrupted by a host restart resumes polling its persisted providerOperationId; unknown submission outcomes never automatically resubmit.',
    {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
      additionalProperties: false,
    },
  ],
  [
    'asset.inspect',
    'Inspect one asset by stable asset ID.',
    {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
      additionalProperties: false,
    },
  ],
  [
    'asset.master_audio',
    'Derive a review-only 48kHz PCM16 WAV candidate from an existing original audio candidate, using explicit crop (milliseconds), fades and gain. No provider call, selection, import or approval. Returns the same stable result for identical source hash/spec/engine; preserves original bytes and provenance. Maximum 60s output, 16 candidates per job. Gain -48 to +48dB; clipping is rejected. Inspect measured peak/rms with asset.inspect_candidate before selecting gain or reviewing output. Technical success is not subjective listening, seamless-loop or art-direction approval. Review and approved ChangeSet are still required before project use. Use asset.job_list to find job and candidate IDs; asset.inspect is for imported assets only.',
    {
      type: 'object',
      properties: {
        id: { type: 'string' },
        candidateId: { type: 'string' },
        expectedSha256: { type: 'string', pattern: '^[a-f0-9]{64}$' },
        spec: {
          type: 'object',
          additionalProperties: false,
          properties: {
            startMs: { type: 'integer', minimum: 0 },
            endMs: { type: 'integer', minimum: 1, maximum: 600000 },
            fadeInMs: { type: 'integer', minimum: 0, maximum: 500 },
            fadeOutMs: { type: 'integer', minimum: 0, maximum: 500 },
            gainDb: { type: 'number', minimum: -48, maximum: 48 },
          },
          required: ['startMs', 'endMs', 'fadeInMs', 'fadeOutMs', 'gainDb'],
        },
      },
      required: ['id', 'candidateId', 'expectedSha256', 'spec'],
      additionalProperties: false,
    },
  ],
  ['input.list', 'Read semantic input actions.', emptySchema],
  [
    'asset.inspect_candidate',
    'Inspect a hash-verified generated candidate by Job ID and Candidate ID. PNG/JPEG/WebP pixels are returned as MCP image content for visual review; other formats remain metadata-only. Audio includes measured peak/rms and actual sample count. Does not play, select, import, modify authority or claim visual approval or subjective listening. Use this for candidate media; asset.inspect is only for imported asset IDs.',
    {
      type: 'object',
      properties: { id: { type: 'string' }, candidateId: { type: 'string' } },
      required: ['id', 'candidateId'],
      additionalProperties: false,
    },
  ],
  [
    'diagnostics.list',
    'Run structured source diagnostics. Optionally select one project-relative path; results over 1 MiB are rejected.',
    {
      type: 'object',
      properties: { path: { type: 'string', minLength: 1 } },
      additionalProperties: false,
    },
  ],
  [
    'audit.list',
    'Read the append-only command and ChangeSet audit.',
    emptySchema,
  ],
  [
    'capabilities.list',
    'List the shared Engine MCP command surface.',
    emptySchema,
  ],
  [
    'change.propose',
    'Prepare a validated semantic ChangeSet. This never applies project changes. Inspect the diff, then call change.apply with id and proposalHash. Codex handles approval for the apply call under the active native permission mode. For an authorized edit, continue through application in the same task; do not ask the user to transfer or manually apply the proposal. Only stop at preview when the user requested preview only. Do not wait for a separate Studio approval. Local procedural WAV/Ogg import uses command asset.local_audio.import with {sourcePath:".aigame/local/asset-candidates/...", expectedSha256, outputName, generator:{path:"scripts/...",sha256}, license, restrictions?:string[], importSettings?:object}. Paths belong to the current project; exact candidate/generator hashes and native audio decoding are checked. Source metadata records local generation, never a fabricated provider job. This command follows the same preview, approval, audit and rollback as other mutations.',
    {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        operations: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            properties: {
              command: { type: 'string' },
              input: { type: 'object' },
              description: { type: 'string' },
            },
            required: ['command', 'input'],
            additionalProperties: false,
          },
        },
      },
      required: ['summary', 'operations'],
      additionalProperties: false,
    },
  ],
  [
    'change.list',
    'List compact durable ChangeSet identities, statuses, hashes and file scope. Use change.read with an exact id to inspect full operations and file diffs.',
    emptySchema,
  ],
  [
    'change.propose_rollback',
    'Preview an exact inverse of one applied ChangeSet as a NEW awaiting-approval ChangeSet. Read the target id and proposalHash with change.read. Restores only its owned files, rejects intervening edits, and preserves unrelated files. Does not apply, approve, or invoke global Undo. Review the returned file diff, then call change.apply with the NEW id and exact proposalHash under native Codex permissions; no separate Studio approval is required. The original record remains historical; the inverse operation records its target. To redo, propose the inverse of the applied inverse.',
    {
      type: 'object',
      properties: {
        id: { type: 'string' },
        expectedProposalHash: { type: 'string' },
        summary: { type: 'string' },
      },
      required: ['id', 'expectedProposalHash', 'summary'],
      additionalProperties: false,
    },
  ],
  [
    'change.read_file',
    'Read bounded UTF-8 before/after content for one exact proposal file. Offset/limit count UTF-16 code units; follow nextOffset. A page may be shorter than limit to keep the complete JSON-RPC/MCP response within 256 KiB, including text and structured copies. Reconstructs unavailable preview bytes only against an unchanged base and matching file hashes. Never approves or applies; one page is not a complete review. Stale unavailable evidence requires a fresh proposal.',
    {
      type: 'object',
      properties: {
        id: { type: 'string' },
        proposalHash: { type: 'string' },
        path: { type: 'string' },
        side: { type: 'string', enum: ['before', 'after'] },
        offset: { type: 'integer', minimum: 0 },
        limit: { type: 'integer', minimum: 1, maximum: 32768 },
      },
      required: ['id', 'proposalHash', 'path', 'side'],
      additionalProperties: false,
    },
  ],
  [
    'change.read',
    'Read a durable ChangeSet. Complete responses over 256 KiB, omitted text or supported binary assets return a changeset-review/2 manifest. Read every change.review_page, reconstruct and inspect the snapshot, then change.review_complete before applying with its receipt. Binary entries include exact base64 bytes and native decode reports for PNG/JPEG, PCM WAV, MP3, Vorbis OGG and supported static GLB; unknown or invalid media reject. Decoding does not establish visual quality, audio playback or runtime admission. Does not approve or apply.',
    {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
      additionalProperties: false,
    },
  ],
  [
    'change.review_open',
    'Open a revision-bound complete review of all before/after text and supported binary assets. Returns page count, snapshot hash and a five-minute session. Reassemble every page; binaryAssets entries contain exact base64 content and device-free native inspection, with visual review, audio playback and runtime admission explicitly unperformed. One opening per host; concurrent opens reject without queuing. No approval is granted.',
    { type: 'object', properties: { id: { type: 'string' }, proposalHash: { type: 'string' } }, required: ['id', 'proposalHash'], additionalProperties: false },
  ],
  [
    'change.review_page',
    'Read one bounded JSON fragment of an exact complete-review snapshot. Reassemble all indices in order and verify snapshotHash. A page is counted only after output succeeds; missing pages cannot complete review.',
    { type: 'object', properties: { id: { type: 'string' }, proposalHash: { type: 'string' }, session: { type: 'string' }, index: { type: 'integer', minimum: 0 } }, required: ['id', 'proposalHash', 'session', 'index'], additionalProperties: false },
  ],
  [
    'change.review_complete',
    'Acknowledge the exact snapshot hash after every page was delivered. Returns a one-use, same-session delivery receipt. This does not approve or apply. Pass receipt and snapshotHash as reviewReceipt/reviewSnapshotHash to the native-permission-controlled change.apply tool.',
    { type: 'object', properties: { id: { type: 'string' }, proposalHash: { type: 'string' }, session: { type: 'string' }, snapshotHash: { type: 'string' } }, required: ['id', 'proposalHash', 'session', 'snapshotHash'], additionalProperties: false },
  ],
  [
    'change.review_cancel',
    'Retire this MCP session-owned review and its delivery receipt. Does not reject or modify the proposal or project.',
    { type: 'object', properties: { session: { type: 'string' } }, required: ['session'], additionalProperties: false },
  ],
  [
    'change.apply',
    'Apply a previewed ChangeSet using its exact proposalHash. Large/full-text reviews require paired reviewReceipt/reviewSnapshotHash from change.review_complete in this MCP session. The receipt is delivery evidence, not approval. Codex controls permission for this tool call; source checks, atomic transactions, audit and addressed rollback remain enforced.',
    {
      type: 'object',
      properties: { id: { type: 'string' }, proposalHash: { type: 'string' }, reviewReceipt: { type: 'string' }, reviewSnapshotHash: { type: 'string' } },
      required: ['id', 'proposalHash'],
      additionalProperties: false,
    },
  ],
  [
    'input.define_action',
    'Propose bindings for a namespaced input action. A new action is declared as numeric in the entry scene.',
    {
      type: 'object',
      properties: {
        id: { type: 'string' },
        bindings: { type: 'array', items: { type: 'string' } },
      },
      required: ['id', 'bindings'],
      additionalProperties: false,
    },
  ],
  [
    'collision.define_rule',
    'Propose a symmetric collision-layer response through the shared ChangeSet boundary.',
    {
      type: 'object',
      properties: {
        a: { type: 'string' },
        b: { type: 'string' },
        response: {
          type: 'string',
          enum: ['block', 'event', 'overlap', 'ignore'],
        },
      },
      required: ['a', 'b', 'response'],
      additionalProperties: false,
    },
  ],
  [
    'project.write_file',
    'Propose replacing an existing project text file. Supply the hash returned when you read the source used for this edit. On a conflict, read the file again and merge your edit with the current content.',
    {
      type: 'object',
      properties: {
        path: { type: 'string' },
        source: { type: 'string' },
        baseHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
      },
      required: ['path', 'source', 'baseHash'],
      additionalProperties: false,
    },
  ],
  [
    'project.create_file',
    'Propose creating a new project text file through the shared command registry.',
    {
      type: 'object',
      properties: { path: { type: 'string' }, source: { type: 'string' } },
      required: ['path', 'source'],
      additionalProperties: false,
    },
  ],
  [
    'project.replace',
    'Propose a transactional project-wide literal replacement.',
    {
      type: 'object',
      properties: {
        query: { type: 'string', minLength: 1 },
        replacement: { type: 'string' },
      },
      required: ['query', 'replacement'],
      additionalProperties: false,
    },
  ],
  ['project.validate', 'Validate the entry Game IR scene.', emptySchema],
  [
    'runtime.run',
    'Start a persistent deterministic Runtime Session and begin live play.',
    {
      type: 'object',
      properties: {
        scene: { type: 'string' },
        ticks: { type: 'integer', minimum: 1 },
        seed: { type: 'integer', minimum: 0 },
        commands: { type: 'array', items: { type: 'object' } },
        inputs: { type: 'array', items: { type: 'object' } },
        continuous: { type: 'boolean' },
        costObservation: { enum: ['native-cost-observation/1', 'native-cost-observation/2'], description: 'Opt in to bounded costs: v1 systems/fingerprints; v2 adds synchronous compiler preparation and Player image decode. Performance qualification is separate.' },
        recordInputs: { type: 'boolean', description: 'Explicit bounded native semantic-input recording; disabled by default. Persistence recording is unavailable in v1.' },
      },
      additionalProperties: false,
    },
  ],
  ['player.diagnostics.start', 'Compile and open one independent diagnostic Player window for this project. Explicit opt-in only; preserves Studio preview. No release build. Version 15 adds selected-animation CPU skin vertices, palettes and original attributes as frame events2; session14 preserves frame events1. Source/mesh hashes describe derivation inputs, not uploaded bytes or verified current files. Version 14 adds next-attempt frame engine buffers and UI2 image/glyph CPU texture calls; session13 preserves its previous formats. Version 13 adds actual controller material texture mip and settings CPU calls using events/2; version 12 retains events/1. Version 12 adds actual owned-controller CPU buffer upload calls with semantic instance and resource dependencies; GPU-generated geometry is excluded. Version 11 adds actual mesh-instance and shared material-settings CPU upload calls with source components and resource dependencies; no unique causal claim. Version 10 adds separate actual static resource CPU upload calls; resource identity is not a unique scene referrer. Version 9 adds explicit next-render-attempt sprite CPU upload calls with source bindings; these are not GPU completion timing. Version 8 adds persistent frame-target logical payload separate from the resource budget (not physical VRAM); version 7 adds requested controller compute-stage timing; version 6 adds sprite instance residency and cumulative allocation/release/upload counters; version 5 adds separate main/shadow GPU timing with explicit not-executed shadow status; version 4 retains main-only timing; versions 3/4/5/6/7/8/9/10/11/12/13/14/15 support on-demand renderer resource snapshots; versions 2/3/4/5/6/7/8/9/10/11/12/13/14/15 support witnessed graceful shutdown; version 1 force-stops. Neither is a save/rollback receipt.', { type: 'object', properties: { version: { enum: ['native-player-diagnostic-session/1','native-player-diagnostic-session/2','native-player-diagnostic-session/3','native-player-diagnostic-session/4','native-player-diagnostic-session/5','native-player-diagnostic-session/6','native-player-diagnostic-session/7','native-player-diagnostic-session/8','native-player-diagnostic-session/9','native-player-diagnostic-session/10','native-player-diagnostic-session/11','native-player-diagnostic-session/12','native-player-diagnostic-session/13','native-player-diagnostic-session/14','native-player-diagnostic-session/15'] } }, required: ['version'], additionalProperties: false }],
  ['player.diagnostics.audio', 'Versions 2-15: omit request to discover the attach audio snapshot, or send an original native-audio-device/1 request. Stale inventory errors carry a revision for explicit retry; device errors remain errors. No playback qualification.', { type: 'object', properties: { sessionId: { type: 'string', maxLength: 107 }, request: { type: 'object', properties: { protocol: { const: 'native-audio-device/1' }, requestId: { type: 'string', maxLength: 256 }, hostSession: { type: 'string', maxLength: 256 }, inventoryRevision: { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER }, operation: { oneOf: [{ type: 'object', properties: { op: { enum: ['inventory','close'] } }, required: ['op'], additionalProperties: false }, { type: 'object', properties: { op: { enum: ['select','recover'] }, device: { type: 'string', maxLength: 256 } }, required: ['op','device'], additionalProperties: false }] } }, required: ['protocol','requestId','hostSession','inventoryRevision','operation'], additionalProperties: false } }, required: ['sessionId'], additionalProperties: false }],
  ['player.diagnostics.renderer', 'Versions 3-15: read a bounded post-submission renderer resource-budget snapshot. Versions 6-15 include sprite instance payload and cumulative work. Versions 8/9/10/11/12/13/14/15 additionally reports persistent frame-target logical payload separately, including disabled-shadow allocation; combined observed payload does not change the resource budget. Swapchain, transient capture and driver costs remain excluded. Static allocation payload, aggregate dynamic groups, source paths and existing static-loader counters; explicit unknown/excluded costs. Not physical VRAM, GPU timing or upload Tick. No automatic polling or retry.', { type: 'object', properties: { sessionId: { type: 'string', maxLength: 107 } }, required: ['sessionId'], additionalProperties: false }],
  ['player.diagnostics.controller-source', 'Sessions 12/13/14/15: verify current controller/base/animation JSON raw bytes or resolve a semantic mesh ID via the current Game SDK9 manifest and resource catalog, then verify its bytes. One shared source-read slot; bounded asynchronous reads. Current closed history supported. A receipt is not event authentication, decoder/skin validity, captured catalog identity, unique referrer or authored cause. Revalidate actual displayed bytes before navigation; no native pipe, scan or retry.', {type:'object',properties:{sessionId:{type:'string',maxLength:107},target:{oneOf:[{type:'object',properties:{format:{const:'native-player-controller-upload-source-target/1'},role:{enum:['controller','base','animation']},resource:{type:'object',properties:{path:{type:'string',maxLength:4096},contentSha256:{type:'string',pattern:'^[a-f0-9]{64}$'}},required:['path','contentSha256'],additionalProperties:false}},required:['format','role','resource'],additionalProperties:false},{type:'object',properties:{format:{const:'native-player-controller-upload-source-target/1'},role:{const:'mesh'},resource:{type:'object',properties:{id:{type:'string',maxLength:4096},contentSha256:{type:'string',pattern:'^[a-f0-9]{64}$'}},required:['id','contentSha256'],additionalProperties:false}},required:['format','role','resource'],additionalProperties:false}]}},required:['sessionId','target'],additionalProperties:false}],
  ['player.diagnostics.mesh-source', 'Sessions 11/12/13/14/15: verify current raw scene membership for a mesh/material component, or current bytes for a shared mesh/normal/metallicRoughness resource dependency. Read-only one-source slot,4MiB scene/64MiB resource cap with64KiB chunks and current owner checks. Current closed history allowed. A supplied claim is not authenticated event, unique referrer, authored cause, decoded asset or future stability. No native pipe call, scan or automatic retry.', { type: 'object', properties: { sessionId: { type:'string', maxLength:107 }, target: { oneOf:[{type:'object',properties:{format:{const:'native-player-mesh-upload-source-target/1'},kind:{const:'component'},source:{type:'object',properties:{format:{const:'native-scene-source-address/1'},selection:{type:['string','null']},sceneId:{type:'string'},path:{type:'string',maxLength:4096},sourceSha256:{type:'string',pattern:'^[a-f0-9]{64}$'},sourceRevision:{type:'string',pattern:'^[a-f0-9]{64}$'}},required:['format','selection','sceneId','path','sourceSha256','sourceRevision'],additionalProperties:false},objectId:{type:'string',maxLength:4096},componentId:{type:'string',maxLength:4096},componentType:{enum:['render:mesh3d','render:material']}},required:['format','kind','source','objectId','componentId','componentType'],additionalProperties:false},{type:'object',properties:{format:{const:'native-player-mesh-upload-source-target/1'},kind:{const:'resource'},role:{enum:['mesh','normal','metallicRoughness']},resource:{type:'object',properties:{path:{type:'string',maxLength:4096},contentSha256:{type:'string',pattern:'^[a-f0-9]{64}$'}},required:['path','contentSha256'],additionalProperties:false}},required:['format','kind','role','resource'],additionalProperties:false}] } }, required:['sessionId','target'], additionalProperties:false }],
  ['player.diagnostics.static-source', 'Sessions 10/11/12/13/14/15: verify current raw bytes for a supplied static upload resource path/hash/category. Bounded asynchronous 64MiB file read with 64KiB chunks, exact hash and path/owner checks; shares the source-read busy slot. Current closed history supported. Claim verification is not event authentication, decode/catalog validity, unique scene referrer or future file stability. Mesh subresources refer to the authored mesh file. Read-only; no native pipe, scan, history or retry.', { type: 'object', properties: { sessionId: { type: 'string', maxLength: 107 }, target: { type: 'object', properties: { format: { const: 'native-player-static-upload-source-target/1' }, category: { enum: ['static-texture','static-mesh-texture','static-mesh-vertices','static-mesh-material-settings'] }, resource: { type: 'object', properties: { path: { type: 'string', maxLength: 4096 }, contentSha256: { type: 'string', pattern: '^[a-f0-9]{64}$' } }, required: ['path','contentSha256'], additionalProperties: false } }, required: ['format','category','resource'], additionalProperties: false } }, required: ['sessionId','target'], additionalProperties: false }],
  ['player.diagnostics.source', 'Sessions 9/10/11/12/13/14/15: verify a supplied upload source target against current raw scene bytes and semantic object/component/field membership. Read-only bounded file check; rejects stale hashes and unsafe paths. A supplied target is a claim, not authenticated event or causal proof. Receipt does not freeze source: recheck actual opened bytes. Current closed-session history is supported; replacement owners are rejected.', { type: 'object', properties: { sessionId: { type: 'string', maxLength: 107 }, target: { type: 'object', properties: { format: { const: 'native-player-upload-source-target/1' }, source: { type: 'object', properties: { format: { const: 'native-scene-source-address/1' }, selection: { type: ['string','null'] }, sceneId: { type: 'string' }, path: { type: 'string' }, sourceSha256: { type: 'string', pattern: '^[a-f0-9]{64}$' }, sourceRevision: { type: 'string', pattern: '^[a-f0-9]{64}$' } }, required: ['format','selection','sceneId','path','sourceSha256','sourceRevision'], additionalProperties: false }, objectId: { type: 'string' }, componentId: { type: 'string' }, field: { enum: [null,'size','layer','tint','pivot','atlasRegion','texture'] } }, required: ['format','source','objectId','componentId','field'], additionalProperties: false } }, required: ['sessionId','target'], additionalProperties: false }],
  ['player.diagnostics.animation-source', 'Session15: verify animation/skin/mesh semantic IDs and both raw SHA-256 values against the current SDK10 manifest, explicit skin binding table, animation JSON and catalog3 mesh. Resolve role animation or mesh without scanning. One shared source-read slot; current running or closed owner only. Re-read mapping and both files; ambiguous paths, changed bytes and stale owners fail. Receipt proves current raw membership, not event authentication, compiler/decoder validity, uploaded-buffer hashes, unique referrers or causal edits. Revalidate displayed bytes before navigation.', {type:'object',properties:{sessionId:{type:'string',maxLength:107},target:{type:'object',properties:{format:{const:'native-player-animation-upload-source-target/1'},role:{enum:['animation','mesh']},resource:{type:'object',properties:{animationId:{type:'string',maxLength:4096},skinId:{type:'string',maxLength:4096},meshId:{type:'string',maxLength:4096},sourceSha256:{type:'string',pattern:'^[a-f0-9]{64}$'},meshSha256:{type:'string',pattern:'^[a-f0-9]{64}$'}},required:['animationId','skinId','meshId','sourceSha256','meshSha256'],additionalProperties:false}},required:['format','role','resource'],additionalProperties:false}},required:['sessionId','target'],additionalProperties:false}],
  ['player.diagnostics.frame-source', 'Sessions14/15: verify a UI image ID and raw SHA-256 against the current SDK10 manifest, resource catalog and bounded PNG/JPEG file bytes. Works for the current running or closed session. Returns mapping/path/hash metadata; no decoding, file bytes, unique scene referrer or causal/event-authentication claim. Rejects changed bytes, unsafe paths, duplicate membership and stale ownership.', {type:'object',properties:{sessionId:{type:'string',maxLength:107},target:{type:'object'}},required:['sessionId','target'],additionalProperties:false}],
  ['player.diagnostics.frame-uploads', 'Versions 14/15: explicitly read one next-attempt frame CPU buffer/texture upload observation. Shared engine roles and UI2 image/font hashes are not unique draw, causal source or authoring-file verification. Exact submitted bytes are not GPU completion. Empty, partial, failed/deferred and unavailable context remain explicit. Excludes renderer construction before request, separate sprite/static/mesh/controller families, nonselected animation, animation static prototypes and GPU-generated/copy/readback work. Version15 includes selected-animation CPU initializations with derivation IDs and hashes; version14 excludes them. No polling, history, retry or qualification.', {type:'object',properties:{sessionId:{type:'string',maxLength:107}},required:['sessionId'],additionalProperties:false}],
  ['player.diagnostics.controller-uploads', 'Versions 12/13/14/15: Sessions13/14/15 additionally reports imported controller material texture mips and settings; session12 preserves the original seven-category format. Explicitly read actual owned-controller CPU buffer initialization and palette/weight writes in the next render attempt. Semantic instances and declared resource dependencies are not private GPU handles, causal authoring proof or unique draw referrers. GPU-generated geometry and copies are excluded; controller materials are excluded only in session12. Empty, partial, truncated, failed/deferred attempts remain explicit. No history, polling, retry or performance qualification.', { type: 'object', properties: { sessionId: { type: 'string', maxLength: 107 } }, required: ['sessionId'], additionalProperties: false }],
  ['player.diagnostics.mesh-uploads', 'Versions 11/12/13/14/15: explicitly read actual mesh-instance and shared material-settings CPU upload calls in the next render attempt. Final changed fields and source components are not unique authored causes; shared bindings carry resource dependencies, not a unique referring object. Empty samples, partial attribution, omissions, drops and failed/deferred outcomes remain explicit. No polling, history, retries, GPU completion or performance qualification.', { type: 'object', properties: { sessionId: { type: 'string', maxLength: 107 } }, required: ['sessionId'], additionalProperties: false }],
  ['player.diagnostics.static-uploads', 'Versions 10/11/12/13/14/15: read actual static texture, imported mesh texture mip, mesh vertex and imported material-settings CPU upload calls in the next renderer attempt. Resource path/content hash are admitted claims, not a unique referring object/field or current-file proof; source Tick identifies consumed presentation, not import time. Empty samples are valid. Explicit dropped/unavailable counters, failed/deferred outcome and bounded error truncation. Excludes other uploads, GPU completion and performance qualification. No automatic polling, history or retry.', { type: 'object', properties: { sessionId: { type: 'string', maxLength: 107 } }, required: ['sessionId'], additionalProperties: false }],
  ['player.diagnostics.uploads', 'Versions 9/10/11/12/13/14/15: read bounded actual sprite buffer initialization/write CPU calls in the next renderer attempt. Source Tick/session/revision and device/attempt context identify consumed presentation; known component-field dependencies are not causal proof. Explicit dropped/unattributed events, failed/deferred outcome and excluded categories. Compiler source bindings require a fresh raw-source hash check before navigation. No GPU completion timing, performance qualification, polling, history or retry.', { type: 'object', properties: { sessionId: { type: 'string', maxLength: 107 } }, required: ['sessionId'], additionalProperties: false }],
  ['player.diagnostics.controller-gpu', 'Versions 7/8/9/10/11/12/13/14/15: read the next actual controller morph-skin and validate-pack compute submission on demand. Returns source runtime session/execution revision/scene/input Tick, updated instance IDs and resource hashes. Input Tick is not a display or publication frame. Aggregate stage costs exclude uploads, other animation, queues, rendering, presentation/compositor and scanout. Explicit unavailable/timeout, no forced refresh, polling or retry; not performance qualification.', { type: 'object', properties: { sessionId: { type: 'string', maxLength: 107 } }, required: ['sessionId'], additionalProperties: false }],
  ['player.diagnostics.gpu', 'Versions 4-15: sample actual render passes on demand. Versions 5-15 measure main and optional shadow depth separately; version 4 measures main only. Raw integer timestamps and source Tick/frame/device identify the sample; absent shadow is explicitly not executed. Excludes uploads, compute, queue wait, presentation/compositor and physical scanout. Explicit unsupported/timeout errors. Not complete frame or performance qualification; no automatic polling or retry.', { type: 'object', properties: { sessionId: { type: 'string', maxLength: 107 } }, required: ['sessionId'], additionalProperties: false }],
  ['player.diagnostics.status', 'Read ownership and lifecycle of this host-owned diagnostic window; no polling history.', { type: 'object', properties: {}, additionalProperties: false }],
  ['player.diagnostics.read', 'Read one bounded CPU decode snapshot from the exact owned Player lifetime. Launch revision is historical; OBSERVED is not execution success or performance qualification.', { type: 'object', properties: { sessionId: { type: 'string', maxLength: 107 } }, required: ['sessionId'], additionalProperties: false }],
  ['player.diagnostics.stop', 'Close only this owned diagnostic session. Versions 2-15 default to graceful: requires a final release witness and exit0; explicit force is separate. Version 1 defaults to force. No save/rollback claim.', { type: 'object', properties: { sessionId: { type: 'string', maxLength: 107 }, mode: { enum: ['graceful','force'] } }, required: ['sessionId'], additionalProperties: false }],
  ['runtime.read_costs', 'Read one bounded cost domain. v2 includes synchronous preparation/image decode; window/audio-worker decode, GPU residency and backend phases remain unavailable.', { type: 'object', properties: { domain: { enum: ['systems', 'resource-fingerprints', 'resource-decode', 'gpu-residency', 'backend-phases'] } }, required: ['domain'], additionalProperties: false }],
  ['runtime.stop', 'Stop the MCP preview session.', emptySchema],
  ['runtime.pause', 'Pause the MCP preview session.', emptySchema],
  [
    'runtime.resume',
    'Resume the same paused authoritative world without replaying from Tick zero.',
    {
      type: 'object',
      properties: { ticks: { type: 'integer', minimum: 1 } },
      additionalProperties: false,
    },
  ],
  [
    'runtime.restart',
    'Restart the Runtime Session as a new generation. Native SDK sessions receive a fresh session identity.',
    {
      type: 'object',
      properties: { ticks: { type: 'integer', minimum: 1 }, continuous: { type: 'boolean' }, costObservation: { enum: ['native-cost-observation/1', 'native-cost-observation/2'] } },
      additionalProperties: false,
    },
  ],
  [
    'runtime.input',
    'Queue a timestamped keyboard, pointer, replay, or automation action for a fixed Tick.',
    {
      type: 'object',
      required: ['action', 'value'],
      properties: {
        tick: { type: 'integer', minimum: 0 },
        action: { type: 'string' },
        value: { type: 'number' },
        source: {
          enum: ['keyboard', 'pointer', 'gamepad', 'replay', 'automation'],
        },
      },
      additionalProperties: false,
    },
  ],
  [
    'runtime.step_tick',
    'Advance the deterministic preview by one Tick.',
    emptySchema,
  ],
  [
    'runtime.read_state',
    'Read the current deterministic preview state.',
    emptySchema,
  ],
  [
    'runtime.advance_ticks',
    'Advance an already paused session by 1–200 fixed Ticks and remain paused; never start live playback. Read sessionId, generation and tick first; stale or duplicate checkpoint requests fail without advancing. Native execution guards and project budgets remain enforced per batch.',
    {
      type: 'object',
      required: ['sessionId', 'generation', 'expectedTick', 'ticks'],
      properties: {
        sessionId: { type: 'string', minLength: 1 },
        generation: { type: 'integer', minimum: 1 },
        expectedTick: { type: 'integer', minimum: 0 },
        ticks: { type: 'integer', minimum: 1, maximum: 200 },
      },
      additionalProperties: false,
    },
  ],
  ['runtime.read_performance', 'Read the latest preview timing.', emptySchema],
  [
    'runtime.switch_scene',
    'Switch a paused native session to a stable scene ID declared in scripts/scenes.json (native-scene-catalog/1). Requires exact session, generation and Tick. Opens the target before replacement, cancels old queued inputs, and stays paused at Tick zero. Returns one transition receipt; does not edit project files. Legacy runtime is unsupported.',
    {
      type: 'object',
      required: ['sceneId', 'sessionId', 'generation', 'expectedTick'],
      properties: {
        sceneId: { type: 'string', minLength: 1, maxLength: 256 },
        sessionId: { type: 'string', minLength: 1 },
        generation: { type: 'integer', minimum: 1 },
        expectedTick: { type: 'integer', minimum: 0 },
      },
      additionalProperties: false,
    },
  ],
  [
    'runtime.export_input_log',
    'Export a paused quiescent native session started with recordInputs=true to a content-addressed native-input-log/1. Records committed semantic inputs and Tick count, authored revision, scene and seed; no final solver-state hash, external I/O or independent Player replay claim. Default sessions retain no complete recipe. Does not modify game source.',
    {
      type: 'object',
      required: ['sessionId', 'generation', 'expectedTick'],
      properties: {
        sessionId: { type: 'string', minLength: 1 },
        generation: { type: 'integer', minimum: 1 },
        expectedTick: { type: 'integer', minimum: 1 },
      },
      additionalProperties: false,
    },
  ],
  [
    'runtime.read_trace',
    'Read bounded current runtime evidence. Large traces return summaries; page collections using expectedTraceId from the summary to reject changed runs. Use section=observation with semantic components for the selected native observation without the render snapshot; complete returned JSON remains limited to 1 MiB.',
    {
      type: 'object',
      properties: { ...RUNTIME_TRACE_VIEW_PROPERTIES, components: MCP_RUNTIME_TRACE_COMPONENTS_SCHEMA },
      additionalProperties: false,
    },
  ],
  [
    'runtime.capture_frame',
    'Capture an actual addressable PNG plus resolved drawable, resource, UI-bound, audio-event, and diagnostic evidence for the current deterministic checkpoint.',
    {
      type: 'object',
      properties: {
        checkpointId: { type: 'string', minLength: 1 },
        scene: { type: 'string', minLength: 1 },
        width: { type: 'integer', minimum: 1, maximum: 4096 },
        height: { type: 'integer', minimum: 1, maximum: 4096 },
        inputLogId: { type: 'string', minLength: 1 },
        projectState: {
          type: 'boolean',
          description:
            'Inspect current project files even when the last runtime start failed.',
        },
      },
      additionalProperties: false,
    },
  ],
  [
    'runtime.navigate_checkpoint',
    'Replay deterministic scripted input to an addressable menu/play/pause/win/lose/restart checkpoint, pause there, and return the runtime result plus inspectable frame evidence. Navigation preview performs no disk save/load: without explicit saveReceiptInputs, requests receive SAVE_IO_DISABLED failure receipts on subsequent ticks. runtime.resume switches this preview session to live I/O for new requests; it does not retry earlier rejected requests. Explicit saveReceiptInputs selects deterministic receipt replay and remains disk-I/O-free even after resume. Validate actual save/load receipts and files before claiming persistence.',
    {
      type: 'object',
      required: ['checkpointId'],
      properties: {
        checkpointId: { type: 'string', minLength: 1 },
        scene: { type: 'string', minLength: 1 },
        replay: { type: 'string', minLength: 1 },
        ticks: { type: 'integer', minimum: 1 },
        seed: { type: 'integer', minimum: 0 },
        commands: { type: 'array', items: { type: 'object' } },
        inputs: { type: 'array', items: { type: 'object' } },
        controls: { type: 'array', items: { type: 'object' } },
        expectedHashes: { type: 'array', items: { type: 'object' } },
        width: { type: 'integer', minimum: 1, maximum: 4096 },
        height: { type: 'integer', minimum: 1, maximum: 4096 },
        inputLogId: { type: 'string', minLength: 1 },
      },
      additionalProperties: false,
    },
  ],
  [
    'runtime.read_observation',
    'Read a durable RuntimeObservation by stable observation ID.',
    {
      type: 'object',
      required: ['observationId'],
      properties: { observationId: { type: 'string', minLength: 1 } },
      additionalProperties: false,
    },
  ],
  [
    'runtime.compare_observations',
    'Compare Studio and Player observations at the same checkpoint by state, drawable, resource, and audio semantic identity.',
    {
      type: 'object',
      required: ['leftObservationId', 'rightObservationId'],
      properties: {
        leftObservationId: { type: 'string', minLength: 1 },
        rightObservationId: { type: 'string', minLength: 1 },
      },
      additionalProperties: false,
    },
  ],
  [
    'runtime.hot_reload',
    'UNAVAILABLE on the native backend: rejects NATIVE_STUDIO_COMMAND_UNSUPPORTED. Use runtime.restart or player.preview.restart to recompile and reset state; state-preserving hot reload is not implemented.',
    emptySchema,
  ],
  [
    'debug.breakpoint.set',
    'UNAVAILABLE legacy breakpoint contract; rejects NATIVE_STUDIO_COMMAND_UNSUPPORTED. Use explicit runtime.script_debug.start/configure for source-hash-bound statement breakpoints.',
    {
      type: 'object',
      properties: {
        id: { type: 'string' },
        moduleId: { type: 'string' },
        systemId: { type: 'string' },
        objectId: { type: 'string' },
        hook: { type: 'string' },
        line: { type: 'integer', minimum: 1 },
        column: { type: 'integer', minimum: 1 },
        enabled: { type: 'boolean' },
      },
      required: ['id'],
      additionalProperties: false,
    },
  ],
  [
    'debug.breakpoint.remove',
    'UNAVAILABLE legacy breakpoint contract. Rejects NATIVE_STUDIO_COMMAND_UNSUPPORTED. The selected native-script-debug/1 owner uses runtime.script_debug.configure.',
    {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
      additionalProperties: false,
    },
  ],
  [
    'debug.watch.set',
    'UNAVAILABLE legacy watch subscriptions. Use runtime.read_trace for committed components or explicit native-script-debug/1 lexical primitive filters at a stopped statement; no evaluated expressions or implicit per-Tick watch.',
    pathSchema,
  ],
  ['debug.watch.remove', 'UNAVAILABLE on the native backend; rejects NATIVE_STUDIO_COMMAND_UNSUPPORTED.', pathSchema],
  [
    'replay.run',
    'Run an independent headless native-project-replay/1 source or exported native input log. Optional expected hashes compare committed Tick records, not complete solver checkpoints. Missing hashes means comparison NOT_RUN. Legacy definitions require migration; live preview remains unchanged.',
    {
      type: 'object',
      properties: { replay: { type: 'string' }, scene: { type: 'string' }, inputLogId: { type: 'string', pattern: '^native-input-log:[a-f0-9]{64}$' } },
      additionalProperties: false,
    },
  ],
  [
    'build.windows',
    'Build the project with the same Windows build service used by Studio. Optional costObservation workspace-command-cost/2 adds bounded actual request phases in result._meta[ai-game/build-cost]; report data stays unchanged. This does not measure process startup or transport latency.',
    {
      type: 'object',
      properties: {
        profile: { type: 'string', enum: ['development', 'release'] },
        costObservation: MCP_BUILD_COST_SCHEMA,
      },
      required: ['profile'],
      additionalProperties: false,
    },
  ],
  [
    'build.native',
    'Build the project with the same current-target native desktop build service used by Studio. An explicit restricted-platform-request/1 target performs preflight and rejects unavailable console/embedded ports without desktop fallback or output. Optional costObservation workspace-command-cost/2 adds bounded actual request phases in result._meta[ai-game/build-cost]; report data stays unchanged. This does not measure process startup or transport latency.',
    {
      type: 'object',
      properties: {
        profile: { type: 'string', enum: ['development', 'release'] },
        target: RESTRICTED_PLATFORM_REQUEST_SCHEMA,
        costObservation: MCP_BUILD_COST_SCHEMA,
      },
      required: ['profile'],
      additionalProperties: false,
    },
  ],
  [
    'build.read_report',
    'Read the latest machine-readable Windows build report. Optional costObservation workspace-command-cost/2 adds bounded actual request phases in result._meta[ai-game/build-cost]; report data stays unchanged. This does not measure process startup or transport latency.',
    {
      type: 'object',
      properties: {
        profile: { type: 'string', enum: ['development', 'release'] },
        costObservation: MCP_BUILD_COST_SCHEMA,
      },
      required: ['profile'],
      additionalProperties: false,
    },
  ],
  [
    'release.package',
    'Create the independent player-facing Windows Release package.',
    emptySchema,
  ],
  [
    'build.verify_package',
    'Verify an existing current-revision Windows ZIP, content hashes and trusted Player; run fixed startup self-check and five native GPU frames. Returns a content-addressed receipt and PNG path. No arbitrary executable, arguments or environment. Not full gameplay, audio listening or independent acceptance.',
    {
      type: 'object',
      properties: {
        profile: { type: 'string', enum: ['development', 'release'] },
        expectedZipSha256: { type: 'string', pattern: '^[a-f0-9]{64}$' },
      },
      required: ['profile', 'expectedZipSha256'],
      additionalProperties: false,
    },
  ],
  [
    'build.read_verification',
    'Read and revalidate a content-addressed package verification receipt and its PNG hash without launching again. Historic evidence applies only to its recorded ZIP and project revision.',
    {
      type: 'object',
      properties: {
        id: { type: 'string', pattern: '^package-verification:[a-f0-9]{64}$' },
      },
      required: ['id'],
      additionalProperties: false,
    },
  ],
].map(([name, description, inputSchema]) => ({
  name: name as string,
  description: description as string,
  inputSchema: inputSchema as Record<string, unknown>,
  annotations: {
    // Tool effects are metadata for Codex's native reviewer, not a Studio policy.
    readOnlyHint:
      /\.(inspect|query|describe|preview|preview_duplicate|preview_reimport|preview_edit|references|list|list_files|search|types|dependencies|missing|overrides|job_list|provider_health|estimate|result|read|read_file|review_open|review_page|review_complete|review_cancel|read_state|read_trace|read_observation|read_report|read_verification|run_current|run_list|status|diff|remotes|api)$/.test(
        name as string,
      ),
    destructiveHint: [
      'change.apply',
      'source_control.stash_pop',
      'source_control.branch_switch',
    ].includes(name as string),
    openWorldHint: [
      'asset.generate',
      'asset.regenerate',
      'asset.retry',
      'asset.resume',
      'source_control.remote_fetch',
    ].includes(name as string),
  },
}));

tools.push(
  ...SCRIPT_DEBUG_TOOLS,
  ...NATIVE_UI_TOOLS,
  {
    name: 'animation.import.preview_reimport',
    inputSchema: ANIMATION_REIMPORT_PREVIEW_SCHEMA,
    description:
      'Compare a staged GLB with a verified saved import snapshot. Preserve semantic identities, report added/removed/changed IDs and ambiguity; explicit resolutions preserve existing IDs. Read-only identity/source preview includes three-way merging of the saved baseline, live animation source and incoming source. Model edits are three-way merged and checked against animation mesh references. Removed-ID references in authoring JSON are reported with file hashes and scan diagnostics; script-computed references are not analyzed. For identity-preserving updates, submit animation.import.reimport with commitGuards through change.propose and native approval. Identity deletion is not supported. Never treat canApply=false as a writable proposal.',
    annotations: { readOnlyHint: true, destructiveHint: false },
  },
  {
    name: 'animation.import.query',
    inputSchema: ANIMATION_IMPORT_QUERY_SCHEMA,
    description:
      'Read an owned animation import snapshot at its exact descriptor hash. Validate source, images and mapping hashes, reconstruct the imported animation and compare persisted derived data. Does not validate live edits or GPU playback.',
    annotations: { readOnlyHint: true, destructiveHint: false },
  },
  {
    name: 'animation.import.inspect',
    inputSchema: ANIMATION_IMPORT_INSPECT_SCHEMA,
    description: ANIMATION_IMPORT_DESCRIPTION,
    annotations: { readOnlyHint: true, destructiveHint: false },
  },
  ...Object.entries(ANIMATION_COMMAND_SCHEMAS).map(([name, inputSchema]) => ({
    name,
    inputSchema,
    description: ANIMATION_COMMAND_DESCRIPTIONS[name],
    annotations: { readOnlyHint: true, destructiveHint: false },
  })),
  ...MODEL_JOB_TOOLS,
);

const authoringTools: Array<[string, string, Record<string, unknown>]> = [
  [
    'scene.create',
    'Propose creating a general Scene.',
    {
      path: { type: 'string' },
      name: { type: 'string' },
      space: { type: 'string', enum: ['2d', '3d', 'ui', 'mixed'] },
    },
  ],
  [
    'scene.rename',
    'Propose renaming a Scene and optionally its file.',
    {
      scene: { type: 'string' },
      name: { type: 'string' },
      path: { type: 'string' },
    },
  ],
  [
    'scene.duplicate',
    'Propose duplicating a Scene with new stable identity. Explicit runtime selection also copies its saved manifest and registers the scene catalog in the same transaction.',
    {
      scene: { type: 'string' },
      path: { type: 'string' },
      name: { type: 'string' },
      runtime: { type: 'object', additionalProperties: false, required: ['version', 'sceneId', 'manifest'], properties: {
        version: { type: 'string', enum: ['native-scene-source/1'] },
        sceneId: { type: 'string' }, manifest: { type: 'string' },
      } },
    },
  ],
  [
    'scene.trash',
    'Propose moving a non-startup Scene to project trash.',
    { scene: { type: 'string' } },
  ],
  [
    'scene.set_startup',
    'Propose setting the project startup Scene.',
    { scene: { type: 'string' } },
  ],
  [
    'scene.object.create',
    'Propose creating an object with the Scene default Transform.',
    {
      scene: { type: 'string' },
      name: { type: 'string' },
      id: { type: 'string' },
      parentId: { type: ['string', 'null'] },
    },
  ],
  [
    'scene.object.update',
    'Propose updating an object name or enabled state.',
    {
      scene: { type: 'string' },
      objectId: { type: 'string' },
      name: { type: 'string' },
      enabled: { type: 'boolean' },
    },
  ],
  [
    'scene.object.pick',
    'Resolve a human viewport/hierarchy pick to a stable Scene object ID.',
    { scene: { type: 'string' }, objectId: { type: 'string' } },
  ],
  [
    'scene.object.set_parent',
    'Propose reparenting an object with cycle validation.',
    {
      scene: { type: 'string' },
      objectId: { type: 'string' },
      parentId: { type: ['string', 'null'] },
    },
  ],
  [
    'scene.object.reorder',
    'Propose changing sibling order.',
    {
      scene: { type: 'string' },
      objectId: { type: 'string' },
      order: { type: 'integer', minimum: 0 },
    },
  ],
  [
    'scene.object.duplicate',
    'Propose duplicating an object subtree.',
    { scene: { type: 'string' }, objectId: { type: 'string' } },
  ],
  [
    'scene.object.trash',
    'Propose moving an object subtree to project history.',
    { scene: { type: 'string' }, objectId: { type: 'string' } },
  ],
  [
    'scene.object.set_visibility',
    'Propose changing authoring visibility.',
    {
      scene: { type: 'string' },
      objectId: { type: 'string' },
      visible: { type: 'boolean' },
    },
  ],
  [
    'scene.object.set_lock',
    'Propose changing authoring lock state.',
    {
      scene: { type: 'string' },
      objectId: { type: 'string' },
      locked: { type: 'boolean' },
    },
  ],
  [
    'scene.transform.move',
    'Propose moving the selected object with the same semantic Gizmo command used by Studio.',
    {
      scene: { type: 'string' },
      objectId: { type: 'string' },
      componentId: { type: 'string', description: 'Optional stable transform component ID for objects with multiple transforms.' },
      value: { type: ['number', 'object'] },
      delta: { type: ['number', 'object'] },
    },
  ],
  [
    'scene.transform.rotate',
    'Propose rotating the selected object with the same semantic Gizmo command used by Studio.',
    {
      scene: { type: 'string' },
      objectId: { type: 'string' },
      componentId: { type: 'string', description: 'Optional stable transform component ID for objects with multiple transforms.' },
      value: { type: ['number', 'object'] },
      delta: { type: ['number', 'object'] },
    },
  ],
  [
    'scene.transform.scale',
    'Propose scaling the selected object with the same semantic Gizmo command used by Studio.',
    {
      scene: { type: 'string' },
      objectId: { type: 'string' },
      componentId: { type: 'string', description: 'Optional stable transform component ID for objects with multiple transforms.' },
      value: { type: ['number', 'object'] },
      delta: { type: ['number', 'object'] },
    },
  ],
  [
    'scene.component.add',
    'Propose adding a capability-registered Component.',
    {
      scene: { type: 'string' },
      objectId: { type: 'string' },
      type: { type: 'string' },
      data: { type: 'object' },
    },
  ],
  [
    'scene.component.update',
    'Propose updating schema-backed Component data. Optional expectedData is the complete original component data; changed source rejects with COMPONENT_DATA_CONFLICT. Review and approval still apply.',
    {
      scene: { type: 'string' },
      objectId: { type: 'string' },
      componentId: { type: 'string' },
      data: { type: 'object' },
      expectedData: { type: 'object', description: 'Optional complete original component data; structural equality guard before patching.' },
    },
  ],
  [
    'scene.component.remove',
    'Propose removing a Component.',
    {
      scene: { type: 'string' },
      objectId: { type: 'string' },
      componentId: { type: 'string' },
    },
  ],
  [
    'scene.animation.control',
    'Propose play/pause/seek/speed on an existing scene mesh animation at an explicit absolute simulation tick. Persists playback anchors through shared validation, native approval, audit and rollback. This edits scene state, not a live runtime session.',
    SCENE_ANIMATION_CONTROL_PROPERTIES,
  ],
  [
    'scene.mesh.root_motion',
    'Propose revision-bound clip or state-machine root motion on a unit-scale mesh actor, optionally with a kinematic axis-aligned box collider. Layer graphs are unsupported. Target must be its skin skeleton root bone. Null detaches with world-pose compensation. Shared preview, native approval, audit and rollback.',
    SCENE_MESH_ROOT_MOTION_PROPERTIES,
  ],
  [
    'scene.mesh.constraints',
    'Propose a revision-bound IK constraint resource and per-instance overrides on an animated mesh; null detaches. Shared validation, native approval, audit and rollback. Runtime rendering integration remains under development.',
    SCENE_MESH_CONSTRAINTS_PROPERTIES,
  ],
  [
    'scene.mesh.animation_lod_batch',
    'Propose atomic LOD binding refresh or detachment for up to 4096 distinct mesh instances in one scene. Validates the final scene and dependencies; combine with animation.lod.write in one ChangeSet for policy and binding updates.',
    SCENE_MESH_LOD_BATCH_PROPERTIES,
  ],
  [
    'scene.mesh.bone_lod_batch',
    'Propose atomic bone LOD binding refresh or detachment for distinct mesh instances in one scene. Combine with animation.bone_lod.write in one ChangeSet; validates final scene and dependency revisions.',
    SCENE_MESH_BONE_LOD_BATCH_PROPERTIES,
  ],
  [
    'scene.mesh.bone_lod',
    'Propose binding or null detachment of a revision-pinned bone LOD recipe. Validates plain skinned host and sampled quality; native ChangeSet approval, dependency guards, audit and inverse.',
    SCENE_MESH_BONE_LOD_PROPERTIES,
  ],
  [
    'scene.mesh.animation_lod',
    'Propose binding, revision refresh or null detachment of a saved LOD policy. Currently supported for plain skinned/node clips without root motion or constraints; graph combinations remain pending. Uses shared preview, native approval, dependency guards, audit and rollback.',
    SCENE_MESH_LOD_PROPERTIES,
  ],
  [
    'scene.mesh.morph',
    'Propose revision-bound morph playback and per-instance target weight overrides on a clip, state-machine or layered animated mesh; null detaches. Shared preview, native approval, audit and rollback. Both players blend target weights before instance overrides and GPU skinning. Unmasked layers include morphs; explicit skeletal masks exclude them. Scripts use ctx.setMorphWeight; retarget morph composition remains pending.',
    SCENE_MESH_MORPH_PROPERTIES,
  ],
  [
    'scene.mesh.events',
    'Propose revision-bound clip event binding on an enabled animated mesh; null detaches. Requires declared animation:event and gameplay-events phase. Uses shared preview, native approval, audit and rollback; graph events remain pending.',
    SCENE_MESH_EVENTS_PROPERTIES,
  ],
  [
    'scene.mesh.socket',
    'Propose a revision-bound bone socket attachment for an enabled mesh. Validates owner, skin, socket and dependency cycles; null detaches. Uses shared preview, native approval, audit and rollback.',
    SCENE_MESH_SOCKET_PROPERTIES,
  ],
  [
    'scene.mesh.animation',
    'Propose a versioned animation binding on a mesh component. Validates source, clip, skin, mesh identity and scene instance uniqueness; null removes binding. Uses shared preview, native approval, audit and rollback. Full Studio animation editing acceptance remains pending.',
    SCENE_MESH_ANIMATION_PROPERTIES,
  ],
  [
    'scene.light.shadow',
    'Propose versioned shadow settings for a directional-light component by semantic IDs. Bias and bounds are world meters; null removes the settings. Experimental: first light only, Scene GLB casters only; character/packaging acceptance remains pending. Uses normal preview, configured approval, audit and rollback.',
    {
      scene: { type: 'string' },
      objectId: { type: 'string' },
      componentId: { type: 'string' },
      shadow: { oneOf: [DIRECTIONAL_SHADOW_SETTINGS_SCHEMA, { type: 'null' }] },
    },
  ],
  [
    'scene.light.ambient',
    'Propose constant ambient fill [0,1] on the first enabled directional light using semantic scene/object/component IDs. Zero disables fill; null restores default 0.22. Not environment reflection. Uses shared preview, configured approval, audit and rollback.',
    {
      scene: { type: 'string' },
      objectId: { type: 'string' },
      componentId: { type: 'string' },
      ambientIntensity: {
        oneOf: [{ type: 'number', minimum: 0, maximum: 1 }, { type: 'null' }],
      },
    },
  ],
  [
    'prefab.create',
    'Propose creating a reusable Prefab from a Scene object subtree.',
    {
      scene: { type: 'string' },
      objectId: { type: 'string' },
      objectIds: { type: 'array', items: { type: 'string' } },
      name: { type: 'string' },
      path: { type: 'string' },
    },
  ],
  [
    'prefab.instantiate',
    'Propose instantiating a Prefab into a Scene.',
    {
      scene: { type: 'string' },
      path: { type: 'string' },
      parentId: { type: ['string', 'null'] },
    },
  ],
  [
    'prefab.apply',
    'Propose applying an instance root override to its Prefab.',
    { scene: { type: 'string' }, objectId: { type: 'string' } },
  ],
  [
    'prefab.revert',
    'Propose reverting an instance root to its Prefab source.',
    { scene: { type: 'string' }, objectId: { type: 'string' } },
  ],
  [
    'resource.reimport',
    'Propose reimporting one registered resource and provenance hash.',
    { path: { type: 'string' } },
  ],
  [
    'resource.set_import_settings',
    'Propose versioned import settings for a registered resource.',
    { path: { type: 'string' }, settings: { type: 'object' } },
  ],
  [
    'resource.repair_reference',
    'Propose replacing a missing project resource reference transactionally.',
    {
      missingPath: { type: 'string' },
      replacementPath: { type: 'string' },
    },
  ],
  [
    'capability.set',
    'Propose enabling or disabling one supported project capability.',
    {
      id: { type: 'string', enum: ['2d', '3d', 'ui'] },
      enabled: { type: 'boolean' },
    },
  ],
];

for (const [name, description, properties] of authoringTools) {
  tools.push({
    name,
    description,
    inputSchema: ANIMATION_SCENE_COMMAND_SCHEMAS[name] ?? {
      type: 'object',
      properties,
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false },
  });
}

const authoringCommands = new Set(
  authoringTools
    .map(([name]) => name)
    .filter((name) => name !== 'scene.object.pick'),
);

function argumentObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

function requiredString(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new ProjectError(
      'ENGINE_MCP_ARGUMENT_INVALID',
      `${name} 必须是非空字符串。`,
    );
  }
  return value;
}

function parseProjectRoot(): string {
  const arguments_ = process.argv.slice(2);
  const index = arguments_.indexOf('--project');
  return resolve(
    index >= 0 && arguments_[index + 1] ? arguments_[index + 1] : '.',
  );
}

const projectRoot = parseProjectRoot();
const kernelCliPath = resolve(
  process.env.AIGAME_STUDIO_KERNEL_CLI ??
    join(
      process.cwd(),
      'bin',
      process.platform === 'win32' ? 'kernelctl.exe' : 'kernelctl',
    ),
);
const registry = new StudioCommandRegistry({
  uiFontPath: process.env.AIGAME_STUDIO_UI_FONT,
  projectRoot,
  kernelCliPath,
  getModelCompletionContext: () =>
    mcpCompletionContext(
      projectRoot,
      completionRuns,
      process.env.AIGAME_STUDIO_THREAD_BINDING,
    ),
  worldRuntimePath: resolve(
    process.env.AIGAME_STUDIO_WORLD_RUNTIME ??
      join(
        dirname(kernelCliPath),
        process.platform === 'win32' ? 'game-runtime.exe' : 'game-runtime',
      ),
  ),
  playerExecutablePath: resolve(
    process.env.AIGAME_STUDIO_GAME_RUNTIME ??
      join(
        dirname(kernelCliPath),
        process.platform === 'win32' ? 'ai-game-player.exe' : 'ai-game-player',
      ),
  ),
});
const changes = new StudioChangeSetService({
  projectRoot,
  kernelCliPath,
  registry,
  defaultReviewProtocol: 'changeset-review/2',
    defaultCapacity: 'changeset-capacity/2',
});
const changeReview = new McpChangeReview(changes, registry.lifetimeSignal, resolve(
  process.env.AIGAME_STUDIO_GAME_RUNTIME ?? join(dirname(kernelCliPath), process.platform === 'win32' ? 'ai-game-player.exe' : 'ai-game-player'),
));
const completionRuns = new CompletionRunService({ projectRoot });
const assetJobs = new StudioAssetJobBroker({
  projectRoot,
  audioInspectorPath: resolve(
    process.env.AIGAME_STUDIO_GAME_RUNTIME ??
      join(
        dirname(kernelCliPath),
        process.platform === 'win32' ? 'ai-game-player.exe' : 'ai-game-player',
      ),
  ),
  registry,
  changes,
  getCompletionContext: () =>
    mcpCompletionContext(
      projectRoot,
      completionRuns,
      process.env.AIGAME_STUDIO_THREAD_BINDING,
    ),
  onExternalLink: (completionRunId, kind, id) =>
    completionRuns.link(completionRunId, kind, id),
});
const gameBuild = new StudioGameBuildService({
  uiFontPath: process.env.AIGAME_STUDIO_UI_FONT,
  projectRoot,
  kernelCliPath,
  runtimeExecutablePath: resolve(
    process.env.AIGAME_STUDIO_GAME_RUNTIME ??
      join(
        dirname(kernelCliPath),
        process.platform === 'win32' ? 'ai-game-player.exe' : 'ai-game-player',
      ),
  ),
  engineVersion:
    process.env.AIGAME_STUDIO_ENGINE_VERSION ?? workspacePackage.version,
});

const completionLinkedTools = new Set([
  'change.propose',
  'change.propose_rollback',
  'change.apply',
  'input.define_action',
  'collision.define_rule',
  'project.write_file',
  'project.create_file',
  'project.replace',
  'test.run',
  'runtime.run',
  'runtime.capture_frame',
  'runtime.navigate_checkpoint',
  'build.windows',
  'build.native',
  'release.package',
]);

function operationId(prefix: string, material: unknown): string {
  return `${prefix}:${createHash('sha256')
    .update(JSON.stringify(material))
    .digest('hex')
    .slice(0, 24)}`;
}

async function callAssetBrokerBridge(
  name: string,
  arguments_: Record<string, unknown>,
): Promise<unknown> {
  const url = process.env.AIGAME_STUDIO_ASSET_BROKER_URL;
  const token = process.env.AIGAME_STUDIO_ASSET_BROKER_TOKEN;
  if (!url || !token) return undefined;
  const response = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ projectRoot, name, arguments: arguments_ }),
  });
  const result = (await response.json()) as {
    ok?: boolean;
    value?: unknown;
    error?: { code?: string; message?: string; details?: unknown };
  };
  if (!response.ok || result.ok !== true) {
    throw new ProjectError(
      result.error?.code ?? 'ASSET_BROKER_UNAVAILABLE',
      result.error?.message ??
        `Studio 资源 Broker 返回 HTTP ${response.status}。`,
      result.error?.details,
    );
  }
  return result.value;
}

async function callTool(
  name: string,
  rawArguments: unknown,
  signal?: AbortSignal,
  onObservationProgress?: (message: string) => void,
): Promise<unknown> {
  const reviewApply = name === 'change.apply' ? parseReviewApply(rawArguments ?? {}) : undefined;
  const commandInput = reviewApply?.input ?? (rawArguments === undefined ? {} : rawArguments);
  if (changeCommands.has(name))
    changeCommands.validateInput(name, commandInput);
  else if (assetCommands.has(name))
    assetCommands.validateInput(name, commandInput);
  else if (animationQueries.has(name))
    animationQueries.validateInput(name, commandInput);
  else if (modelJobCommands.has(name))
    modelJobCommands.validateInput(name, commandInput);
  const args = argumentObject(commandInput);
  const traceRequest = name === 'runtime.read_trace' ? parseMcpRuntimeTraceRequest(args) : undefined;
  // Native work can block this process while another process replaces its Goal.
  // Snapshot before the work, including the Plan step; never resolve on return.
  const capturedLink =
    authoringCommands.has(name) || completionLinkedTools.has(name)
      ? captureMcpCompletionLink(
          projectRoot,
          completionRuns,
          process.env.AIGAME_STUDIO_THREAD_BINDING,
        )
      : null;
  const linkCompletion: ReturnType<typeof captureMcpCompletionLink> = (
    kind,
    id,
  ) => {
    if (!capturedLink)
      throw new Error(`Missing completion ownership capture for ${name}`);
    capturedLink(kind, id);
  };
  const linkedChange = async (change: StudioChangeSet) => {
    linkCompletion('changeSets', change.id);
    return summarizeChange(change);
  };
  const changeContext: ChangeSetContext = {
    changes,
    applyAuthorizedTool: (id, proposalHash) => {
      changes.validateToolReview(id, () => changeReview.beforeApply(id, proposalHash, reviewApply?.proof));
      return process.env.AIGAME_STUDIO_ASSET_BROKER_URL
        ? (callAssetBrokerBridge('change.apply', {
            id,
            proposalHash,
          }) as Promise<StudioChangeSet>)
        : changes.applyFromCodexToolCall(id, proposalHash);
    },
  };
  if (
    assetCommands.has(name) &&
    bridgedAssetCommands.has(name) &&
    process.env.AIGAME_STUDIO_ASSET_BROKER_URL
  ) {
    return callAssetBrokerBridge(name, args);
  }
  if (name === 'runtime.connection.describe') {
    if (Object.keys(args).length)
      throw new ProjectError(
        'RUNTIME_CONNECTION_ARGUMENT',
        'Connection description takes no arguments.',
      );
    if (!hasStudioRuntimeConnection())
      return {
        version: 'runtime-connection/1',
        mode: 'standalone',
        owner: 'mcp-process',
        connectedToStudio: false,
      };
    const state = await callNativeRuntimeBridge(
      projectRoot,
      'runtime.connection.describe',
      {},
      {
        url: process.env.AIGAME_STUDIO_ASSET_BROKER_URL,
        token: process.env.AIGAME_STUDIO_ASSET_BROKER_TOKEN,
      },
      signal,
    );
    return {
      version: 'runtime-connection/1',
      mode: 'studio-native',
      owner: 'studio',
      connectedToStudio: true,
      state,
      liveTools: [...NATIVE_LIVE_TOOLS].sort(),
      limits: {
        requestBytes: 262144,
        responseBytes: 4194304,
        timeoutMs: 30000,
        ticksPerAdvance: 8,
      },
      uncertainOutcome:
        'Observe current state before deciding whether to retry; transport cancellation does not roll back dispatched work.',
    };
  }
  if (
    (name.startsWith('runtime.') || name.startsWith('player.diagnostics.')) &&
    name !== 'runtime.sdk.describe' &&
    hasStudioRuntimeConnection()
  ) {
    if (!NATIVE_LIVE_TOOLS.has(name))
      throw new ProjectError(
        'RUNTIME_BRIDGE_TOOL_UNSUPPORTED',
        'This live Studio runtime operation has no bridge adapter; no local fallback was performed.',
      );
    const value = await callNativeRuntimeBridge(
      projectRoot,
      name,
      name === 'runtime.read_trace'
        ? traceRequest!.input
        : args,
      {
        url: process.env.AIGAME_STUDIO_ASSET_BROKER_URL,
        token: process.env.AIGAME_STUDIO_ASSET_BROKER_TOKEN,
      },
      signal,
    );
    if (name === 'runtime.run') {
      const sessionId = (value as { sessionId?: string })?.sessionId;
      if (sessionId) linkCompletion('runtimeSessions', sessionId);
      return {
        ...(runtimeReportView(value) as Record<string, unknown>),
        sessionId,
      };
    }
    return [
      'runtime.resume',
      'runtime.restart',
      'runtime.step_tick',
      'runtime.advance_ticks',
      'runtime.read_trace',
    ].includes(name)
      ? runtimeReportView(
          value,
          name === 'runtime.read_trace' ? traceRequest!.query : {},
        )
      : value;
  }
  if ((MODEL_JOB_COMMANDS as readonly string[]).includes(name))
    return registry.execute(name, args).data;
  if (name === 'change.review_open') return changeReview.open(args, signal);
  if (name === 'change.review_complete') return changeReview.complete(args);
  if (name === 'change.review_cancel') return changeReview.cancel(args);
  if (name === 'change.read') {
    const change = changes.read(requiredString(args.id, 'id'));
    if (changeReview.requires(change)) return changeReview.open({id: change.id, proposalHash: change.proposalHash}, signal);
    // Domain arguments were validated before dispatch. Return the same durable
    // snapshot checked above instead of loading and decoding it a second time.
    return change;
  }
  if (changeCommands.has(name))
    return executeChangeTool(name, args, changeContext, (change) =>
      linkCompletion('changeSets', change.id),
    );
  if (assetCommands.has(name))
    return assetCommands.execute(name, args, {
      jobs: assetJobs,
      signal,
      assets: () => registry.snapshot().assets,
      authorizedRun: (id) => assetJobs.approveAndRun(id, 'codex'),
      authorizedRetry: (id) => assetJobs.approveAndRetry(id, 'codex'),
    });
  if (animationQueries.has(name))
    return (ANIMATION_BACKGROUND_COMMANDS as readonly string[]).includes(
      name,
    ) ||
      name === 'animation.import.inspect' ||
      name === 'animation.import.preview_reimport'
      ? (
          await registry.executeAsync(name, args, {
            signal,
            onObservationProgress,
          })
        ).data
      : registry.execute(name, args).data;
  if (name === 'scene.object.pick') {
    return registry.execute('scene.object.pick', args).data;
  }
  if (authoringCommands.has(name)) {
    return linkedChange(
      await changes.propose(
        {
          summary: `AI authoring: ${name}`,
          operations: [{ command: name, input: args }],
        },
        { signal },
      ),
    );
  }
  if(SCRIPT_DEBUG_TOOLS.some(tool=>tool.name===name))return (await registry.executeAsync(name,args)).data;
  switch (name) {
    case 'model.observe': {
      if (
        Object.keys(args).some(
          (key) =>
            ![
              'path',
              'expectedSourceHash',
              'retryObservationId',
              'previewSettingsHash',
              'views',
              'lighting',
              'focus',
              'diagnostic',
            ].includes(key),
        ) ||
        typeof args.path !== 'string' ||
        typeof args.expectedSourceHash !== 'string' ||
        !/^[a-f0-9]{64}$/u.test(args.expectedSourceHash) ||
        (args.retryObservationId !== undefined &&
          typeof args.retryObservationId !== 'string')
      )
        throw new ProjectError(
          'MODEL_OBSERVATION_ARGUMENT',
          'Expected path, source hash and optional retryObservationId.',
        );
      const previewSettingsHash = modelPreviewSettingsHash(
        args.previewSettingsHash,
        args,
      );
      const request = {
        path: args.path,
        expectedSourceHash: args.expectedSourceHash,
        ...(previewSettingsHash
          ? { previewSettingsHash }
          : { views: modelObservationSelection(args.views) }),
        lighting: modelObservationLighting(args.lighting),
        focus: modelObservationFocus(args.focus),
        diagnostic: modelObservationDiagnostic(args.diagnostic),
      };
      return runOwnedModelObservation(
        projectRoot,
        () =>
          mcpCompletionContext(
            projectRoot,
            completionRuns,
            process.env.AIGAME_STUDIO_THREAD_BINDING,
          ),
        async (ownedSignal, observationId) => ({
          ...((
            await registry.executeAsync(name, request, {
              signal: ownedSignal,
              onObservationProgress,
            })
          ).data as object),
          ...(observationId ? { observationId } : {}),
        }),
        signal,
        {
          request,
          retryObservationId: args.retryObservationId as string | undefined,
        },
      );
    }
    case 'model.describe':
    case 'material.query':
    case 'model.query':
    case 'model.validate':
    case 'model.preview':
    case 'model.resource.query':
    case 'model.resource.references':
    case 'model.context.references':
    case 'project.model_knowledge.preview':
    case 'model.import.inspect':
    case 'model.import.query':
    case 'model.import.preview_edit':
    case 'model.import.preview_reimport':
    case 'model.import.preview_duplicate':
    case 'model.import.preview_retire_inputs':
      return registry.execute(name, args).data;
    case 'project.get_info':
      return JSON.parse(registry.readText('project.aigame.json').source);
    case 'completion.run_current': {
      const current = mcpCompletionRun(
        projectRoot,
        completionRuns,
        process.env.AIGAME_STUDIO_THREAD_BINDING,
      );
      if (!current) return null;
      const bridged = process.env.AIGAME_STUDIO_ASSET_BROKER_URL
        ? ((await callAssetBrokerBridge('asset.job_list', {})) as {
            jobs?: Parameters<
              CompletionRunService['reconcile']
            >[1]['assetJobs'];
          })
        : { jobs: assetJobs.list() };
      return completionRuns.reconcile(current.runId, {
        observationJobs: listModelObservations(projectRoot),
        modelJobs: existsSync(join(projectRoot, '.aigame/model-jobs'))
          ? new ModelBuildJobs(projectRoot).list()
          : [],
        assetJobs: bridged.jobs ?? [],
        changeSets: changes.listStatuses(),
      });
    }
    case 'completion.run_list':
      return { runs: completionRuns.list() };
    case 'project.list_files':
      return { files: (await registry.querySnapshot()).files };
    case 'script.api': {
      // Resolve only from the engine module, never from a project-controlled path.
      assertGameSdkProject(projectRoot);
      const { content } = readInstalledSdkContract();
      const projectPath = join(projectRoot, 'scripts/game-sdk.d.ts');
      return {
        source: 'installed-engine',
        backend: 'game-runtime',
        projectPath: 'scripts/game-sdk.d.ts',
        sha256: createHash('sha256').update(content).digest('hex'),
        content,
        projectMatches:
          existsSync(projectPath) &&
          readFileSync(projectPath, 'utf8') === content,
        mutationWorkflow:
          'Propose the returned content as scripts/game-sdk.d.ts through change.propose; review, approve, apply and validate.',
      };
    }
    case 'project.read_file':
    case 'scene.inspect':
    case 'prefab.inspect':
      return registry.readText(requiredString(args.path, 'path'));
    case 'scene.sockets.read':
      return registry.execute('scene.sockets.read', {
        path: requiredString(args.path, 'path'),
      }).data;
    case 'prefab.overrides':
      return registry.execute('prefab.overrides', {
        scene: typeof args.scene === 'string' ? args.scene : undefined,
        objectId: requiredString(args.objectId, 'objectId'),
      }).data;
    case 'scene.list': {
      const snapshot = registry.snapshot();
      return {
        entryScene: snapshot.entryScene,
        scenes:
          snapshot.scenes ??
          snapshot.files.filter((file) => file.kind === 'scene'),
      };
    }
    case 'component.types':
      return registry.execute('component.types', args).data;
    case 'runtime.sdk.describe':
      return registry.execute('runtime.sdk.describe').data;
    case 'resource.dependencies':
      return registry.execute('resource.dependencies', {
        path: requiredString(args.path, 'path'),
      }).data;
    case 'resource.missing':
      return registry.execute('resource.missing').data;
    case 'object.inspect': {
      const id = requiredString(args.id, 'id');
      const scene =
        typeof args.scene === 'string'
          ? args.scene
          : registry.snapshot().entryScene;
      const document = JSON.parse(registry.readText(scene).source) as {
        objects?: Array<{ id?: string }>;
        worlds?: Array<{ entities?: Array<{ id?: string }> }>;
      };
      const entity = (
        document.objects ??
        document.worlds?.flatMap((world) => world.entities ?? []) ??
        []
      ).find((candidate) => candidate.id === id);
      if (!entity)
        throw new ProjectError(
          'ENGINE_MCP_ENTITY_NOT_FOUND',
          `实体不存在：${id}`,
        );
      return { scene, entity };
    }
    case 'input.list':
      return JSON.parse(registry.readText('input/actions.json').source);
    case 'diagnostics.list':
      return registry.execute(
        'diagnostics.list',
        args.path === undefined ? {} : { path: requiredString(args.path, 'path') },
      ).data;
    case 'source_control.diff':
      return registry.execute('source-control.diff', {
        path: requiredString(args.path, 'path'),
      }).data;
    case 'source_control.status':
      return registry.execute('source-control.status').data;
    case 'source_control.history':
      return registry.execute('source-control.history').data;
    case 'source_control.branches':
      return registry.execute('source-control.branch.list').data;
    case 'source_control.stashes':
      return registry.execute('source-control.stash.list').data;
    case 'source_control.remotes':
      return registry.execute('source-control.remote.list').data;
    case 'source_control.commit':
      return registry.execute('source-control.commit', {
        message: requiredString(args.message, 'message'),
      }).data;
    case 'source_control.branch_create':
      return registry.execute('source-control.branch.create', {
        name: requiredString(args.name, 'name'),
      }).data;
    case 'source_control.branch_switch':
      return registry.execute('source-control.branch.switch', {
        name: requiredString(args.name, 'name'),
      }).data;
    case 'source_control.stash_push':
      return registry.execute('source-control.stash.push', {
        message: typeof args.message === 'string' ? args.message : undefined,
      }).data;
    case 'source_control.stash_pop':
      return registry.execute('source-control.stash.pop', {
        ref: typeof args.ref === 'string' ? args.ref : undefined,
      }).data;
    case 'source_control.remote_fetch':
      return registry.execute('source-control.remote.fetch', {
        remote: typeof args.remote === 'string' ? args.remote : undefined,
      }).data;
    case 'test.list':
      return registry.execute('test.discover').data;
    case 'capability.test.list':
      return registry.execute('capability.test.list', args).data;
    case 'capability.test.run':
      return (
        await registry.executeAsync('capability.test.run', args, { signal })
      ).data;
    case 'test.run': {
      const path = requiredString(args.path, 'path');
      const execution = await registry.executeAsync(
        'test.run',
        {
          test: requiredString(args.path, 'path'),
        },
        { signal },
      );
      const testResult = execution.data;
      const testRunId = operationId('test-run', { path, testResult });
      const reportRoot = join(projectRoot, '.aigame', 'local', 'test-results');
      const reportPath = join(
        reportRoot,
        `${testRunId.replace(':', '_')}.json`,
      );
      mkdirSync(reportRoot, { recursive: true });
      const report = JSON.stringify({ testRunId, path, result: testResult });
      if (!existsSync(reportPath))
        writeFileSync(reportPath, report, { flag: 'wx' });
      else if (readFileSync(reportPath, 'utf8') !== report)
        throw new ProjectError(
          'TEST_RESULT_ID_COLLISION',
          'Existing test report content does not match its identity.',
        );
      linkCompletion('tests', testRunId);
      return summarizeTest(testResult, {
        testRunId,
        path,
        message: execution.message,
        reportSha256: createHash('sha256').update(report).digest('hex'),
        detailTool: { name: 'test.result', arguments: { id: testRunId } },
      });
    }
    case 'test.result': {
      const id = requiredString(args.id, 'id');
      if (!/^test-run:[a-f0-9]{24}$/u.test(id))
        throw new ProjectError(
          'TEST_RESULT_ID_INVALID',
          'Expected a test-run identity.',
        );
      const path = join(
        projectRoot,
        '.aigame',
        'local',
        'test-results',
        `${id.replace(':', '_')}.json`,
      );
      if (!existsSync(path))
        throw new ProjectError(
          'TEST_RESULT_NOT_FOUND',
          'Test report was not found.',
        );
      const content = readFileSync(path, 'utf8');
      return testReportView(
        JSON.parse(content),
        args,
        Buffer.byteLength(content),
      );
    }
    case 'project.search':
      return registry.execute('project.search', {
        query: requiredString(args.query, 'query'),
      }).data;
    case 'audit.list':
      return registry.execute('audit.list').data;
    case 'capabilities.list': {
      const snapshot = registry.snapshot();
      return {
        protocolVersion: MCP_PROTOCOL_VERSION,
        sourceOfTruth: ['StudioCommandRegistry', 'CapabilityRegistry'],
        commands: snapshot.commands,
        tools: runtimeToolView(tools, hasStudioRuntimeConnection()).map(
          (tool) => tool.name,
        ),
        runtimeConnection: {
          mode: hasStudioRuntimeConnection() ? 'studio-native' : 'standalone',
          livenessVerified: false,
          describeTool: 'runtime.connection.describe',
        },
        animation: ANIMATION_CAPABILITY,
        runtimeSdk: registry.execute('runtime.sdk.describe').data,
        hostDebug: NATIVE_DEBUG_CAPABILITIES,
        capabilities: snapshot.capabilities,
        mutationWorkflow: [
          'Plan',
          'Diff',
          'Approve',
          'Apply',
          'Test',
          'Rollback',
        ],
      };
    }
    case 'input.define_action':
      return linkedChange(
        await changes.propose(
          {
            summary: `定义输入动作 ${String(args.id)}`,
            operations: [{ command: 'input.define_action', input: args }],
          },
          { signal },
        ),
      );
    case 'collision.define_rule':
      return linkedChange(
        await changes.propose(
          {
            summary: `定义碰撞 ${String(args.a)} × ${String(args.b)}`,
            operations: [{ command: 'collision.define_rule', input: args }],
          },
          { signal },
        ),
      );
    case 'project.write_file': {
      const path = requiredString(args.path, 'path');
      const baseHash = args.baseHash;
      if (typeof baseHash !== 'string' || !/^[a-f0-9]{64}$/u.test(baseHash))
        throw new ProjectError(
          'ENGINE_MCP_ARGUMENT_INVALID',
          'baseHash 必须是读取待编辑文件时取得的 SHA-256。请通过 project.read_file 读取文件并在其内容上编辑。',
        );
      return linkedChange(
        await changes.propose(
          {
            summary: `更新 ${path}`,
            operations: [
              {
                command: 'project.file.write',
                input: {
                  path,
                  content: requiredString(args.source, 'source'),
                  baseHash,
                },
              },
            ],
          },
          { signal },
        ),
      );
    }
    case 'project.create_file': {
      const path = requiredString(args.path, 'path');
      return linkedChange(
        await changes.propose(
          {
            summary: `创建 ${path}`,
            operations: [
              {
                command: 'project.file.create',
                input: {
                  path,
                  content: requiredString(args.source, 'source'),
                },
              },
            ],
          },
          { signal },
        ),
      );
    }
    case 'project.replace':
      return linkedChange(
        await changes.propose(
          {
            summary: `项目全文替换“${String(args.query)}”`,
            operations: [
              {
                command: 'project.replace',
                input: {
                  query: requiredString(args.query, 'query'),
                  replacement:
                    typeof args.replacement === 'string'
                      ? args.replacement
                      : '',
                },
              },
            ],
          },
          { signal },
        ),
      );
    case 'project.validate':
      return registry.execute('project.validate').data;
    case 'project.references':
      return registry.execute('project.references', args).data;
    case 'runtime.run': {
      const runtime = (await registry.executeAsync('runtime.start', args))
        .data as Record<string, unknown>;
      const sessionId =
        typeof runtime.sessionId === 'string'
          ? runtime.sessionId
          : registry.runtimeSnapshot().sessionId;
      if (sessionId) linkCompletion('runtimeSessions', sessionId);
      return {
        ...(runtimeReportView(runtime) as Record<string, unknown>),
        sessionId,
      };
    }
    case 'runtime.stop':
    case 'runtime.pause': {
      const result = await registry.executeAsync(name);
      if (result.refresh !== 'runtime')
        throw new Error(`Runtime command ${name} did not deliver its state.`);
      return result.runtime;
    }
    case 'runtime.resume':
      return runtimeReportView(
        (await registry.executeAsync('runtime.resume', args)).data,
      );
    case 'runtime.restart':
      return runtimeReportView(
        (await registry.executeAsync('runtime.restart', args)).data,
      );
    case 'runtime.input':
      return registry.execute('runtime.input', args).data;
    case 'runtime.step_tick':
      return runtimeReportView(
        (await registry.executeAsync('runtime.step_tick', args)).data,
      );
    case 'runtime.advance_ticks':
      return runtimeReportView(
        (await registry.executeAsync('runtime.advance_ticks', args)).data,
      );
    case 'runtime.switch_scene':
      return (await registry.executeAsync('runtime.switch_scene', args)).data;
    case 'runtime.ui.open':
    case 'runtime.ui.documents':
    case 'runtime.ui.open_document':
    case 'runtime.ui.snapshot':
    case 'runtime.ui.input':
    case 'runtime.ui.current':
    case 'runtime.ui.patch':
    case 'runtime.ui.resize':
    case 'runtime.ui.scroll':
    case 'runtime.ui.close':
      return registry.executeNativeUi(name, args);
    case 'runtime.export_input_log':
      return (await registry.executeAsync('runtime.export_input_log', args))
        .data;
    case 'runtime.read_state':
      return registry.runtimeSnapshot();
    case 'player.diagnostics.start':
    case 'player.diagnostics.status':
    case 'player.diagnostics.read':
    case 'player.diagnostics.stop':
    case 'player.diagnostics.audio':
    case 'player.diagnostics.renderer':
    case 'player.diagnostics.gpu':
    case 'player.diagnostics.controller-source':
    case 'player.diagnostics.mesh-source':
    case 'player.diagnostics.static-source':
    case 'player.diagnostics.source':
    case 'player.diagnostics.animation-source':
    case 'player.diagnostics.frame-source':
    case 'player.diagnostics.frame-uploads':
    case 'player.diagnostics.controller-uploads':
    case 'player.diagnostics.mesh-uploads':
    case 'player.diagnostics.static-uploads':
    case 'player.diagnostics.uploads':
    case 'player.diagnostics.controller-gpu':
      return (await registry.executeAsync(name, args)).data;
    case 'runtime.read_costs':
      return (await registry.executeAsync('runtime.read_costs', args)).data;
    case 'runtime.read_performance': {
      const runtime = registry.runtimeSnapshot();
      return {
        durationMs: runtime.durationMs,
        memoryUsedBytes: runtime.memoryUsedBytes,
        operations: runtime.operations,
        events: runtime.events,
      };
    }
    case 'runtime.read_trace':
      return runtimeReportView(
        (await registry.executeAsync('runtime.read_trace', traceRequest!.input)).data,
        traceRequest!.query,
      );
    case 'runtime.capture_frame': {
      const capture = registry.execute('runtime.capture_frame', args).data as {
        observationId?: string;
        sessionId?: string;
      };
      await linkRuntimeObservation(capture, linkCompletion);
      return capture;
    }
    case 'runtime.navigate_checkpoint': {
      const navigation = (
        await registry.executeAsync('runtime.navigate_checkpoint', args)
      ).data as {
        result?: unknown;
        observation?: { observationId?: string; sessionId?: string };
      };
      if (navigation.observation)
        await linkRuntimeObservation(navigation.observation, linkCompletion);
      return { ...navigation, result: runtimeReportView(navigation.result) };
    }
    case 'runtime.read_observation':
      return registry.execute('runtime.observation.read', args).data;
    case 'runtime.compare_observations':
      return registry.execute('runtime.observation.compare', args).data;
    case 'runtime.hot_reload':
      return (await registry.executeAsync('runtime.hot_reload')).data;
    case 'debug.breakpoint.set':
      return registry.execute('debug.breakpoint.set', args).data;
    case 'debug.breakpoint.remove':
      return registry.execute('debug.breakpoint.remove', args).data;
    case 'debug.watch.set':
      return registry.execute('debug.watch.set', args).data;
    case 'debug.watch.remove':
      return registry.execute('debug.watch.remove', args).data;
    case 'replay.run':
      return runtimeReportView(
        (await registry.executeAsync('runtime.run_replay', args, { signal })).data,
      );
    case 'build.windows':
    case 'build.native': {
      const build = await gameBuild.execute(name, {
        profile: args.profile === 'release' ? 'release' : 'development',
        ...(Object.hasOwn(args, 'target') ? { target: args.target } : {}),
      });
      const buildId = build.buildId;
      linkCompletion('builds', buildId);
      return { ...build, buildId };
    }
    case 'build.read_report':
      return gameBuild.execute('build.read_report', {
        profile: args.profile === 'release' ? 'release' : 'development',
      });
    case 'build.verify_package': {
      if (
        Object.keys(args).some(
          (key) => !['profile', 'expectedZipSha256'].includes(key),
        ) ||
        !['development', 'release'].includes(String(args.profile))
      )
        throw new ProjectError(
          'PACKAGE_VERIFY_INPUT_INVALID',
          '仅允许 profile 和 expectedZipSha256。',
        );
      const linkVerifiedPackage = captureMcpCompletionLink(
        projectRoot,
        completionRuns,
        process.env.AIGAME_STUDIO_THREAD_BINDING,
      );
      const receipt = await gameBuild.verifyPackage(
        args.profile as 'development' | 'release',
        requiredString(args.expectedZipSha256, 'expectedZipSha256'),
      );
      linkVerifiedPackage(
        'packages',
        operationId('package', {
          profile: receipt.profile,
          zipSha256: receipt.zipSha256,
          verificationId: receipt.verificationId,
        }),
      );
      return readPackageVerificationWithImage(projectRoot, receipt.verificationId);
    }
    case 'build.read_verification':
      if (Object.keys(args).some((key) => key !== 'id'))
        throw new ProjectError(
          'PACKAGE_VERIFY_INPUT_INVALID',
          '仅允许验证记录 ID。',
        );
      return readPackageVerificationWithImage(projectRoot, requiredString(args.id, 'id'));
    case 'release.package': {
      const packageReport = await gameBuild.execute('release.package');
      const buildId = packageReport.buildId;
      const packageId = operationId('package', {
        profile: packageReport.profile,
        zipSha256:
          packageReport.zipSha256 ?? packageReport.reproducibleCoreHash,
        buildId,
      });
      linkCompletion('builds', buildId);
      linkCompletion('packages', packageId);
      return { ...packageReport, buildId, packageId };
    }
    default:
      throw new ProjectError(
        'ENGINE_MCP_TOOL_NOT_FOUND',
        `未知 Engine MCP 工具：${name}`,
      );
  }
}

// The platform-specific fd adapter keeps the existing queue and failure owner.
const stdout = createMcpOutputStream();
const output = new McpOutput(stdout, (code) => {
  process.exitCode = 1;
  for (const controller of observationRequests.values()) controller.abort();
  registry.dispose();
  lines.close();
  process.stdin.destroy();
  stdout.destroy();
  process.stderr.write(JSON.stringify({ code, operationStatus: 'MAY_HAVE_COMPLETED', retry: 'RECONCILE_FIRST', message: 'MCP output is unavailable; reconnect and inspect durable state before retrying.' }) + '\n');
  // An OS pipe write may remain blocked after cancellation. Do not leave a
  // failed server waiting indefinitely for a reader that has disconnected.
  setTimeout(() => process.kill(process.pid, 'SIGKILL'), 2000).unref();
});
stdout.on('error', () => output.fail('MCP_OUTPUT_WRITE_FAILED'));
function send(value: unknown): void {
  if (!output.failed) output.write(`${JSON.stringify(value)}\n`);
}

function success(id: JsonRpcRequest['id'], result: unknown, toolName?: string, exception = false, costObserver?: McpBuildCostObserver): void {
  if (output.failed) return;
  result = withMcpBuildCost(result, costObserver);
  const response = toolName === undefined ? { jsonrpc: '2.0', id, result } : admitMcpToolEnvelope(toolName, id, result, exception);
  const media = toolName !== undefined && !exception ? prepareAdmittedMcpMediaFrame(toolName, response) : undefined;
  if (media) output.writeFrame(media.chunks, media.bytes);
  else send(response);
}

function toolResult(
  value: unknown,
  isError = false,
  observation = false,
): unknown {
  if (observation && !isError) {
    const result = value as {
      version: string;
      observationId?: string;
      diagnostic?: 'uv-checker' | null;
      images: Array<{
        data: string;
        mimeType: 'image/png';
        [key: string]: unknown;
      }>;
    };
    const metadata = {
      version: result.version,
      diagnostic: result.diagnostic ?? null,
      ...(result.observationId ? { observationId: result.observationId } : {}),
      images: result.images.map(({ data: _data, ...binding }) => binding),
    };
    return {
      content: [
        { type: 'text', text: JSON.stringify(metadata) },
        ...result.images.map((image) => ({
          type: 'image',
          mimeType: image.mimeType,
          data: image.data,
        })),
      ],
      structuredContent: metadata,
      isError: false,
    };
  }
  return mcpJsonResult(value, isError);
}

function packageVerificationToolResult(value: ReturnType<typeof readPackageVerificationWithImage>) {
  return {
    content: [
      { type: 'text', text: JSON.stringify(value.receipt) },
      value.image,
    ],
    structuredContent: value.receipt,
    isError: false,
  };
}

const lines = new McpInput(process.stdin);
lines.on('limit', () => send({
  jsonrpc: '2.0', id: null,
  error: {
    code: -32600, message: 'MCP input frame exceeds its byte budget.',
    data: { code: 'MCP_INPUT_FRAME_LIMIT', maxFrameBytes: lines.maxFrameBytes, operationStatus: 'NOT_DISPATCHED' },
  },
}));
lines.once('close', () => registry.dispose());
const observationRequests = new Map<string | number | null, AbortController>();
let reviewPagesInFlight = 0;
lines.on('line', async (line: string) => {
  if (output.failed) return;
  if (!line.trim()) return;
  let request: JsonRpcRequest;
  try {
    request = JSON.parse(line) as JsonRpcRequest;
  } catch (error) {
    send({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: String(error) },
    });
    return;
  }
  if (!validMcpRequestMetadata(request)) {
    send({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request identity or progress token; combined metadata must fit 4096 bytes.' } });
    return;
  }
  if (request.id === undefined) {
    if (
      request.method === 'notifications/cancelled' &&
      request.params &&
      typeof request.params === 'object'
    ) {
      const id = (request.params as { requestId?: unknown }).requestId;
      if (typeof id === 'string' || typeof id === 'number')
        observationRequests.get(id)?.abort();
    }
    return;
  }
  if (request.method === 'initialize') {
    success(request.id, {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'ai-game-engine', version: workspacePackage.version },
    });
    return;
  }
  if (request.method === 'ping') {
    success(request.id, {});
    return;
  }
  if (request.method === 'tools/list') {
    success(request.id, {
      tools: runtimeToolView(tools, hasStudioRuntimeConnection()),
    });
    return;
  }
  if (request.method === 'tools/call') {
    const params = argumentObject(request.params);
    if (observationRequests.has(request.id)) {
      send({
        jsonrpc: '2.0',
        id: request.id,
        error: { code: -32600, message: 'Request ID is already in progress.' },
      });
      return;
    }
    const controller =
      params.name === 'test.run' ||
      params.name === 'replay.run' ||
      params.name === 'capability.test.run' ||
      params.name === 'model.observe' ||
      params.name === 'asset.register_model_revision' ||
      params.name === 'change.read' ||
      (typeof params.name === 'string' && params.name.startsWith('change.review_')) ||
      params.name === 'animation.import.inspect' ||
      params.name === 'animation.import.preview_reimport' ||
      (ANIMATION_BACKGROUND_COMMANDS as readonly unknown[]).includes(
        params.name,
      )
        ? new AbortController()
        : undefined;
    if (controller) observationRequests.set(request.id, controller);
    const token =
      params._meta && typeof params._meta === 'object'
        ? (params._meta as { progressToken?: unknown }).progressToken
        : undefined;
    const validToken =
      typeof token === 'string' ||
      (typeof token === 'number' && Number.isSafeInteger(token));
    let progress = 0;
    let costObserver: McpBuildCostObserver | undefined;
    try {
      const name = requiredString(params.name, 'name');
      costObserver = selectMcpBuildCost(name, params.arguments);
      if (name === 'change.review_page') {
        if (reviewPagesInFlight >= 8) throw new ProjectError('REVIEW_DELIVERY_BUSY', 'Eight review page responses are already in flight.');
        reviewPagesInFlight++;
        try {
          const prepared = changeReview.preparePage(params.arguments, request.id, controller?.signal);
          await sendReviewPage(output, request.id, prepared, controller?.signal);
        } finally { reviewPagesInFlight--; }
        return;
      }
      const execute = () => callTool(
        name,
        params.arguments,
        controller?.signal,
        (message) => {
          // callTool has validated this selection before emitting any progress.
          // Versioned preview settings select one view; inline/default selections
          // select 1–5. Preparation has two stages, followed by final verification.
          const selection = params.arguments as { previewSettingsHash?: string; views?: unknown } | undefined;
          if (controller && !controller.signal.aborted && validToken)
            send({
              jsonrpc: '2.0',
              method: 'notifications/progress',
              params: {
                progressToken: token,
                progress: ++progress,
                ...(params.name === 'model.observe' ? {
                  total: 3 + (selection?.previewSettingsHash ? 1 : modelObservationSelection(selection?.views).length),
                } : {}),
                message,
              },
            });
        },
      );
      const value = costObserver ? await costObserver.run(name, execute) : await execute();
      if (output.failed || controller?.signal.aborted) return;
      if (name === 'change.read' || name.startsWith('change.review_')) {
        const result = toolResult(value);
        const frame = JSON.stringify({ jsonrpc: '2.0', id: request.id, result }) + '\n';
        if (Buffer.byteLength(frame) > REVIEW_ENVELOPE_BYTES) {
          const opened = value as { version?: string; delivery?: { session?: string } };
          if (opened.version === 'changeset-review/2' && opened.delivery?.session)
            changeReview.cancel({session: opened.delivery.session});
          throw new ProjectError('REVIEW_DELIVERY_ENVELOPE', 'Review response exceeds its complete envelope budget.');
        }
        // Submit exactly the frame whose complete UTF-8 size was admitted.
        // McpOutput retains its existing queue, failure and retirement ownership.
        if (!output.failed) output.write(frame);
        return;
      }
      success(
        request.id,
        name === 'asset.inspect_candidate'
          ? candidateInspectionResult(value)
          : ['build.verify_package', 'build.read_verification'].includes(name)
            ? packageVerificationToolResult(value as ReturnType<typeof readPackageVerificationWithImage>)
            : [
                  'runtime.capture_frame',
                  'runtime.read_observation',
                  'runtime.navigate_checkpoint',
                ].includes(name)
              ? {
                  content: [
                    { type: 'text', text: JSON.stringify(value) },
                    ...[
                      name === 'runtime.navigate_checkpoint'
                        ? (value as { observation: RuntimeObservation })
                            .observation
                        : (value as RuntimeObservation),
                    ].map((observation) =>
                      runtimeObservationImage(projectRoot, observation),
                    ),
                  ],
                  structuredContent: value,
                  isError: false,
                }
              : name === 'change.read_file'
                ? reviewFileResult(value as ChangeFilePage, request.id)
                : toolResult(
                  value,
                  (name === 'test.run' || name === 'capability.test.run') &&
                    !(value as { passed?: boolean }).passed,
                  name === 'model.observe',
                ),
        name,
        false,
        costObserver,
      );
    } catch (error) {
      if (controller?.signal.aborted) return;
      const value = mcpErrorResult(error);
      const result = toolResult(value, true);
      if ((params.name === 'change.read_file' || params.name === 'change.read' || (typeof params.name === 'string' && params.name.startsWith('change.review_'))) && mcpResponseBytes(request.id, result) > REVIEW_ENVELOPE_BYTES)
        send({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Review request identity exceeds the response budget.' } });
      else success(request.id, result, typeof params.name === 'string' ? params.name : '', true, costObserver);
    } finally {
      if (controller) observationRequests.delete(request.id);
    }
    return;
  }
  send({
    jsonrpc: '2.0',
    id: request.id,
    error: { code: -32601, message: 'method not found' },
  });
});
