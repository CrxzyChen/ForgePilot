import {compileNativeAudioV4} from './native-audio-v4.ts';
import { nativeInputActions } from './native-input-actions.ts';
import {compileScriptDebug} from './script-debug-compiler.ts';
import { resourcePreparationOwners, type NativeResourcePreparationCostObserver } from './native-resource-preparation-cost.ts';
import {compileNativeAudioV3,installAudioSchemaV3} from './native-audio-v3.ts';
import { compileGamePause, inspectGamePause } from './native-game-pause.ts';
import { compileGameFlow } from './native-game-flow.ts';
import { compileSceneComposition, compileObjectBehaviors } from './native-scene-composition.ts';
import {parseRenderingFeatures,admitRenderingFeatureComponents,admitRenderingFeatureValue} from '../resource-validation/rendering-features.ts';
import { parseEngineCapabilityRequirements } from './engine-capabilities.ts';
import { parseNetworkDefinition } from './network-session.ts';
import { readNativeReflectionProbeResource, validateReflectionProbeSelection } from '../resource-validation/native-reflection-probes.ts';
import { REFLECTION_PROBES_LIMITS } from '../contracts/native-reflection-probes.ts';
import { validateCameraExposureSelection } from '../resource-validation/native-camera-exposure.ts';
import { compileNativePersistenceRegions } from './native-persistence-regions.ts';
import { compileSaveEvolution } from './native-save-evolution.ts';
import { compileNativePhysicsResidency } from './native-physics-residency.ts';
import { admitBehaviorEnvironment, compileNativeActivity } from './native-activity.ts';
import { admitNativeUiCatalogV2 } from './native-ui-admission-v2.ts';
import { nativeUiBackendIdentityV2, type NativeUiCompilerBackendV2 } from './native-ui-backend-v2.ts';
import type {
  NativeOpenCommand,
  RecordValue,
} from '../contracts/compiled-project.ts';
import type { NativeRenderedDefinition as Definition } from '../contracts/native-render-project.ts';
import { parseNativeRenderSelection } from '../resource-validation/native-render-policy.ts';
import { readNativeLightProbeResource, validateLightProbeSelection } from '../resource-validation/native-light-probes.ts';
import { LIGHT_PROBES_LIMITS } from '../contracts/native-light-probes.ts';
import {
  installNativeRenderSchema,
  validateNativeRenderSource,
  NATIVE_SELECTED_POINT_TYPE,
} from './native-render-source.ts';
import {
  compileNativeAudio,
  installAudioSchema,
} from './native-audio.ts';
import { compileNativeAudioV2, installAudioSchemaV2 } from './native-audio-v2.ts';
import { nativeProjectPresentationSelection } from './native-project-presentation-selection.ts';
import {
  nativeAnimationSelection,
  compileNativeAnimation,
  installAnimationSchema,
} from './native-animation.ts';
import { compileNativeAnimationSkins } from './native-animation-skins.ts';
import { hasProjectResourceBudget, readProjectResourceBudget } from './project-resource-budget.ts';
import { prepareNativeControllerResources } from './native-controller-resources.ts';
import {prepareNativeControllerAttachments} from './native-controller-attachments.ts';
import { installNativeControllerComponents, NATIVE_CONTROLLER_COMPONENT_TYPES } from './native-controller-components.ts';
import {
  nativeNavigationSelection,
  compileNativeNavigation,
} from './native-navigation.ts';
import {
  nativePhysicsPrefabSelection,
  compileNativePhysicsPrefab,
} from './native-physics-prefabs.ts';
import { type NativePhysicsPrefabs } from '../contracts/compiled-project.ts';
import { NativeDefinitionCache } from './native-definition-cache.ts';
import { groupNativeResourceReferences, type NativeResourceCostObserver } from './native-resource-cost.ts';
import { installNativeUiStateSchema } from './native-ui-state-source.ts';
import { compileNativeUiCatalog } from './native-ui-catalog.ts';
import {
  compileNativeScenePhysics,
  nativeScenePhysics,
} from './native-scene-physics.ts';
import { prepareNativeResources } from './native-resource-catalog.ts';
import {
  prepareNativeRequest,
  type NativePreparedRequest,
} from './native-prepared-request.ts';
import { nativeBuiltinComponents } from './native-project-contract.ts';
import { inspectNativeSpriteImage } from './native-sprite-image-inspection.ts';
import { compileNativePrefabs } from './native-prefab-loader.ts';
import { uninitializedComponentFields } from '../resource-validation/component-required-fields.ts';
import { builtinComponentCapabilities } from '../contracts/component-definitions.ts';
import {
  readFileSync,
  realpathSync,
  statSync,
  openSync,
  readSync,
  closeSync,
  fstatSync,
} from 'node:fs';
import { isAbsolute, relative } from 'node:path';
import { compileNativeModuleWithImports } from './native-module-compiler.ts';
import { validateNativeModuleImports } from './native-module-imports.ts';
import { createHash } from 'node:crypto';
import { resolveWorkspacePath } from './project-path.ts';
import { ProjectError } from '../contracts/project.ts';
import type { SceneDocument } from '../contracts/scene-documents.ts';
function nativeTickWatchdog(value: unknown, projectVersion: unknown): NativeOpenCommand['tick_watchdog'] {
  if (projectVersion !== 'game-project/10')
    throw new ProjectError('NATIVE_TICK_WATCHDOG_VERSION', 'A Tick watchdog requires game-project/10.');
  if (typeof value !== 'object' || !value || Array.isArray(value) ||
      Object.keys(value).length !== 2 || !('version' in value) || value.version !== 'tick-watchdog/1' ||
      !('maxTickMs' in value) || typeof value.maxTickMs !== 'number' ||
      !Number.isSafeInteger(value.maxTickMs) || value.maxTickMs < 1 || value.maxTickMs > 5000)
    throw new ProjectError('NATIVE_TICK_WATCHDOG_INVALID', 'Select tick-watchdog/1 and an integer maxTickMs from 1 through 5000.');
  return { version: 'tick-watchdog/1', maxTickMs: value.maxTickMs };
}

