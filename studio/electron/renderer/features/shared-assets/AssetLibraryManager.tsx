import type { SharedAssetPreview as Preview } from '../../../../contracts/library-preview.ts';
import type { SharedAssetOperationResults } from '../../../../contracts/library-operations.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Box, FolderOpen, Library, Plus, RefreshCw, X } from 'lucide-react';
import type { CommandResult } from '../../../../contracts/commands/result.ts';
import type {
  SharedAssetDraft,
  SharedAssetInstallation,
  SharedAssetRelease,
  SharedAssetSummary,
} from '../../../../contracts/shared-assets.ts';
import type {
  LibraryConnectionsSnapshot,
  LibraryDeleteReview,
  LibraryImportReview,
  LibraryProjectContext,
} from '../../../../contracts/library-manager.ts';

import { SharedAssetPreview } from './SharedAssetPreview.tsx';
import { VirtualAssetList } from './VirtualAssetList.tsx';
import { LibrarySourceForm } from './LibrarySourceForm.tsx';
import { EnvironmentApplyForm } from './EnvironmentApplyForm.tsx';
import { EffectApplyForm } from './EffectApplyForm.tsx';
import { AssetVersionChangeForm } from './AssetVersionChangeForm.tsx';
import { AssetVersionChangeReview } from './AssetVersionChangeReview.tsx';
import { PreviewRequestOwner } from './preview-request-owner.ts';
import { matchesSharedAnimationPreview } from './shared-animation-preview.ts';
import { matchesSharedEffectPreview } from './shared-effect-preview.ts';
import './shared-assets.css';

const unwrap = <T,>(result: CommandResult<T>): T => {
  if (!result.ok)
    throw new Error(`${result.error.code}: ${result.error.message}`);
  return result.value;
};
const kinds = {
  model: '静态模型',
  material: '材质',
  texture: '贴图',
  environment: '环境预设',
  audio: '音频',
  animation: '骨骼动画',
  effect: '复合效果',
};
const allLibraries = '*';
const byName = new Intl.Collator('zh-CN', { numeric: true });
type LibraryStatus = SharedAssetOperationResults['status'];
const size = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1048576
      ? `${(bytes / 1024).toFixed(1)} KiB`
      : `${(bytes / 1048576).toFixed(2)} MiB`;
type Selection = {
  libraryId: string;
  asset: SharedAssetSummary & { searchText?: string };
  installation?: SharedAssetInstallation;
};

