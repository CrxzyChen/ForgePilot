import type { EffectApplyInput } from '../contracts/effect-application.ts';
import type { EnvironmentApplyInput } from '../contracts/environment-preset.ts';
import type {
  SharedAssetOperation,
  SharedAssetOperationInputs,
  SharedAssetOperationResults,
} from '../contracts/library-operations.ts';
import { randomUUID } from 'node:crypto';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';

import { validateSharedAssetOperation } from '../asset-library/operations.ts';
import { startSharedAssetOperation } from '../model/model-import-preview-executor.ts';
import { LibraryConnectionRegistry } from '../asset-library/connections.ts';
import { libraryCatalog } from '../asset-library/catalog.ts';
import { SharedAssetStore } from '../asset-library/store.ts';
import { LibrarySearchIndex } from '../asset-library/search-index.ts';
import { readSharedAssetLock } from '../asset-library/project-install.ts';
import { nativeUiBackendIdentityV2 } from '../compiler/native-ui-backend-v2.ts';
import { removePreviewScratch } from '../workspace/changesets/preview-scratch.ts';
import { fail, hash, json, putImmutable } from '../asset-library/files.ts';
import { ProjectError } from '../contracts/project.ts';
import { WORKSPACE_FINGERPRINT_EXCLUDED } from '../workspace/workspace-fingerprint.ts';
import { projectEnvironments } from '../environment/project.ts';

import type { StudioCommandRegistry } from '../workspace/studio-command-registry.ts';
import type {
  LibraryConnectionsSnapshot,
  LibraryDeleteReview,
  LibraryImportReview,
  LibrarySourceRequest,
  PublicLibraryOperation,
} from '../contracts/library-manager.ts';