function record(value: unknown): RecordValue {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new ProjectError('NATIVE_PROJECT_INVALID', 'Expected an object.');
  return value as RecordValue;
}
function text(value: unknown): string {
  if (typeof value !== 'string' || !value)
    throw new ProjectError(
      'NATIVE_PROJECT_INVALID',
      'Expected a nonempty string.',
    );
  return value;
}
function list(value: unknown): unknown[] {
  if (!Array.isArray(value))
    throw new ProjectError('NATIVE_PROJECT_INVALID', 'Expected an array.');
  return value;
}
function keys(value: RecordValue, allowed: string[]): void {
  for (const key of Object.keys(value))
    if (!allowed.includes(key))
      throw new ProjectError('NATIVE_PROJECT_FIELD_UNKNOWN', key);
}

function sceneId(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length > 256 ||
    !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(value)
  )
    throw new ProjectError(
      'NATIVE_SCENE_METADATA',
      'Invalid scene semantic ID.',
    );
  return value;
}
function sceneName(value: unknown): void {
  if (typeof value !== 'string' || value.length < 1 || value.length > 120)
    throw new ProjectError(
      'NATIVE_SCENE_METADATA',
      'Invalid scene/object name.',
    );
}
type SessionDefinition = Definition & { preparedOpen: NativePreparedRequest };
/** Trusted editor candidate. The observed disk source remains the revalidation owner. */
export type NativeSceneSourceOverlay = {
  path: string;
  expectedSourceHash: string;
  content: string;
};
type Dependency = { target: string; hash: string; limit: number };
function dependencyTarget(canonicalRoot: string, path: string, limit: number) {
  const target = realpathSync(resolveWorkspacePath(canonicalRoot, path));
  const fromRoot = relative(canonicalRoot, target);
  if (
    isAbsolute(fromRoot) ||
    fromRoot === '..' ||
    fromRoot.startsWith('..') ||
    fromRoot.startsWith('..')
  )
    throw new ProjectError('NATIVE_PROJECT_PATH_ESCAPE', path);
  if (!statSync(target).isFile() || statSync(target).size > limit)
    throw new ProjectError('NATIVE_PROJECT_FILE_LIMIT', path);
  return target;
}
function dependency(canonicalRoot: string, path: string, limit: number) {
  const target = dependencyTarget(canonicalRoot, path, limit);
  const bytes = readFileSync(target);
  if (bytes.length > limit)
    throw new ProjectError('NATIVE_PROJECT_FILE_LIMIT', path);
  const hash = createHash('sha256').update(bytes).digest('hex');
  return { bytes, target, hash, limit };
}

/** Cold, explicit debugger emission; cached ordinary definitions are never mutated. */
export function prepareScriptDebugModules(root:string,modules:readonly {id:string;source:string;code:string}[]){
  const canonical=realpathSync(root);
  const results=modules.map(m=>{
    const {bytes}=dependency(canonical,m.source,8*1024*1024);
    const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
    if(compileNativeModuleWithImports(m.source,text).code!==m.code)throw new ProjectError('SCRIPT_DEBUG_SOURCE_CHANGED','Saved source changed during debugger preparation.');
    const result=compileScriptDebug(m.source,text);return {module:{...m,code:result.code},map:result.map};
  });
  const maps=results.map(r=>r.map);
  if(maps.reduce((n,m)=>n+m.sites.length,0)>16384||Buffer.byteLength(JSON.stringify(maps))>3*1024*1024||results.reduce((n,r)=>n+Buffer.byteLength(r.module.code),0)>8*1024*1024)throw new ProjectError('SCRIPT_DEBUG_SOURCE_LIMIT','Debug sites, source maps or compiled source exceed the selected contract.');
  return {modules:results.map(r=>r.module),maps};
}
// Synchronous fingerprint checks never expose or retain this scratch in a definition.
let fingerprintScratch: Buffer | undefined;
let fingerprintBytes = 0;
let fingerprintReadCalls = 0;
function dependencyFingerprint(
  canonicalRoot: string,
  path: string,
  limit: number,
) {
  const target = dependencyTarget(canonicalRoot, path, limit);
  const fd = openSync(target, 'r');
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > limit)
      throw new ProjectError('NATIVE_PROJECT_FILE_LIMIT', path);
    fingerprintScratch ??= Buffer.allocUnsafe(65536);
    const hash = createHash('sha256');
    let total = 0;
    while (true) {
      // Read one byte beyond the budget to detect growth even at an exact limit.
      const count = readSync(
        fd,
        fingerprintScratch,
        0,
        Math.min(fingerprintScratch.length, limit - total + 1),
        null,
      );
      fingerprintReadCalls++;
      if (!count) break;
      total += count;
      if (total > limit)
        throw new ProjectError('NATIVE_PROJECT_FILE_LIMIT', path);
      fingerprintBytes += count;
      hash.update(fingerprintScratch.subarray(0, count));
    }
    return { target, hash: hash.digest('hex'), limit, bytes: total };
  } finally {
    closeSync(fd);
  }
}
const definitions = new NativeDefinitionCache<SessionDefinition, NativeResourceCostObserver>();
let dependencyReads = 0;
export const nativeDefinitionWork = () => ({
  ...definitions.work,
  dependencyReads,
  fingerprintBytes,
  fingerprintReadCalls,
  fingerprintScratchBytes: fingerprintScratch?.length ?? 0,
});

// This factory's lexical scope contains no preparing caller's observer. Cache
// entries own only dependency metadata; observation belongs to the current get.
function cachedUiBackendValidator(backend: NativeUiCompilerBackendV2 | undefined, identity: string) {
  return () => nativeUiBackendIdentityV2(backend) === identity;
}

function cachedDefinitionValidator(
  canonicalRoot: string,
  files: ReadonlyMap<string, Dependency>,
  resources: Definition['resources'],
  uiBackendValid?: () => boolean,
  budgetFilePresent?: boolean,
) {
  return (activeResourceCost?: NativeResourceCostObserver) => {
    if (uiBackendValid && !uiBackendValid()) return false;
    if (budgetFilePresent !== undefined && hasProjectResourceBudget(canonicalRoot) !== budgetFilePresent) return false;
    const groups = activeResourceCost ? groupNativeResourceReferences(resources) : undefined;
    // Preserve both actual content-validation passes on every reuse.
    for (let pass = 0; pass < 2; pass++)
      for (const [path, previous] of files) {
        dependencyReads++;
        const references = groups?.get(path);
        const current = references
          ? activeResourceCost!.measure(references, 'cache-revalidation', () => dependencyFingerprint(canonicalRoot, path, previous.limit))
          : dependencyFingerprint(canonicalRoot, path, previous.limit);
        if (current.hash !== previous.hash || current.target !== previous.target) return false;
      }
    return true;
  };
}