export function AssetLibraryManager({
  onClose,
  onProjectChanged,
}: {
  onClose: () => void;
  onProjectChanged: () => Promise<void>;
}) {
  const api = window.aiGameStudio.assetLibraries;
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef(new Set<string>());
  const [previewRequests] = useState(() => new PreviewRequestOwner());
  const mounted = useRef(true);
  const previewLibrary = useRef<string | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [pendingClip, setPendingClip] = useState<string>();
  const operationRevision = useRef(0);
  const [connections, setConnections] = useState<LibraryConnectionsSnapshot>({
    hash: null,
    connections: [],
  });
  const [activeId, setActiveId] = useState('');
  const [catalogs, setCatalogs] = useState<LibraryStatus[]>([]);
  const [catalogErrors, setCatalogErrors] = useState<string[]>([]);
  const catalogRead = useRef(Promise.resolve());
  const [browsingLibraries, setBrowsingLibraries] = useState(false);
  const searchingAll = activeId === allLibraries;
  const status = catalogs.find((catalog) => catalog.libraryId === activeId);
  const libraryLabels = useMemo(() => {
    const names = new Set(['全部素材库']);
    const duplicates = new Set<string>();
    for (const { name } of connections.connections) {
      if (names.has(name)) duplicates.add(name);
      names.add(name);
    }
    return new Map(
      connections.connections.map(({ libraryId, name, root }) => [
        libraryId,
        duplicates.has(name) ? `${name}（${root}）` : name,
      ]),
    );
  }, [connections]);
  const [project, setProject] = useState<LibraryProjectContext | null>(null);
  const [projectError, setProjectError] = useState('');
  const [scope, setScope] = useState<'library' | 'archive' | 'project'>(
    'library',
  );
  const [mode, setMode] = useState<
    'browse' | 'source' | 'library' | 'metadata' | 'disconnect'
  >('browse');
  const [selection, setSelection] = useState<Selection | null>(null);
  const [release, setRelease] = useState<SharedAssetRelease | null>(null);
  const [revisions, setRevisions] = useState<SharedAssetSummary[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [draft, setDraft] = useState<{
    value: SharedAssetDraft;
    fromProject: boolean;
  } | null>(null);
  const [existing, setExisting] = useState<SharedAssetSummary | null>(null);
  const [importReview, setImportReview] = useState<LibraryImportReview | null>(
    null,
  );
  const [deleteReview, setDeleteReview] = useState<LibraryDeleteReview | null>(
    null,
  );
  const [deleteName, setDeleteName] = useState('');
  const [editName, setEditName] = useState('');
  const [editText, setEditText] = useState('');
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('all');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function run(operation: () => Promise<void>) {
    if (!mounted.current) return;
    const revision = ++operationRevision.current;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await operation();
    } catch (error) {
      if (mounted.current && revision === operationRevision.current)
        setError(error instanceof Error ? error.message : String(error));
    } finally {
      if (mounted.current && revision === operationRevision.current)
        setBusy(false);
    }
  }
  async function cancelPreview() {
    const id = previewLibrary.current;
    previewLibrary.current = null;
    if (id) unwrap(await api.request(id, 'previewCancel', {}));
  }
  function invalidatePreview() {
    previewRequests.invalidate();
    setPreviewBusy(false);
    setPendingClip(undefined);
    void cancelPreview().catch((reason) => {
      if (mounted.current) setError(String(reason));
    });
  }
  function clearSelection() {
    invalidatePreview();
    setSelection(null);
    setRelease(null);
    setPreview(null);
    setRevisions([]);
    setMode('browse');
    setDraft(null);
  }
  async function refresh(preferred = activeId, browsing = false) {
    clearSelection();
    setCatalogs([]);
    setCatalogErrors([]);
    setBrowsingLibraries(false);
    const current = previewRequests.begin();
    const [registry, context] = await Promise.allSettled([
      api.connections(),
      api.project(),
    ]);
    if (!current()) return;
    if (registry.status === 'rejected') throw registry.reason;
    const next = unwrap(registry.value);
    setConnections(next);
    setProject(
      context.status === 'fulfilled' && context.value.ok
        ? context.value.value
        : null,
    );
    setProjectError(
      context.status === 'rejected'
        ? String(context.reason)
        : context.value.ok
          ? ''
          : `${context.value.error.code}: ${context.value.error.message}`,
    );
    const id =
      next.connections.length && preferred === allLibraries
        ? allLibraries
        : ((
            next.connections.find((c) => c.libraryId === preferred) ??
            next.connections[0]
          )?.libraryId ?? '');
    setActiveId(id);
    const sources =
      id === allLibraries
        ? next.connections
        : next.connections.filter((c) => c.libraryId === id);
    setBrowsingLibraries(browsing && id === allLibraries);
    // Superseded scans retire after their in-flight read. Do not keep scheduling
    // directory I/O for an aggregate the user has already left.
    const read = catalogRead.current.then(async () => {
      const loaded: LibraryStatus[] = [];
      const failures: string[] = [];
      for (const source of sources) {
        if (!current()) return;
        try {
          if (!source.available) throw new Error(source.error ?? '不可用');
          loaded.push(
            unwrap(await api.request(source.libraryId, 'status', {})),
          );
        } catch (reason) {
          failures.push(`${source.name}（${source.root}）：${String(reason)}`);
        }
      }
      if (current()) {
        setCatalogs(loaded);
        setCatalogErrors(failures);
        setBrowsingLibraries(false);
      }
    });
    catalogRead.current = read.catch(() => {});
    await read;
  }
  useEffect(() => {
    mounted.current = true;
    previewRequests.open();
    const currentRequest = previewRequests.begin();
    const element = dialog.current;
    element?.showModal();
    let disposed = false;
    const requests = pending.current;
    void Promise.allSettled([api.connections(), api.project()])
      .then(async ([registry, context]) => {
        if (registry.status === 'rejected') throw registry.reason;
        const next = unwrap(registry.value);
        const current =
          context.status === 'fulfilled' && context.value.ok
            ? context.value.value
            : null;
        const contextError =
          context.status === 'rejected'
            ? String(context.reason)
            : context.value.ok
              ? ''
              : `${context.value.error.code}: ${context.value.error.message}`;
        const first = next.connections[0];
        const info = first?.available
          ? unwrap(await api.request(first.libraryId, 'status', {}))
          : null;
        if (!disposed && currentRequest()) {
          setConnections(next);
          setProject(current);
          setProjectError(contextError);
          setActiveId(first?.libraryId ?? '');
          setCatalogs(info ? [info] : []);
        }
      })
      .catch((reason) => {
        if (!disposed && currentRequest()) setError(String(reason));
      })
      .finally(() => {
        if (!disposed && currentRequest()) setBusy(false);
      });
    return () => {
      disposed = true;
      mounted.current = false;
      previewRequests.close();
      const id = previewLibrary.current;
      previewLibrary.current = null;
      if (id) void api.request(id, 'previewCancel', {}).catch(() => {});
      element?.close();
      for (const token of requests) void api.cancel(token);
      requests.clear();
    };
  }, [api, previewRequests]);

  const candidates = useMemo(() => {
    const source: Selection[] =
      scope === 'project'
        ? (project?.installations ?? []).map((i) => ({
            libraryId: i.libraryId,
            installation: i,
            asset: {
              assetId: i.assetId,
              name: i.name,
              kind: i.kind,
              tags: [],
              revision: i.revision,
              releaseHash: i.releaseHash,
              payloadBytes: i.files.reduce((n, f) => n + f.bytes, 0),
              fileCount: i.files.length,
              sourceProject: null,
            },
          }))
        : catalogs.flatMap((catalog) =>
            catalog.assets
              .filter((a) => !!a.archived === (scope === 'archive'))
              .map((asset) => ({ libraryId: catalog.libraryId, asset })),
          );
    if (searchingAll && scope !== 'project') {
      source.sort(
        (a, b) =>
          byName.compare(a.asset.name, b.asset.name) ||
          byName.compare(
            libraryLabels.get(a.libraryId) ?? a.libraryId,
            libraryLabels.get(b.libraryId) ?? b.libraryId,
          ),
      );
    }
    return source.map((row) => ({
      row,
      text: row.asset.searchText ?? `${row.asset.name} ${row.asset.tags.join(' ')} ${row.asset.assetId}`.toLowerCase(),
    }));
  }, [scope, project, catalogs, searchingAll, libraryLabels]);
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return candidates
      .filter(
        ({ row, text }) =>
          (kind === 'all' || kind === row.asset.kind) && text.includes(q),
      )
      .map(({ row }) => row);
  }, [candidates, search, kind]);

  async function select(item: Selection, fetchHistory = true) {
    const current = previewRequests.begin();
    setPreviewBusy(true);
    setPendingClip(undefined);
    const oldLibrary = previewLibrary.current;
    previewLibrary.current = item.libraryId;
    setSelection(item);
    setMode('browse');
    setDraft(null);
    setPreview(null);
    setRelease(null);
    if (
      !connections.connections.find((c) => c.libraryId === item.libraryId)
        ?.available
    ) {
      setRevisions([]);
      setPreviewBusy(false);
      previewLibrary.current = null;
      if (oldLibrary)
        unwrap(await api.request(oldLibrary, 'previewCancel', {}));
      return;
    }
    const ref = {
      assetId: item.asset.assetId,
      revision: item.asset.revision,
      releaseHash: item.asset.releaseHash,
    };
    // The shared importer admits two workers. Load history before the two
    // independent detail/preview reads instead of exceeding that budget.
    try {
      if (oldLibrary) {
        unwrap(await api.request(oldLibrary, 'previewCancel', {}));
        if (!current()) return;
      }
      const history = fetchHistory
        ? await api.request(item.libraryId, 'revisions', {
            assetId: ref.assetId,
          })
        : null;
      if (!current()) return;
      const [details, image] = await Promise.all([
        api.request(item.libraryId, 'details', ref),
        api.request(item.libraryId, 'preview', ref),
      ]);
      if (!current()) return;
      const selectedRelease = unwrap(details),
        selectedPreview = unwrap(image);
      if (
        selectedPreview.kind === 'audio' &&
        (selectedPreview.identity.libraryId !== item.libraryId ||
          selectedPreview.identity.assetId !== ref.assetId ||
          selectedPreview.identity.revision !== ref.revision ||
          selectedPreview.identity.releaseHash !== ref.releaseHash ||
          selectedPreview.identity.resourceId !==
            selectedRelease.content.resourceId ||
          selectedPreview.identity.fileHash !==
            selectedRelease.content.assets.find(
              (asset) => asset.id === selectedRelease.content.resourceId,
            )?.sha256)
      )
        throw new Error('音频预览身份已变化，请重新选择。');
      if (
        !matchesSharedAnimationPreview(
          selectedPreview,
          selectedRelease,
          ref.releaseHash,
        )
      )
        throw new Error('动画预览身份已变化，请重新选择。');
      if (
        !matchesSharedEffectPreview(
          selectedPreview,
          selectedRelease,
          ref.releaseHash,
        )
      )
        throw new Error('效果预览身份或相位无效，请重新选择。');
      setRelease(selectedRelease);
      setPreview(selectedPreview);
      if (history) setRevisions(unwrap(history));
    } catch (reason) {
      if (current()) throw reason;
    } finally {
      if (current()) setPreviewBusy(false);
    }
  }
  async function changePreviewClip(clipId: string) {
    const selectedRelease = draft?.value.release ?? release;
    const releaseHash = draft?.value.draftHash ?? selection?.asset.releaseHash;
    const libraryId = draft ? activeId : selection?.libraryId;
    if (
      !selectedRelease ||
      !releaseHash ||
      !libraryId ||
      selectedRelease.content.kind !== 'animation'
    )
      return;
    const current = previewRequests.begin();
    previewLibrary.current = libraryId;
    setPreviewBusy(true);
    setPendingClip(clipId);
    try {
      const result = unwrap(
        draft
          ? await api.request(libraryId, 'draftPreview', {
              draftHash: releaseHash,
              clipId,
            })
          : await api.request(libraryId, 'preview', {
              assetId: selectedRelease.assetId,
              revision: selectedRelease.revision,
              releaseHash,
              clipId,
            }),
      );
      if (!current()) return;
      if (
        !matchesSharedAnimationPreview(
          result,
          selectedRelease,
          releaseHash,
          clipId,
        )
      )
        throw new Error('动画动作或发布版本已变化，请重新选择。');
      setPreview(result);
    } catch (reason) {
      if (current()) throw reason;
    } finally {
      if (current()) {
        setPreviewBusy(false);
        setPendingClip(undefined);
      }
    }
  }
  async function connect(mode: 'create' | 'connect' | 'relocate') {
    const result = unwrap(
      await api.connect(
        mode,
        connections.hash,
        mode === 'relocate' ? activeId : undefined,
      ),
    );
    if (result)
      await refresh(
        mode === 'relocate' ? activeId : result.connections.at(-1)?.libraryId,
      );
  }
  async function cancelImport() {
    if (importReview) {
      unwrap(await api.cancel(importReview.token));
      pending.current.delete(importReview.token);
    }
    setImportReview(null);
  }
  const selectedInstalled = project?.installations.find(
    (i) =>
      i.libraryId === selection?.libraryId &&
      i.assetId === selection.asset.assetId,
  );
  const selectedConnected = !!connections.connections.find(
    (c) => c.libraryId === selection?.libraryId,
  )?.available;
  const appliedVersionChange =
    !!selectedInstalled &&
    !!selection &&
    (selection.asset.kind === 'animation' ||
      selection.asset.kind === 'effect') &&
    selectedInstalled.releaseHash !== selection.asset.releaseHash;
  const editable = !!selection && selection.libraryId === activeId && !!status;
  const archived = !!status?.assets.find(
    (a) => a.assetId === selection?.asset.assetId,
  )?.archived;
  const currentConnection = connections.connections.find(
    (c) => c.libraryId === activeId,
  );
  const editLibrary = () => {
    invalidatePreview();
    setEditName(status?.catalog.value.name ?? currentConnection?.name ?? '');
    setEditText(status?.catalog.value.description ?? '');
    setMode('library');
    setDeleteReview(null);
  };
  const close = () => {
    mounted.current = false;
    previewRequests.close();
    void cancelPreview().catch(() => {});
    setPreview(null);
    onClose();
  };
  const sourceCurrent = previewRequests.current();

  return (
    <dialog
      ref={dialog}
      className="shared-asset-dialog library-manager"
      aria-label="素材库管理器"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy || previewBusy || browsingLibraries) close();
      }}
    >
      <header>
        <div>
          <strong>
            <Library /> 素材库管理器
          </strong>
          <small>
            {project
              ? `独立管理 · 当前项目：${project.name}`
              : projectError
                ? '独立管理 · 项目副本暂不可用'
                : '独立管理 · 未打开游戏项目'}
          </small>
        </div>
        <button
          aria-label="关闭素材库管理器"
          disabled={busy && !previewBusy && !browsingLibraries}
          onClick={close}
        >
          <X />
        </button>
      </header>
      <div className="shared-asset-toolbar">
        <select
          aria-label="已连接的素材库"
          value={activeId}
          disabled={busy && !previewBusy && !browsingLibraries}
          onChange={(event) => {
            const libraryId = event.target.value;
            if (scope === 'project') setScope('library');
            void run(() => refresh(libraryId, true));
          }}
        >
          <option value="" disabled>
            尚未连接素材库
          </option>
          {connections.connections.length > 0 && (
            <option value={allLibraries}>全部素材库</option>
          )}
          {connections.connections.map((c) => (
            <option key={c.libraryId} value={c.libraryId}>
              {libraryLabels.get(c.libraryId)}
              {c.available ? '' : '（不可用）'}
            </option>
          ))}
        </select>
        <button
          disabled={busy}
          onClick={() => void run(() => connect('create'))}
        >
          <Plus /> 新建库
        </button>
        <button
          disabled={busy}
          onClick={() => void run(() => connect('connect'))}
        >
          <FolderOpen /> 接入库
        </button>
        <button disabled={busy || !currentConnection} onClick={editLibrary}>
          管理库
        </button>
        <button
          aria-label="刷新素材库"
          disabled={busy && !previewBusy}
          onClick={() => void run(() => refresh(activeId, true))}
        >
          <RefreshCw />
        </button>
      </div>
      <div className="shared-asset-body">
        <aside>
          <div className="shared-asset-scopes">
            {(
              [
                ['library', '素材'],
                ['archive', '回收区'],
                ['project', '项目副本'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                disabled={
                  (busy && !previewBusy) || (value === 'project' && !project)
                }
                className={scope === value ? 'selected' : ''}
                onClick={() => {
                  setScope(value);
                  clearSelection();
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <input
            aria-label="搜索库内素材"
            placeholder="搜索名称、标签"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            aria-label="素材种类"
            value={kind}
            onChange={(e) => setKind(e.target.value)}
          >
            <option value="all">全部种类</option>
            {Object.entries(kinds).map(([key, value]) => (
              <option key={key} value={key}>
                {value}
              </option>
            ))}
          </select>
          <VirtualAssetList
            items={rows}
            showOrigin={searchingAll || scope === 'project'}
            rowKey={(row) => row.libraryId + '/' + row.asset.assetId}
          >
            {(row, navigate) => (
              <button
                onKeyDown={navigate}
                disabled={(busy && !previewBusy) || !!importReview}
                className={
                  selection?.libraryId === row.libraryId &&
                  selection?.asset.assetId === row.asset.assetId
                    ? 'selected'
                    : ''
                }
                onClick={() => void run(() => select(row))}
              >
                <Box />
                <span>
                  <strong title={row.asset.name}>{row.asset.name}</strong>
                  {(searchingAll || scope === 'project') && (
                    <small
                      className="shared-asset-origin"
                      title={libraryLabels.get(row.libraryId) ?? row.libraryId}
                    >
                      来源库 ·{' '}
                      {libraryLabels.get(row.libraryId) ?? row.libraryId}
                    </small>
                  )}
                  <small>
                    {kinds[row.asset.kind]} · r{row.asset.revision} ·{' '}
                    {size(row.asset.payloadBytes)}
                  </small>
                </span>
              </button>
            )}
          </VirtualAssetList>
          <small>{rows.length} 项 · 连接不会自动导入项目</small>
          <button
            disabled={busy || !status || !!importReview}
            onClick={() => {
              invalidatePreview();
              setExisting(null);
              setMode('source');
              setDraft(null);
              setPreview(null);
            }}
          >
            <Plus /> 新增素材
          </button>
        </aside>
        <main>
          {importReview ? (
            <section className="shared-asset-review">
              <h3>
                {importReview.versionChangeReview
                  ? '确认已应用实例版本切换'
                  : importReview.intent === 'environment-apply'
                    ? '确认应用环境'
                    : importReview.intent === 'effect-apply'
                      ? '确认应用复合效果'
                      : '确认加入项目'}
              </h3>
              <p>
                <strong>
                  {importReview.name} · r{importReview.revision}
                </strong>
              </p>
              <p>{importReview.projectRoot}</p>
              {importReview.versionChangeReview && (
                <AssetVersionChangeReview
                  value={importReview.versionChangeReview}
                />
              )}
              {importReview.environment && (
                <details open>
                  <summary>目标与环境参数</summary>
                  <p>
                    {importReview.environment.scenePath} ·{' '}
                    {importReview.environment.sunObjectId}
                  </p>
                  <p>
                    夜灯：
                    {importReview.environment.nightLightObjectIds.join('、') ||
                      '未选择'}
                  </p>
                  <pre>
                    {JSON.stringify(
                      importReview.environment.parameters,
                      null,
                      2,
                    )}
                  </pre>
                </details>
              )}
              {preview && importReview.intent === 'import' && (
                <SharedAssetPreview value={preview} />
              )}
              {importReview.effect && (
                <details open>
                  <summary>目标与效果槽位</summary>
                  <p>
                    {importReview.effect.scenePath} ·{' '}
                    {importReview.effect.systemId}
                  </p>
                  <p>
                    实例：{importReview.effect.instanceId} · 总线：
                    {importReview.effect.busId ?? '无声音'}
                  </p>
                  <pre>
                    {JSON.stringify(importReview.effect.slots, null, 2)}
                  </pre>
                </details>
              )}
              <p>
                {importReview.intent === 'environment-apply'
                  ? '将调整后的环境参数写入所选场景，可在项目历史撤销；不会修改素材库或项目预设副本。'
                  : importReview.intent === 'effect-apply'
                    ? '创建效果槽位并将控制权限授予所选现有系统。游戏脚本接入触发后才会播放；库版本和资源副本保持独立。'
                    : `只复制此素材及 ${importReview.dependencies} 项依赖，共 ${size(importReview.bytes)}。库版本与项目副本各自保留历史。`}
              </p>
              <details>
                <summary>
                  {importReview.files.length} 个项目文件的完整变更清单
                </summary>
                <ul>
                  {importReview.files.map((f) => (
                    <li key={f.path}>
                      {f.action === 'add'
                        ? '新增'
                        : f.action === 'remove'
                          ? '移除'
                          : '更新'}{' '}
                      · {f.path}
                    </li>
                  ))}
                </ul>
              </details>
              <div className="shared-asset-actions">
                <button disabled={busy} onClick={() => void run(cancelImport)}>
                  取消
                </button>
                <button
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const result = unwrap(
                        await api.confirmImport(importReview.token),
                      );
                      pending.current.delete(importReview.token);
                      setImportReview(null);
                      await onProjectChanged();
                      await refresh();
                      setScope('project');
                      setMessage(
                        `${importReview.versionChangeReview ? '已切换项目版本' : importReview.intent !== 'import' ? '已应用' : '已加入'} ${result.installation.name}；可在项目历史中撤销。`,
                      );
                    })
                  }
                >
                  {importReview.versionChangeReview
                    ? '确认切换所选实例版本'
                    : importReview.intent === 'environment-apply'
                      ? '确认应用环境参数'
                      : importReview.intent === 'effect-apply'
                        ? '确认应用效果槽位'
                        : '确认引入选中素材'}
                </button>
              </div>
            </section>
          ) : draft ? (
            <section>
              <h3>
                入库预览 · {draft.value.release.name} · r
                {draft.value.release.revision}
              </h3>
              {preview ? (
                <SharedAssetPreview
                  value={preview}
                  onClip={(id) => void run(() => changePreviewClip(id))}
                  pendingClip={pendingClip}
                  busy={busy && !previewBusy}
                />
              ) : (
                <p>正在准备预览…</p>
              )}
              <p>
                {kinds[draft.value.release.content.kind]} ·{' '}
                {draft.value.release.content.files.length} 个文件 ·{' '}
                {size(draft.value.release.content.payloadBytes)}
              </p>
              <p>
                来源：
                {draft.value.release.content.sourceProject?.name ??
                  '独立素材导入'}
                。确认后发布不可覆盖的新版本。
              </p>
              <details>
                <summary>依赖、许可与来源</summary>
                <ul>
                  {draft.value.release.content.files.map((f) => (
                    <li key={f.path}>{f.path}</li>
                  ))}
                </ul>
                <pre>
                  {JSON.stringify(
                    draft.value.release.content.provenance,
                    null,
                    2,
                  )}
                </pre>
              </details>
              <div className="shared-asset-actions">
                <button
                  disabled={busy}
                  onClick={() => {
                    setDraft(null);
                    setPreview(null);
                  }}
                >
                  返回修改
                </button>
                <button
                  disabled={busy || !preview}
                  onClick={() =>
                    void run(async () => {
                      const saved = unwrap(
                        await api.request(
                          activeId,
                          draft.fromProject
                            ? 'projectPublish'
                            : 'sourcePublish',
                          { draftHash: draft.value.draftHash },
                        ),
                      );
                      await refresh();
                      await select({ libraryId: activeId, asset: saved });
                      setMessage('已发布素材版本；没有修改游戏项目。');
                    })
                  }
                >
                  确认发布到库
                </button>
              </div>
            </section>
          ) : mode === 'source' && status ? (
            <LibrarySourceForm
              key={activeId + (existing?.assetId ?? 'new')}
              libraryId={activeId}
              assets={status.assets}
              project={project}
              existing={existing}
              initialEnvironment={
                preview?.kind === 'environment' ? preview.preset : undefined
              }
              busy={busy}
              run={run}
              onCancel={() => {
                invalidatePreview();
                setMode('browse');
              }}
              onPrepared={async (value, fromProject) => {
                if (!sourceCurrent()) return;
                previewLibrary.current = activeId;
                setPreviewBusy(true);
                let rendered: Preview;
                try {
                  rendered = unwrap(
                    await api.request(activeId, 'draftPreview', {
                      draftHash: value.draftHash,
                    }),
                  );
                } finally {
                  if (sourceCurrent()) setPreviewBusy(false);
                }
                if (!sourceCurrent()) return;
                if (
                  rendered.kind === 'audio' &&
                  (rendered.identity.libraryId !== activeId ||
                    rendered.identity.assetId !== value.release.assetId ||
                    rendered.identity.revision !== value.release.revision ||
                    rendered.identity.releaseHash !== value.draftHash ||
                    rendered.identity.resourceId !==
                      value.release.content.resourceId ||
                    rendered.identity.fileHash !==
                      value.release.content.assets.find(
                        (asset) =>
                          asset.id === value.release.content.resourceId,
                      )?.sha256)
                )
                  throw new Error('音频草稿预览身份已变化，请重新准备。');
                if (
                  !matchesSharedAnimationPreview(
                    rendered,
                    value.release,
                    value.draftHash,
                  )
                )
                  throw new Error('动画草稿预览身份已变化，请重新准备。');
                if (
                  !matchesSharedEffectPreview(
                    rendered,
                    value.release,
                    value.draftHash,
                  )
                )
                  throw new Error('效果草稿预览身份或相位无效，请重新准备。');
                setDraft({ value, fromProject });
                setPreview(rendered);
              }}
            />
          ) : mode === 'disconnect' ? (
            <section>
              <h3>移除连接</h3>
              <p>
                从 Studio 列表移除「{currentConnection?.name}
                」。库文件和已加入项目的副本都会保留，之后可以重新接入。
              </p>
              <p>{currentConnection?.root}</p>
              <div className="shared-asset-actions">
                <button disabled={busy} onClick={editLibrary}>
                  取消
                </button>
                <button
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      unwrap(await api.disconnect(activeId, connections.hash));
                      await refresh('');
                      setMessage('已移除连接，库文件保留。');
                    })
                  }
                >
                  仅移除连接
                </button>
              </div>
            </section>
          ) : mode === 'library' ? (
            <section className="shared-asset-publish">
              <h3>管理素材库</h3>
              <p>{currentConnection?.root}</p>
              {!currentConnection?.available && (
                <p role="alert">
                  {currentConnection?.error}
                  。项目副本不受影响，可重新定位库目录或移除连接。
                </p>
              )}
              <label>
                库名称
                <input
                  aria-label="库名称"
                  value={editName}
                  maxLength={256}
                  onChange={(e) => setEditName(e.target.value)}
                />
              </label>
              <label>
                库说明
                <textarea
                  aria-label="库说明"
                  value={editText}
                  maxLength={2048}
                  onChange={(e) => setEditText(e.target.value)}
                />
              </label>
              <div className="shared-asset-actions">
                <button
                  disabled={busy || !status || !editName.trim()}
                  onClick={() =>
                    void run(async () => {
                      unwrap(
                        await api.request(activeId, 'catalogEdit', {
                          expectedHash: status!.catalog.hash,
                          operation: 'library.edit',
                          name: editName,
                          description: editText,
                        }),
                      );
                      await refresh();
                      setMessage('库信息已保存为独立目录版本。');
                    })
                  }
                >
                  保存库信息
                </button>
                <button
                  disabled={busy}
                  onClick={() => void run(() => connect('relocate'))}
                >
                  重新定位
                </button>
                <button disabled={busy} onClick={() => setMode('disconnect')}>
                  移除连接…
                </button>
                <button
                  className="library-danger"
                  disabled={busy || !status}
                  onClick={() =>
                    void run(async () => {
                      const review = unwrap(await api.previewDelete(activeId));
                      pending.current.add(review.token);
                      setDeleteReview(review);
                      setDeleteName('');
                    })
                  }
                >
                  删除库…
                </button>
              </div>
              {status && (
                <p>
                  库目录版本 {status.catalog.value.revision} ·{' '}
                  {status.assets.length} 项素材（含回收区）。
                </p>
              )}
              {deleteReview && (
                <section className="shared-asset-review">
                  <h3>将整个库移至系统回收站</h3>
                  <p>{deleteReview.root}</p>
                  <p>
                    {deleteReview.files} 个库文件 · {size(deleteReview.bytes)}
                    。此操作移除库目录及连接；已引入项目的副本不会删除。
                  </p>
                  <label>
                    输入库名「{deleteReview.name}」确认
                    <input
                      aria-label="删除库确认名称"
                      value={deleteName}
                      onChange={(e) => setDeleteName(e.target.value)}
                    />
                  </label>
                  <button
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        unwrap(await api.cancel(deleteReview.token));
                        pending.current.delete(deleteReview.token);
                        setDeleteReview(null);
                      })
                    }
                  >
                    取消删除
                  </button>
                  <button
                    className="library-danger"
                    disabled={busy || deleteName !== deleteReview.name}
                    onClick={() =>
                      void run(async () => {
                        unwrap(
                          await api.confirmDelete(
                            deleteReview.token,
                            deleteName,
                          ),
                        );
                        pending.current.delete(deleteReview.token);
                        setDeleteReview(null);
                        await refresh('');
                        setMessage('库已移至系统回收站，项目副本保留。');
                      })
                    }
                  >
                    确认删除库
                  </button>
                </section>
              )}
            </section>
          ) : mode === 'metadata' && selection && status ? (
            <section className="shared-asset-publish">
              <h3>修改素材信息</h3>
              <label>
                名称
                <input
                  aria-label="编辑素材名称"
                  value={editName}
                  maxLength={256}
                  onChange={(e) => setEditName(e.target.value)}
                />
              </label>
              <label>
                标签，以逗号分隔
                <input
                  aria-label="编辑素材标签"
                  value={editText}
                  onChange={(e) => setEditText(e.target.value)}
                />
              </label>
              <p>修改目录信息不覆盖已发布的素材内容。替换内容请发布新版本。</p>
              <div className="shared-asset-actions">
                <button disabled={busy} onClick={() => setMode('browse')}>
                  取消
                </button>
                <button
                  disabled={busy || !editName.trim()}
                  onClick={() =>
                    void run(async () => {
                      unwrap(
                        await api.request(activeId, 'catalogEdit', {
                          expectedHash: status.catalog.hash,
                          operation: 'asset.edit',
                          assetId: selection.asset.assetId,
                          name: editName,
                          tags: editText
                            .split(/[,，]/)
                            .map((t) => t.trim())
                            .filter(Boolean),
                        }),
                      );
                      await refresh();
                      setMessage('素材信息已保存，历史内容不变。');
                    })
                  }
                >
                  保存素材信息
                </button>
              </div>
            </section>
          ) : selection ? (
            <section className="shared-asset-detail">
              <div className="shared-asset-heading">
                <div>
                  <h3>{selection.asset.name}</h3>
                  <small>
                    {kinds[selection.asset.kind]} ·{' '}
                    {size(selection.asset.payloadBytes)}
                  </small>
                </div>
                <select
                  aria-label="素材版本"
                  disabled={(busy && !previewBusy) || !revisions.length}
                  value={selection.asset.revision}
                  onChange={(e) => {
                    const asset = revisions.find(
                      (r) => r.revision === Number(e.target.value),
                    );
                    if (asset)
                      void run(() => select({ ...selection, asset }, false));
                  }}
                >
                  {(revisions.length ? revisions : [selection.asset]).map(
                    (r) => (
                      <option key={r.revision} value={r.revision}>
                        r{r.revision}
                        {r.releaseHash === selectedInstalled?.releaseHash
                          ? ' · 已引入'
                          : ''}
                      </option>
                    ),
                  )}
                </select>
              </div>
              {preview ? (
                <SharedAssetPreview
                  value={preview}
                  onClip={(id) => void run(() => changePreviewClip(id))}
                  pendingClip={pendingClip}
                  busy={busy && !previewBusy}
                />
              ) : (
                <div className="shared-asset-placeholder">
                  {selectedConnected
                    ? previewBusy
                      ? '正在准备素材预览…'
                      : '预览未就绪'
                    : '来源库未连接；项目副本仍可使用'}
                </div>
              )}
              <dl>
                <dt>来源库</dt>
                <dd>
                  {libraryLabels.get(selection.libraryId) ??
                    selection.libraryId}
                </dd>
                <dt>素材版本</dt>
                <dd>
                  r{selection.asset.revision} ·{' '}
                  {selection.asset.releaseHash.slice(0, 16)}
                </dd>
                <dt>项目副本</dt>
                <dd>
                  {selectedInstalled
                    ? `已引入 r${selectedInstalled.revision}，由项目独立管理`
                    : '尚未引入'}
                </dd>
                <dt>版本说明</dt>
                <dd>{release?.note || '—'}</dd>
              </dl>
              <details>
                <summary>资源、依赖与来源</summary>
                <p>
                  {release?.content.resourceId ??
                    selection.installation?.resourceId}
                </p>
                <ul>
                  {(
                    release?.content.files ??
                    selection.installation?.files ??
                    []
                  ).map((f) => (
                    <li key={f.path}>
                      {f.path} · {size(f.bytes)}
                    </li>
                  ))}
                </ul>
                {release && (
                  <pre>
                    {JSON.stringify(release.content.provenance, null, 2)}
                  </pre>
                )}
              </details>
              {selection.asset.kind === 'environment' &&
                project?.environments?.presets
                  .filter(
                    (p) =>
                      p.libraryId === selection.libraryId &&
                      p.assetId === selection.asset.assetId,
                  )
                  .map((local) => (
                    <EnvironmentApplyForm
                      key={local.sourceHash}
                      local={local}
                      scenes={project.environments!.scenes}
                      busy={busy}
                      run={run}
                      onPrepared={(review) => {
                        pending.current.add(review.token);
                        setImportReview(review);
                      }}
                    />
                  ))}
              {selection.asset.kind === 'effect' &&
                project?.effects?.presets
                  .filter(
                    (p) =>
                      p.libraryId === selection.libraryId &&
                      p.assetId === selection.asset.assetId,
                  )
                  .map((local) => (
                    <EffectApplyForm
                      key={local.sourceHash}
                      local={local}
                      context={project.effects!}
                      busy={busy}
                      run={run}
                      onPrepared={(review) => {
                        pending.current.add(review.token);
                        setImportReview(review);
                      }}
                    />
                  ))}
              {appliedVersionChange &&
                selectedInstalled &&
                selectedConnected &&
                release &&
                project &&
                (selection.asset.kind === 'animation' ||
                  selection.asset.kind === 'effect') && (
                  <AssetVersionChangeForm
                    key={`${project.root}:${selection.libraryId}:${selection.asset.assetId}:${selectedInstalled.releaseHash}:${selection.asset.releaseHash}`}
                    identity={{
                      libraryId: selection.libraryId,
                      assetId: selection.asset.assetId,
                      kind: selection.asset.kind,
                      installedReleaseHash: selectedInstalled.releaseHash,
                    }}
                    fromRevision={selectedInstalled.revision}
                    target={{
                      revision: selection.asset.revision,
                      releaseHash: selection.asset.releaseHash,
                    }}
                    busy={busy}
                    run={run}
                    onPrepared={(review) => {
                      pending.current.add(review.token);
                      setImportReview(review);
                    }}
                  />
                )}
              <div className="shared-asset-actions">
                {!appliedVersionChange && (
                  <button
                    disabled={
                      busy ||
                      !project ||
                      !selectedConnected ||
                      !release ||
                      selectedInstalled?.releaseHash ===
                        selection.asset.releaseHash
                    }
                    onClick={() =>
                      void run(async () => {
                        const review = unwrap(
                          await api.prepareImport(selection.libraryId, {
                            assetId: selection.asset.assetId,
                            revision: selection.asset.revision,
                            releaseHash: selection.asset.releaseHash,
                            expectedInstalledHash:
                              selectedInstalled?.releaseHash ?? null,
                          }),
                        );
                        pending.current.add(review.token);
                        setImportReview(review);
                      })
                    }
                  >
                    {selectedInstalled ? '预览版本切换' : '预览加入项目'}
                  </button>
                )}
                {editable && (
                  <>
                    <button
                      disabled={busy}
                      onClick={() => {
                        setEditName(selection.asset.name);
                        setEditText(selection.asset.tags.join(', '));
                        setMode('metadata');
                      }}
                    >
                      修改信息
                    </button>
                    <button
                      disabled={busy || archived}
                      onClick={() => {
                        invalidatePreview();
                        setExisting(selection.asset);
                        setDraft(null);
                        if (selection.asset.kind !== 'environment')
                          setPreview(null);
                        setMode('source');
                      }}
                    >
                      发布新版本
                    </button>
                    <button
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          unwrap(
                            await api.request(activeId, 'catalogEdit', {
                              expectedHash: status!.catalog.hash,
                              operation: archived
                                ? 'asset.restore'
                                : 'asset.archive',
                              assetId: selection.asset.assetId,
                            }),
                          );
                          await refresh();
                          setMessage(
                            archived
                              ? '已恢复素材。'
                              : '已移入库回收区，历史版本和项目副本保留。',
                          );
                        })
                      }
                    >
                      {archived ? '恢复素材' : '移入回收区'}
                    </button>
                  </>
                )}
              </div>
              {!project && (
                <p>
                  {projectError
                    ? '项目副本读取失败，请修复后刷新；仍可独立浏览与管理素材库。'
                    : '打开游戏项目后，可选择单个素材预览并加入项目。'}
                </p>
              )}
            </section>
          ) : (
            <section className="shared-asset-empty">
              <Library />
              <h3>
                {browsingLibraries
                  ? '正在读取素材库目录…'
                  : searchingAll && !busy && !rows.length
                    ? catalogs.length
                      ? '没有匹配的素材'
                      : '没有可用的素材库'
                    : searchingAll || status
                      ? '选择素材查看预览和版本'
                      : currentConnection
                        ? '此库当前不可用'
                        : '接入或新建素材库'}
              </h3>
              <p>
                {searchingAll
                  ? !busy &&
                    !rows.length &&
                    catalogs.length > 0 &&
                    '可更改搜索词或素材种类。'
                  : status
                    ? '库独立管理；仅明确选中的素材及依赖会加入项目。'
                    : (currentConnection?.error ??
                      '无需打开游戏项目，即可管理多个库、导入素材和发布版本。')}
              </p>
            </section>
          )}
        </main>
      </div>
      <footer>
        {catalogErrors.length > 0 && (
          <details className="shared-asset-catalog-errors">
            <summary>{catalogErrors.length} 个素材库未能读取</summary>
            {catalogErrors.map((failure) => (
              <p key={failure}>{failure}</p>
            ))}
          </details>
        )}
        {projectError && (
          <p role="alert">
            项目副本暂不可用：{projectError}。素材库仍可独立使用。
          </p>
        )}
        {error ? (
          <p role="alert">{error}</p>
        ) : (
          <output>
            {busy
              ? '正在处理素材…'
              : message || '本地共享 · 版本独立 · 项目离库可运行'}
          </output>
        )}
      </footer>
    </dialog>
  );
}
