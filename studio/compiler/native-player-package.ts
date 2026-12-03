import {validateDeviceBindings} from './native-device-bindings.ts';
import type { NativeUiCompilerBackendV2 } from './native-ui-backend-v2.ts';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { prepareNativeProjectSourceDefinition, type NativeSceneSourceOverlay } from './native-project-loader.ts';
import { ProjectError } from '../contracts/project.ts';
import { readNativeSceneCatalog } from './native-scene-catalog.ts';
import { nativeAnimationDeliveryClosure } from './native-animation-delivery.ts';
import { nativeUiDelivery } from './native-ui-delivery.ts';
import { parseNativeSceneSourceIndex, type NativeSceneSourceEntry } from './native-scene-source-index.ts';
import { resourceBudgetDefaults } from '../contracts/resource-budget.ts';

type Definition = ReturnType<typeof prepareNativeProjectSourceDefinition>['definition'];
function sourceEntry(selection: string | null, definition: Definition): NativeSceneSourceEntry {
  const source = definition.sceneSource;
  if (source.format !== 'native-scene-source/1')
    throw new ProjectError('NATIVE_SCENE_SOURCE_INVALID', 'Unsupported admitted scene source.');
  return { selection, sceneId: source.sceneId, path: source.path, sourceSha256: source.sourceSha256 };
}
const r16 = (definition: Definition) => Boolean(definition.network) || Boolean(definition.renderingFeatures) || (definition.ui?.version === 'native-ui-catalog/5' || definition.ui?.version === 'native-ui-catalog/6') || definition.command.audio?.version === 'native-audio-controls/2' || (definition.command.audio?.version === 'native-audio-controls/3' || definition.command.audio?.version === 'native-audio-controls/4');
function bundle(root: string, definition: Definition) {
  const full=definition.command.animation?.version==='native-animation-clocks/7';
  if(full!==Boolean(definition.controllerResources)||full&&!definition.rendering)
    throw new ProjectError('NATIVE_CONTROLLER_PLAYER_SELECTION_REQUIRED','Full controller delivery requires its exact source, resources and rendering selection.');
  return {
    version: r16(definition) ? 'native-player/15' : full ? 'native-player/13' : definition.rendering ? 'native-player/11' : definition.resources.some((r) => r.kind === 'image')
      ? 'native-player/9'
      : definition.ui
        ? 'native-player/7'
        : definition.resources.some((r) => r.kind === 'audio')
          ? 'native-player/5'
          : definition.resources.length
            ? 'native-player/3'
            : 'native-player/2',
    program: definition.command,
    ...(definition.saveEvolution ? {save_evolution:definition.saveEvolution} : {}),
    ...(definition.capabilities ? { capabilities: definition.capabilities } : {}),
    ...(definition.renderingFeatures ? {rendering_features:definition.renderingFeatures} : {}),
    ...(definition.network ? {network:definition.network} : {}),
    ...(full ? {controller:{version:definition.controllerAttachments?'native-controller-player/2':'native-controller-player/1',catalog:definition.controllerResources,
      ...(definition.controllerAttachments?{attachments:definition.controllerAttachments}:{})}} : {}),
    ...(definition.rendering ? { rendering: definition.rendering } : {}),
    ...(definition.ui ? { ui: nativeUiDelivery(root, definition.ui) } : {}),
    ...(definition.resources.length ? { resources: definition.resources } : {}),
  };
}

/** One fully admitted initial scene; shares the ordinary Player bundle without catalog execution. */
export function compileNativeSceneSource(
  root: string,
  manifestPath: string,
  overlay: NativeSceneSourceOverlay | undefined,
  validatePresentation: (definition: Definition) => void,
  backend?: NativeUiCompilerBackendV2,
) {
  const prepared = prepareNativeProjectSourceDefinition(root, manifestPath, overlay, backend);
  const definition = prepared.definition;
  validatePresentation(definition);
  const native = {
    ...bundle(root, definition),
    source_index: parseNativeSceneSourceIndex({
      format: 'native-scene-source-index/1',
      entries: [sourceEntry(null, definition)],
    }),
  };
  // UI delivery reads the exact admitted documents again; include its completion
  // in the same source window rather than publishing a mixed revision.
  prepared.assertCurrent();
  return {
    scene: definition.scene,
    runtime: { native, resourceBudget: definition.resourceBudget ?? resourceBudgetDefaults() },
    dependencies: prepared.dependencies,
    backendIdentity: prepared.backendIdentity,
    assertCurrent: () => prepared.assertCurrent(),
  };
}