/** Explicit SDK migration boundary; never silently routes a legacy project here. */
function playerComponentFields(descriptors: unknown): Map<string, Array<{ name: string }>> {
  const fields = new Map<string, Array<{ name: string }>>();
  if (!Array.isArray(descriptors)) return fields;
  for (const descriptor of descriptors) {
    if (typeof descriptor?.type === 'string' && Array.isArray(descriptor.fields) &&
        descriptor.fields.every((field: { name?: unknown } | null) => typeof field?.name === 'string')) {
      fields.set(descriptor.type, descriptor.fields);
    }
  }
  return fields;
}

function loadDefinition(
  root: string,
  manifestPath: string,
  backend?: NativeUiCompilerBackendV2,
  resourceCost?: NativeResourceCostObserver,
  preparationCost?: NativeResourcePreparationCostObserver,
  overlay?: NativeSceneSourceOverlay,
  requirePlayerFields = false,
): { definition: Definition; files: Map<string, Dependency>; uiBackendValid?:()=>boolean; uiBackendIdentity?:string; budgetFilePresent: boolean } {
  const imageInspectorExecutable = backend?.imageInspectorExecutable;
  const canonicalRoot = realpathSync(root);
  const files = new Map<string, Dependency>();
  const read = (path: string, limit: number, strictUtf8 = false): string => {
    const { bytes, target, hash } = dependency(canonicalRoot, path, limit);
    const previous = files.get(path);
    if (previous && (previous.hash !== hash || previous.target !== target))
      throw new ProjectError(
        'NATIVE_PROJECT_CHANGED',
        `Loaded file changed: ${path}`,
      );
    files.set(path, { target, hash, limit });
    return strictUtf8
      ? new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
      : bytes.toString('utf8');
  };
  const readAudio = (path: string, limit: number): Buffer => {
    const target = dependencyTarget(canonicalRoot, path, limit);
    const fd = openSync(target, 'r');
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile() || stat.size > limit)
        throw new ProjectError(
          'NATIVE_AUDIO_INVALID',
          'Audio file exceeds input budget.',
        );
      const bytes = Buffer.alloc(stat.size + 1);
      let count = 0;
      while (count < bytes.length) {
        const n = readSync(fd, bytes, count, bytes.length - count, count);
        if (!n) break;
        count += n;
      }
      if (count !== stat.size)
        throw new ProjectError(
          'NATIVE_PROJECT_CHANGED',
          `Audio changed: ${path}`,
        );
      const result = bytes.subarray(0, count);
      const hash = createHash('sha256').update(result).digest('hex');
      const previous = files.get(path);
      if (previous && (previous.hash !== hash || previous.target !== target))
        throw new ProjectError(
          'NATIVE_PROJECT_CHANGED',
          `Audio changed: ${path}`,
        );
      files.set(path, { target, hash, limit });
      return result;
    } finally {
      closeSync(fd);
    }
  };
  const manifest = record(JSON.parse(read(manifestPath, 1024 * 1024)));
  const resourceBudget = readProjectResourceBudget(canonicalRoot, read);
  keys(manifest, [
    'version',
    'scene',
    'registry',
    'modules',
    'systems',
    'seed',
    'input_actions',
    'builtin_components',
    'prefabs',
    'resource_catalog',
    'persistence',
    'save_evolution',
    'game_flow',
    'game_pause',
    'physics',
    'physics_prefabs',
    'navigation',
    'animation',
    'audio',
    'ui',
    'rendering',
    'activity',
    'physics_residency',
    'persistence_regions',
    'scene_composition',
    'behaviors',
    'capabilities',
    'renderingFeatures',
    'network',
    'tickWatchdog',
  ]);
  const tickWatchdog = Object.hasOwn(manifest, 'tickWatchdog')
    ? nativeTickWatchdog(manifest.tickWatchdog, manifest.version) : undefined;
  const renderingFeatures=Object.hasOwn(manifest,'renderingFeatures')?parseRenderingFeatures(manifest.renderingFeatures,manifest.version):undefined;
  admitRenderingFeatureComponents(renderingFeatures,Array.isArray(manifest.builtin_components)?manifest.builtin_components.map(String):[]);
  const capabilities = Object.hasOwn(manifest, 'capabilities')
    ? parseEngineCapabilityRequirements(manifest.capabilities) : undefined;
  const network=Object.hasOwn(manifest,'network')?parseNetworkDefinition(manifest.network,manifest.version,manifest.systems,capabilities):undefined;
  if (
    ![
      'game-project/2',
      'game-project/3',
      'game-project/4',
      'game-project/5',
      'game-project/6',
      'game-project/7',
      'game-project/8',
      'game-project/9',
      'game-project/10',
    ].includes(String(manifest.version))
  )
    throw new ProjectError(
      'NATIVE_PROJECT_VERSION',
      'Explicit supported Game SDK manifest required; project10 selects catalog5 and/or audio2.',
    );
  const objectModel =
    manifest.version === 'game-project/5' ||
    manifest.version === 'game-project/6' ||
    manifest.version === 'game-project/7' ||
    manifest.version === 'game-project/8' ||
    (manifest.version === 'game-project/9' || manifest.version === 'game-project/10');
  const rendering = parseNativeRenderSelection(
    manifest.rendering,
    manifest.version,
  );
  if ((manifest.version === 'game-project/9' || manifest.version === 'game-project/10') && !rendering)
    throw new ProjectError(
      'NATIVE_RENDER_SELECTION_INVALID',
      'Project /9 requires explicit rendering selection.',
    );
  const { ui: uiSelection, audio: audioSelection } = nativeProjectPresentationSelection(manifest.version, manifest.ui, manifest.audio, manifest.renderingFeatures, network);
  const animationSelection = nativeAnimationSelection(
    manifest.animation,
    manifest.version,
  );
  const physicsSelection = nativeScenePhysics(
    manifest.physics,
    manifest.version,
  );
  const navigationSelection = nativeNavigationSelection(
    manifest.navigation,
    manifest.version,
    physicsSelection,
  );
  const prefabSelection = nativePhysicsPrefabSelection(
    manifest.physics_prefabs,
    physicsSelection,
  );
  const physicalPrefabs: NativePhysicsPrefabs['catalog']['prefabs'] =
    Object.create(null);
  if (
    Object.hasOwn(manifest, 'persistence') &&
    !['native-persistence-mailbox/1', 'native-persistence-mailbox/2'].includes(
      String(manifest.persistence),
    )
  )
    throw new ProjectError(
      'NATIVE_PERSISTENCE_MODEL',
      'Expected explicit native-persistence-mailbox/1 or /2 capability.',
    );
  if (
    !Number.isInteger(manifest.seed) ||
    Number(manifest.seed) < 0 ||
    Number(manifest.seed) > 0xffff_ffff
  )
    throw new ProjectError('NATIVE_PROJECT_SEED', 'Expected u32 seed.');
  const actions = nativeInputActions(manifest.input_actions);
  const scenePath = text(manifest.scene);
  const diskSceneText = read(scenePath, 64 * 1024 * 1024);
  if (overlay !== undefined && (
    !overlay || typeof overlay !== 'object' || Array.isArray(overlay) ||
    Object.keys(overlay).length !== 3 ||
    Object.keys(overlay).some(key => !['path', 'expectedSourceHash', 'content'].includes(key)) ||
    overlay.path !== scenePath || typeof overlay.expectedSourceHash !== 'string' ||
    !/^[a-f0-9]{64}$/u.test(overlay.expectedSourceHash) || typeof overlay.content !== 'string'
  )) throw new ProjectError('NATIVE_SCENE_OVERLAY_INVALID', 'Expected an exact overlay for the selected manifest scene.');
  if (overlay && files.get(scenePath)!.hash !== overlay.expectedSourceHash)
    throw new ProjectError('NATIVE_PROJECT_CHANGED', 'The editor scene base changed before admission.');
  if (overlay && Buffer.byteLength(overlay.content) > 64 * 1024 * 1024)
    throw new ProjectError('NATIVE_PROJECT_FILE_LIMIT', scenePath);
  const scene = record(JSON.parse(overlay?.content ?? diskSceneText));
  // Reuse the fingerprint from the exact admitted read above. Retain no raw
  // buffer and do not reread or hash a serialization of the parsed Scene.
  const sceneSourceSha256 = overlay
    ? createHash('sha256').update(overlay.content).digest('hex')
    : files.get(scenePath)!.hash;
  keys(scene, ['schemaVersion', 'id', 'name', 'space', 'objects']);
  if (scene.schemaVersion !== '2.0.0-alpha.1')
    throw new ProjectError(
      'NATIVE_SCENE_VERSION',
      'Unsupported Scene version.',
    );
  sceneId(scene.id);
  sceneName(scene.name);
  if (
    typeof scene.space !== 'string' ||
    !['2d', '3d', 'ui', 'mixed'].includes(scene.space)
  )
    throw new ProjectError('NATIVE_SCENE_METADATA', 'Invalid scene metadata.');
  if (
    !['game-project/9','game-project/10'].includes(String(manifest.version)) &&
    (manifest.version === 'game-project/8') !== (scene.space === 'mixed')
  )
    throw new ProjectError(
      'NATIVE_SCENE_SPACE',
      'Mixed scenes require manifest /8, and /8 requires a mixed scene.',
    );
  if (rendering && !['2d', '3d', 'mixed'].includes(String(scene.space)))
    throw new ProjectError(
      'NATIVE_SCENE_SPACE',
      'Selected renderer requires2D/3D/mixed scene.',
    );
  const objects: string[] = [];
  const objectIds = new Set<string>();
  const components: NativeOpenCommand['components'] = [];
  for (const entry of list(scene.objects)) {
    const object = record(entry);
    keys(object, [
      'id',
      'name',
      'enabled',
      'visible',
      'locked',
      'parentId',
      'order',
      'components',
      'prefab',
    ]);
    if (
      typeof object.enabled !== 'boolean' ||
      (object.visible !== undefined && typeof object.visible !== 'boolean') ||
      (object.locked !== undefined && typeof object.locked !== 'boolean') ||
      !Number.isSafeInteger(object.order) ||
      Number(object.order) < 0
    )
      throw new ProjectError(
        'NATIVE_SCENE_METADATA',
        'Invalid object flags/order.',
      );
    if (object.parentId !== null) sceneId(object.parentId);
    if (object.prefab !== undefined) {
      // Instantiation already materializes components into Scene. This field is
      // authoring provenance, never a runtime filesystem read or second expansion.
      resolveWorkspacePath(canonicalRoot, text(object.prefab));
    }
    if (!objectModel && (object.enabled !== true || object.parentId !== null))
      throw new ProjectError(
        'NATIVE_SCENE_SEMANTICS_UNSUPPORTED',
        'Hierarchy or disabled object requires its native adapter.',
      );
    const id = sceneId(object.id);
    sceneName(object.name);
    if (objectIds.has(id))
      throw new ProjectError(
        'NATIVE_SCENE_METADATA',
        `Duplicate object: ${id}`,
      );
    objectIds.add(id);
    objects.push(id);
    const componentIds = new Set<string>();
    for (const entry of list(object.components)) {
      const component = record(entry);
      keys(component, ['id', 'type', 'enabled', 'data']);
      const componentId = sceneId(component.id);
      const componentType = sceneId(component.type);
      if (
        componentIds.has(componentId) ||
        typeof component.enabled !== 'boolean'
      )
        throw new ProjectError(
          'NATIVE_SCENE_METADATA',
          `Invalid component identity/flag: ${id}/${componentId}`,
        );
      componentIds.add(componentId);
      if (component.enabled !== true && !objectModel)
        throw new ProjectError(
          'NATIVE_SCENE_SEMANTICS_UNSUPPORTED',
          'Disabled component requires its native adapter.',
        );
      const value = record(component.data);
      admitRenderingFeatureValue(renderingFeatures, componentType, value);
      components.push([
        { object: id, component: componentId },
        {
          component_type: componentType,
          ...(component.enabled ? {} : { enabled: false }),
          value,
        },
      ]);
    }
  }
  const moduleEntries = list(manifest.modules);
  if (moduleEntries.length > 256)
    throw new ProjectError('NATIVE_MODULE_LIMIT', 'At most 256 modules.');
  let sourceBytes = 0;
  const compiledModules = moduleEntries.map((entry) => {
    const moduleEntry = record(entry);
    keys(moduleEntry, ['id', 'source']);
    const source = text(moduleEntry.source);
    const content = read(source, 8 * 1024 * 1024);
    sourceBytes += Buffer.byteLength(content);
    if (sourceBytes > 8 * 1024 * 1024)
      throw new ProjectError(
        'NATIVE_MODULE_LIMIT',
        'Total source exceeds 8MiB.',
      );
    return {
      id: text(moduleEntry.id),
      source,
      ...compileNativeModuleWithImports(source, content),
    };
  });
  validateNativeModuleImports(compiledModules);
  const modules = compiledModules.map(({ id, source, code }) => ({ id, source, code }));
  const systems = list(manifest.systems).map((entry) => {
    const system = record(entry);
    keys(system, ['id', 'module', 'export', 'writable', 'object_namespace']);
    return {
      id: text(system.id),
      module: text(system.module),
      export: text(system.export),
      writable: list(system.writable).map((entry) => {
        const key = record(entry);
        keys(key, ['object', 'component']);
        return { object: text(key.object), component: text(key.component) };
      }),
      object_namespace:
        system.object_namespace === null ? null : text(system.object_namespace),
    };
  });
  let registry = record(
    JSON.parse(read(text(manifest.registry), 8 * 1024 * 1024)),
  );
  // Check the project's own declarations before installing engine-owned types.
  // Work from the exact source admitted into this package (including source overlays).
  const playerFields = requirePlayerFields ? playerComponentFields(registry.components) : undefined;
  const admitPlayerFields = (path: string, objects: SceneDocument['objects']) => {
    if (!playerFields?.size) return;
    const issue = uninitializedComponentFields(objects, playerFields).next().value;
    if (issue) throw new ProjectError('SDK_COMPONENT_FIELD_REQUIRED',
      `${path} 的组件 ${issue.componentId} 缺少字段 ${issue.missingFields.join('、')}。请补齐后重新构建。`,
      {path, registry:manifest.registry, ...issue});
  };
  if (playerFields?.size) admitPlayerFields(scenePath, (scene as SceneDocument).objects);
  if (manifest.version !== 'game-project/2') {
    if (Array.isArray(manifest.builtin_components) && manifest.builtin_components.includes('render:light-probes') && rendering?.lightProbes !== 'native-light-probes/1')
      throw new ProjectError('NATIVE_LIGHT_PROBES_SELECTION_REQUIRED','Light probe builtins require explicit native-light-probes/1 selection.');
    if (Array.isArray(manifest.builtin_components)) {
      if (manifest.builtin_components.includes('render:reflection-probes') && rendering?.localReflections !== 'native-reflection-probes/1') throw new ProjectError('NATIVE_REFLECTION_PROBES_SELECTION_REQUIRED','Reflection builtins require explicit selection.');
      if (manifest.builtin_components.some(t => ['render:camera-exposure','render:exposure-zone'].includes(String(t))) && rendering?.cameraExposure !== 'native-camera-exposure/1') throw new ProjectError('NATIVE_CAMERA_EXPOSURE_SELECTION_REQUIRED','Exposure builtins require explicit selection.');
    }
    const builtins = nativeBuiltinComponents(
      manifest.builtin_components,
      String(manifest.version),
      physicsSelection,
    );
    const custom = list(registry.components).map(record);
    if(custom.some(c=>NATIVE_CONTROLLER_COMPONENT_TYPES.includes(String(c.type))))
      throw new ProjectError('NATIVE_CONTROLLER_COMPONENT_INVALID','Project cannot override engine controller schemas.');
    // Preserve the animation contract's error when its now-discoverable reserved
    // type is shadowed by a project descriptor.
    if (custom.some((c) => c.type === 'animation:clock'))
      throw new ProjectError(
        'NATIVE_ANIMATION_INVALID',
        'Project registry cannot override the engine clock schema.',
      );
    const builtinIds = new Set(
      builtinComponentCapabilities(['core', '2d', '3d', 'ui']).flatMap((c) =>
        c.components.map((component) => component.type),
      ),
    );
    builtinIds.add(NATIVE_SELECTED_POINT_TYPE);
    builtinIds.add('render:light-probes');
    for (const type of ['render:reflection-probes','render:camera-exposure','render:exposure-zone']) builtinIds.add(type);
    if (custom.some((c) => builtinIds.has(String(c.type))))
      throw new ProjectError(
        'NATIVE_BUILTIN_CONFLICT',
        'Project registry cannot override builtin components.',
      );
    registry = { ...registry, components: [...builtins, ...custom] };
  } else if (manifest.builtin_components !== undefined) {
    throw new ProjectError(
      'NATIVE_PROJECT_FIELD_UNKNOWN',
      'builtin_components requires game-project/3.',
    );
  }
  if (manifest.version === 'game-project/4' || objectModel) {
    registry = {
      ...registry,
      schemaVersion: objectModel ? 'native-registry/2' : 'native-registry/1',
      prefabs: compileNativePrefabs(
        manifest.prefabs,
        read,
        objectModel,
        prefabSelection || playerFields?.size
          ? (prefab, path) => {
              admitPlayerFields(path,prefab.objects);
              if (!prefabSelection) return;
              const bodies = compileNativePhysicsPrefab(
                prefab,
                physicsSelection!,
              );
              if (bodies) physicalPrefabs[prefab.id] = bodies;
            }
          : undefined,
      ),
    };
  } else if (manifest.prefabs !== undefined) {
    throw new ProjectError(
      'NATIVE_PROJECT_FIELD_UNKNOWN',
      'prefabs requires game-project/4.',
    );
  }
  if (prefabSelection && Object.keys(physicalPrefabs).length === 0)
    throw new ProjectError(
      'NATIVE_PHYSICS_PREFAB_INVALID',
      'Selected physical prefab catalog is empty.',
    );
  const gameFlow = compileGameFlow(manifest.game_flow, manifest.persistence, systems);
  const saveEvolution = compileSaveEvolution(manifest.save_evolution, gameFlow, manifest.persistence, manifest.network);
  const sceneComposition = compileSceneComposition(manifest.scene_composition, manifest.version, registry.prefabs, manifest.persistence_regions);
  if (sceneComposition?.definitions.some(id => Object.hasOwn(physicalPrefabs,id)))
    throw new ProjectError('NATIVE_SCENE_PHYSICS_TEMPLATE_UNSUPPORTED','Physical templates require the physics lifecycle interface.');
  const behaviors = compileObjectBehaviors(manifest.behaviors, manifest.version, systems, registry.prefabs);
  const activity = compileNativeActivity(manifest.activity, manifest.version, objects, systems, behaviors);
  admitBehaviorEnvironment(behaviors, activity, manifest);
  const resources = prepareNativeResources(
    manifest.resource_catalog,
    manifest.version,
    read,
    (path, limit) => {
      const current = dependencyFingerprint(canonicalRoot, path, limit);
      const previous = files.get(path);
      if (
        previous &&
        (previous.hash !== current.hash || previous.target !== current.target)
      )
        throw new ProjectError(
          'NATIVE_PROJECT_CHANGED',
          `Loaded file changed: ${path}`,
        );
      files.set(path, current);
      return current;
    },
    resourceCost,
    resourceBudget.policy.limits.catalogSourceBytes,
  );
  validateLightProbeSelection(scene as SceneDocument, resources, rendering);
  validateReflectionProbeSelection(scene as SceneDocument, resources, rendering);
  validateCameraExposureSelection(scene as SceneDocument, rendering);
  const lightProbeCatalog = new Map(resources.map(resource => [resource.id, resource]));
  for (const resource of resources)
    if (resource.kind === 'light-probes')
      readNativeLightProbeResource(read(resource.projectPath, LIGHT_PROBES_LIMITS.fileBytes), lightProbeCatalog);
  for (const resource of resources) if (resource.kind === 'reflection-probes') readNativeReflectionProbeResource(read(resource.projectPath, REFLECTION_PROBES_LIMITS.fileBytes), lightProbeCatalog);
  const audio = audioSelection
    ? (audioSelection.version === 'native-scene-audio/4' ? compileNativeAudioV4 : audioSelection.version === 'native-scene-audio/3' ? compileNativeAudioV3 : audioSelection.version === 'native-scene-audio/2' ? compileNativeAudioV2 : compileNativeAudio)(
        JSON.parse(read(audioSelection.source, 1024 * 1024)),
        components,
        resources,
        readAudio,
        preparationCost,
      )
    : undefined;
  if (audio) registry = (audio.version === 'native-audio-controls/3' || audio.version === 'native-audio-controls/4') ? installAudioSchemaV3(registry) : audio.version === 'native-audio-controls/2' ? installAudioSchemaV2(registry) : installAudioSchema(registry);
  if (components.some(([, c]) =>
    (!audio && c.component_type === 'audio:voice') ||
    (audio?.version !== 'native-audio-controls/2' && audio?.version !== 'native-audio-controls/3' && audio?.version !== 'native-audio-controls/4' && ['audio:bus', 'audio:listener', 'audio:emitter'].includes(c.component_type))))
    throw new ProjectError(
      'NATIVE_AUDIO_INVALID',
      !audio && components.some(([, c]) => c.component_type === 'audio:voice')
        ? 'Voice components require their explicit supported audio selection.'
        : 'Audio components require their explicit supported audio selection.',
    );
  const compiledPhysics = compileNativeScenePhysics(
    scene as SceneDocument,
    physicsSelection,
  );
  const persistenceRegions = compileNativePersistenceRegions(manifest.persistence_regions,manifest.version,objects,Boolean(compiledPhysics?.physics && manifest.persistence));
  const physicsResidency = compileNativePhysicsResidency(manifest.physics_residency,manifest.version,compiledPhysics?.physics);
  const navigation = navigationSelection
    ? compileNativeNavigation(
        JSON.parse(read(navigationSelection.source, 1024 * 1024)),
        compiledPhysics?.physics,
        systems.map((system) => system.id),
        manifest.version,
        navigationSelection.version,
      )
    : undefined;
  if ((navigation?.version === 'native-navigation/2'||navigation?.version === 'native-navigation/3'||navigation?.version === 'native-navigation/4') && components.some(([,c]) => c.component_type === 'terrain:surface'))
    throw new ProjectError('NATIVE_NAVIGATION_SELECTION', 'Static regional navigation does not support deformable terrain.');
  let animation = animationSelection
    ? compileNativeAnimation(
        JSON.parse(read(animationSelection.source, 1024 * 1024)),
        components,
      )
    : undefined;
  if (animation) registry = installAnimationSchema(registry);
  else if (components.some(([, c]) => c.component_type === 'animation:clock'))
    throw new ProjectError(
      'NATIVE_ANIMATION_INVALID',
      'Clock components require animation selection.',
    );
  if (animation && animationSelection?.skins) {
    const skin = compileNativeAnimationSkins(
      JSON.parse(read(animationSelection.skins, 1024 * 1024)),
      animation,
      components,
      resources,
      read,
      resourceBudget.policy,
    );
    if (
      list(registry.components)
        .map(record)
        .some((c) => c.type === 'render:animation')
    )
      throw new ProjectError(
        'NATIVE_ANIMATION_INVALID',
        'Project cannot override engine skin schema.',
      );
    registry = {
      ...registry,
      components: [...list(registry.components), skin.schema],
    };
    components.push(...skin.components);
    for (const [key, value] of skin.components) {
      const target = (scene as SceneDocument).objects.find(
        (o) => o.id === key.object,
      )!;
      target.components.push({
        id: key.component,
        type: 'render:animation',
        enabled: true,
        data: value.value,
      });
    }
    animation = {
      ...animation,
      version: 'native-animation-clocks/2',
      skins: skin.components.map(([key, c]) => ({
        key,
        value: c.value as Record<string, string>,
      })),
    };
  }
  let controllerResources: Definition['controllerResources'];
  let controllerAttachments: Definition['controllerAttachments'];
  let attachmentOwned:NonNullable<NativeOpenCommand['engine_write_policy']>['components']=[];
  const pauseDomains=inspectGamePause(manifest.game_pause,systems,actions);
  if(animation && animationSelection?.controllers){
    const controlClocks=animation.bindings.filter(b=>pauseDomains?.outputs?.animations[b.id]==='control');
    const gameplayClocks={...animation,bindings:animation.bindings.filter(b=>!controlClocks.includes(b))};
    const prepared=prepareNativeControllerResources({controllerPath:animationSelection.controllers,controllerHash:animationSelection.controllerHash!,
      documentText:read(animationSelection.controllers,4*1024*1024),clocks:gameplayClocks,skins:components,resources,read,readBytes:readAudio,preparationCost});
    animation={...prepared.runtimeSource,skins:animation.skins} as unknown as NativeOpenCommand['animation'];
    registry=installNativeControllerComponents(registry,animation!,components,compiledPhysics?.physics);
    controllerResources=prepared.catalog;
    controllerAttachments=prepared.attachments;
    if(controllerAttachments)attachmentOwned=prepareNativeControllerAttachments(controllerAttachments,scene as SceneDocument,animation!,systems);
    animation={...animation!,bindings:[...animation!.bindings,...controlClocks]};
  }else if(components.some(([,c])=>NATIVE_CONTROLLER_COMPONENT_TYPES.includes(c.component_type)))
    throw new ProjectError('NATIVE_CONTROLLER_COMPONENT_INVALID','Controller state components require explicit selection /3.');
  const uiBackendIdentity = (uiSelection?.version === 'native-ui-catalog/5' || uiSelection?.version === 'native-ui-catalog/6') ? nativeUiBackendIdentityV2(backend) : undefined;
  const uiBackendValid = uiBackendIdentity === undefined ? undefined : cachedUiBackendValidator(backend, uiBackendIdentity);
  const ui = compileNativeUiCatalog(
    manifest.ui,
    (path, limit) => read(path, limit, true),
    actions,
    {catalog:resources,read:readAudio,backend,preparationCost},
  );
  if (ui?.stateDocuments)
    registry = installNativeUiStateSchema(
      registry,
      ui.stateDocuments,
      components,
    );
  if (rendering) {
    const imageOwners = preparationCost ? resourcePreparationOwners(resources.filter(r => r.kind === 'image'), r => (r.derivedHash ?? r.sourceHash) + (/\.png$/iu.test(r.projectPath) ? '/png' : '/jpeg')) : undefined;
    const imageSizes = new Map<string, readonly [number, number]>();
    let decodedSpriteBytes = 0;
    const inspectSprite = (asset: (typeof resources)[number]) => {
      const hash = asset.derivedHash ?? asset.sourceHash;
      const key =
        hash + (/\.png$/iu.test(asset.projectPath) ? '/png' : '/jpeg');
      const cached = imageSizes.get(key);
      if (cached) return cached;
      const bytes = readAudio(asset.projectPath, 64 * 1024 * 1024);
      if (createHash('sha256').update(bytes).digest('hex') !== hash)
        throw new ProjectError(
          'NATIVE_RESOURCE_HASH_MISMATCH',
          'Sprite image revision changed.',
        );
      const inspect = () => inspectNativeSpriteImage(bytes, asset.projectPath,imageInspectorExecutable,
        preparationCost?.player ? () => preparationCost.player!.select(asset, bytes.byteLength) : undefined);
      const size = preparationCost ? preparationCost.measure({ phase: 'sprite-image-inspection',
        inputPath: asset.projectPath, inputBytes: bytes.byteLength, references: imageOwners!.get(key)!,
      }, inspect, value => ({ outputBytes: value[0] * value[1] * 4, elementCount: value[0] * value[1] })) : inspect();
      decodedSpriteBytes += size[0] * size[1] * 4;
      if (decodedSpriteBytes > 256 * 1024 * 1024)
        throw new ProjectError(
          'NATIVE_RENDER_SPRITE_IMAGE_INVALID',
          'Decoded image catalog exceeds residency budget.',
        );
      imageSizes.set(key, size);
      return size;
    };
    if (
      (registry.components as Array<{ type: string }>).some(
        (c) => c.type === 'render:sprite2d',
      )
    )
      for (const asset of resources.filter((r) => r.kind === 'image'))
        inspectSprite(asset);
    validateNativeRenderSource(
      scene as SceneDocument,
      resources,
      rendering,
      inspectSprite,
    );
    registry = installNativeRenderSchema(registry, components, resources, renderingFeatures?.version==='rendering-mobile3d/3' || renderingFeatures?.version==='rendering-mobile3d/4' || renderingFeatures?.version==='rendering-mobile3d/5' || renderingFeatures?.version==='rendering-mobile3d/6');
  }
  if (ui?.version === 'native-ui-catalog/5' || ui?.version === 'native-ui-catalog/6')
    admitNativeUiCatalogV2(canonicalRoot,ui,actions,registry,resources,backend);
  if (uiBackendValid && !uiBackendValid())
    throw new ProjectError('NATIVE_UI_BACKEND_CHANGED','Installed UI backend changed during project admission.');
  if (hasProjectResourceBudget(canonicalRoot) !== resourceBudget.present)
    throw new ProjectError('NATIVE_PROJECT_CHANGED', 'Project resource budget changed during admission.');
  // Re-read the observed dependency set; never prepare a known mixed revision.
  const resourceGroups = resourceCost ? groupNativeResourceReferences(resources) : undefined;
  for (const [path, entry] of files) {
    const references = resourceGroups?.get(path);
    const current = references
      ? resourceCost!.measure(references, 'cold-revalidation', () => dependencyFingerprint(canonicalRoot, path, entry.limit))
      : dependencyFingerprint(canonicalRoot, path, entry.limit);
    if (current.target !== entry.target || current.hash !== entry.hash)
      throw new ProjectError(
        'NATIVE_PROJECT_CHANGED',
        `Loaded file changed: ${path}`,
      );
  }
  if (gameFlow && behaviors?.version==='native-object-behavior/3' && behaviors.templates.some(t=>t.system===gameFlow.system))
    throw new ProjectError('SDK_BEHAVIOR_PERMISSION','Scene replacement belongs to an ordinary manager system.');
  const gamePause = compileGamePause(manifest.game_pause,{systems,input_actions:actions,components,animation,audio,behaviors,game_flow:gameFlow},manifest);
  const projectRevision = createHash('sha256')
    .update(
      JSON.stringify([
        ...(manifest.version !== 'game-project/2'
          ? ['native-project-source-v2', registry]
          : ['native-project-source-v1']),
        [...files]
          .map(([path, entry]) => [path, overlay && path === scenePath ? sceneSourceSha256 : entry.hash])
          .sort(([a], [b]) => (a! < b! ? -1 : a! > b! ? 1 : 0)),
      ]),
    )
    .digest('hex');
  return {
    files,
    budgetFilePresent: resourceBudget.present,
    uiBackendValid,
    uiBackendIdentity,
    definition: {
      ...(saveEvolution ? {saveEvolution} : {}),
      ...(capabilities ? { capabilities } : {}),
      ...(renderingFeatures ? {renderingFeatures} : {}),
      ...(network ? {network} : {}),
      resourceBudget: resourceBudget.policy,
      ...(controllerResources ? {controllerResources} : {}),
      ...(controllerAttachments ? {controllerAttachments} : {}),
      ...(rendering ? { rendering } : {}),
      ...(ui ? { ui } : {}),
      resources,
      scenePath,
      scene: scene as SceneDocument,
      sceneSource: {
        format: 'native-scene-source/1',
        sceneId: (scene as SceneDocument).id,
        path: scenePath,
        sourceSha256: sceneSourceSha256,
      },
      command: {
        ...(tickWatchdog ? { tick_watchdog: tickWatchdog } : {}),
        ...(gameFlow ? { game_flow: gameFlow } : {}),
        ...(gamePause ? { game_pause: gamePause } : {}),
        ...(sceneComposition ? { scene_composition: sceneComposition } : {}),
        ...(behaviors ? { behaviors } : {}),
        ...(activity ? { activity } : {}),
        ...(persistenceRegions ? { persistence_regions: persistenceRegions } : {}),
        ...(physicsResidency ? { physics_residency: physicsResidency } : {}),
        ...compiledPhysics,
        ...(attachmentOwned.length ? {engine_write_policy:{version:'native-engine-write-policy/2' as const,
          components:[...(compiledPhysics?.engine_write_policy.components??[]),...attachmentOwned],
          component_types:compiledPhysics?.engine_write_policy.component_types??[]}} : {}),
        ...(navigation ? { navigation } : {}),
        ...(animation ? { animation } : {}),
        ...(audio ? { audio } : {}),
        ...(prefabSelection
          ? {
              physics_prefabs: {
                version: prefabSelection,
                catalog: {
                  dimension: physicsSelection!.dimension,
                  prefabs: physicalPrefabs,
                },
              },
            }
          : {}),
        ...(manifest.persistence !== undefined
          ? {
              persistence:
                manifest.persistence as NativeOpenCommand['persistence'],
            }
          : {}),
        ...(manifest.version === 'game-project/6'
          ? { spatial: 'shape2d-snapshot/2' as const }
          : {}),
        ...(manifest.version === 'game-project/7'
          ? { spatial: 'bounds3d-snapshot/1' as const }
          : {}),
        ...(manifest.version === 'game-project/8'
          ? { spatial: 'mixed-spatial-snapshots/1' as const }
          : {}),
        ...((manifest.version === 'game-project/9' || manifest.version === 'game-project/10')
          ? {
              spatial:
                scene.space === 'mixed'
                  ? ('mixed-spatial-snapshots/1' as const)
                  : scene.space === '3d'
                    ? ('bounds3d-snapshot/1' as const)
                    : ('shape2d-snapshot/2' as const),
            }
          : {}),
        ...(objectModel
          ? {
              object_states: Object.fromEntries(
                (scene.objects as SceneDocument['objects']).map((o) => [
                  o.id,
                  {
                    name: o.name,
                    parent: o.parentId,
                    enabled: o.enabled,
                    visible: o.visible !== false,
                    order: o.order,
                  },
                ]),
              ),
            }
          : {}),
        op: 'open',
        input_actions: actions,
        project_revision: projectRevision,
        registry,
        objects,
        components,
        modules,
        systems,
        seed: Number(manifest.seed),
      },
    },
  };
}

