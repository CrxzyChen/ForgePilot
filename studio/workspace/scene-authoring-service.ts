import type { SceneComponentDocument, SceneObjectDocument, SceneDocument, PrefabDocument } from '../contracts/scene-documents.ts';
import { usesNativeRuntime } from '../compiler/native-project-contract.ts';
import { validateNativeAuthoringSource } from './native-authoring-source-validation.ts';
import { validateNativeAudioVoiceAuthoring } from '../resource-validation/native-audio-voice-authoring.ts';
import { validateNativeAudio2Authoring } from '../resource-validation/native-audio-v2.ts';
import { validateNativeAnimationClockAuthoring } from '../resource-validation/native-animation-clock.ts';
import { validateNativePointLightAuthoring } from '../resource-validation/native-render-policy.ts';
import { parseAnimationBoneLodBinding } from '../resource-validation/animation-bone-lod-binding.ts';
import { readSceneAnimationBoneLodResource } from '../animation/animation-bone-lod-resource.ts';
import { animationTextResourceBudget } from '../animation/animation-text-resource-budget.ts';
import { validAnimationSnapshotVersion } from '../contracts/animation-resource-safety.ts';
import { parseAnimationLodBinding } from '../resource-validation/animation-lod-binding.ts';
import { readSceneAnimationLodResource } from '../animation/animation-lod-resource.ts';
import { rebaseRootMotionTransform } from '../animation/animation-root-motion-rebase-transform.ts';
import { animationConstraintResources } from '../animation/animation-constraint-resources.ts';
import { parseAnimationConstraintBinding } from '../resource-validation/animation-constraint-binding.ts';
import { parseSceneAnimationMorphBinding } from '../resource-validation/animation-morph-retarget-binding.ts';
import { readSceneAnimationMorphResource } from '../animation/animation-scene-morph-resource.ts';
import { animationRootMotionResources } from '../animation/animation-root-motion-resources.ts';
import { parseAnimationRootMotionBinding } from '../resource-validation/animation-root-motion-binding.ts';
import { animationScriptMachines, animationScriptLayers } from '../animation/animation-script-resources.ts';
import { parseAnimationSocketBinding } from '../animation/animation-socket-binding.ts';
import { parseAnimationEventBinding } from '../animation/animation-event-binding.ts';
import { animationEventRuntimeResources } from '../animation/animation-event-runtime-resources.ts';
import { validateSceneSocketBindings } from '../animation/animation-socket-authoring-binding.ts';
import { parseAnimationMachine } from '../animation/animation-machine-parser.ts';
import { parseAnimationMachineState } from '../animation/animation-machine-state-parser.ts';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';

import { capabilitiesForProject, componentForProject, type ComponentDescriptor } from '../capabilities/capability-registry.ts';
import { sceneComponentRegistry, sceneProjectComponents } from './scene-component-registry.ts';
import { satisfiesComponentFieldConstraints } from '../resource-validation/component-field-constraints.ts';
import { readProjectManifest } from '../project/project-schema.ts';
import { ProjectError } from '../contracts/project.ts';
import { findSceneTransform } from '../commands/scene-transform-target.ts';
import { directionalShadowSettings } from '../resource-validation/model-shadow-settings.ts';
import { ambientIntensity } from '../resource-validation/ambient-light.ts';
import { parseAnimationSceneBinding } from '../resource-validation/animation-scene-binding-parser.js';
import { parseAnimationNodeBinding } from '../resource-validation/animation-node-binding-parser.js';
import { parseAnimationNodeLayerBinding } from '../resource-validation/animation-node-layer-binding-parser.js';
import { loadProjectNodeLayerBinding } from '../animation/animation-node-layer-project-runtime.ts';
import { parseAnimationNodeMachineBinding } from '../resource-validation/animation-node-machine-binding-parser.js';
import { loadProjectNodeMachineBinding } from '../animation/animation-node-machine-project-runtime.ts';
import { animationRetargetResources } from '../animation/animation-retarget-resources.ts';
import { parseAnimationLayerBinding } from '../resource-validation/animation-layer-binding-parser.js';
import { parseAnimationLayerStack } from '../animation/animation-layer-stack-parser.ts';
import { parseAnimationLayerInstance, controlAnimationLayerInstance } from '../animation/animation-layer-instance.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { parseAnimationInstance, controlAnimationInstance, type AnimationInstanceControl } from '../animation/animation-instance.ts';
import { animationProjectDependencies } from '../animation/animation-project-dependencies.ts';
import { assertModelTransactionPaths, assertWorkspaceFilePaths } from '../compiler/resource-path.ts';
import { formatAuthoringJson as json } from './authoring-json.ts';
import { planResourceRegistrations, reimportProjectResource } from './resource-reimport.ts';
import { hasModelTransactionFiles } from '../model/model-transaction-paths.ts';
import { registeredResourcePaths, repairResourcePath, resourcePathReferences } from './resource-path-references.ts';
import { sameRuntimeSource } from './scene-runtime-sources.ts';
import { validateNativeSceneCatalog, type NativeSceneCatalog } from '../compiler/native-scene-catalog.ts';
import { resolveWorkspacePath } from '../compiler/project-path.ts';
import { parseSceneRuntimeCopy, copyRuntimeScene, renameRuntimeScene, assertSceneRuntimeUnreferenced, assertSceneRuntimeStartup } from './scene-runtime-authoring.ts';

function canonicalIdentityInput(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalIdentityInput);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, entry]) => [key, canonicalIdentityInput(entry)]),
    );
  return value;
}

export type AuthoringFileState = { path: string; content: string | null };
export type AuthoringMutation = {
  label: string;
  message: string;
  before: AuthoringFileState[];
  after: AuthoringFileState[];
  data?: unknown;
};

export const SCENE_AUTHORING_COMMANDS = [
  'scene.create',
  'scene.rename',
  'scene.duplicate',
  'scene.trash',
  'scene.set_startup',
  'scene.object.create',
  'scene.object.update',
  'scene.object.set_parent',
  'scene.object.reorder',
  'scene.object.duplicate',
  'scene.object.trash',
  'scene.object.set_visibility',
  'scene.object.set_lock',
  'scene.transform.move',
  'scene.transform.rotate',
  'scene.transform.scale',
  'scene.component.add',
  'scene.component.update',
  'scene.light.shadow',
  'scene.mesh.animation',
  'scene.mesh.socket',
  'scene.mesh.events',
  'scene.mesh.root_motion',
  'scene.mesh.constraints',
  'scene.mesh.morph',
  'scene.mesh.animation_lod',
  'scene.mesh.bone_lod',
  'scene.mesh.bone_lod_batch',
  'scene.mesh.animation_lod_batch',
  'scene.animation.control',
  'scene.light.ambient',
  'scene.component.remove',
  'prefab.create',
  'prefab.instantiate',
  'prefab.apply',
  'prefab.revert',
  'resource.reimport',
  'resource.set_import_settings',
  'resource.repair_reference',
] as const;

function stringValue(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim())
    throw new ProjectError(
      'AUTHORING_ARGUMENT_INVALID',
      `${label} 必须是非空字符串。`,
    );
  return value.trim();
}

function boolValue(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean')
    throw new ProjectError(
      'AUTHORING_ARGUMENT_INVALID',
      `${label} 必须是布尔值。`,
    );
  return value;
}

function slug(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/gu, '-')
      .replace(/^-+|-+$/gu, '') || 'item'
  );
}

function prefabComponentId(
  namespace: string,
  objectId: string,
  sourceId: string,
): string {
  const identity = createHash('sha256')
    .update(JSON.stringify([objectId, sourceId]))
    .digest('hex')
    .slice(0, 24);
  return `${namespace}:component/prefab-${identity}`;
}

function prefabContentComponents(object: SceneObjectDocument) {
  return object.components.filter(component => component.type !== 'core:prefab-instance');
}

/** Old instances can carry markers copied from an earlier Prefab. Only the
 * marker for this object's current source may select an apply/revert target. */
export function prefabInstanceSource(object: SceneObjectDocument) {
  const markers = object.components.filter(component => component.type === 'core:prefab-instance');
  const candidates = object.prefab === undefined ? markers : markers.filter(marker => marker.data.path === object.prefab);
  if (markers.length && candidates.length !== 1)
    throw new ProjectError('PREFAB_INSTANCE_SOURCE_CONFLICT', '无法唯一确认实例的 Prefab 来源，请检查实例路径与来源标记。');
  const marker = candidates[0];
  const path = marker?.data.path;
  const sourceObjectId = marker?.data.sourceObjectId;
  if (!marker || typeof path !== 'string' || typeof sourceObjectId !== 'string')
    throw new ProjectError('PREFAB_INSTANCE_REQUIRED', '所选对象不是 Prefab 根实例。');
  return { marker, path, sourceObjectId };
}

/** Match semantic identities; never pair repeated component types by array order. */
function prefabComponentIds(
  namespace: string,
  object: SceneObjectDocument,
  source: SceneObjectDocument,
  requested: unknown,
): Map<string, string> {
  const result = new Map<string, string>();
  const used = new Set<string>();
  const sources = prefabContentComponents(source);
  const instances = prefabContentComponents(object);
  if (
    requested !== undefined &&
    (!requested || typeof requested !== 'object' || Array.isArray(requested))
  ) {
    throw new ProjectError(
      'PREFAB_COMPONENT_MAP_INVALID',
      'componentIds 必须是源组件 ID 到实例组件 ID 的映射。',
    );
  }
  const bind = (
    sourceComponent: SceneComponentDocument,
    instance: SceneComponentDocument,
  ): void => {
    if (used.has(instance.id) || sourceComponent.type !== instance.type) {
      throw new ProjectError(
        'PREFAB_COMPONENT_MAP_INVALID',
        `组件映射重复或类型不一致：${sourceComponent.id} → ${instance.id}`,
      );
    }
    result.set(sourceComponent.id, instance.id);
    used.add(instance.id);
  };
  for (const [sourceId, instanceId] of Object.entries(requested ?? {})) {
    const sourceComponent = sources.find(
      (component) => component.id === sourceId,
    );
    const instance = instances.find((component) => component.id === instanceId);
    if (!sourceComponent || !instance) {
      throw new ProjectError(
        'PREFAB_COMPONENT_MAP_INVALID',
        `组件映射目标不存在：${sourceId} → ${String(instanceId)}`,
      );
    }
    bind(sourceComponent, instance);
  }
  for (const component of sources) {
    if (result.has(component.id)) continue;
    const identity = prefabComponentId(namespace, object.id, component.id);
    const exact = instances.find(
      (instance) => instance.id === component.id || instance.id === identity,
    );
    if (exact) bind(component, exact);
  }
  for (const component of sources) {
    if (result.has(component.id)) continue;
    const candidates = instances.filter(
      (instance) => instance.type === component.type && !used.has(instance.id),
    );
    if (candidates.length === 0) continue;
    const remainingSources = sources.filter(
      (candidate) =>
        candidate.type === component.type && !result.has(candidate.id),
    );
    if (candidates.length !== 1 || remainingSources.length !== 1) {
      throw new ProjectError(
        'PREFAB_COMPONENT_IDENTITY_AMBIGUOUS',
        `无法唯一匹配 ${component.id}（${component.type}）；请通过 componentIds 提供源组件 ID 到实例组件 ID 的映射。`,
      );
    }
    bind(component, candidates[0]!);
  }
  return result;
}

