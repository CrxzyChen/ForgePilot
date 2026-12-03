import { existsSync, readdirSync } from 'node:fs';
import {
  SceneRuntimeSources as Sources,
  SCENE_RUNTIME_METADATA_FILE_BYTES as FILE_LIMIT,
  sameRuntimeSource,
} from './scene-runtime-sources.ts';
import { join } from 'node:path';
import { ProjectError } from '../contracts/project.ts';
import { validateNativeSceneCatalog } from '../compiler/native-scene-catalog.ts';
import { resolveWorkspacePath } from '../compiler/project-path.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { inspectGameRuntimeSelection } from '../capabilities/runtime-support.ts';
import type { AuthoringMutation } from './scene-authoring-service.ts';
import { formatAuthoringJson as json } from './authoring-json.ts';
import {
  registeredModuleSources,
  planRuntimeModuleMove,
  moveScriptComponentBindings,
} from './runtime-module-move.ts';

const ENTRY = 'scripts/runtime.json',
  CATALOG = 'scripts/scenes.json';
export type SceneRuntimeCopy = {
  version: 'native-scene-source/1';
  sceneId: string;
  manifest: string;
};
const fail = (code: string, message: string): never => {
  throw new ProjectError(code, message);
};
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : fail('SCENE_RUNTIME_SOURCE_INVALID', '场景运行配置必须是对象。');
export function parseSceneRuntimeCopy(
  root: string,
  value: unknown,
): SceneRuntimeCopy {
  const v = record(value);
  if (
    Object.keys(v).length !== 3 ||
    v.version !== 'native-scene-source/1' ||
    typeof v.sceneId !== 'string' ||
    typeof v.manifest !== 'string'
  )
    fail(
      'SCENE_RUNTIME_SELECTION_INVALID',
      '请选择明确的场景运行复制合同、语义ID及清单路径。',
    );
  const id = v.sceneId as string,
    path = v.manifest as string;
  if (
    path.length > 256 ||
    !path.startsWith('scripts/') ||
    !path.endsWith('.json') ||
    [ENTRY, CATALOG].includes(path)
  )
    fail(
      'SCENE_RUNTIME_SELECTION_INVALID',
      '新运行清单须为scripts内独立JSON文件。',
    );
  assertModelTransactionPaths(root, [path]);
  validateNativeSceneCatalog(root, {
    version: 'native-scene-catalog/1',
    scenes: { [id]: { manifest: path } },
  });
  return { version: 'native-scene-source/1', sceneId: id, manifest: path };
}

export function copyRuntimeScene(
  root: string,
  sourceScene: string,
  sourceId: string,
  sourceText: string,
  targetScene: string,
  selection: SceneRuntimeCopy,
  mutation: AuthoringMutation,
): AuthoringMutation {
  if (selection.sceneId === sourceId)
    fail('SCENE_RUNTIME_ID_EXISTS', '新运行场景须具有独立身份。');
  if (selection.manifest === targetScene)
    fail('SCENE_RUNTIME_SELECTION_INVALID', '场景与运行清单必须使用不同路径。');
  const sources = new Sources(root);
  const linked = sources.linked(sourceScene);
  if (linked.length !== 1)
    fail(
      'SCENE_RUNTIME_SOURCE_AMBIGUOUS',
      '当前场景须恰好关联一份运行清单；请先整理源配置。',
    );
  const [sourcePath, source] = linked[0]!;
  const support = inspectGameRuntimeSelection(root, source.source);
  if (support.problem) fail('SCENE_RUNTIME_SOURCE_INVALID', support.problem);
  if (existsSync(resolveWorkspacePath(root, selection.manifest)))
    fail('WORKSPACE_FILE_EXISTS', '新运行清单已存在。');
  const catalog = Object.fromEntries(
    [...sources.catalog].map(([id, path]) => [id, { manifest: path }]),
  );
  if (![...sources.catalog.values()].includes(sourcePath)) {
    if (Object.hasOwn(catalog, sourceId))
      fail(
        'SCENE_RUNTIME_SOURCE_AMBIGUOUS',
        '当前场景身份已关联另一份运行配置。',
      );
    catalog[sourceId] = { manifest: sourcePath };
  }
  if (Object.hasOwn(catalog, selection.sceneId))
    fail('SCENE_RUNTIME_ID_EXISTS', '场景运行身份已存在。');
  catalog[selection.sceneId] = { manifest: selection.manifest };
  const next = { version: 'native-scene-catalog/1' as const, scenes: catalog };
  validateNativeSceneCatalog(root, next);
  const runtime = json({ ...source.value, scene: targetScene }, source.source),
    catalogText = json(next, sources.documents.get(CATALOG)?.source);
  if (
    Buffer.byteLength(runtime) > FILE_LIMIT ||
    Buffer.byteLength(catalogText) > FILE_LIMIT
  )
    fail('SCENE_RUNTIME_SOURCE_LIMIT', '新运行配置超过预算。');
  // The source scene participates in optimistic concurrency without becoming a second definition.
  sources.documents.set(sourceScene, { source: sourceText, value: {} });
  return sources.finish(
    mutation,
    new Map([
      [selection.manifest, runtime],
      [CATALOG, catalogText],
    ]),
  );
}

