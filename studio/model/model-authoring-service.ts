import {
  existsSync,
  lstatSync,
  readFileSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { join, relative, resolve } from 'node:path';
import recipeSchema from '../../schemas/model-recipe.schema.json' with { type: 'json' };
import type { AuthoringMutation } from '../workspace/scene-authoring-service.ts';
import { buildModelArtifact, modelSourceHash } from './model-build.ts';
import { applyModelOperations, MODEL_OPERATION_FIELDS } from './model-commands.ts';
import { MODEL_OPERATION_SCHEMA } from './model-operation-schema.ts';
import { MODEL_AUTHORING_CONTRACTS } from './model-authoring-schema.ts';
import { MODEL_JOB_COMMANDS, MODEL_JOB_TOOLS } from '../contracts/commands/model-job-schemas.ts';
import { MODEL_LIMITS, MODEL_SOURCE_SAFETY_BYTES, parseModelRecipe } from './model-recipe.ts';
import { serializeModelRecipe } from './model-source-serialization.ts';
import { type ModelRecipe } from './model-types.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { queryControlSelection } from './control-mesh-query.ts';
import { controlTopologyReport } from './control-topology-report.ts';
import { loadProjectMaterialDependencies } from './project-material-dependencies.ts';
import { MaterialAuthoringService } from './material-authoring-service.ts';
import { scatterLandscape } from '../landscape/scatter.ts';

export const MODEL_MUTATING_COMMANDS = [
  'material.create',
  'material.edit',
  'model.create',
  'model.edit',
  'model.duplicate',
] as const;
export const MODEL_READ_COMMANDS = [
  'landscape.scatter.preview',
  'material.query',
  'model.describe',
  'model.query',
  'model.validate',
  'model.preview',
  'model.build',
] as const;

function fail(code: string, path: string, message: string): never {
  throw new ModelDocumentError(code, path, message);
}
function record(value: unknown, fields: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    fail('MODEL_COMMAND_ARGUMENT', '', 'Expected an object.');
  const result = value as Record<string, unknown>;
  for (const field of fields)
    if (!Object.hasOwn(result, field))
      fail('MODEL_COMMAND_ARGUMENT', `/${field}`, 'Missing command field.');
  for (const field of Object.keys(result))
    if (!fields.includes(field))
      fail('MODEL_COMMAND_ARGUMENT', `/${field}`, 'Unknown command field.');
  return result;
}
function string(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.length)
    fail('MODEL_COMMAND_ARGUMENT', `/${label}`, 'Expected a non-empty string.');
  return value;
}

/** Produces mutations only. StudioCommandRegistry owns the shared journal and writes. */
export class ModelAuthoringService {
  readonly root: string;
  constructor(projectRoot: string) {
    this.root = resolve(projectRoot);
  }

  path(value: unknown): { path: string; absolute: string } {
    const path = string(value, 'path');
    if (
      !path.startsWith('models/') ||
      !path.endsWith('.model.json') ||
      path.includes('\\') ||
      path.includes(':') ||
      path.length > 512 ||
      path
        .split('/')
        .some(
          (p) =>
            !p || p === '.' || p === '..' || p.endsWith('.') || p.endsWith(' '),
        )
    )
      fail(
        'MODEL_PATH_UNSAFE',
        '/path',
        'Expected a project-owned models/*.model.json path.',
      );
    for (let i = 0; i < path.length; i++)
      if (path.charCodeAt(i) < 32)
        fail(
          'MODEL_PATH_UNSAFE',
          '/path',
          'Control characters are not allowed.',
        );
    const absolute = resolve(this.root, path),
      rootReal = realpathSync(this.root);
    let current = this.root;
    for (const segment of path.split('/')) {
      current = join(current, segment);
      if (!existsSync(current)) continue;
      if (lstatSync(current).isSymbolicLink())
        fail(
          'MODEL_PATH_UNSAFE',
          '/path',
          'Model paths cannot traverse links.',
        );
      const inside = relative(rootReal, realpathSync(current));
      if (
        inside === '..' ||
        inside.startsWith('..\\') ||
        inside.startsWith('../')
      )
        fail('MODEL_PATH_UNSAFE', '/path', 'Model path escaped the project.');
    }
    return { path, absolute };
  }