/** Public preparation preserves independently mutable results. */
export function prepareNativeProjectDefinition(
  root: string,
  manifestPath = 'scripts/runtime.json',
  /** Trusted host backend; never read from a project manifest or SDK request. */
  backend?: NativeUiCompilerBackendV2,
  resourceCost?: NativeResourceCostObserver,
  preparationCost?: NativeResourcePreparationCostObserver,
): Definition {
  return loadDefinition(root, manifestPath,backend,resourceCost,preparationCost).definition;
}

/** Uncached source preparation for a retained editor owner. No live world or source writes. */
export function prepareNativeProjectSourceDefinition(
  root: string,
  manifestPath: string,
  overlay?: NativeSceneSourceOverlay,
  backend?: NativeUiCompilerBackendV2,
  requirePlayerFields = false,
) {
  const canonicalRoot = realpathSync(root);
  const loaded = loadDefinition(canonicalRoot, manifestPath, backend, undefined, undefined, overlay, requirePlayerFields);
  const dependencies = [...loaded.files].map(([path, entry]) =>
    Object.freeze({ path, sha256: entry.hash, limit: entry.limit }),
  ).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  return {
    definition: loaded.definition,
    backendIdentity: loaded.uiBackendIdentity,
    dependencies: Object.freeze(dependencies),
    assertCurrent() {
      if (hasProjectResourceBudget(canonicalRoot) !== loaded.budgetFilePresent)
        throw new ProjectError('NATIVE_PROJECT_CHANGED', 'Project resource budget changed during admission.');
      if (loaded.uiBackendValid && !loaded.uiBackendValid())
        throw new ProjectError('NATIVE_UI_BACKEND_CHANGED', 'Installed UI backend changed during editor admission.');
      for (const [path, previous] of loaded.files) {
        const current = dependencyFingerprint(canonicalRoot, path, previous.limit);
        if (current.target !== previous.target || current.hash !== previous.hash)
          throw new ProjectError('NATIVE_PROJECT_CHANGED', `Loaded file changed: ${path}`);
      }
    },
  };
}

