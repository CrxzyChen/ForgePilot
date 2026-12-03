import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { ProjectError } from '../contracts/project.ts';
import { validateNativeSceneCatalog } from '../compiler/native-scene-catalog.ts';
import { resolveWorkspacePath } from '../compiler/project-path.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import type { AuthoringMutation } from './scene-authoring-service.ts';

const ENTRY = 'scripts/runtime.json';
const CATALOG = 'scripts/scenes.json';
export const SCENE_RUNTIME_METADATA_FILE_BYTES = 1024 * 1024;
type Document = { source: string; value: Record<string, unknown> };

/** Match project paths on the actual volume, including source candidates that
 * will only exist after the transaction. Distinct case-sensitive files stay distinct. */
export function sameRuntimeSource(root: string, path: string, registered: unknown): boolean {
  if (typeof registered !== 'string' || !registered) return false;
  if (path === registered) return true;
  const file = resolveWorkspacePath(root, path);
  const expected = resolveWorkspacePath(root, registered);
  if (file === expected) return true;
  if (file.toLowerCase() !== expected.toLowerCase()) return false;
  const actual = statSync(file, {bigint:true, throwIfNoEntry:false});
  const referenced = statSync(expected, {bigint:true, throwIfNoEntry:false});
  if (!actual || !referenced) return relative(file, expected) === '';
  return actual.dev === referenced.dev && actual.ino === referenced.ino;
}

/** One cold source operation. Guards, not a persistent index or live runtime owner. */
export class SceneRuntimeSources {
  readonly root: string;
  readonly documents = new Map<string, Document>();
  readonly manifests = new Map<string, Document>();
  readonly catalog = new Map<string, string>();
  #bytes = 0;
  readonly #candidates?: ReadonlyMap<string, Buffer | null>;
  readonly #totalLimit: number;
  constructor(root: string, candidates?: ReadonlyMap<string, Buffer | null>, totalLimit = 8 * 1024 * 1024) {
    this.#candidates = candidates;
    this.#totalLimit = totalLimit;
    this.root = root;
    if (!this.exists(ENTRY)) return;
    this.manifests.set(ENTRY, this.read(ENTRY));
    if (this.exists(CATALOG)) {
      const doc = this.read(CATALOG);
      for (const [id, path] of validateNativeSceneCatalog(
        root,
        doc.value as Parameters<typeof validateNativeSceneCatalog>[1],
      ))
        this.catalog.set(id, path);
      for (const path of new Set(this.catalog.values()))
        this.manifests.set(path, this.read(path));
    }
  }
  exists(path: string): boolean {
    return this.#candidates?.has(path)
      ? this.#candidates.get(path) !== null
      : existsSync(join(this.root, path));
  }
  read(path: string): Document {
    const prior = this.documents.get(path);
    if (prior) return prior;
    assertModelTransactionPaths(this.root, [path]);
    const target = resolveWorkspacePath(this.root, path);
    const candidate = this.#candidates?.get(path);
    if (candidate === null)
      throw new ProjectError('SCENE_RUNTIME_SOURCE_INVALID', `场景运行元数据缺失：${path}`);
    if (candidate === undefined) {
      const info = statSync(target);
      if (!info.isFile() || info.size > SCENE_RUNTIME_METADATA_FILE_BYTES)
        throw new ProjectError('SCENE_RUNTIME_SOURCE_LIMIT', '场景运行元数据超过单文件预算。');
    }
    const bytes = candidate ?? readFileSync(target);
    this.#bytes += bytes.length;
    if (bytes.length > SCENE_RUNTIME_METADATA_FILE_BYTES || this.#bytes > this.#totalLimit)
      throw new ProjectError('SCENE_RUNTIME_SOURCE_LIMIT', '场景运行元数据超过操作预算。');
    const source = bytes.toString('utf8');
    const value = JSON.parse(source);
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw new ProjectError('SCENE_RUNTIME_SOURCE_INVALID', '场景运行配置必须是对象。');
    const doc = { source, value: value as Record<string, unknown> };
    this.documents.set(path, doc);
    return doc;
  }
  linked(scene: string): Array<[string, Document]> {
    return [...this.manifests].filter(([, d]) => sameRuntimeSource(this.root, scene, d.value.scene));
  }
  owner(scene: string): [string, Document] | undefined {
    const matches = this.linked(scene);
    if (matches.length > 1)
      throw new ProjectError('SCENE_RUNTIME_SOURCE_AMBIGUOUS', '同一场景关联了多个运行清单。', {path: scene});
    return matches[0];
  }
  finish(
    mutation: AuthoringMutation,
    changes: Map<string, string | null>,
  ): AuthoringMutation {
    const before = new Map(mutation.before.map((f) => [f.path, f.content]));
    const after = new Map(mutation.after.map((f) => [f.path, f.content]));
    for (const [path, doc] of this.documents) {
      if (!before.has(path)) before.set(path, doc.source);
      if (!after.has(path)) after.set(path, doc.source);
    }
    for (const [path, content] of changes) {
      if (!before.has(path)) before.set(path, null);
      after.set(path, content);
    }
    assertModelTransactionPaths(this.root, [...before.keys(), ...after.keys()]);
    return {
      ...mutation,
      before: [...before].map(([path, content]) => ({ path, content })),
      after: [...after].map(([path, content]) => ({ path, content })),
    };
  }
}