  query(value: unknown) {
    const { path, absolute } = this.path(value);
    if (!existsSync(absolute))
      fail('MODEL_NOT_FOUND', '/path', 'Model source does not exist.');
    if (
      !statSync(absolute).isFile() ||
      statSync(absolute).size > MODEL_SOURCE_SAFETY_BYTES
    )
      fail(
        'MODEL_SOURCE_BUDGET',
        '/path',
        'Model source is not a bounded regular file.',
      );
    const source = readFileSync(absolute, 'utf8');
    return {
      path,
      source,
      sourceHash: modelSourceHash(source),
      recipe: parseModelRecipe(source),
    };
  }

  read(command: string, args: Record<string, unknown>): unknown {
    if (command === 'landscape.scatter.preview') {
      record(args, ['source']);
      return scatterLandscape(args.source);
    }
    if (command === 'material.query')
      return new MaterialAuthoringService(this.root).query(args);
    if (command === 'model.describe') {
      record(args, []);
      return {
        schemaVersion: '1.0.0',
        sourceSchema: 'schemas/model-recipe.schema.json',
        recipeSchema,
        commands: [
          ...MODEL_READ_COMMANDS,
          ...MODEL_MUTATING_COMMANDS,
          ...MODEL_JOB_COMMANDS,
          'model.observe',
          'model.resource.query',
          'model.resource.references',
          'model.context.references',
          'model.resource.publish',
          'model.resource.bind',
        ],
        operations: Object.keys(MODEL_OPERATION_FIELDS),
        landscape: { command: 'landscape.scatter.preview', input: { source: 'landscape-distribution/1 source; see schemas/landscape-distribution.schema.json' },
          semantics: 'Read-only deterministic placements with semantic IDs and cell membership. Source owns seed, rectangles, density, spacing, exclusions and weighted mesh resources. Apply selected results with ordinary guarded scene changes; no runtime population system or automatic writes. Horizontal Y only in /1.' },
        operationSchema: MODEL_OPERATION_SCHEMA,
        authoringContracts: MODEL_AUTHORING_CONTRACTS,
        buildTools: MODEL_JOB_TOOLS,
        observation: {
          command: 'model.observe',
          input: {
            path: 'Project model recipe or canonical import descriptor path',
            expectedSourceHash: 'Exact current source SHA-256 from query',
            previewSettingsHash:
              'Optional exact SHA-256 of settings/model-preview.json (version 1.0.0). Use its view, focus, lighting and fixed srgb display; cannot mix with inline views/focus/lighting. Configuration changes invalidate capture and retry.',
            diagnostic:
              'Optional uv-checker: read-only 16-cell UV0 checker; overrides shading/alpha/sidedness only in the temporary render, never source or material files',
            views:
              'Optional 1–5 distinct names: front, side, perspective, back, left-perspective; default front/side/perspective',
            focus:
              'Optional {center:[x,y,z],radius}: model-space meters, radius 0.001–1000000; frames a local region without hiding geometry',
            lighting:
              'Optional {direction:[x,y,z],color:[r,g,b],intensity}: nonzero direction components [-1,1], RGB [0,1], intensity [0,8]',
          },
          semantics:
            'Read-only GPU observation; named perspective PNG views, source/camera/focus/light/adapter bindings and geometry quality facts. Default three views. See live tool schema for lighting, ambient, shadow and diagnostic options. Does not publish or prove editor parity. Missing GPU, stale source, cancellation or failure are not successful images.',
        },
        geometry: [
          'box',
          'plane',
          'sphere',
          'cylinder',
          'extrusion',
          'controlMesh',
          'loft',
          'sweep',
        ],
        controlSelection: {
          command: 'model.query',
          input: {
            path: 'models/character.model.json',
            selection: {
              partId: 'part:head',
              kind: 'vertex | edge | face | path-node | profile-point | loft-section',
              id: 'stable element ID',
            },
          },
          semantics:
            'Read one source element and bounded incident topology or ordered curve neighbors with the current sourceHash. Sweep path-node and profile-point, and loft-section use source IDs, never generated mesh IDs. Selection is read-only, not a mutation or approval. Query full source before whole-geometry edits; use model.preview and model.edit with expectedSourceHash.',
        },
        duplication: {
          command: 'model.duplicate',
          input: {
            sourcePath: 'models/original.model.json',
            path: 'models/independent.model.json',
            expectedSourceHash: 'SHA256 returned by model.query',
            modelId: 'model:new-unique-id',
            name: 'Independent model',
          },
          workflow:
            'model.query -> model.preview -> change.propose -> configured approval -> change.apply',
          semantics:
            'Creates an independent recipe, not a linked variant. Source remains unchanged. Part/material IDs remain document-local; referenced image resources are still shared. Publish the new recipe under a different resourceId, then explicitly bind only the intended scene/Prefab instance.',
        },
        publication: {
          toonDirection:
            'Optional toon.lightDirection:[x,y,z] controls Toon bands toward this direction in asset-root coordinates. Components are finite -1..1 and vector length must be >=1e-8. Omit to follow scene lighting. Direction transforms by the scene object linear matrix (including scale/mirror); source part edits do not reorient the asset-root direction. Only this material shading changes, not physical cast shadows or other materials. Use material.edit / model.edit with preview, validation, approval and rollback. Native project GLB extras preserve it; generic viewers may ignore it.',
          query: 'model.resource.query',
          command: 'model.resource.publish',
          impact:
            'Call model.resource.references before publishing. Require complete=true, show the affected document/object/component references, and pass revision as expectedReferenceRevision. Omission is supported only for legacy callers.',
          workflow:
            'change.propose -> configured approval -> change.apply; inspect current source/manifest/artifact hashes first',
          subset:
            'static GLB with OPAQUE/MASK, PNG/JPEG base-color and emissive UV0 textures, linear emissive factor and ForgePilot Toon/outline metadata; shared by Model Editor, scene preview and native Player. Generic viewers may ignore ForgePilot extras. Validate scene and game package separately.',
          materialGraph: 'Recipe 1.1/shared material graph /1 or /2: typed DAG with 1–64 semantic-ID nodes. /2 adds required layerTexture.resourceId, worldXZ/localXZ/worldNormal inputs, abs, continuous vec2 noise, and up to four sample(channel:baseColor|layer,uv:vec2) nodes. Layer must be used. Outputs baseColor/emissive/roughness. See schemas/material-graph.schema.json. Opaque PBR only, no water/Toon/outline; native Studio Run/Player only. Both images are versioned publication dependencies, shaders and Mips are reused. /2 scene-level normal/PBR image overrides are rejected; author those channels in the recipe. Old hosts reject /2. Source graph is authoritative; WebGL graph UI and imported conversion are not supported.',
          water:
            'Recipe 1.1 and shared materials support water.version=1, 2 or 3 for native Studio Run/Player: GPU ripples, explicit equirectangular skyTexture.resourceId reflection and moving straight-shore foam in asset-root XZ meters. Requires opaque metallic=0 PBR, no Toon/outline/emission/normal/metallic-roughness maps. See schema for bounded required parameters. Host pause freezes committed-Tick time. Water /2 adds required surfaceY, refractionStrength, absorptionDistance and sceneReflectionStrength; half-resolution color/depth refraction and opaque/masked scene planar reflections. Water /3 adds vertical GPU swell on subdivided horizontal surfaces with normals from the same wave field; the mirror uses mean surfaceY. One horizontal world plane at a time; incompatible planes reject. No fluid physics, transparent-object reflections or automatic background-sky binding. WebGL model editing views do not implement this shader; verify native frames. Strict imported-material conversion rejects water to prevent silent loss.',
          textures:
            'Set baseColorTexture.resourceId, emissiveTexture.resourceId or normalTexture.resourceId to a ready PNG/JPEG project image. Base/emission decode sRGB; normal maps decode linear tangent-space RGB, ignore alpha and use UV0. normalTexture.scale is 0–4, defaults to 1; zero disables the effect. Build prepares MikkTSpace tangents without changing source topology; missing/degenerate UVs fail. Emissive RGB multiplies emissiveFactor; zero means no emission. Recipe 1.1 and shared materials support pbr:{metallic,roughness}, both 0–1, mutually exclusive with toon. Optional metallicRoughnessTexture:{resourceId} requires PBR and UV0; linear G multiplies roughness, B multiplies metallic, R/A ignored. Remove the map when omitting PBR. Current PBR is direct-light only, without environment reflection. Publication verifies image bytes and records dependencies; query after image changes and rebuild stale models. Missing/corrupt textures fail.',
        },
        binding: {
          command: 'model.resource.bind',
          input: [
            'path',
            'resourceId',
            'scene',
            'objectId',
            'componentId',
            'expectedSceneHash',
            'expectedSourceHash',
            'expectedManifestHash',
            'expectedArtifactHash',
          ],
          workflow:
            'Read saved scene and model.resource.query hashes; change.propose -> configured approval -> change.apply.',
          semantics:
            'Bind a ready published recipe to an existing render:mesh3d component by stable resource ID. Refuse stale, missing, corrupt or changed resources. Preserve all other component fields, scripts and manual colliders. Does not publish, duplicate or regenerate colliders.',
        },
        limits: MODEL_LIMITS,
        sourceByteLimits: { '1.0.0': MODEL_LIMITS.sourceBytes, '1.1.0': MODEL_LIMITS.sourceBytes, '1.2.0': MODEL_SOURCE_SAFETY_BYTES },
      };
    }
    if (command === 'model.preview') {
      record(args, ['command', 'input']);
      const mutation = this.mutate(
        string(args.command, 'command'),
        args.input as Record<string, unknown>,
      );
      return {
        ...(mutation.data as object),
        files: { before: mutation.before, after: mutation.after },
        published: false,
      };
    }
    if (command === 'model.query' && Object.hasOwn(args, 'selection')) {
      record(args, ['path', 'selection']);
      const document = this.query(args.path);
      return {
        path: document.path,
        sourceHash: document.sourceHash,
        ...queryControlSelection(document.recipe, args.selection),
      };
    }
    record(args, ['path']);
    const document = this.query(args.path);
    if (command === 'model.query') return document;
    if (command === 'model.validate' || command === 'model.build') {
      const dependencies = loadProjectMaterialDependencies(this.root, [
        document.recipe,
      ]);
      const artifact = buildModelArtifact(document.source, {
        materialSources: dependencies.sources,
      });
      return command === 'model.build'
        ? { ...artifact, published: false }
        : {
            modelId: artifact.modelId,
            sourceHash: artifact.sourceHash,
            valid: true,
            triangles: artifact.triangleCount,
            bounds: artifact.geometry.bounds,
          };
    }
    return fail('MODEL_COMMAND_UNKNOWN', '', command);
  }