/** Trusted session composition only. Cached values are recursively frozen. */
export function prepareNativeSessionDefinition(
  root: string,
  manifestPath = 'scripts/runtime.json',
  componentObservation?:
    | 'presentation-components/1'
    | 'presentation-components/2'
    | 'presentation-components/3'
    | 'presentation-components/4'
    | 'presentation-audio2-components/1',
  backend?: NativeUiCompilerBackendV2,
  resourceCost?: NativeResourceCostObserver,
  preparationCost?: NativeResourcePreparationCostObserver,
): SessionDefinition {
  const canonicalRoot = realpathSync(root);
  const key = JSON.stringify([
    canonicalRoot,
    manifestPath,
    componentObservation,
    backend,
  ]);
  return definitions.get(key, () => {
    const loaded = loadDefinition(canonicalRoot, manifestPath,backend,resourceCost,preparationCost);
    const files = loaded.files;
    return {
      value: {
        ...loaded.definition,
        preparedOpen: prepareNativeRequest({
          ...loaded.definition.command,
          ...(componentObservation
            ? { component_observation: componentObservation }
            : {}),
        }),
      },
      metadataBytes: [...files].reduce(
        (sum, [path, d]) =>
          sum + 256 + 2 * (path.length + d.target.length + d.hash.length),
        0,
      ),
      valid: cachedDefinitionValidator(canonicalRoot, files, loaded.definition.resources, loaded.uiBackendValid, loaded.budgetFilePresent),
    };
  }, resourceCost);
}

export function prepareNativeProject(
  root: string,
  manifestPath = 'scripts/runtime.json',
): NativeOpenCommand {
  return prepareNativeProjectDefinition(root, manifestPath).command;
}
