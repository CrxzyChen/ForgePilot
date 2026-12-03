import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { getInstalledTypeScript } from '../compiler/installed-typescript.ts';
import { resolveNativeModuleImport } from '../compiler/native-module-imports.ts';
import { resolveWorkspacePath } from '../compiler/project-path.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { ProjectError } from '../contracts/project.ts';
import { formatAuthoringJson } from './authoring-json.ts';
import {
  sameRuntimeSource,
  type SceneRuntimeSources,
} from './scene-runtime-sources.ts';
import type { SceneDocument } from '../contracts/scene-documents.ts';
import type { AuthoringMutation } from './scene-authoring-service.ts';

type Module = { id: string; source: string };
type Selection = {
  path: string;
  source: string;
  manifest: Record<string, unknown>;
  modules: Module[];
  previous: string;
};

export function registeredModuleSources(
  sources: SceneRuntimeSources,
  matches: (path: string) => boolean,
): Selection[] {
  const selections: Selection[] = [];
  for (const [path, doc] of sources.manifests) {
    const modules = doc.value.modules;
    if (!Array.isArray(modules)) continue;
    const matching = new Set<string>(
      modules
        .filter((m) => typeof m?.source === 'string' && matches(m.source))
        .map((m) => m.source),
    );
    if (matching.size > 1)
      throw new ProjectError(
        'RUNTIME_MODULE_SOURCE_AMBIGUOUS',
        `同一文件在 ${path} 中使用多个路径，请先统一模块登记。`,
      );
    const previous = matching.values().next().value;
    if (previous)
      selections.push({
        path,
        source: doc.source,
        manifest: doc.value,
        modules,
        previous,
      });
  }
  return selections;
}

function importsForMove(path: string, source: string): Set<string> {
  const imports = new Set<string>();
  // Preserve authoring-time type imports as well as runtime module resolution.
  // A computed CommonJS/ES module name requires an explicit source edit.
  const ts = getInstalledTypeScript();
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.ES2022, true);
  function visit(node: import('typescript').Node): void {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteralLike(node.moduleSpecifier)
    )
      imports.add(node.moduleSpecifier.text);
    if (
      ts.isExternalModuleReference(node) &&
      ts.isStringLiteralLike(node.expression)
    )
      imports.add(node.expression.text);
    if (
      node.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node) && node.text === 'require')
    ) {
      const parent = node.parent;
      if (
        ts.isCallExpression(parent) &&
        parent.expression === node &&
        parent.arguments.length === 1 &&
        ts.isStringLiteralLike(parent.arguments[0]!)
      )
        imports.add(parent.arguments[0]!.text);
      else if (!(ts.isPropertyAccessExpression(parent) && parent.name === node))
        throw new ProjectError(
          'RUNTIME_MODULE_MOVE_IMPORT',
          `${path} 含动态模块引用，请显式调整模块及其引用。`,
        );
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return imports;
}