export function validateComponentData(
  descriptor: ComponentDescriptor,
  data: Record<string, unknown>,
  partial: boolean,
): void {
  if (descriptor.type === 'audio:voice') validateNativeAudioVoiceAuthoring(data);
  if (!partial) validateNativeAudio2Authoring(descriptor.type, data);
  if (!partial) validateNativeAnimationClockAuthoring(descriptor.type, data);
  if (!partial) validateNativePointLightAuthoring(descriptor.type, data);
  const fields = new Map(descriptor.fields.map((field) => [field.name, field]));
  for (const [name, value] of Object.entries(data)) {
    const field = fields.get(name);
    if (!field)
      throw new ProjectError(
        'COMPONENT_FIELD_UNKNOWN',
        `${descriptor.type} 没有字段：${name}`,
      );
    const valid =
      field.type === 'number'
        ? typeof value === 'number' && Number.isFinite(value)
        : field.type === 'boolean'
          ? typeof value === 'boolean'
          : field.type === 'vec2' || field.type === 'vec3'
            ? value !== null &&
              typeof value === 'object' &&
              !Array.isArray(value) &&
              ['x', 'y', ...(field.type === 'vec3' ? ['z'] : [])].every(
                (axis) =>
                  typeof (value as Record<string, unknown>)[axis] === 'number',
              )
            : typeof value === 'string';
    if (!valid)
      throw new ProjectError(
        'COMPONENT_FIELD_INVALID',
        `${descriptor.type}.${name} 不符合 ${field.type} schema。`,
      );
  }
  if (!partial) {
    for (const field of descriptor.fields) {
      if (!Object.hasOwn(data, field.name))
        throw new ProjectError(
          'COMPONENT_FIELD_REQUIRED',
          `${descriptor.type} 缺少字段：${field.name}`,
        );
    }
  }
}

function validatePrefabTargetFields(
  root: string, scene: string, capabilities: string[], path: string, prefab: PrefabDocument,
) {
  const registry = sceneComponentRegistry(root, scene);
  const custom = new Map(registry.components.map(component => [component.type, component]));
  const selectedBuiltins = new Set(registry.builtins);
  let studioBuiltins: Set<string> | undefined;
  for (const object of prefab.objects) {
    for (const component of prefabContentComponents(object)) {
      const descriptor = custom.get(component.type);
      if (!descriptor) {
        if (selectedBuiltins.has(component.type)) continue;
        // Engine-owned fields can be versioned or compiler-derived. The
        // Inspector's editable subset is not a complete schema for those values.
        studioBuiltins ??= new Set(capabilitiesForProject(root, capabilities, undefined, {components: []})
          .flatMap(capability => capability.components.map(item => item.type)));
        if (studioBuiltins.has(component.type)) continue;
      }
      const context = {scene, prefab: path, registry: registry.path, objectId: object.id,
        componentId: component.id, componentType: component.type};
      if (!descriptor)
        throw new ProjectError('COMPONENT_TYPE_UNAVAILABLE',
          `${path} 的 ${object.name} 无法实例化到 ${scene}：目标未登记组件 ${component.type}（${registry.path}）。`, context);
      try {
        validateComponentData(descriptor, component.data, false);
        for (const field of descriptor.fields) {
          if (!satisfiesComponentFieldConstraints(field, component.data[field.name]))
            throw new ProjectError('COMPONENT_FIELD_INVALID', `${descriptor.type}.${field.name} 不满足字段约束。`);
        }
      } catch (error) {
        if (!(error instanceof ProjectError)) throw error;
        const targetFields = descriptor.fields.map(field => ({name: field.name, type: field.type}));
        throw new ProjectError(error.code, `${path} 的 ${object.name} 无法实例化到 ${scene}：${error.message}` +
          ` 目标字段（${registry.path}）：${targetFields.map(f => f.name + ':' + f.type).join('、') || '无'}。`,
          {...context, targetFields});
      }
    }
  }
}

function normalizeSiblingOrder(
  scene: SceneDocument,
  parentId: string | null,
): void {
  scene.objects
    .filter((candidate) => candidate.parentId === parentId)
    .sort(
      (left, right) =>
        left.order - right.order || left.id.localeCompare(right.id),
    )
    .forEach((candidate, index) => {
      candidate.order = index;
    });
}

export function parseSceneDocument(source: string, path: string): SceneDocument {
  const value = JSON.parse(source) as Partial<SceneDocument> | null;
  if (
    value?.schemaVersion !== '2.0.0-alpha.1' ||
    !Array.isArray(value.objects) ||
    !value.id ||
    !value.name ||
    !value.space
  ) {
    throw new ProjectError(
      'SCENE_FORMAT_UNSUPPORTED',
      `此场景需要 Scene 2.0 格式：${path}`,
    );
  }
  // This parse owns a fresh JSON tree; no service state or other reader shares
  // it. Returning it preserves caller isolation without a second full copy.
  return value as SceneDocument;
}

type SceneSummary = Pick<SceneDocument, 'id' | 'name' | 'space'>;

export class SceneAuthoringService {
  readonly #root: string;
  readonly #imageInspector?: string;
  // Per project owner: FIFO128, at most4096 UTF16 units per entry's strings.
  // No source text, byte buffer or parsed scene graph is retained.
  readonly #sceneSummaries = new Map<string, SceneSummary & { hash: string }>();

  constructor(projectRoot: string, imageInspector?: string) {
    this.#root = resolve(projectRoot);
    this.#imageInspector = imageInspector;
  }