/** Build-time only: the Player consumes compiled code directly, without Node. */
export function compileNativePlayerPackage(
  root: string,
  project: { id: string; name: string; version: string },
  entryScene: string,
  engineVersion: string,
  validatePresentation: (definition: Definition) => void,
  backend?: NativeUiCompilerBackendV2,
  allowCatalogEntry = false,
) {
  const sourceGuards = new Map<string, ReturnType<typeof prepareNativeProjectSourceDefinition>>();
  let budgetIdentity: string | undefined;
  let saveIdentity: string | undefined;
  const prepare = (manifest = 'scripts/runtime.json') => {
    const prepared = sourceGuards.get(manifest) ?? prepareNativeProjectSourceDefinition(root, manifest, undefined, backend, true);
    const policy = JSON.stringify(prepared.definition.resourceBudget ?? resourceBudgetDefaults());
    if (budgetIdentity !== undefined && policy !== budgetIdentity)
      throw new ProjectError('NATIVE_PROJECT_CHANGED', 'Project resource budget differs across compiled scenes.');
    budgetIdentity = policy;
    const save = JSON.stringify(prepared.definition.saveEvolution ?? null);
    if (saveIdentity!==undefined && save!==saveIdentity)
      throw new ProjectError('NATIVE_SAVE_EVOLUTION_PROJECT_CONFLICT','Save evolution declaration must agree across every compiled scene.');
    saveIdentity=save;
    sourceGuards.set(manifest, prepared);
    return prepared.definition;
  };
  let definition = prepare();
  const catalogPath = join(root, 'scripts/scenes.json');
  const catalog = existsSync(catalogPath) ? readNativeSceneCatalog(root) : new Map<string, string>();
  const preparedCatalog = new Map<string, Definition>();
  if (definition.scenePath !== entryScene && allowCatalogEntry) {
    for (const [id, manifest] of catalog)
      preparedCatalog.set(id, prepare(manifest));
    const matches = [...preparedCatalog.values()].filter(d => d.scenePath === entryScene);
    if (matches.length !== 1)
      throw new ProjectError('NATIVE_PREVIEW_SCENE_SELECTION', 'Preview scene must match exactly one admitted catalog entry.');
    definition = matches[0]!;
  }
  if (definition.scenePath !== entryScene)
    throw new ProjectError(
      'NATIVE_PLAYER_SCENE_CONFLICT',
      'Player entry scene differs from native manifest.',
    );
  validatePresentation(definition);
  const definitions = [definition];
  const sourceEntries = [sourceEntry(null, definition)];
  const sceneCatalog: Record<
    string,
    { native: ReturnType<typeof bundle>; scene: Definition['scene'] }
  > = {};
  const entryBundle = bundle(root, definition);
  let compiledBytes =
    Buffer.byteLength(JSON.stringify(entryBundle)) +
    Buffer.byteLength(',"scene_catalog":{}');
  if (compiledBytes > 64 * 1024 * 1024)
    throw new ProjectError(
      'NATIVE_SCENE_CATALOG_LIMIT',
      'Compiled entry exceeds 64 MiB.',
    );
  if (catalog.size) {
    for (const [id, manifest] of catalog) {
      const target = preparedCatalog.get(id) ?? prepare(manifest);
      validatePresentation(target);
      const entry = { native: bundle(root, target), scene: target.scene };
      compiledBytes +=
        Buffer.byteLength(JSON.stringify(entry)) +
        Buffer.byteLength(JSON.stringify(id)) +
        (definitions.length === 1 ? 1 : 2);
      if (compiledBytes > 64 * 1024 * 1024)
        throw new ProjectError(
          'NATIVE_SCENE_CATALOG_LIMIT',
          'Compiled scenes exceed 64 MiB.',
        );
      sceneCatalog[id] = entry;
      definitions.push(target);
      sourceEntries.push(sourceEntry(id, target));
    }
  }
  sourceEntries.sort((a, b) => a.selection === b.selection ? 0 : a.selection === null ? -1 : b.selection === null ? 1 : a.selection < b.selection ? -1 : 1);
  const sourceIndex = parseNativeSceneSourceIndex({ format: 'native-scene-source-index/1', entries: sourceEntries });
  compiledBytes += Buffer.byteLength(',"source_index":') + Buffer.byteLength(JSON.stringify(sourceIndex));
  if (compiledBytes > 64 * 1024 * 1024)
    throw new ProjectError('NATIVE_SCENE_SOURCE_BUDGET', 'Scene sources exceed the compiled native budget.');
  if (definitions.some(r16) && definitions.some(d=>!r16(d)))
    throw new ProjectError('NATIVE_SCENE_CATALOG_VERSION','Every Project10 scene must select catalog5 and/or audio2.');
  const resources = new Map<string, Definition['resources'][number]>();
  if (definitions.some(d => d.rendering) && definitions.some(d => !d.rendering))
    throw new ProjectError('NATIVE_RENDER_SELECTION_INVALID', 'Selected rendering catalogs require explicit selection in every scene.');
  for (const target of definitions) {
    for (const resource of target.resources) {
      const prior = resources.get(resource.id);
      if (
        prior &&
        (prior.kind !== resource.kind ||
          prior.projectPath !== resource.projectPath ||
          prior.sourceHash !== resource.sourceHash ||
          prior.derivedHash !== resource.derivedHash)
      )
        throw new ProjectError('NATIVE_SCENE_RESOURCE_CONFLICT', resource.id);
      resources.set(resource.id, resource);
    }
  }
  const catalogLimit = definition.resourceBudget?.limits.catalogSourceBytes;
  if (catalogLimit !== undefined && definitions.length > 1) {
    let bytes = 0;
    for (const path of new Set([...resources.values()].map(resource => resource.projectPath))) {
      bytes += statSync(join(root, path)).size;
      if (bytes > catalogLimit)
        throw new ProjectError('NATIVE_RESOURCE_PROJECT_BUDGET', 'Published scene catalogs exceed the project capacity.', { path, bytes, catalogLimit });
    }
  }
  if (definitions.some(d => d.command.tick_watchdog?.maxTickMs !== definition.command.tick_watchdog?.maxTickMs))
    throw new ProjectError('NATIVE_TICK_WATCHDOG_PROJECT_CONFLICT', 'All scenes in a project must select the same Tick watchdog.');
  if(definitions.some(d=>JSON.stringify(d.renderingFeatures)!==JSON.stringify(definition.renderingFeatures)))throw new ProjectError('RENDER_FEATURE_PROJECT_CONFLICT','All scenes must share one cold rendering feature request.');
  if(definitions.some(d=>JSON.stringify(d.network)!==JSON.stringify(definition.network)))throw new ProjectError('NETWORK_PROJECT_CONFLICT','All scenes must share one explicit networking definition.');
  const declaredActions = new Set(
    definitions.flatMap((d) => Object.keys(d.command.input_actions)),
  );
  const settings = JSON.parse(
    readFileSync(join(root, 'settings/project.json'), 'utf8'),
  ) as { tickRate?: number };
  if ((settings.tickRate ?? 60) !== 60)
    throw new ProjectError(
      'NATIVE_PLAYER_TICK_RATE',
      'Native SDK v2 currently requires 60Hz.',
    );
  const bindings = JSON.parse(
    readFileSync(join(root, 'input/actions.json'), 'utf8'),
  ) as { actions: Array<{ id: string; bindings: string[] }> };
  if (
    !Array.isArray(bindings.actions) ||
    bindings.actions.some(
      (a) =>
        typeof a.id !== 'string' ||
        !Array.isArray(a.bindings) ||
        a.bindings.some((b) => typeof b !== 'string') ||
        !declaredActions.has(a.id),
    )
  )
    throw new ProjectError(
      'NATIVE_PLAYER_INPUT_DECLARATION',
      'Input bindings must reference declared native actions.',
    );
  const animationClosure = nativeAnimationDeliveryClosure(root, definitions);
  validateDeviceBindings(bindings.actions,definitions.map(d=>d.command.input_actions));
  const fontFiles=new Map<string,{path:string;sha256:string;bytes:number}>();
  for(const d of definitions){const f=d.ui?.resourcesV2?.font;if(f && 'fonts' in f)for(const face of f.fonts){
    const old=fontFiles.get(face.path);if(old&&(old.sha256!==face.sha256||old.bytes!==face.bytes))throw new ProjectError('TEXT_FONT_CHANGED',face.path);
    fontFiles.set(face.path,{path:face.path,sha256:face.sha256,bytes:face.bytes});
  }}
  const fontClosure={version:'text-font-closure/1' as const,files:[...fontFiles.values()].sort((a,b)=>a.path.localeCompare(b.path))};
  const reachability = {
    scenes: [...new Set(definitions.map((d) => d.scenePath))].sort(),
    prefabs: [],
    scripts: [
      ...new Set(
        definitions.flatMap((d) => d.command.modules.map((m) => m.source)),
      ),
    ].sort(),
    assets: [
      ...new Set([
        ...[...resources.values()].map((r) => r.projectPath),
        ...animationClosure.files.map((f) => f.path),
        ...fontClosure.files.map(f=>f.path),
      ]),
    ].sort(),
    orphanedAssets: [],
  };
  // Every scene and its capacity were admitted as one source revision. UI and
  // delivery preparation must not leave a known mixed project at publication.
  for (const prepared of sourceGuards.values()) {
    if (JSON.stringify(prepared.definition.resourceBudget ?? resourceBudgetDefaults()) !== budgetIdentity)
      throw new ProjectError('NATIVE_PROJECT_CHANGED', 'Prepared resource policy changed during package assembly.');
    prepared.assertCurrent();
  }
  return {
    animationClosure,
    ...(fontClosure.files.length ? {fontClosure} : {}),
    resources: [...resources.values()],
    scene: definition.scene,
    scenes: definitions.map((d) => d.scene),
    reachability,
    payload: {
      schemaVersion: '3.1.0',
      sdkVersion: 'game-sdk/2',
      kind: 'ai-game-studio/player-package',
      engineVersion,
      project,
      scene: definition.scene,
      runtime: {
        tickRate: 60,
        resourceBudget: definition.resourceBudget ?? resourceBudgetDefaults(),
        memoryBytes: 256 * 1024 * 1024,
        stackBytes: 1024 * 1024,
        native: {
          ...entryBundle,
          source_index: sourceIndex,
          ...(Object.keys(sceneCatalog).length
            ? {
                version: r16(definition) ? 'native-player/16' : definitions.some(d=>d.controllerResources) ? 'native-player/14' : definition.rendering ? 'native-player/12' : definitions.some((d) =>
                  d.resources.some((r) => r.kind === 'image'),
                )
                  ? 'native-player/10'
                  : definitions.some((d) => d.ui)
                    ? 'native-player/8'
                    : definitions.some((d) =>
                          d.resources.some((r) => r.kind === 'audio'),
                        )
                      ? 'native-player/6'
                      : 'native-player/4',
                scene_catalog: sceneCatalog,
              }
            : {}),
        },
      },
      inputActions: bindings.actions.map((a) => ({
        id: a.id,
        keys: a.bindings,
      })),
      audioBuses: [],
      reachability,
    },
  };
}