export function planRuntimeModuleMove(
  root: string,
  selections: Selection[],
  to: string,
): Map<string, string> {
  assertModelTransactionPaths(root, [to]);
  const changes = new Map<string, string>();
  const dependencies = new Map<
    string,
    { bytes: number; imports: Set<string> }
  >();
  for (const { path, source, manifest, modules, previous } of selections) {
    if (
      Buffer.byteLength(to) > 4096 ||
      /[?#]/u.test(to) ||
      extname(to) !== extname(previous)
    )
      throw new ProjectError(
        'RUNTIME_MODULE_MOVE_PATH',
        '请保留脚本扩展名，并使用有效的模块路径。',
      );
    const original = new Set(modules.map((m) => m.source));
    if (original.has(to))
      throw new ProjectError(
        'RUNTIME_MODULE_SOURCE_AMBIGUOUS',
        `目标已登记在 ${path}。`,
      );
    const moved = (p: string) => (p === previous ? to : p);
    const next = new Set([...original].map(moved));
    let total = 0;
    for (const p of original) {
      let entry = dependencies.get(p);
      if (!entry) {
        assertModelTransactionPaths(root, [p]);
        const absolute = resolveWorkspacePath(root, p);
        const size = statSync(absolute);
        if (!size.isFile() || size.size > 8 * 1024 * 1024 - total)
          throw new ProjectError(
            'NATIVE_MODULE_LIMIT',
            'Total source exceeds 8MiB.',
          );
        const bytes = readFileSync(absolute);
        if (bytes.length !== size.size)
          throw new ProjectError('WORKSPACE_FILE_CHANGED', `文件已改变：${p}`);
        entry = {
          bytes: bytes.length,
          imports: importsForMove(p, bytes.toString('utf8')),
        };
        dependencies.set(p, entry);
      }
      total += entry.bytes;
      if (total > 8 * 1024 * 1024)
        throw new ProjectError(
          'NATIVE_MODULE_LIMIT',
          'Total source exceeds 8MiB.',
        );
      for (const specifier of entry.imports) {
        if (specifier === '@aigame/sdk') continue;
        const before = resolveNativeModuleImport(p, specifier, original);
        const after = resolveNativeModuleImport(moved(p), specifier, next);
        if (after !== (before === undefined ? undefined : moved(before)))
          throw new ProjectError(
            'RUNTIME_MODULE_MOVE_IMPORT',
            `请先显式调整 ${p} 中的模块引用 ${specifier}。`,
            { source: p, specifier, from: previous, to },
          );
      }
    }
    changes.set(
      path,
      formatAuthoringJson(
        {
          ...manifest,
          modules: modules.map((m) => ({ ...m, source: moved(m.source) })),
        },
        source,
      ),
    );
  }
  return changes;
}

/** Core script components store a path independently of the runtime module ID.
 * Include unselected authoring scenes and prefabs so a later open sees the move. */
export function moveScriptComponentBindings(
  sources: SceneRuntimeSources,
  from: string,
  to: string,
  mutation: AuthoringMutation,
): void {
  const root = sources.root;
  const selected = new Set<string>();
  for (const { value } of sources.manifests.values()) {
    if (typeof value.scene === 'string') selected.add(value.scene);
    if (Array.isArray(value.prefabs))
      for (const p of value.prefabs) if (typeof p === 'string') selected.add(p);
  }
  const paths = new Set(selected);
  const project = sources.read('project.aigame.json').value;
  const sceneDirectory =
    (project.paths as { scenes?: string } | undefined)?.scenes ?? 'scenes';
  for (const directory of [sceneDirectory, 'prefabs']) {
    assertModelTransactionPaths(root, [directory]);
    const absolute = resolveWorkspacePath(root, directory);
    if (!existsSync(absolute)) continue;
    for (const file of readdirSync(absolute, {
      recursive: true,
      withFileTypes: true,
    })) {
      if (!file.isFile() || !file.name.endsWith('.json')) continue;
      const rel = join(file.parentPath, file.name)
        .slice(absolute.length + 1)
        .replaceAll('\\', '/');
      paths.add(directory + '/' + rel);
    }
  }
  for (const path of paths) {
    assertModelTransactionPaths(root, [path]);
    const absolute = resolveWorkspacePath(root, path);
    if (statSync(absolute).size > 64 * 1024 * 1024)
      throw new ProjectError('NATIVE_PROJECT_FILE_LIMIT', path);
    const source = readFileSync(absolute, 'utf8');
    let doc: SceneDocument;
    try {
      doc = JSON.parse(source);
    } catch (error) {
      if (selected.has(path)) throw error;
      continue;
    }
    if (doc?.schemaVersion !== '2.0.0-alpha.1' || !Array.isArray(doc.objects))
      continue;
    let changed = false;
    for (const obj of doc.objects)
      for (const c of Array.isArray(obj?.components) ? obj.components : []) {
        if (
          c?.type !== 'core:script' ||
          !sameRuntimeSource(root, from, c.data?.path)
        )
          continue;
        c.data.path = to;
        changed = true;
      }
    if (!changed) continue;
    mutation.before.push({ path, content: source });
    mutation.after.push({ path, content: formatAuthoringJson(doc, source) });
  }
}