export function renameRuntimeScene(
  root: string,
  from: string,
  to: string,
  mutation: AuthoringMutation,
): AuthoringMutation {
  return renameScene(new Sources(root), from, to, mutation);
}

function renameScene(
  sources: Sources,
  from: string,
  to: string,
  mutation: AuthoringMutation,
): AuthoringMutation {
  const root = sources.root;
  const changes = new Map<string, string | null>();
  const project = sources.read('project.aigame.json'),
    entry = record(project.value.entry);
  if (sameRuntimeSource(root, from, entry.scene))
    changes.set(
      'project.aigame.json',
      json(
        { ...project.value, entry: { ...entry, scene: to } },
        project.source,
      ),
    );
  for (const [path, doc] of sources.linked(from))
    changes.set(path, json({ ...doc.value, scene: to }, doc.source));
  const settings = 'settings/project.json';
  if (existsSync(join(root, settings))) {
    const doc = sources.read(settings);
    if (sameRuntimeSource(root, from, doc.value.startupScene))
      changes.set(
        settings,
        json({ ...doc.value, startupScene: to }, doc.source),
      );
  }
  const directory = join(root, 'build');
  if (existsSync(directory))
    for (const name of readdirSync(directory).sort())
      if (name.toLowerCase().endsWith('.json')) {
        const path = `build/${name}`,
          doc = sources.read(path);
        if (sameRuntimeSource(root, from, doc.value.entry))
          changes.set(path, json({ ...doc.value, entry: to }, doc.source));
      }
  return sources.finish(mutation, changes);
}

function assertMovableSource(sources: Sources, path: string): void {
  if (
    [
      'project.aigame.json',
      'input/actions.json',
      'assets/asset-manifest.json',
      ENTRY,
      CATALOG,
      ...sources.manifests.keys(),
    ].some((required) => sameRuntimeSource(sources.root, path, required))
  )
    fail(
      'SCENE_RUNTIME_SOURCE_REFERENCED',
      '该清单是工作区或运行入口的固定依赖，不能直接移动或删除。',
    );
}

/** File-tree moves share the typed relation owner, while retaining the original file bytes. */
export function prepareSceneFileMove(
  root: string,
  from: string,
  to: string,
  bytes: Buffer,
): AuthoringMutation | null {
  const sources = new Sources(root);
  assertMovableSource(sources, from);
  const modules = registeredModuleSources(sources, (p) =>
    sameRuntimeSource(root, from, p),
  );
  if (
    !modules.length &&
    !sources.linked(from).length &&
    !/\.(game|scene|ui)\.json$/u.test(from)
  )
    return null;
  const source = bytes.toString('utf8');
  if (!Buffer.from(source, 'utf8').equals(bytes))
    fail(
      'WORKSPACE_FILE_NOT_TEXT',
      '已登记的源文件必须使用有效的 UTF-8 编码。',
    );
  const mutation = {
    label: `移动 ${from} → ${to}`,
    message: `已移动到 ${to}`,
    before: [
      { path: from, content: source },
      { path: to, content: null },
    ],
    after: [
      { path: from, content: null },
      { path: to, content: source },
    ],
  };
  if (modules.length) {
    const changes = planRuntimeModuleMove(root, modules, to);
    moveScriptComponentBindings(sources, from, to, mutation);
    return sources.finish(mutation, changes);
  }
  return renameScene(sources, from, to, mutation);
}

export function assertRuntimeSourceTrash(root: string, path: string): void {
  const sources = new Sources(root);
  assertMovableSource(sources, path);
  if (
    registeredModuleSources(sources, (p) => sameRuntimeSource(root, path, p))
      .length
  )
    fail(
      'RUNTIME_MODULE_REFERENCED',
      '玩法脚本仍登记在运行清单中，请先移除模块及其引用。',
    );
  if (sources.linked(path).length)
    fail(
      'SCENE_RUNTIME_REFERENCED',
      '场景仍被运行清单引用；请先编辑运行源并移除依赖。',
    );
}
export function assertSceneRuntimeUnreferenced(
  root: string,
  scene: string,
): void {
  const sources = new Sources(root);
  if (sources.linked(scene).length)
    fail(
      'SCENE_RUNTIME_REFERENCED',
      '场景仍被运行清单引用；请先编辑运行源并移除依赖。',
    );
}
export function assertSceneRuntimeStartup(root: string, scene: string): void {
  if (!existsSync(join(root, CATALOG))) return;
  const sources = new Sources(root);
  if (sources.manifests.get(ENTRY)?.value.scene !== scene)
    fail(
      'SCENE_RUNTIME_STARTUP_REQUIRES_SOURCE_EDIT',
      '项目已有独立场景运行目录；请显式编辑入口配置，避免覆盖该场景的脚本、行为和暂停合同。',
    );
}