  listScenes(): Array<{
    path: string;
    id: string;
    name: string;
    space: SceneDocument['space'];
    startup: boolean;
  }> {
    const manifest = readProjectManifest(
      join(this.#root, 'project.aigame.json'),
    );
    const directory = join(this.#root, manifest.paths.scenes);
    const paths = (readdirSync(directory, { recursive: true }) as string[])
      .filter((name) => name.endsWith('.json'))
      .map((name) => `${manifest.paths.scenes}/${name.replaceAll('\\', '/')}`);
    const present = new Set(paths);
    for (const path of this.#sceneSummaries.keys()) {
      if (!present.has(path)) this.#sceneSummaries.delete(path);
    }
    return paths.flatMap((path) => {
        try {
          const scene = this.#sceneSummary(path);
          return [
            {
              path,
              id: scene.id,
              name: scene.name,
              space: scene.space,
              startup: path === manifest.entry.scene,
            },
          ];
        } catch {
          this.#sceneSummaries.delete(path);
          return [];
        }
      })
      .sort((left, right) => left.path.localeCompare(right.path));
  }

  readScene(path: string): SceneDocument {
    return parseSceneDocument(readFileSync(this.#path(path), 'utf8'), path);
  }

  #sceneSummary(path: string): SceneSummary {
    // Always read and hash current bytes; mtime and watcher notifications cannot
    // establish content identity. Decode/parse only after a cache miss.
    const bytes = readFileSync(this.#path(path));
    const hash = createHash('sha256').update(bytes).digest('hex');
    const previous = this.#sceneSummaries.get(path);
    if (previous?.hash === hash) return previous;
    this.#sceneSummaries.delete(path);
    const { id, name, space } = parseSceneDocument(bytes.toString('utf8'), path);
    const summary = { id, name, space };
    // Preserve the original reader's permissive non-string metadata behavior,
    // but never retain such caller-mutable trees or unbounded strings.
    if (typeof id === 'string' && typeof name === 'string' && typeof space === 'string' &&
        path.length + id.length + name.length + space.length <= 4096) {
      if (this.#sceneSummaries.size >= 128)
        this.#sceneSummaries.delete(this.#sceneSummaries.keys().next().value!);
      this.#sceneSummaries.set(path, { ...summary, hash });
    }
    return summary;
  }

  mutate(command: string, input: Record<string, unknown>): AuthoringMutation {
    const manifestPath = 'project.aigame.json';
    const manifest = readProjectManifest(join(this.#root, manifestPath));
    const scenePath =
      typeof input.scene === 'string' ? input.scene : manifest.entry.scene;
    // A proposal is materialized in different temporary roots during preview and
    // approval. Semantic IDs must depend on authoring state, never UUIDs or paths
    // outside the project. A changed scene state yields a fresh identity stream.
    let identitySeed: string | undefined;
    let identityOrdinal = 0;
    const nextIdentity = () => {
      identitySeed ??= JSON.stringify([
        manifest.id,
        command,
        canonicalIdentityInput(input),
        scenePath,
        existsSync(this.#path(scenePath))
          ? readFileSync(this.#path(scenePath), 'utf8')
          : null,
      ]);
      return createHash('sha256')
        .update(identitySeed)
        .update(`:${identityOrdinal++}`)
        .digest('hex')
        .slice(0, 24);
    };
    if (command === 'scene.create') {
      const name = stringValue(input.name, 'name');
      const path = stringValue(input.path, 'path');
      if (existsSync(this.#path(path)))
        throw new ProjectError(
          'WORKSPACE_FILE_EXISTS',
          `Scene 已存在：${path}`,
        );
      const space = ['2d', '3d', 'ui', 'mixed'].includes(String(input.space))
        ? (input.space as SceneDocument['space'])
        : 'mixed';
      const namespace = manifest.id.split(':')[1] ?? 'game';
      const scene: SceneDocument = {
        schemaVersion: '2.0.0-alpha.1',
        id: `${namespace}:scene/${slug(name)}-${nextIdentity()}`,
        name,
        space,
        objects: [],
      };
      return {
        label: `创建 Scene ${name}`,
        message: `已创建 ${path}`,
        before: [{ path, content: null }],
        after: [{ path, content: json(scene) }],
        data: scene,
      };
    }
    if (command === 'scene.rename') {
      const scene = this.readScene(scenePath);
      const name = stringValue(input.name, 'name');
      const target = typeof input.path === 'string' ? input.path : scenePath;
      if (target !== scenePath && existsSync(this.#path(target)))
        throw new ProjectError(
          'WORKSPACE_FILE_EXISTS',
          `目标已存在：${target}`,
        );
      scene.name = name;
      const before: AuthoringFileState[] = [
        {
          path: scenePath,
          content: readFileSync(this.#path(scenePath), 'utf8'),
        },
      ];
      const after: AuthoringFileState[] =
        target === scenePath
          ? [{ path: scenePath, content: json(scene, before[0].content!) }]
          : [
              { path: scenePath, content: null },
              { path: target, content: json(scene, before[0].content!) },
            ];
      if (target !== scenePath) before.push({ path: target, content: null });
      const mutation: AuthoringMutation = {
        label: `重命名 Scene ${scenePath}`,
        message: `已重命名为 ${name}`,
        before,
        after,
        data: { path: target, scene },
      };
      return target === scenePath ? mutation : renameRuntimeScene(this.#root, scenePath, target, mutation);
    }
    if (command === 'scene.duplicate') {
      const scene = this.readScene(scenePath);
      const target = stringValue(input.path, 'path');
      const name = stringValue(input.name ?? `${scene.name} Copy`, 'name');
      if (existsSync(this.#path(target)))
        throw new ProjectError(
          'WORKSPACE_FILE_EXISTS',
          `目标已存在：${target}`,
        );
      const copy = structuredClone(scene);
      const runtime = input.runtime === undefined ? undefined : parseSceneRuntimeCopy(this.#root, input.runtime);
      copy.id = runtime?.sceneId ?? `${scene.id}-copy-${nextIdentity()}`;
      copy.name = name;
      const source = readFileSync(this.#path(scenePath), 'utf8');
      const mutation: AuthoringMutation = {
        label: `复制 Scene ${scenePath}`,
        message: `已复制到 ${target}`,
        before: [{ path: target, content: null }],
        after: [{ path: target, content: json(copy, source) }],
        data: copy,
      };
      return runtime ? copyRuntimeScene(this.#root, scenePath, scene.id, source, target, runtime, mutation) : mutation;
    }
    if (command === 'scene.trash') {
      if (manifest.entry.scene === scenePath)
        throw new ProjectError(
          'SCENE_IS_STARTUP',
          '启动 Scene 不能删除，请先设置另一个启动 Scene。',
        );
      assertSceneRuntimeUnreferenced(this.#root, scenePath);
      return {
        label: `删除 Scene ${scenePath}`,
        message: `已删除 ${scenePath}`,
        before: [
          {
            path: scenePath,
            content: readFileSync(this.#path(scenePath), 'utf8'),
          },
        ],
        after: [{ path: scenePath, content: null }],
      };
    }
    if (command === 'scene.set_startup') {
      this.readScene(scenePath);
      assertSceneRuntimeStartup(this.#root, scenePath);
      const source = readFileSync(this.#path(manifestPath), 'utf8');
      manifest.entry.scene = scenePath;
      const before: AuthoringFileState[] = [
        { path: manifestPath, content: source },
      ];
      const after: AuthoringFileState[] = [
        { path: manifestPath, content: json(manifest) },
      ];
      if (usesNativeRuntime(this.#root)) {
        const path = 'scripts/runtime.json';
        const content = readFileSync(this.#path(path), 'utf8');
        const native = JSON.parse(content) as Record<string, unknown>;
        native.scene = scenePath;
        before.push({path, content});
        after.push({path, content:json(native)});
      }
      const settingsPath = 'settings/project.json';
      if (existsSync(this.#path(settingsPath))) {
        const settingsSource = readFileSync(this.#path(settingsPath), 'utf8');
        const settings = JSON.parse(settingsSource) as Record<string, unknown>;
        settings.startupScene = scenePath;
        before.push({ path: settingsPath, content: settingsSource });
        after.push({ path: settingsPath, content: json(settings) });
      }
      const buildDirectory = join(this.#root, 'build');
      if (existsSync(buildDirectory)) {
        for (const name of readdirSync(buildDirectory).sort()) {
          if (extname(name).toLowerCase() !== '.json') continue;
          const buildPath = `build/${name}`;
          const buildSource = readFileSync(this.#path(buildPath), 'utf8');
          const build = JSON.parse(buildSource) as Record<string, unknown>;
          build.entry = scenePath;
          before.push({ path: buildPath, content: buildSource });
          after.push({ path: buildPath, content: json(build) });
        }
      }
      return {
        label: `设置启动 Scene ${scenePath}`,
        message: `启动 Scene 已设为 ${scenePath}`,
        before,
        after,
      };
    }
    if (command === 'resource.reimport') {
      const path = stringValue(input.path, 'path');
      return reimportProjectResource(this.#root, path, this.#imageInspector);
    }
    if (command === 'resource.set_import_settings') {
      const path = stringValue(input.path, 'path');
      if (
        !input.settings ||
        typeof input.settings !== 'object' ||
        Array.isArray(input.settings)
      )
        throw new ProjectError(
          'RESOURCE_IMPORT_SETTINGS_INVALID',
          'settings 必须是对象。',
        );
      const assetManifestPath = 'assets/asset-manifest.json';
      const source = readFileSync(this.#path(assetManifestPath), 'utf8');
      const document = JSON.parse(source) as {
        assets: Array<Record<string, unknown>>;
      };
      const asset = document.assets.find(
        (candidate) => candidate.path === path,
      );
      if (!asset)
        throw new ProjectError(
          'RESOURCE_NOT_REGISTERED',
          `资源清单中不存在：${path}`,
        );
      asset.importSettings = structuredClone(
        input.settings as Record<string, unknown>,
      );
      asset.status = 'source-changed';
      return {
        label: `设置资源导入参数 ${path}`,
        message: `已更新 ${path} 的导入参数，请重新导入。`,
        before: [{ path: assetManifestPath, content: source }],
        after: [{ path: assetManifestPath, content: json(document) }],
        data: asset,
      };
    }
    if (command === 'resource.repair_reference') {
      const missingPath = stringValue(input.missingPath, 'missingPath');
      const replacementPath = stringValue(
        input.replacementPath,
        'replacementPath',
      );
      if (!statSync(this.#path(replacementPath), {throwIfNoEntry: false})?.isFile())
        throw new ProjectError(
          'RESOURCE_REPLACEMENT_MISSING',
          `请选择已存在的替换资源文件：${replacementPath}`,
        );
      assertModelTransactionPaths(this.#root, [replacementPath]);
      assertWorkspaceFilePaths(this.#root, [missingPath]);
      const missing = statSync(this.#path(missingPath), {throwIfNoEntry: false});
      if (missing?.isFile())
        throw new ProjectError('RESOURCE_REFERENCE_NOT_MISSING', `原资源仍存在：${missingPath}`);
      const {before,after} = this.#resourcePathEdits(missingPath, replacementPath,
        missing?.isDirectory() || missingPath.endsWith('/') ? 'directory' : 'file');
      if (after.length === 0)
        throw new ProjectError(
          'RESOURCE_REFERENCE_NOT_FOUND',
          `没有文件引用 ${missingPath}`,
        );
      return {
        label: `修复资源引用 ${missingPath}`,
        message: `已将 ${after.length} 个文件中的缺失引用替换为 ${replacementPath}`,
        before,
        after,
        data: {
          missingPath,
          replacementPath,
          files: after.map((file) => file.path),
        },
      };
    }

    const sceneSource = readFileSync(this.#path(scenePath), 'utf8');
    if (['scene.transform.move', 'scene.transform.rotate', 'scene.transform.scale'].includes(command) && Object.hasOwn(input, 'expectedSourceHash')) {
      if (typeof input.expectedSourceHash !== 'string' || !/^[a-f0-9]{64}$/u.test(input.expectedSourceHash))
        throw new ProjectError('AUTHORING_ARGUMENT_INVALID', 'expectedSourceHash 必须为捕获场景的 SHA-256。');
      if (createHash('sha256').update(sceneSource).digest('hex') !== input.expectedSourceHash)
        throw new ProjectError('SCENE_TRANSFORM_STALE', '场景已变化，已丢弃旧画面的变换。');
    }
    // Prepare and commit guards must refer to the same captured bytes.
    const scene = parseSceneDocument(sceneSource, scenePath);
    const objectId = typeof input.objectId === 'string' ? input.objectId : '';
    const object = scene.objects.find((candidate) => candidate.id === objectId);
    const namespace = scene.id.split(':')[0];
    if (
      command === 'scene.mesh.animation_lod_batch' ||
      command === 'scene.mesh.bone_lod_batch'
    ) {
      const field =
        command === 'scene.mesh.bone_lod_batch' ? 'boneLod' : 'animationLod';
      const parseBinding =
        field === 'boneLod'
          ? parseAnimationBoneLodBinding
          : parseAnimationLodBinding;
      if (
        !Array.isArray(input.changes) ||
        input.changes.length < 1 ||
        input.changes.length > 4096
      )
        throw new ProjectError(
          'ANIMATION_LOD_BATCH_ARGUMENT',
          'LOD 批量修改需要 1–4096 个目标。',
        );
      const seen = new Set<string>();
      for (const change of input.changes) {
        if (
          !change ||
          typeof change !== 'object' ||
          Array.isArray(change) ||
          Object.keys(change).length !== 3 ||
          Object.keys(change).some(
            (k) => !['objectId', 'componentId', field].includes(k),
          )
        )
          throw new ProjectError(
            'ANIMATION_LOD_BATCH_ARGUMENT',
            'LOD 批量目标字段无效。',
          );
        const item = change as Record<string, unknown>;
        const objectId = stringValue(item.objectId, 'objectId'),
          componentId = stringValue(item.componentId, 'componentId');
        const key = JSON.stringify([objectId, componentId]);
        if (seen.has(key))
          throw new ProjectError(
            'ANIMATION_LOD_BATCH_DUPLICATE',
            'LOD 批量目标重复。',
          );
        seen.add(key);
        const owner = scene.objects.find((o) => o.id === objectId),
          mesh = owner?.components.find(
            (c) => c.id === componentId && c.type === 'render:mesh3d',
          );
        if (!owner || !mesh)
          throw new ProjectError(
            'MESH_COMPONENT_NOT_FOUND',
            'LOD 批量目标需要网格组件。',
          );
        if (item[field] === null) delete mesh.data[field];
        else {
          if (owner.enabled === false || mesh.enabled === false)
            throw new ProjectError(
              'ANIMATION_LOD_DISABLED',
              '请先启用动画对象和网格组件。',
            );
          mesh.data[field] = parseBinding(item[field]);
        }
      }
      return this.#sceneMutation(
        scenePath,
        sceneSource,
        scene,
        command,
        '已批量更新动画 LOD。',
        { updated: seen.size },
      );
    }

    if (command === 'scene.object.create') {
      const name = stringValue(input.name, 'name');
      const parentId =
        typeof input.parentId === 'string' ? input.parentId : null;
      if (
        parentId &&
        !scene.objects.some((candidate) => candidate.id === parentId)
      )
        throw new ProjectError(
          'SCENE_PARENT_NOT_FOUND',
          `父对象不存在：${parentId}`,
        );
      const transformType =
        scene.space === '2d'
          ? 'core:transform2d'
          : scene.space === '3d'
            ? 'core:transform3d'
            : scene.space === 'ui'
              ? 'core:ui-transform'
              : null;
      const transform = transformType
        ? componentForProject(this.#root, manifest.capabilities, transformType)
        : null;
      const components: SceneComponentDocument[] = transform
        ? [
            {
              id: `${namespace}:component/${nextIdentity()}`,
              type: transform.type,
              enabled: true,
              data: Object.fromEntries(
                transform.fields.map((field) => [
                  field.name,
                  structuredClone(field.default),
                ]),
              ),
            },
          ]
        : [];
      const created: SceneObjectDocument = {
        id:
          typeof input.id === 'string'
            ? input.id
            : `${namespace}:object/${slug(name)}-${nextIdentity()}`,
        name,
        enabled: true,
        visible: true,
        locked: false,
        parentId,
        order: scene.objects.filter(
          (candidate) => candidate.parentId === parentId,
        ).length,
        components,
      };
      scene.objects.push(created);
      return this.#sceneMutation(
        scenePath,
        sceneSource,
        scene,
        `创建对象 ${name}`,
        `已创建 ${created.id}`,
        created,
      );
    }
    if (command === 'prefab.instantiate') {
      const path = stringValue(input.path, 'path');
      if (!path.endsWith('.prefab.json'))
        throw new ProjectError('PREFAB_PATH_INVALID', 'Prefab 源路径必须以 .prefab.json 结尾。');
      const source = readFileSync(this.#path(path), 'utf8');
      validateNativeAuthoringSource(this.#root, path, source);
      const prefab = JSON.parse(source) as PrefabDocument;
      validatePrefabTargetFields(this.#root, scenePath, manifest.capabilities, path, prefab);
      const idMap = new Map(
        prefab.objects.map((item) => [
          item.id,
          `${namespace}:object/${slug(item.name)}-${nextIdentity()}`,
        ]),
      );
      const parentId =
        typeof input.parentId === 'string' ? input.parentId : null;
      if (parentId !== null && !scene.objects.some(candidate => candidate.id === parentId))
        throw new ProjectError('SCENE_OBJECT_NOT_FOUND', `父对象不存在：${parentId}`);
      for (const original of prefab.objects) {
        const copy = structuredClone(original);
        copy.id = idMap.get(original.id)!;
        copy.parentId =
          original.parentId && idMap.has(original.parentId)
            ? idMap.get(original.parentId)!
            : parentId;
        copy.prefab = path;
        copy.components = prefabContentComponents(copy).map((component) => ({
          ...component,
          id: prefabComponentId(namespace, copy.id, component.id),
        }));
        if (prefab.rootObjectIds.includes(original.id))
          copy.components.push({
            id: `${namespace}:component/${nextIdentity()}`,
            type: 'core:prefab-instance',
            enabled: true,
            data: { path, sourceObjectId: original.id },
          });
        scene.objects.push(copy);
      }
      return this.#sceneMutation(
        scenePath,
        sceneSource,
        scene,
        `实例化 Prefab ${path}`,
        `已实例化 ${path}`,
        { objectIds: [...idMap.values()] },
      );
    }
    if (!object)
      throw new ProjectError(
        'SCENE_OBJECT_NOT_FOUND',
        `对象不存在：${objectId}`,
      );
    if (command === 'scene.object.update') {
      if (typeof input.name === 'string' && input.name.trim())
        object.name = input.name.trim();
      if (typeof input.enabled === 'boolean') object.enabled = input.enabled;
    } else if (command === 'scene.object.set_parent') {
      const parentId =
        typeof input.parentId === 'string' ? input.parentId : null;
      if (parentId === object.id)
        throw new ProjectError(
          'SCENE_HIERARCHY_CYCLE',
          '对象不能作为自己的父对象。',
        );
      let cursor = parentId;
      while (cursor) {
        if (cursor === object.id)
          throw new ProjectError(
            'SCENE_HIERARCHY_CYCLE',
            '父子关系会形成循环。',
          );
        cursor =
          scene.objects.find((candidate) => candidate.id === cursor)
            ?.parentId ?? null;
      }
      const oldParentId = object.parentId;
      object.parentId = parentId;
      object.order = scene.objects.filter(
        (candidate) =>
          candidate.parentId === parentId && candidate.id !== object.id,
      ).length;
      normalizeSiblingOrder(scene, oldParentId);
      normalizeSiblingOrder(scene, parentId);
    } else if (command === 'scene.object.reorder') {
      if (!Number.isInteger(input.order) || Number(input.order) < 0)
        throw new ProjectError(
          'AUTHORING_ARGUMENT_INVALID',
          'order 必须是非负整数。',
        );
      const siblings = scene.objects
        .filter(
          (candidate) =>
            candidate.parentId === object.parentId &&
            candidate.id !== object.id,
        )
        .sort(
          (left, right) =>
            left.order - right.order || left.id.localeCompare(right.id),
        );
      siblings.splice(
        Math.min(Number(input.order), siblings.length),
        0,
        object,
      );
      siblings.forEach((candidate, index) => {
        candidate.order = index;
      });
    } else if (command === 'scene.object.set_visibility') {
      object.visible = boolValue(input.visible, 'visible');
    } else if (command === 'scene.object.set_lock') {
      object.locked = boolValue(input.locked, 'locked');
    } else if (
      command === 'scene.transform.move' ||
      command === 'scene.transform.rotate' ||
      command === 'scene.transform.scale'
    ) {
      const componentId = Object.hasOwn(input, 'componentId')
        ? stringValue(input.componentId, 'componentId')
        : undefined;
      const transform = findSceneTransform(object, componentId);
      if (!transform)
        throw new ProjectError(
          'SCENE_TRANSFORM_NOT_FOUND',
          `${object.name} 没有可由 Gizmo 编辑的 Transform。`,
        );
      const field =
        command === 'scene.transform.move'
          ? transform.type === 'core:ui-transform'
            ? 'anchor'
            : 'position'
          : command === 'scene.transform.rotate'
            ? 'rotation'
            : transform.type === 'core:ui-transform'
              ? 'size'
              : 'scale';
      const current = transform.data[field];
      const exact = input.value;
      const delta = input.delta;
      if (typeof current === 'number') {
        const next =
          typeof exact === 'number'
            ? exact
            : typeof delta === 'number'
              ? current + delta
              : Number.NaN;
        if (!Number.isFinite(next))
          throw new ProjectError(
            'AUTHORING_ARGUMENT_INVALID',
            `${field} 需要有限数值 value 或 delta。`,
          );
        transform.data[field] = next;
      } else if (current && typeof current === 'object') {
        const currentVector = current as Record<string, unknown>;
        const inputVector =
          exact && typeof exact === 'object' && !Array.isArray(exact)
            ? (exact as Record<string, unknown>)
            : delta && typeof delta === 'object' && !Array.isArray(delta)
              ? (delta as Record<string, unknown>)
              : null;
        if (!inputVector)
          throw new ProjectError(
            'AUTHORING_ARGUMENT_INVALID',
            `${field} 需要向量 value 或 delta。`,
          );
        transform.data[field] = Object.fromEntries(
          Object.keys(currentVector).map((axis) => {
            const operand = Number(inputVector[axis] ?? 0);
            const base = Number(currentVector[axis] ?? 0);
            if (!Number.isFinite(operand) || !Number.isFinite(base))
              throw new ProjectError(
                'AUTHORING_ARGUMENT_INVALID',
                `${field}.${axis} 必须是有限数值。`,
              );
            return [axis, exact ? operand : base + operand];
          }),
        );
      } else {
        throw new ProjectError(
          'SCENE_TRANSFORM_INVALID',
          `${object.name} 的 ${field} 不是可编辑数值。`,
        );
      }
    } else if (command === 'scene.object.trash') {
      const removed = new Set([object.id]);
      let changed = true;
      while (changed) {
        changed = false;
        for (const candidate of scene.objects)
          if (
            candidate.parentId &&
            removed.has(candidate.parentId) &&
            !removed.has(candidate.id)
          ) {
            removed.add(candidate.id);
            changed = true;
          }
      }
      scene.objects = scene.objects.filter(
        (candidate) => !removed.has(candidate.id),
      );
    } else if (command === 'scene.object.duplicate') {
      const selected = new Set([object.id]);
      let changed = true;
      while (changed) {
        changed = false;
        for (const candidate of scene.objects)
          if (
            candidate.parentId &&
            selected.has(candidate.parentId) &&
            !selected.has(candidate.id)
          ) {
            selected.add(candidate.id);
            changed = true;
          }
      }
      const idMap = new Map(
        [...selected].map((id) => [
          id,
          `${namespace}:object/copy-${nextIdentity()}`,
        ]),
      );
      for (const original of scene.objects.filter((candidate) =>
        selected.has(candidate.id),
      )) {
        const copy = structuredClone(original);
        copy.id = idMap.get(original.id)!;
        copy.name =
          original.id === object.id ? `${original.name} Copy` : original.name;
        copy.parentId =
          original.parentId && idMap.has(original.parentId)
            ? idMap.get(original.parentId)!
            : original.parentId;
        copy.components = copy.components.map((component) => ({
          ...component,
          id: `${namespace}:component/${nextIdentity()}`,
        }));
        scene.objects.push(copy);
      }
    } else if (command === 'scene.component.add') {
      const type = stringValue(input.type, 'type');
      const descriptor = componentForProject(
        this.#root,
        manifest.capabilities,
        type,
        sceneProjectComponents(this.#root, scenePath),
      );
      if (!descriptor)
        throw new ProjectError(
          'COMPONENT_TYPE_UNAVAILABLE',
          `当前 capability 未注册 Component：${type}`,
        );
      if (object.components.some((candidate) => candidate.type === type))
        throw new ProjectError(
          'COMPONENT_ALREADY_EXISTS',
          `${object.name} 已有 ${type}`,
        );
      const defaults = Object.fromEntries(
        descriptor.fields.map((field) => [
          field.name,
          structuredClone(field.default),
        ]),
      );
      const data =
        input.data &&
        typeof input.data === 'object' &&
        !Array.isArray(input.data)
          ? { ...defaults, ...(input.data as Record<string, unknown>) }
          : defaults;
      validateComponentData(descriptor, data, false);
      object.components.push({
        id: `${namespace}:component/${nextIdentity()}`,
        type,
        enabled: true,
        data,
      });
    } else if (command === 'scene.light.ambient') {
      const componentId = stringValue(input.componentId, 'componentId');
      const light = object.components.find(
        (candidate) =>
          candidate.id === componentId &&
          candidate.type === 'render:directional-light',
      );
      if (!light)
        throw new ProjectError(
          'DIRECTIONAL_LIGHT_NOT_FOUND',
          `Directional light 不存在：${componentId}`,
        );
      if (input.ambientIntensity === undefined)
        throw new ProjectError(
          'AMBIENT_SETTINGS_REQUIRED',
          'ambientIntensity 必须是 0–1，或使用 null 恢复默认值。',
        );
      if (input.ambientIntensity === null) delete light.data.ambientIntensity;
      else {
        const first = [...scene.objects]
          .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
          .filter((o) => o.enabled !== false)
          .map((o) =>
            o.components.find(
              (c) =>
                c.type === 'render:directional-light' && c.enabled !== false,
            ),
          )
          .find(Boolean);
        if (first?.id !== light.id)
          throw new ProjectError(
            'AMBIENT_LIGHT_UNSUPPORTED',
            '当前仅第一个启用方向光配置全局底光。',
          );
        light.data.ambientIntensity = ambientIntensity(input.ambientIntensity);
      }
    } else if (
      command === 'scene.mesh.animation' ||
      command === 'scene.animation.control'
    ) {
      const isControl = command === 'scene.animation.control';
      const componentId = stringValue(input.componentId, 'componentId');
      const mesh = object.components.find(
        (c) => c.id === componentId && c.type === 'render:mesh3d',
      );
      if (!mesh)
        throw new ProjectError(
          'MESH_COMPONENT_NOT_FOUND',
          '目标必须是 render:mesh3d 组件。',
        );
      if (!isControl && input.animation === undefined)
        throw new ProjectError(
          'ANIMATION_BINDING_REQUIRED',
          'animation 必须是绑定对象，或使用 null 移除绑定。',
        );
      if (!isControl && input.animation === null) delete mesh.data.animation;
      else {
        const rawBinding = isControl ? mesh.data.animation : input.animation;
        const binding =
          (rawBinding as { schemaVersion?: unknown } | undefined)
            ?.schemaVersion === '1.2.0'
            ? parseAnimationLayerBinding(rawBinding)
            : (rawBinding as { schemaVersion?: string })?.schemaVersion ===
                '1.7.0'
              ? parseAnimationNodeMachineBinding(rawBinding)
              : (rawBinding as { schemaVersion?: string })?.schemaVersion ===
                  '1.6.0'
                ? parseAnimationNodeLayerBinding(rawBinding)
                : (rawBinding as { schemaVersion?: string })?.schemaVersion ===
                    '1.5.0'
                  ? parseAnimationNodeBinding(rawBinding)
                  : parseAnimationSceneBinding(rawBinding);
        if (!binding)
          throw new ProjectError(
            'ANIMATION_BINDING_REQUIRED',
            '目标网格尚未绑定动画。',
          );
        assertModelTransactionPaths(this.#root, [
          binding.sourcePath,
          ...(binding.descriptorPath === null ? [] : [binding.descriptorPath]),
        ]);
        const path = join(this.#root, binding.sourcePath);
        if (!statSync(path).isFile() || statSync(path).size > animationTextResourceBudget(binding.sourcePath))
          throw new ProjectError(
            'ANIMATION_SOURCE_BUDGET',
            '动画源文件超出限制。',
          );
        const source = parseAnimationSource(readFileSync(path, 'utf8'));
        const playbackSource =
          binding.schemaVersion === '1.4.0'
            ? animationRetargetResources(this.#root, [
                {
                  objects: [
                    {
                      components: [
                        {
                          type: 'render:mesh3d',
                          data: { mesh: mesh.data.mesh, animation: binding },
                        },
                      ],
                    },
                  ],
                },
              ]).resources[binding.retarget.profilePath].source
            : source;
        if (
          binding.schemaVersion === '1.2.0' ||
          binding.schemaVersion === '1.6.0'
        ) {
          const layer = binding.layerStack;
          assertModelTransactionPaths(this.#root, [layer.path]);
          const absolute = join(this.#root, layer.path),
            stat = statSync(absolute);
          if (!stat.isFile() || stat.size > 4 * 1024 * 1024)
            throw new Error('Invalid layer stack resource budget.');
          const bytes = readFileSync(absolute);
          if (
            bytes.length !== stat.size ||
            createHash('sha256').update(bytes).digest('hex') !==
              layer.stackHash ||
            createHash('sha256').update(readFileSync(path)).digest('hex') !==
              layer.sourceHash
          )
            throw new Error('Layer binding resources changed.');
          const definition = parseAnimationLayerStack(
            bytes.toString('utf8'),
            source,
          );
          layer.state = parseAnimationLayerInstance(
            JSON.stringify(layer.state),
            source,
            definition,
          );
          if (isControl)
            layer.state = controlAnimationLayerInstance(
              source,
              definition,
              layer.state,
              input.tick as number,
              input.control as AnimationInstanceControl,
            );
        } else if (binding.schemaVersion === '1.7.0') {
          if (isControl)
            throw new ProjectError(
              'ANIMATION_MACHINE_REQUIRES_PARAMETER_CONTROL',
              '状态机绑定需要参数控制。',
            );
          loadProjectNodeMachineBinding(
            this.#root,
            binding,
            mesh.data.mesh as string,
            mesh.data.morph,
          ).assertCurrent();
        } else if (binding.machine) {
          if (isControl)
            throw new ProjectError(
              'ANIMATION_MACHINE_REQUIRES_PARAMETER_CONTROL',
              '状态机绑定需要参数控制。',
            );
          const m = binding.machine;
          assertModelTransactionPaths(this.#root, [m.path]);
          const file = join(this.#root, m.path),
            stat = statSync(file);
          if (!stat.isFile() || stat.size > 2 * 1024 * 1024)
            throw new Error('Invalid machine resource budget.');
          const bytes = readFileSync(file);
          if (
            createHash('sha256').update(bytes).digest('hex') !==
              m.checkpoint.machineHash ||
            createHash('sha256').update(readFileSync(path)).digest('hex') !==
              m.checkpoint.sourceHash
          )
            throw new Error('Machine binding resources changed.');
          parseAnimationMachineState(
            JSON.stringify(m.checkpoint.state),
            parseAnimationMachine(bytes.toString('utf8'), source),
            source,
          );
        }
        if (
          isControl &&
          binding.schemaVersion !== '1.2.0' &&
          binding.schemaVersion !== '1.6.0' &&
          binding.schemaVersion !== '1.7.0'
        )
          binding.state = controlAnimationInstance(
            playbackSource,
            binding.state,
            input.tick as number,
            input.control as AnimationInstanceControl,
          );
        if (binding.descriptorPath !== null) {
          const descriptorPath = join(this.#root, binding.descriptorPath);
          const descriptorStat = statSync(descriptorPath);
          if (!descriptorStat.isFile() || descriptorStat.size > 4 * 1024 * 1024)
            throw new ProjectError(
              'ANIMATION_SNAPSHOT_BUDGET',
              '导入描述符超出限制。',
            );
          const snapshot = JSON.parse(
            readFileSync(descriptorPath, 'utf8'),
          ) as Record<string, unknown>;
          if (
            snapshot.kind !== 'animation-import-snapshot' ||
            !validAnimationSnapshotVersion(snapshot) ||
            snapshot.animationId !== source.animationId
          )
            throw new ProjectError(
              'ANIMATION_SNAPSHOT_REFERENCE',
              '导入描述符必须对应当前动画源。',
            );
        }
        if (
          binding.schemaVersion !== '1.2.0' &&
          binding.schemaVersion !== '1.6.0' &&
          binding.schemaVersion !== '1.7.0'
        )
          parseAnimationInstance(JSON.stringify(binding.state), playbackSource);
        if (binding.schemaVersion === '1.6.0')
          loadProjectNodeLayerBinding(
            this.#root,
            binding,
            mesh.data.mesh as string,
            mesh.data.morph,
          ).assertCurrent();
        let dependencyBytes = 0;
        animationProjectDependencies(source, (relativePath) => {
          assertModelTransactionPaths(this.#root, [relativePath]);
          const absolute = join(this.#root, relativePath);
          if (!existsSync(absolute)) return null;
          const stat = statSync(absolute);
          dependencyBytes += stat.size;
          if (
            !stat.isFile() ||
            stat.size > animationTextResourceBudget(relativePath) ||
            dependencyBytes > 64 * 1024 * 1024
          )
            throw new ProjectError(
              'ANIMATION_DEPENDENCY_BUDGET',
              '动画依赖读取超出限制。',
            );
          const bytes = readFileSync(absolute);
          if (bytes.length !== stat.size)
            throw new ProjectError(
              'ANIMATION_DEPENDENCY_CHANGED',
              '动画依赖在读取过程中发生变化。',
            );
          return {
            path: relativePath,
            source: bytes.toString('utf8'),
            hash: createHash('sha256').update(bytes).digest('hex'),
          };
        });
        const skin =
          binding.schemaVersion === '1.5.0' ||
          binding.schemaVersion === '1.6.0' ||
          binding.schemaVersion === '1.7.0'
            ? source.meshes?.find((s) => s.id === binding.meshBindingId)
            : source.skins.find((s) => s.id === binding.skinId);
        if (!skin || skin.meshResourceId !== mesh.data.mesh)
          throw new ProjectError(
            'ANIMATION_MESH_REFERENCE',
            '蒙皮必须引用目标组件的语义网格资源 ID。',
          );
        for (const candidate of scene.objects.flatMap((o) => o.components)) {
          if (
            candidate.id === componentId ||
            candidate.type !== 'render:mesh3d' ||
            candidate.data.animation === undefined
          )
            continue;
          const rawOther = candidate.data.animation;
          const other =
            (rawOther as { schemaVersion?: unknown })?.schemaVersion === '1.2.0'
              ? parseAnimationLayerBinding(rawOther)
              : (rawOther as { schemaVersion?: string })?.schemaVersion ===
                  '1.7.0'
                ? parseAnimationNodeMachineBinding(rawOther)
                : (rawOther as { schemaVersion?: string })?.schemaVersion ===
                    '1.6.0'
                  ? parseAnimationNodeLayerBinding(rawOther)
                  : (rawOther as { schemaVersion?: string })?.schemaVersion ===
                      '1.5.0'
                    ? parseAnimationNodeBinding(rawOther)
                    : parseAnimationSceneBinding(rawOther);
          const otherId =
            other?.schemaVersion === '1.2.0' || other?.schemaVersion === '1.6.0'
              ? other.layerStack.state.instanceId
              : other?.schemaVersion === '1.7.0'
                ? other.machine.state.instanceId
                : other?.state.instanceId;
          const instanceId =
            binding.schemaVersion === '1.2.0' ||
            binding.schemaVersion === '1.6.0'
              ? binding.layerStack.state.instanceId
              : binding.schemaVersion === '1.7.0'
                ? binding.machine.state.instanceId
                : binding.state.instanceId;
          if (otherId === instanceId)
            throw new ProjectError(
              'ANIMATION_INSTANCE_DUPLICATE',
              '场景动画实例 ID 已被使用。',
            );
        }
        mesh.data.animation = binding;
      }
    } else if (command === 'scene.mesh.socket') {
      const componentId = stringValue(input.componentId, 'componentId');
      const mesh = object.components.find(
        (c) => c.id === componentId && c.type === 'render:mesh3d',
      );
      if (!mesh)
        throw new ProjectError(
          'MESH_COMPONENT_NOT_FOUND',
          '目标必须是 render:mesh3d 组件。',
        );
      if (input.socketBinding === null) delete mesh.data.socketBinding;
      else {
        if (object.enabled === false || mesh.enabled === false)
          throw new ProjectError(
            'SOCKET_FOLLOWER_DISABLED',
            '请先启用挂载对象和网格组件。',
          );
        mesh.data.socketBinding = parseAnimationSocketBinding(
          input.socketBinding,
        );
      }
      validateSceneSocketBindings(this.#root, scene);
    } else if (command === 'scene.mesh.constraints') {
      const componentId = stringValue(input.componentId, 'componentId');
      const mesh = object.components.find(
        (c) => c.id === componentId && c.type === 'render:mesh3d',
      );
      if (!mesh)
        throw new ProjectError(
          'MESH_COMPONENT_NOT_FOUND',
          '约束需要网格组件。',
        );
      if (input.constraints === null) delete mesh.data.constraints;
      else {
        if (object.enabled === false || mesh.enabled === false)
          throw new ProjectError(
            'ANIMATION_CONSTRAINT_DISABLED',
            '请先启用动画对象和网格组件。',
          );
        mesh.data.constraints = parseAnimationConstraintBinding(
          input.constraints,
        );
        animationConstraintResources(this.#root, [{ objects: [object] }]);
      }
    } else if (command === 'scene.mesh.morph') {
      const mesh = object.components.find(
        (c) =>
          c.id === stringValue(input.componentId, 'componentId') &&
          c.type === 'render:mesh3d',
      );
      if (!mesh)
        throw new ProjectError(
          'MESH_COMPONENT_NOT_FOUND',
          '变形绑定需要网格组件。',
        );
      if (input.morph === null) delete mesh.data.morph;
      else {
        if (object.enabled === false || mesh.enabled === false)
          throw new ProjectError(
            'ANIMATION_MORPH_DISABLED',
            '请先启用动画对象和网格组件。',
          );
        mesh.data.morph = parseSceneAnimationMorphBinding(input.morph);
        readSceneAnimationMorphResource(
          this.#root,
          mesh.data.animation,
          mesh.data.mesh,
          mesh.data.morph,
        );
      }
    } else if (command === 'scene.mesh.bone_lod') {
      const mesh = object.components.find(
        (c) =>
          c.id === stringValue(input.componentId, 'componentId') &&
          c.type === 'render:mesh3d',
      );
      if (!mesh)
        throw new ProjectError(
          'MESH_COMPONENT_NOT_FOUND',
          '骨骼 LOD 需要网格组件。',
        );
      if (input.boneLod === null) delete mesh.data.boneLod;
      else {
        if (object.enabled === false || mesh.enabled === false)
          throw new ProjectError(
            'ANIMATION_BONE_LOD_DISABLED',
            '请先启用动画对象和网格组件。',
          );
        mesh.data.boneLod = parseAnimationBoneLodBinding(input.boneLod);
      }
    } else if (command === 'scene.mesh.animation_lod') {
      const mesh = object.components.find(
        (c) =>
          c.id === stringValue(input.componentId, 'componentId') &&
          c.type === 'render:mesh3d',
      );
      if (!mesh)
        throw new ProjectError(
          'MESH_COMPONENT_NOT_FOUND',
          'LOD 绑定需要网格组件。',
        );
      if (input.animationLod === null) delete mesh.data.animationLod;
      else {
        if (object.enabled === false || mesh.enabled === false)
          throw new ProjectError(
            'ANIMATION_LOD_DISABLED',
            '请先启用动画对象和网格组件。',
          );
        mesh.data.animationLod = parseAnimationLodBinding(input.animationLod);
      }
    } else if (command === 'scene.mesh.root_motion') {
      const componentId = stringValue(input.componentId, 'componentId');
      const mesh = object.components.find(
        (c) => c.id === componentId && c.type === 'render:mesh3d',
      );
      if (!mesh)
        throw new ProjectError(
          'MESH_COMPONENT_NOT_FOUND',
          'Root motion requires a mesh component.',
        );
      const prior = mesh.data.rootMotion
        ? parseAnimationRootMotionBinding(mesh.data.rootMotion)
        : undefined;
      const next =
        input.rootMotion === null
          ? undefined
          : parseAnimationRootMotionBinding(input.rootMotion);
      const changed =
        prior?.sourceHash !== next?.sourceHash ||
        prior?.target.kind !== next?.target.kind ||
        prior?.target.id !== next?.target.id;
      const rebase = (enabled: boolean) => {
        const captured = animationRootMotionResources(this.#root, [
          { objects: [object] },
        ]);
        const animation =
          (mesh.data.animation as { schemaVersion?: string })?.schemaVersion ===
          '1.2.0'
            ? parseAnimationLayerBinding(mesh.data.animation)
            : parseAnimationSceneBinding(mesh.data.animation)!;
        const rootBinding = parseAnimationRootMotionBinding(
          mesh.data.rootMotion,
        );
        const transform = object.components.find(
          (c) => c.type === 'core:transform3d',
        );
        if (!transform)
          throw new ProjectError(
            'ANIMATION_ROOT_MOTION_TRANSFORM',
            'Missing actor transform.',
          );
        if (animation.schemaVersion === '1.4.0') {
          const retarget = animationRetargetResources(this.#root, [
            { objects: [object] },
          ]).resources[animation.retarget.profilePath];
          transform.data = rebaseRootMotionTransform(
            retarget.target,
            animation.state,
            rootBinding.target,
            transform.data,
            enabled,
            undefined,
            { ...retarget, binding: animation },
          );
          return;
        }
        transform.data = rebaseRootMotionTransform(
          captured.resources[animation.sourcePath].source,
          animation.schemaVersion === '1.2.0'
            ? animation.layerStack.state
            : (animation.machine?.checkpoint.state ?? animation.state),
          rootBinding.target,
          transform.data,
          enabled,
          animation.schemaVersion === '1.2.0'
            ? animationScriptLayers(this.#root, [
                { objects: [{ components: [mesh] }] },
              ])[animation.layerStack.path].definition
            : undefined,
        );
      };
      if (prior && changed) rebase(false);
      if (input.rootMotion === null) delete mesh.data.rootMotion;
      else {
        const transform = object.components.find(
          (c) => c.enabled !== false && c.type === 'core:transform3d',
        );
        const scale = transform?.data.scale as
          | { x?: number; y?: number; z?: number }
          | undefined;
        const collider = object.components.find(
            (c) => c.enabled !== false && c.type === 'physics:collider3d',
          ),
          rigidbody = object.components.find(
            (c) => c.enabled !== false && c.type === 'physics:rigidbody3d',
          );
        if (
          object.enabled === false ||
          mesh.enabled === false ||
          !transform ||
          ['x', 'y', 'z'].some(
            (axis) =>
              Math.abs(Number(scale?.[axis as 'x' | 'y' | 'z'] ?? 1) - 1) >
              1e-9,
          ) ||
          mesh.data.socketBinding ||
          ((collider || rigidbody) &&
            (!collider || rigidbody?.data.bodyType !== 'kinematic')) ||
          object.components.some(
            (c) => c.enabled !== false && c.id !== mesh.id && c.data.rootMotion,
          )
        )
          throw new ProjectError(
            'ANIMATION_ROOT_MOTION_ACTOR_UNSUPPORTED',
            'Requires one enabled, unit-scale root motion actor with optional kinematic box collider.',
          );
        mesh.data.rootMotion = parseAnimationRootMotionBinding(
          input.rootMotion,
        );
        const captured = animationRootMotionResources(this.#root, [scene]);
        const animation =
          (mesh.data.animation as { schemaVersion?: string })?.schemaVersion ===
          '1.2.0'
            ? parseAnimationLayerBinding(mesh.data.animation)
            : parseAnimationSceneBinding(mesh.data.animation)!;
        const source = captured.resources[animation.sourcePath].source;
        const rootBinding = parseAnimationRootMotionBinding(
          mesh.data.rootMotion,
        );
        const skin = source.skins.find((s) => s.id === animation.skinId);
        const skeleton = source.skeletons.find(
          (s) => s.id === skin?.skeletonId,
        );
        if (
          rootBinding.target.kind !== 'bone' ||
          !skeleton?.bones.some(
            (b) => b.id === rootBinding.target.id && b.parentId === null,
          )
        )
          throw new ProjectError(
            'ANIMATION_ROOT_MOTION_SKIN_ROOT',
            'Root motion must target this mesh skin skeleton root bone.',
          );
        if (changed) rebase(true);
      }
    } else if (command === 'scene.mesh.events') {
      const componentId = stringValue(input.componentId, 'componentId');
      const mesh = object.components.find(
        (c) => c.id === componentId && c.type === 'render:mesh3d',
      );
      if (!mesh)
        throw new ProjectError(
          'MESH_COMPONENT_NOT_FOUND',
          '目标必须是 render:mesh3d 组件。',
        );
      if (input.eventBinding === null) delete mesh.data.eventBinding;
      else {
        if (object.enabled === false || mesh.enabled === false)
          throw new ProjectError(
            'EVENT_OWNER_DISABLED',
            '请先启用动画对象和网格组件。',
          );
        const animation =
          (mesh.data.animation as { schemaVersion?: string })?.schemaVersion ===
          '1.2.0'
            ? parseAnimationLayerBinding(mesh.data.animation)
            : parseAnimationSceneBinding(mesh.data.animation);
        if (!animation)
          throw new ProjectError(
            'ANIMATION_EVENT_GRAPH_DISPATCH_PENDING',
            '当前事件绑定需要单片段或状态机动画。',
          );
        if (animation.schemaVersion === '1.2.0')
          animationScriptLayers(this.#root, [
            { objects: [{ components: [mesh] }] },
          ]);
        else if (animation.machine)
          animationScriptMachines(this.#root, [
            { objects: [{ components: [mesh] }] },
          ]);
        const runtimePath = this.#path('scripts/runtime.json');
        if (
          !statSync(runtimePath).isFile() ||
          statSync(runtimePath).size > 1024 * 1024
        )
          throw new ProjectError(
            'ANIMATION_EVENT_MANIFEST_INVALID',
            '脚本运行清单无效。',
          );
        const runtime = JSON.parse(readFileSync(runtimePath, 'utf8')) as {
          schedule?: string[];
          events?: { id: string; payloadSchema: string }[];
        };
        if (
          !runtime.schedule?.includes('engine:gameplay-events') ||
          !runtime.events?.some((e) => e.id === 'animation:event')
        )
          throw new ProjectError(
            'ANIMATION_EVENT_DELIVERY_UNDECLARED',
            '请在 scripts/runtime.json 声明 animation:event 及 engine:gameplay-events 阶段。',
          );
        mesh.data.eventBinding = parseAnimationEventBinding(input.eventBinding);
      }
      animationEventRuntimeResources(this.#root, [scene]);
    } else if (command === 'scene.light.shadow') {
      const componentId = stringValue(input.componentId, 'componentId');
      const light = object.components.find(
        (candidate) =>
          candidate.id === componentId &&
          candidate.type === 'render:directional-light',
      );
      if (!light)
        throw new ProjectError(
          'DIRECTIONAL_LIGHT_NOT_FOUND',
          `Directional light 不存在：${componentId}`,
        );
      if (input.shadow === undefined)
        throw new ProjectError(
          'SHADOW_SETTINGS_REQUIRED',
          'shadow 必须是配置对象，或使用 null 关闭阴影。',
        );
      if (input.shadow === null) delete light.data.shadow;
      else {
        const first = [...scene.objects]
          .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
          .filter((o) => o.enabled !== false)
          .map((o) =>
            o.components.find(
              (c) =>
                c.type === 'render:directional-light' && c.enabled !== false,
            ),
          )
          .find(Boolean);
        if (first?.id !== light.id)
          throw new ProjectError(
            'SHADOW_LIGHT_UNSUPPORTED',
            '当前仅支持第一个启用的方向光投射阴影。',
          );
        light.data.shadow = directionalShadowSettings(input.shadow);
      }
    } else if (command === 'scene.component.update') {
      const componentId = stringValue(input.componentId, 'componentId');
      const component = object.components.find(
        (candidate) => candidate.id === componentId,
      );
      if (!component)
        throw new ProjectError(
          'COMPONENT_NOT_FOUND',
          `Component 不存在：${componentId}`,
        );
      if (Object.hasOwn(input, 'expectedData')) {
        if (!input.expectedData || typeof input.expectedData !== 'object' || Array.isArray(input.expectedData))
          throw new ProjectError('AUTHORING_ARGUMENT_INVALID', 'expectedData 必须是完整的原组件数据对象。');
        if (!isDeepStrictEqual(input.expectedData, component.data))
          throw new ProjectError(
            'COMPONENT_DATA_CONFLICT',
            '组件源数据已被其他操作修改。请取消旧草稿，读取最新内容后重新编辑。',
            { scene: scenePath, objectId, componentId },
          );
      }
      if (
        !input.data ||
        typeof input.data !== 'object' ||
        Array.isArray(input.data)
      )
        throw new ProjectError(
          'AUTHORING_ARGUMENT_INVALID',
          'data 必须是对象。',
        );
      const descriptor = componentForProject(
        this.#root,
        manifest.capabilities,
        component.type,
        sceneProjectComponents(this.#root, scenePath),
      );
      if (!descriptor)
        throw new ProjectError(
          'COMPONENT_TYPE_UNAVAILABLE',
          `当前 capability 未注册 Component：${component.type}`,
        );
      validateComponentData(
        descriptor,
        input.data as Record<string, unknown>,
        true,
      );
      const candidate = {
        ...component.data,
        ...structuredClone(input.data as Record<string, unknown>),
      };
      validateNativeAudio2Authoring(descriptor.type, candidate);
      validateNativeAnimationClockAuthoring(descriptor.type, candidate);
      validateNativePointLightAuthoring(descriptor.type, candidate);
      component.data = candidate;
    } else if (command === 'scene.component.remove') {
      const componentId = stringValue(input.componentId, 'componentId');
      if (!object.components.some((candidate) => candidate.id === componentId))
        throw new ProjectError(
          'COMPONENT_NOT_FOUND',
          `Component 不存在：${componentId}`,
        );
      object.components = object.components.filter(
        (candidate) => candidate.id !== componentId,
      );
    } else if (command === 'prefab.create') {
      const path = stringValue(input.path, 'path');
      if (!path.endsWith('.prefab.json'))
        throw new ProjectError('PREFAB_PATH_INVALID', 'Prefab 源路径必须以 .prefab.json 结尾。');
      const name = stringValue(input.name, 'name');
      if (existsSync(this.#path(path)))
        throw new ProjectError(
          'WORKSPACE_FILE_EXISTS',
          `Prefab 已存在：${path}`,
        );
      const selectedIds: unknown = input.objectIds === undefined ? [object.id] : input.objectIds;
      const byId = new Map(scene.objects.map(candidate => [candidate.id, candidate]));
      if (!Array.isArray(selectedIds) || !selectedIds.length ||
        selectedIds.some(id => typeof id !== 'string' || !byId.has(id)) ||
        new Set(selectedIds).size !== selectedIds.length)
        throw new ProjectError('PREFAB_SELECTION_INVALID', 'Prefab 选择必须非空、无重复且所有对象存在。');
      const children = new Map<string, string[]>();
      for (const candidate of scene.objects) if (candidate.parentId !== null) {
        const siblings = children.get(candidate.parentId) ?? [];
        siblings.push(candidate.id);
        children.set(candidate.parentId, siblings);
      }
      const selected = new Set<string>();
      const pending = [...selectedIds] as string[];
      while (pending.length) {
        const id = pending.pop()!;
        if (selected.has(id)) continue;
        selected.add(id);
        pending.push(...(children.get(id) ?? []));
      }
      const objects = scene.objects.filter(candidate => selected.has(candidate.id)).map(candidate => {
        const copy = structuredClone(candidate);
        delete copy.prefab;
        copy.components = prefabContentComponents(copy);
        if (copy.parentId !== null && !selected.has(copy.parentId)) copy.parentId = null;
        return copy;
      });
      const prefab: PrefabDocument = {
        schemaVersion: '2.0.0-alpha.1',
        id: `${namespace}:prefab/${slug(name)}`,
        name,
        objects,
        rootObjectIds: objects.filter(candidate => candidate.parentId === null).map(candidate => candidate.id),
      };
      const source = json(prefab);
      validateNativeAuthoringSource(this.#root, path, source);
      return {
        label: `创建 Prefab ${name}`,
        message: `已创建 ${path}`,
        before: [{ path, content: null }],
        after: [{ path, content: source }],
        data: prefab,
      };
    } else if (command === 'prefab.apply' || command === 'prefab.revert') {
      const { marker, path, sourceObjectId } = prefabInstanceSource(object);
      const prefabSource = readFileSync(this.#path(path), 'utf8');
      const prefab = JSON.parse(prefabSource) as PrefabDocument;
      const sourceObject = prefab.objects.find(
        (candidate) => candidate.id === sourceObjectId,
      );
      if (!sourceObject)
        throw new ProjectError(
          'PREFAB_SOURCE_MISSING',
          'Prefab 源对象已不存在。',
        );
      const componentIds = prefabComponentIds(
        namespace,
        object,
        sourceObject,
        input.componentIds,
      );
      if (command === 'prefab.apply') {
        sourceObject.name = object.name;
        delete sourceObject.prefab;
        sourceObject.components = prefabContentComponents(object)
          .map((component) => ({
            ...structuredClone(component),
            id:
              [...componentIds].find(
                ([, instanceId]) => instanceId === component.id,
              )?.[0] ?? component.id,
          }));
        return {
          label: `应用 Prefab ${path}`,
          message: `已应用实例到 ${path}`,
          before: [{ path, content: prefabSource }],
          after: [{ path, content: json(prefab, prefabSource) }],
          data: prefab,
        };
      }
      object.name = sourceObject.name;
      object.components = prefabContentComponents(sourceObject)
        .map((component) => ({
          ...structuredClone(component),
          id:
            componentIds.get(component.id) ??
            prefabComponentId(namespace, object.id, component.id),
        }));
      object.components.push(marker);
    } else {
      throw new ProjectError(
        'AUTHORING_COMMAND_UNKNOWN',
        `未知 authoring 命令：${command}`,
      );
    }
    return this.#sceneMutation(
      scenePath,
      sceneSource,
      scene,
      command,
      `已执行 ${command}`,
      object,
    );
  }

  dependencies(path: string): {
    path: string;
    referencedBy: string[];
    references: string[];
  } {
    resolveWorkspacePath(this.#root, path);
    assertWorkspaceFilePaths(this.#root, [path]);
    const files = new Set(this.#textProjectFiles(['models']));
    const metadata = new Map<string, string>();
    const readSource = (file: string) => {
      const cached = metadata.get(file);
      if (cached !== undefined) return cached;
      const target = resolveWorkspacePath(this.#root, file);
      assertWorkspaceFilePaths(this.#root, [file]);
      if (statSync(target, {throwIfNoEntry: false})?.isFile()) return readFileSync(target, 'utf8');
    };
    const readMetadata = (file: string) => {
      const source = readSource(file);
      if (source === undefined) return;
      metadata.set(file, source);
      try { return JSON.parse(source) as Record<string, unknown> | null; }
      catch { return; } // Other readable project sources still have useful direct references.
    };
    const manifests = new Set(['scripts/runtime.json']);
    const sceneCatalog = readMetadata('scripts/scenes.json');
    if (sceneCatalog) {
      try {
        for (const manifest of validateNativeSceneCatalog(this.#root, sceneCatalog as NativeSceneCatalog).values())
          manifests.add(manifest);
      } catch (error) {
        if (!(error instanceof ProjectError)) throw error;
      }
    }
    const selectedCatalogs = new Set<string>();
    const declaredLinks = new Map<string, string[]>();
    declaredLinks.set('scripts/scenes.json', [...manifests].filter(manifest => manifest !== 'scripts/runtime.json'));
    for (const manifest of manifests) {
      files.add(manifest);
      const catalog = readMetadata(manifest)?.resource_catalog;
      if (typeof catalog === 'string') {
        try { resolveWorkspacePath(this.#root, catalog); }
        catch (error) {
          if (error instanceof ProjectError) continue;
          throw error;
        }
        selectedCatalogs.add(catalog);
        files.add(catalog);
        declaredLinks.set(manifest, [catalog]);
      }
    }
    if (['.json', '.ts', '.md', '.wgsl'].includes(extname(path))) files.add(path);
    const references = new Set<string>();
    const referencedBy = new Set<string>();
    const matches = (candidate: string) => candidate === path ||
      (candidate.toLowerCase() === path.toLowerCase() && sameRuntimeSource(this.#root, path, candidate));
    for (const file of files) {
      if (file === 'scripts/game-sdk.d.ts') continue;
      const source = readSource(file);
      if (source === undefined) continue;
      let registered;
      try { registered = registeredResourcePaths(file, source, selectedCatalogs.has(file)); }
      catch (error) {
        if (error instanceof SyntaxError) continue;
        throw error;
      }
      const outgoing = matches(file);
      const record = (target: string, showOutgoing: boolean) => {
        if (outgoing && showOutgoing) references.add(target);
        if (matches(target)) referencedBy.add(file);
      };
      for (const target of declaredLinks.get(file) ?? []) record(target, true);
      if (registered) {
        for (const target of registered.paths) record(target, true);
      } else {
        for (const ref of resourcePathReferences(file, source))
          record(ref.path, /^(?:assets|prefabs|scenes|scripts)\//u.test(ref.path));
      }
    }
    return {
      path,
      referencedBy: [...referencedBy].sort(),
      references: [...references].sort(),
    };
  }

  missingReferences(): Array<{ path: string; referencedBy: string[] }> {
    const missing = new Map<string, Set<string>>();
    for (const sourcePath of this.#textProjectFiles()) {
      const source = readFileSync(this.#path(sourcePath), 'utf8');
      const add = (path: string) => {
        const references = missing.get(path) ?? new Set<string>();
        references.add(sourcePath);
        missing.set(path, references);
      };
      const registered = registeredResourcePaths(sourcePath, source);
      if (registered) {
        for (const path of registered.paths)
          if (!statSync(this.#path(path), {throwIfNoEntry: false})?.isFile()) add(path);
        continue;
      }
      for (const {path} of resourcePathReferences(sourcePath, source)) {
        if (/^(?:assets|prefabs|scenes|scripts)\//u.test(path) && !path.endsWith('/') && !existsSync(this.#path(path)))
          add(path);
      }
    }
    return [...missing.entries()]
      .map(([path, referencedBy]) => ({
        path,
        referencedBy: [...referencedBy].sort(),
      }))
      .sort((left, right) => left.path.localeCompare(right.path));
  }

  #sceneMutation(
    path: string,
    source: string,
    scene: SceneDocument,
    label: string,
    message: string,
    data?: unknown,
  ): AuthoringMutation {
    const guards = new Map<string, string>();
    for (const object of scene.objects) {
      if (object.enabled === false) continue;
      for (const mesh of object.components) {
        if (
          mesh.enabled !== false &&
          mesh.type === 'render:mesh3d' &&
          mesh.data.boneLod !== undefined
        ) {
          if (
            mesh.data.rootMotion !== undefined ||
            mesh.data.constraints !== undefined ||
            mesh.data.morph !== undefined
          )
            throw new ProjectError(
              'ANIMATION_BONE_LOD_GRAPH_PENDING',
              '骨骼 LOD 的根运动、约束和表情组合尚未支持。',
            );
          const bone = readSceneAnimationBoneLodResource(
            this.#root,
            mesh.data.animation,
            String(mesh.data.mesh),
            mesh.data.boneLod,
          );
          for (const file of bone.files) guards.set(file.path, file.source);
        }
        if (
          mesh.enabled === false ||
          mesh.type !== 'render:mesh3d' ||
          mesh.data.animationLod === undefined
        )
          continue;
        const version = (
          mesh.data.animation as { schemaVersion?: string } | undefined
        )?.schemaVersion;
        if (
          !['1.0.0', '1.3.0', '1.5.0'].includes(version ?? '') ||
          mesh.data.rootMotion !== undefined ||
          mesh.data.constraints !== undefined
        )
          throw new ProjectError(
            'ANIMATION_LOD_GRAPH_PENDING',
            '当前 LOD 需要无根运动或约束的普通动画片段。',
          );
        const resource = readSceneAnimationLodResource(
          this.#root,
          mesh.data.animation,
          mesh.data.mesh,
          mesh.data.animationLod,
        );
        for (const file of resource.guards) guards.set(file.path, file.source);
      }
    }
    const guardFiles = [...guards].map(([path, content]) => ({
      path,
      content,
    }));
    return {
      label,
      message,
      before: [...guardFiles, { path, content: source }],
      after: [...guardFiles, { path, content: json(scene, source) }],
      data,
    };
  }

  #path(projectPath: string): string {
    const value = resolve(this.#root, projectPath);
    if (
      value !== this.#root &&
      !value.startsWith(`${this.#root}\\`) &&
      !value.startsWith(`${this.#root}/`)
    )
      throw new ProjectError(
        'PROJECT_PATH_ESCAPE',
        `路径越过项目根目录：${projectPath}`,
      );
    if (projectPath.includes('..') || dirname(projectPath) === '.') {
      if (!['project.aigame.json'].includes(basename(projectPath)))
        throw new ProjectError(
          'PROJECT_PATH_INVALID',
          `项目路径无效：${projectPath}`,
        );
    }
    return value;
  }

  /** The caller commits these sources with the original bytes in one file move. */
  planResourceMove(from: string, to: string) {
    return this.#resourcePathEdits(from, to, 'move');
  }

  #resourcePathEdits(from: string, to: string, mode: 'file' | 'directory' | 'move') {
    const moving = mode === 'move';
    const {before, after, registrationPaths, lockedPaths} = planResourceRegistrations(
      this.#root, from, to, this.#imageInspector, moving ? 'move' : undefined,
    );
    if (moving && !after.length) return {before, after};
    for (const path of this.#textProjectFiles(moving ? ['models'] : [])) {
      if (registrationPaths.has(path)) continue;
      if (moving) assertWorkspaceFilePaths(this.#root, [path]);
      const source = readFileSync(this.#path(path), 'utf8');
      const repaired = mode === 'directory'
        ? registeredResourcePaths(path, source)?.repair(from, to) ?? source
        : repairResourcePath(path, source, from, to);
      if (repaired === source) continue;
      if (lockedPaths.has(path) || (moving && (path === from || hasModelTransactionFiles([{path}]))))
        throw new ProjectError('RESOURCE_REIMPORT_OWNER_REQUIRED', `请使用此文件所属的导入或发布流程更新：${path}`);
      before.push({path, content: source});
      after.push({path, content: repaired});
    }
    return {before, after};
  }

  #textProjectFiles(additionalDirectories: string[] = []): string[] {
    const paths: string[] = [];
    for (const directory of [
      'scenes',
      'prefabs',
      'scripts',
      'settings',
      'capabilities',
      'assets',
      'audio',
      'input',
      'tests',
      'replays',
      ...additionalDirectories,
    ]) {
      const root = join(this.#root, directory);
      if (!existsSync(root)) continue;
      const visit = (absolute: string) => {
        for (const entry of readdirSync(absolute, { withFileTypes: true })) {
          const target = join(absolute, entry.name);
          if (entry.isDirectory()) visit(target);
          else if (['.json', '.ts', '.md', '.wgsl'].includes(extname(target)))
            paths.push(
              target.slice(this.#root.length + 1).replaceAll('\\', '/'),
            );
        }
      };
      visit(root);
    }
    return paths.sort();
  }
}