  mutate(command: string, input: Record<string, unknown>): AuthoringMutation {
    if (command.startsWith('material.'))
      return new MaterialAuthoringService(this.root).mutate(command, input);
    if (command === 'model.duplicate') {
      const args = record(input, [
        'sourcePath',
        'path',
        'expectedSourceHash',
        'modelId',
        'name',
      ]);
      const source = this.query(args.sourcePath);
      if (args.expectedSourceHash !== source.sourceHash)
        fail(
          'MODEL_SOURCE_CONFLICT',
          '/expectedSourceHash',
          'Source model changed since inspection.',
        );
      const modelId = string(args.modelId, 'modelId');
      if (modelId === source.recipe.modelId)
        fail(
          'MODEL_COMMAND_ARGUMENT',
          '/modelId',
          'Independent copy requires a different model identity.',
        );
      const recipe = structuredClone(source.recipe);
      recipe.modelId = modelId;
      recipe.name = string(args.name, 'name');
      recipe.origin = {
        kind: 'independent-copy',
        modelId: source.recipe.modelId,
        path: source.path,
        sourceHash: source.sourceHash,
      };
      const created = this.mutate('model.create', {
        path: args.path,
        expectedSourceHash: null,
        recipe,
      });
      const guard = { path: source.path, content: source.source };
      return {
        ...created,
        label: `创建独立模型 ${recipe.name}`,
        message: '已创建独立配方；原配方不变，已引用的图片资源仍共享。',
        before: [guard, ...created.before],
        after: [guard, ...created.after],
        data: {
          ...(created.data as object),
          copiedFrom: source.recipe.modelId,
          textureResourcesShared: true,
        },
      };
    }
    const create = command === 'model.create';
    if (!create && command !== 'model.edit')
      fail('MODEL_COMMAND_UNKNOWN', '', command);
    const args = record(
      input,
      create
        ? ['path', 'expectedSourceHash', 'recipe']
        : ['path', 'expectedSourceHash', 'operations'],
    );
    const { path, absolute } = this.path(args.path);
    let before: string | null = null;
    let recipe: ModelRecipe;
    if (create) {
      if (args.expectedSourceHash !== null || existsSync(absolute))
        fail(
          'MODEL_SOURCE_CONFLICT',
          '/expectedSourceHash',
          'Create requires an absent model and null source hash.',
        );
      recipe = parseModelRecipe(JSON.stringify(args.recipe));
    } else {
      const document = this.query(path);
      if (args.expectedSourceHash !== document.sourceHash)
        fail(
          'MODEL_SOURCE_CONFLICT',
          '/expectedSourceHash',
          'Model changed since it was inspected.',
        );
      before = document.source;
      recipe = parseModelRecipe(applyModelOperations(before, args.operations));
    }
    const after = serializeModelRecipe(recipe);
    const prior = before === null ? null : parseModelRecipe(before);
    const dependencies = loadProjectMaterialDependencies(this.root, [
      recipe,
      ...(prior ? [prior] : []),
    ]);
    const artifact = buildModelArtifact(after, {
      materialSources: dependencies.sources,
    });
    const previous = new Map(prior?.parts.map((p) => [p.id, p]) ?? []);
    const current = new Map(recipe.parts.map((p) => [p.id, p]));
    const changedPartIds = [
      ...new Set([...previous.keys(), ...current.keys()]),
    ].filter(
      (id) =>
        JSON.stringify(previous.get(id)) !== JSON.stringify(current.get(id)),
    );
    const previousMeshes = new Map(
      before === null
        ? []
        : buildModelArtifact(before, {
            materialSources: dependencies.sources,
          }).geometry.meshes.map((mesh) => [mesh.partId, mesh]),
    );
    const currentMeshes = new Map(
      artifact.geometry.meshes.map((mesh) => [mesh.partId, mesh]),
    );
    const previousMaterials = new Map(
      prior?.materials.map((material) => [material.id, material]) ?? [],
    );
    const currentMaterials = new Map(
      recipe.materials.map((material) => [material.id, material]),
    );
    const changedMaterialIds = [
      ...new Set([...previousMaterials.keys(), ...currentMaterials.keys()]),
    ].filter(
      (id) =>
        JSON.stringify(previousMaterials.get(id)) !==
        JSON.stringify(currentMaterials.get(id)),
    );
    const affectedPartIds = [
      ...new Set([...previousMeshes.keys(), ...currentMeshes.keys()]),
    ].filter(
      (id) =>
        JSON.stringify(previousMeshes.get(id)) !==
          JSON.stringify(currentMeshes.get(id)) ||
        changedMaterialIds.includes(currentMeshes.get(id)?.materialId ?? ''),
    );
    return {
      label: create ? `创建模型 ${recipe.name}` : `修改模型 ${recipe.name}`,
      message: '模型配方已校验并生成几何；尚未发布为游戏资源。',
      before: [{ path, content: before }, ...dependencies.guards],
      after: [{ path, content: after }, ...dependencies.guards],
      data: {
        modelId: recipe.modelId,
        beforeHash: before === null ? null : modelSourceHash(before),
        sourceHash: artifact.sourceHash,
        artifactHash: artifact.artifactHash,
        changedPartIds,
        affectedPartIds,
        changedMaterialIds,
        topology: controlTopologyReport(
          prior,
          recipe,
          create ? [] : args.operations,
        ),
        triangleCount: artifact.triangleCount,
        published: false,
      },
    };
  }
}