type ProjectOwner = {
  root: string;
  registry: StudioCommandRegistry;
  signal: AbortSignal;
  isCurrent: () => boolean;
};
type Options = {
  storageRoot: string;
  defaultRoot?: string;
  inspectorExecutable: string;
  /** App-owned source, required only for the explicit effect apply path. */
  effectRecipePath?: string;
  /** Trusted installed font, required for full version-change compilation. */
  uiFontPath?: string;
  project: () => ProjectOwner | null;
  trash: (path: string) => Promise<void>;
};
type PreparedImport = SharedAssetOperationResults['projectPrepare'] & {
  owner: ProjectOwner;
  expires: number;
};
/** The review and commit share one byte-level write set; other rows are guards. */
function importChanges(plan: PreparedImport['plan']) {
  const before = new Map(plan.before.map((file) => [file.path, file]));
  const bytesOf = (file: { content: string | null; encoding?: string }) =>
    file.content === null
      ? null
      : Buffer.from(
          file.content,
          file.encoding === 'base64' ? 'base64' : 'utf8',
        );
  const changes = plan.after.flatMap((file) => {
    const prior = before.get(file.path);
    const previous = prior ? bytesOf(prior) : null;
    const content = bytesOf(file);
    if (
      (previous === null && content === null) ||
      (previous !== null && content !== null && previous.equals(content))
    )
      return [];
    return [
      {
        path: file.path,
        content,
        action:
          content === null
            ? ('remove' as const)
            : previous === null
              ? ('add' as const)
              : ('modify' as const),
      },
    ];
  });
  const written = new Set(changes.map((file) => file.path));
  // Transactions recheck written paths individually. Read-only guards rely on
  // the full fingerprint under the write lock, which deliberately skips these dirs.
  for (const file of plan.before)
    if (
      !written.has(file.path) &&
      file.path
        .split(/[\\/]/u)
        .slice(0, -1)
        .some((part) => WORKSPACE_FINGERPRINT_EXCLUDED.has(part.toLowerCase()))
    )
      fail(
        '只读素材守卫不在项目指纹覆盖范围：' + file.path,
        'ASSET_LIBRARY_GUARD_SCOPE',
      );
  return changes;
}
/** App-owned manager. Only the explicit project bridge captures a project lifetime. */
export class SharedAssetController {
  private readonly searchIndex: LibrarySearchIndex;
  private readonly connectionsRegistry: LibraryConnectionRegistry;
  private readonly options: Options;
  private readonly lifetime = new AbortController();
  private readonly owners = new Map<string, AbortController>();
  private readonly active = new Map<string, number>();
  private readonly deleting = new Set<string>();
  private readonly sources = new Map<
    string,
    { files: string[]; expires: number }
  >();
  private readonly imports = new Map<string, PreparedImport>();
  private readonly deletions = new Map<
    string,
    LibraryDeleteReview & { connectionHash: string | null; expires: number }
  >();
  private readonly previews = new Map<
    string,
    {
      abort: AbortController;
      settled: Promise<void>;
    }
  >();
  constructor(options: Options) {
    this.options = options;
    this.searchIndex = new LibrarySearchIndex(join(options.storageRoot, 'Cache', 'library-search'));
    this.connectionsRegistry = new LibraryConnectionRegistry(
      options.storageRoot,
      options.defaultRoot,
    );
  }
  connections(): LibraryConnectionsSnapshot {
    const current = this.connectionsRegistry.snapshot();
    return {
      ...current,
      connections: current.connections.map((c) => {
        try {
          const store = new SharedAssetStore(c.root);
          if (store.libraryId !== c.libraryId)
            fail('目录中的素材库身份已变化。');
          return {
            ...c,
            name: libraryCatalog(store).value.name,
            available: true,
          };
        } catch (error) {
          return {
            ...c,
            available: false,
            error: error instanceof Error ? error.message : String(error),
          };
        }
      }),
    };
  }
  async connect(
    root: string,
    mode: 'create' | 'connect' | 'relocate',
    expectedHash: string | null,
    libraryId?: string,
  ) {
    if (!isAbsolute(root) || !['create', 'connect', 'relocate'].includes(mode))
      fail('素材库连接参数无效。');
    if (mode === 'relocate' && !libraryId) fail('重新定位需要已连接的库身份。');
    if (expectedHash !== this.connectionsRegistry.snapshot().hash)
      fail('连接列表已变化，请刷新。');
    const status = await this.execute(
      resolve(root),
      undefined,
      mode === 'create' ? 'initialize' : 'status',
      {},
    );
    this.connectionsRegistry.connect(
      {
        libraryId: status.libraryId,
        root: status.root,
        name: status.catalog.value.name,
      },
      expectedHash,
      mode === 'relocate' ? libraryId : undefined,
    );
    if (libraryId) {
      this.searchIndex.forget(libraryId);
      this.previews.get(libraryId)?.abort.abort();
      this.owners.get(libraryId)?.abort();
      this.owners.delete(libraryId);
    }
    return this.connections();
  }
  disconnect(libraryId: string, expectedHash: string | null) {
    if (this.deleting.has(libraryId)) fail('正在删除素材库。');
    this.connectionsRegistry.disconnect(libraryId, expectedHash);
    this.searchIndex.forget(libraryId);
    this.previews.get(libraryId)?.abort.abort();
    this.owners.get(libraryId)?.abort();
    this.owners.delete(libraryId);
    return this.connections();
  }
  private projectOwner() {
    const owner = this.options.project();
    if (!owner || owner.signal.aborted || !owner.isCurrent())
      fail('此操作需要一个活动项目。', 'ASSET_LIBRARY_PROJECT_REQUIRED');
    return owner;
  }
  private async execute<K extends SharedAssetOperation>(
    root: string,
    libraryId: string | undefined,
    operation: K,
    input: SharedAssetOperationInputs[K],
    owner?: ProjectOwner,
    previewSignal?: AbortSignal,
  ) {
    validateSharedAssetOperation(operation, input);
    let libraryOwner: AbortController | undefined;
    if (libraryId) {
      libraryOwner = this.owners.get(libraryId);
      if (!libraryOwner) {
        libraryOwner = new AbortController();
        this.owners.set(libraryId, libraryOwner);
      }
      this.active.set(libraryId, (this.active.get(libraryId) ?? 0) + 1);
    }
    const signal = AbortSignal.any([
      this.lifetime.signal,
      ...(owner ? [owner.signal] : []),
      ...(libraryOwner ? [libraryOwner.signal] : []),
      ...(previewSignal ? [previewSignal] : []),
    ]);
    let candidateCache: string | undefined;
    try {
      if (operation === 'status' && libraryId) {
        try {
          const status = await this.searchIndex.read(root, libraryId, signal);
          signal.throwIfAborted();
          if (this.connectionsRegistry.get(libraryId).root !== root)
            fail('库连接已变化，请刷新。');
          return status as SharedAssetOperationResults[K];
        } catch (error) {
          if (signal.aborted)
            fail('素材操作已取消，旧结果已丢弃。', 'ASSET_LIBRARY_CANCELLED');
          throw error;
        }
      }
      if (
        operation === 'projectPrepare' &&
        (input as SharedAssetOperationInputs['projectPrepare'])
          .versionChange !== undefined
      ) {
        mkdirSync(this.options.storageRoot, { recursive: true });
        candidateCache = mkdtempSync(
          join(this.options.storageRoot, 'shared-asset-version-'),
        );
      }
      const task = startSharedAssetOperation(
        {
          kind: 'shared-assets',
          requestId: randomUUID(),
          libraryRoot: root,
          libraryId,
          projectRoot: owner?.root,
          cacheRoot:
            candidateCache ??
            join(this.options.storageRoot, 'shared-asset-preparation'),
          inspectorExecutable: this.options.inspectorExecutable,
          effectRecipePath: this.options.effectRecipePath,
          uiFontPath: this.options.uiFontPath,
          operation,
          input,
        },
        { signal },
      );
      // A replacement cannot occupy the worker slot before the old process retires.
      const reply = await task.result.finally(() => task.closed);
      if (signal.aborted)
        fail('素材操作已取消，旧结果已丢弃。', 'ASSET_LIBRARY_CANCELLED');
      if (owner && !owner.isCurrent())
        fail(
          '项目已切换，旧素材操作结果已丢弃。',
          'ASSET_LIBRARY_PROJECT_CHANGED',
        );
      if (libraryId && this.connectionsRegistry.get(libraryId).root !== root)
        fail('库连接已变化，请刷新。');
      return reply.value as SharedAssetOperationResults[K];
    } finally {
      try {
        // Parent ownership also covers a terminated synchronous compiler, whose
        // worker cannot execute its own scratch finally. task.closed came first.
        if (candidateCache) removePreviewScratch(candidateCache);
      } finally {
        if (libraryId)
          this.active.set(
            libraryId,
            Math.max(0, (this.active.get(libraryId) ?? 1) - 1),
          );
      }
    }
  }
  private connection(libraryId: string) {
    if (this.lifetime.signal.aborted) fail('素材库管理器已关闭。');
    if (this.deleting.has(libraryId)) fail('正在删除素材库，不能开始新操作。');
    return this.connectionsRegistry.get(libraryId);
  }
  request<K extends PublicLibraryOperation>(
    libraryId: string,
    operation: K,
    input: SharedAssetOperationInputs[K],
  ): Promise<SharedAssetOperationResults[K]> {
    validateSharedAssetOperation(operation, input);
    // Public IPC cannot supply worker paths, create a library or access a prepared project plan.
    if (
      ![
        'status',
        'catalogEdit',
        'sourcePublish',
        'projectDraft',
        'projectAnimationInspect',
        'projectAnimationDraft',
        'projectEffectInspect',
        'projectEffectDraft',
        'projectVersionInstances',
        'projectPublish',
        'revisions',
        'details',
        'preview',
        'draftPreview',
        'previewCancel',
        'environmentDraft',
      ].includes(operation)
    )
      fail('该库操作不对界面开放。');
    const connection = this.connection(libraryId);
    if (operation === 'previewCancel') {
      const previous = this.previews.get(libraryId);
      previous?.abort.abort();
      return (previous?.settled ?? Promise.resolve()) as Promise<
        SharedAssetOperationResults[K]
      >;
    }
    const owner = [
      'projectDraft',
      'projectAnimationInspect',
      'projectAnimationDraft',
      'projectEffectInspect',
      'projectEffectDraft',
      'projectVersionInstances',
      'projectPublish',
    ].includes(operation)
      ? this.projectOwner()
      : undefined;
    if (operation === 'preview' || operation === 'draftPreview') {
      const previous = this.previews.get(libraryId);
      previous?.abort.abort();
      const current = {
        abort: new AbortController(),
        settled: Promise.resolve(),
      };
      this.previews.set(libraryId, current);
      const result = (async () => {
        await previous?.settled;
        if (current.abort.signal.aborted || this.lifetime.signal.aborted)
          fail('素材预览已取消。', 'ASSET_LIBRARY_PREVIEW_CANCELLED');
        // Recheck the connection after the previous process retires.
        if (this.connection(libraryId).root !== connection.root)
          fail('库连接已变化，请重新选择素材。');
        return this.execute(
          connection.root,
          libraryId,
          operation,
          input,
          owner,
          current.abort.signal,
        );
      })();
      current.settled = result
        .then(
          () => {},
          () => {},
        )
        .finally(() => {
          if (this.previews.get(libraryId) === current)
            this.previews.delete(libraryId);
        });
      return result;
    }
    return this.execute(connection.root, libraryId, operation, input, owner);
  }
  selectSource(files: string[]) {
    if (
      !Array.isArray(files) ||
      !files.length ||
      files.length > 256 ||
      files.some((path) => typeof path !== 'string' || !isAbsolute(path))
    )
      fail('源文件选择无效。');
    this.sources.clear();
    const inputRef = randomUUID();
    this.sources.set(inputRef, { files, expires: Date.now() + 30 * 60_000 });
    return { inputRef, names: files.map((path) => basename(path)) };
  }
  draftSource(libraryId: string, input: LibrarySourceRequest) {
    const connection = this.connection(libraryId);
    if (
      !input ||
      !input.source ||
      !Array.isArray(input.dependencies) ||
      input.dependencies.length > 16
    )
      fail('源素材参数无效。');
    const dependencies = input.dependencies.map((d) => ({
      ...d,
      root: this.connection(d.libraryId).root,
    }));
    let source;
    if ('inputRef' in input.source) {
      const selected = this.sources.get(input.source.inputRef);
      if (!selected || selected.expires < Date.now())
        fail('文件选择已失效，请重新选择。');
      source = { files: selected.files };
    } else source = { material: input.source.material };
    return this.execute(connection.root, libraryId, 'sourceDraft', {
      ...input,
      source,
      dependencies,
    });
  }
  async project() {
    const owner = this.options.project();
    if (!owner || owner.signal.aborted || !owner.isCurrent()) return null;
    const snapshot = owner.registry.snapshot();
    const effects = await this.execute(
      owner.root,
      undefined,
      'effectProjectContext',
      {},
      owner,
    );
    if (owner.signal.aborted || !owner.isCurrent())
      fail('项目已切换，旧效果列表已丢弃。', 'ASSET_LIBRARY_PROJECT_CHANGED');
    return {
      root: owner.root,
      name: basename(owner.root),
      assets: snapshot.assets,
      animationSources: snapshot.files
        .filter(
          (file) =>
            file.path.startsWith('animations/') &&
            file.path.endsWith('.animation.json') &&
            file.gitStatus !== 'deleted',
        )
        .map((file) => file.path),
      effectSources: snapshot.files
        .filter(
          (file) =>
            file.path.startsWith('effects/') &&
            file.path.endsWith('.effect.json') &&
            file.gitStatus !== 'deleted',
        )
        .map((file) => file.path),
      installations: readSharedAssetLock(owner.root).installations,
      environments: projectEnvironments(owner.root),
      effects,
    };
  }
  async prepareImport(
    libraryId: string,
    input: SharedAssetOperationInputs['projectPrepare'],
  ): Promise<LibraryImportReview> {
    const connection = this.connection(libraryId),
      owner = this.projectOwner();
    this.imports.clear();
    const prepared = await this.execute(
      connection.root,
      libraryId,
      'projectPrepare',
      input,
      owner,
    );
    return this.registerImport(prepared, owner, libraryId);
  }
  async prepareEnvironment(
    input: EnvironmentApplyInput,
  ): Promise<LibraryImportReview> {
    const owner = this.projectOwner();
    this.imports.clear();
    const prepared = await this.execute(
      owner.root,
      undefined,
      'environmentPrepare',
      input,
      owner,
    );
    return {
      ...this.registerImport(prepared, owner, input.libraryId),
      intent: 'environment-apply',
      environment: structuredClone(input),
    };
  }
  async previewEnvironment(
    preset: import('../contracts/environment-preset.ts').EnvironmentPreset,
  ) {
    return this.execute(
      this.options.storageRoot,
      undefined,
      'environmentPreview',
      { preset },
    );
  }
  async prepareEffect(input: EffectApplyInput): Promise<LibraryImportReview> {
    const owner = this.projectOwner();
    this.imports.clear();
    const prepared = await this.execute(
      owner.root,
      undefined,
      'effectPrepare',
      input,
      owner,
    );
    return {
      ...this.registerImport(prepared, owner, input.libraryId),
      intent: 'effect-apply',
      effect: structuredClone(input),
    };
  }
  private registerImport(
    prepared: SharedAssetOperationResults['projectPrepare'],
    owner: ProjectOwner,
    libraryId: string,
  ): LibraryImportReview {
    const files = importChanges(prepared.plan).map(({ path, action }) => ({
      path,
      action,
    }));
    const token = randomUUID();
    this.imports.set(token, {
      ...prepared,
      owner,
      expires: Date.now() + 10 * 60_000,
    });
    const item = prepared.plan.data;
    return {
      token,
      intent: 'import',
      ...('versionChangeReview' in prepared.plan &&
      prepared.plan.versionChangeReview
        ? {
            versionChangeReview: structuredClone(
              prepared.plan.versionChangeReview,
            ),
          }
        : {}),
      projectRoot: owner.root,
      name: item.name,
      libraryId,
      assetId: item.assetId,
      revision: item.revision,
      releaseHash: item.releaseHash,
      resourceId: item.resourceId,
      bytes: item.files.reduce((sum, f) => sum + f.bytes, 0),
      dependencies:
        Object.keys(item.assets).length -
        Number(Object.hasOwn(item.assets, item.resourceId)),
      files,
    };
  }
  confirmImport(token: string) {
    const prepared = this.imports.get(token);
    if (!prepared || prepared.expires < Date.now())
      fail('素材引入预览已失效，请重新准备。');
    this.imports.delete(token);
    if (!prepared.owner.isCurrent() || prepared.owner.signal.aborted)
      fail('项目已切换，未写入任何项目。', 'ASSET_LIBRARY_PROJECT_CHANGED');
    if (
      prepared.candidateAdmission &&
      nativeUiBackendIdentityV2({
        imageInspectorExecutable: this.options.inspectorExecutable,
        uiFontPath: this.options.uiFontPath,
      }) !== prepared.candidateAdmission.backendIdentity
    )
      fail(
        '版本审核后宿主编译后端已变化，请重新准备。',
        'NATIVE_UI_BACKEND_CHANGED',
      );
    const expectedHashes = Object.fromEntries(
      prepared.plan.before.map((f) => [
        f.path,
        f.content === null
          ? null
          : hash(
              Buffer.from(
                f.content,
                f.encoding === 'base64' ? 'base64' : 'utf8',
              ),
            ),
      ]),
    );
    const files = importChanges(prepared.plan).map(({ path, content }) => ({
      path,
      content,
    }));
    const transactionId = prepared.owner.registry.applyApprovedFiles(
      prepared.plan.label,
      files,
      expectedHashes,
      prepared.fingerprint,
    );
    return { transactionId, installation: prepared.plan.data };
  }
  async previewDelete(libraryId: string): Promise<LibraryDeleteReview> {
    if (this.active.get(libraryId))
      fail('素材库仍有操作进行中，请完成后再删除。');
    const connection = this.connection(libraryId),
      connectionHash = this.connectionsRegistry.snapshot().hash;
    const inventory = await this.execute(
      connection.root,
      libraryId,
      'deletionInventory',
      {},
    );
    this.deletions.clear();
    const review = { ...inventory, token: randomUUID() };
    this.deletions.set(review.token, {
      ...review,
      connectionHash,
      expires: Date.now() + 10 * 60_000,
    });
    return review;
  }
  async confirmDelete(token: string, name: string) {
    const review = this.deletions.get(token);
    if (!review || review.expires < Date.now() || name !== review.name)
      fail('删除确认已失效或库名不符。');
    if (this.active.get(review.libraryId)) fail('素材库有操作进行中。');
    const connection = this.connection(review.libraryId);
    if (
      connection.root !== review.root ||
      this.connectionsRegistry.snapshot().hash !== review.connectionHash
    )
      fail('库连接已变化，未删除。');
    this.deleting.add(review.libraryId);
    let attempted = false,
      recycled = false,
      disconnected = false;
    try {
      const inventory = await this.execute(
        connection.root,
        review.libraryId,
        'deletionInventory',
        {},
      );
      if (inventory.inventoryHash !== review.inventoryHash)
        fail(
          '库内容在确认前发生变化，未删除。',
          'ASSET_LIBRARY_DELETE_CONFLICT',
        );
      putImmutable(
        this.options.storageRoot,
        `shared-asset-operations/${token}/intent.json`,
        json({
          version: 'library-operation/1',
          operation: 'library.recycle',
          ...review,
          at: new Date().toISOString(),
        }),
      );
      attempted = true;
      await this.options.trash(connection.root);
      if (existsSync(connection.root))
        fail('系统未移除库目录，保留连接以便恢复。');
      recycled = true;
      this.connectionsRegistry.disconnect(
        review.libraryId,
        review.connectionHash,
      );
      disconnected = true;
      this.searchIndex.forget(review.libraryId);
      this.owners.get(review.libraryId)?.abort();
      this.owners.delete(review.libraryId);
      this.deletions.delete(token);
      putImmutable(
        this.options.storageRoot,
        `shared-asset-operations/${token}/result.json`,
        json({
          status: 'complete',
          recycled,
          disconnected,
          at: new Date().toISOString(),
        }),
      );
      return this.connections();
    } catch (error) {
      if (attempted) {
        this.deletions.delete(token);
        const message = error instanceof Error ? error.message : String(error);
        try {
          putImmutable(
            this.options.storageRoot,
            `shared-asset-operations/${token}/failure.json`,
            json({
              status: recycled ? 'partial' : 'failed',
              recycled,
              disconnected,
              error: message,
              at: new Date().toISOString(),
            }),
          );
        } catch {
          /* Keep the original I/O failure and durable intent. */
        }
        throw new ProjectError(
          recycled
            ? 'ASSET_LIBRARY_DELETE_PARTIAL'
            : 'ASSET_LIBRARY_DELETE_FAILED',
          recycled
            ? `库目录已移至回收站，但后续处理失败；请刷新连接列表。${message}`
            : `删除库失败，未报告删除成功；请刷新检查目录。${message}`,
          { operationId: token, recycled, disconnected },
        );
      }
      throw error;
    } finally {
      this.deleting.delete(review.libraryId);
    }
  }
  cancel(token: string) {
    this.imports.delete(token);
    this.deletions.delete(token);
  }
  dispose() {
    this.searchIndex.clear();
    this.lifetime.abort();
    for (const preview of this.previews.values()) preview.abort.abort();
    for (const owner of this.owners.values()) owner.abort();
    this.owners.clear();
    this.sources.clear();
    this.imports.clear();
    this.deletions.clear();
  }
}
