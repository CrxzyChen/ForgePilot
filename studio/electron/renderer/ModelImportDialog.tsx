import type { CommandResult } from '../../contracts/commands/result.ts';
import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';
import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { ModelEditor } from './ModelEditor.tsx';
import { ModelSurfaceDetails } from './ModelSurfaceDetails.tsx';
import type { ModelImportInspection, ModelImportReimport } from '../model-import-preview-requests.ts';

const noop = () => {};
export type ModelReimportTarget = {
  importId: string;
  modelId: string;
  resourceId: string;
  expectedDescriptorHash: string;
  settings?: {
    missingNormals?: 'reject' | 'generate-flat';
    materialPolicy?: 'strict' | 'base-color-only';
    objSettings?: { metersPerUnit: number; upAxis: 'Y' | 'Z' };
  };
};
function unwrap<T>(result: CommandResult<T>): T {
  if (!result.ok)
    throw new Error(`${result.error.code}: ${result.error.message}`);
  return result.value;
}
export function ModelImportDialog({
  files,
  onClose,
  onImported,
  reimport,
}: {
  files: string[];
  onClose: () => void;
  onImported: (importId: string) => Promise<void>;
  reimport?: ModelReimportTarget;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const alive = useRef(true);
  const request = useRef<string | null>(null);
  const running = useRef(false);
  const [identity] = useState(() => crypto.randomUUID());
  const [sourcePath, setSourcePath] = useState('');
  const [sourceRef, setSourceRef] = useState<string | null>(null);
  const [dependencies, setDependencies] = useState('');
  const [license, setLicense] = useState('');
  const [missingNormals, setMissingNormals] = useState<
    'reject' | 'generate-flat'
  >(reimport?.settings?.missingNormals ?? 'reject');
  const [unit, setUnit] = useState(
    reimport?.settings?.objSettings
      ? String(reimport.settings.objSettings.metersPerUnit)
      : '',
  );
  const [materialPolicy, setMaterialPolicy] = useState<
    'strict' | 'base-color-only'
  >(reimport?.settings?.materialPolicy ?? 'strict');
  const [upAxis, setUpAxis] = useState<'' | 'Y' | 'Z'>(
    reimport?.settings?.objSettings?.upAxis ?? '',
  );
  const objSettings =
    unit && upAxis ? { metersPerUnit: Number(unit), upAxis } : undefined;
  const [inspection, setInspection] = useState<
    ModelImportInspection | ModelImportReimport | null
  >(null);
  const [proposal, setProposal] = useState<StudioChangeSet | null>(null);
  const [busy, setBusy] = useState<'inspect' | 'write' | null>(null);
  const [phase, setPhase] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [resolutions, setResolutions] = useState<Record<string, string>>({});
  const [resolutionDirty, setResolutionDirty] = useState(false);
  const api = window.aiGameStudio.workspace;
  useEffect(() => {
    alive.current = true;
    dialog.current?.showModal();
    return () => {
      alive.current = false;
      if (request.current)
        void window.aiGameStudio.workspace
          .cancelModelImportPreview(request.current)
          .catch(noop);
    };
  }, []);
  const run = async (
    kind: 'inspect' | 'write',
    action: () => Promise<void>,
  ) => {
    if (running.current) return;
    running.current = true;
    setBusy(kind);
    setError(null);
    try {
      await action();
    } catch (reason) {
      if (alive.current)
        setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      running.current = false;
      if (alive.current) setBusy(null);
    }
  };
  const cancel = () => {
    if (request.current)
      void api.cancelModelImportPreview(request.current).catch(noop);
  };
  const close = async () => {
    if (busy === 'write') return;
    if (busy === 'inspect') {
      cancel();
      onClose();
      return;
    }
    await run('write', async () => {
      if (proposal?.status === 'awaitingApproval')
        unwrap(await api.changeSets.reject(proposal.id));
      onClose();
    });
  };
  const source = {
    importId: reimport?.importId ?? `import:${identity}`,
    modelId: reimport?.modelId ?? `model:${identity}`,
    resourceId: reimport?.resourceId ?? `asset:${identity}`,
    missingNormals,
    materialPolicy,
    ...(/\.obj$/iu.test(sourcePath) ? { objSettings } : {}),
    sourcePath,
    files: [
      ...new Set([
        sourcePath,
        ...dependencies
          .split('\n')
          .map((path) => path.trim())
          .filter(Boolean),
      ]),
    ],
  };
  const invalidate = () => {
    setSourceRef(null);
    setInspection(null);
    setSelected([]);
    setError(null);
    setResolutions({});
    setResolutionDirty(false);
  };
  const reimportSource = (ref = sourceRef) => ({
    importId: source.importId,
    expectedDescriptorHash: reimport!.expectedDescriptorHash,
    ...(ref
      ? { sourceRef: ref }
      : { sourcePath: source.sourcePath, files: source.files }),
    missingNormals,
    materialPolicy,
    ...(objSettings ? { objSettings } : {}),
    resolutions: Object.entries(resolutions)
      .filter(([, sourceKey]) => sourceKey)
      .map(([previousId, sourceKey]) => ({ previousId, sourceKey })),
  });
  const selectExternal = () =>
    run('inspect', async () => {
      setPhase('请选择外部模型文件…');
      const requestId = crypto.randomUUID();
      request.current = requestId;
      const unsubscribe = api.onModelImportInspectProgress((event) => {
        if (alive.current && event.requestId === requestId)
          setPhase(
            event.phase === 'reading'
              ? '正在读取选定模型与依赖…'
              : '正在构建预览与暂存…',
          );
      });
      try {
        const result = unwrap(
          await api.modelImportSelect({
            requestId,
            importId: source.importId,
            modelId: source.modelId,
            resourceId: source.resourceId,
            missingNormals,
            materialPolicy,
            objSettings,
          }),
        );
        if (alive.current && result) {
          setInspection(null);
          setSourceRef(result.sourceRef);
          setSourcePath('');
          setDependencies('');
          setSelected([]);
          setResolutions({});
          setResolutionDirty(false);
          const preview = reimport
            ? unwrap(
                await api.modelImportReimport({
                  requestId,
                  source: {
                    ...reimportSource(result.sourceRef),
                    resolutions: [],
                  },
                }),
              )
            : { ...result, kind: 'inspection' as const };
          if (alive.current) setInspection(preview);
        }
      } finally {
        unsubscribe();
        if (request.current === requestId) request.current = null;
      }
    });
  const inspect = () =>
    run('inspect', async () => {
      setInspection(null);
      setSelected([]);
      setPhase('正在读取模型与依赖…');
      const requestId = crypto.randomUUID();
      request.current = requestId;
      const unsubscribe = api.onModelImportInspectProgress((event) => {
        if (alive.current && event.requestId === requestId)
          setPhase(
            event.phase === 'reading'
              ? '正在校验模型与贴图…'
              : '正在构建真实网格…',
          );
      });
      try {
        const result = unwrap<ModelImportInspection | ModelImportReimport>(
          await (reimport
            ? api.modelImportReimport({ requestId, source: reimportSource() })
            : api.modelImportInspect({ requestId, source })),
        );
        if (alive.current) {
          setInspection(result);
          setResolutionDirty(false);
        }
      } finally {
        unsubscribe();
        if (request.current === requestId) request.current = null;
      }
    });
  const locked = !!busy || !!proposal;
  return (
    <dialog
      ref={dialog}
      className="studio-text-dialog model-resource-dialog model-import-dialog"
      aria-labelledby="model-import-title"
      data-import-id={source.importId}
      onCancel={(event) => {
        event.preventDefault();
        void close();
      }}
    >
      <form onSubmit={(event) => event.preventDefault()}>
        <header>
          <strong id="model-import-title">
            {reimport ? '重导入模型' : '导入模型'}
          </strong>
          <button
            type="button"
            aria-label="关闭模型导入"
            disabled={busy === 'write'}
            onClick={() => void close()}
          >
            <X />
          </button>
        </header>
        <div className="model-import-content">
          <div className="model-resource-body model-import-settings">
            <p>
              {reimport
                ? '选择新的源文件，检查原有身份与编辑的保留情况。确认前不修改项目；重导入后仍需单独发布，才会更新游戏使用的资源。'
                : '选择外部或项目内模型。先检查兼容性与实际尺寸，再预览文件变更；确认前不会生成正式模型资源。'}
            </p>
            {reimport && (
              <p>
                模型：{reimport.modelId} · 版本：
                {reimport.expectedDescriptorHash.slice(0, 12)}
              </p>
            )}
            <button
              type="button"
              aria-label="选择外部模型"
              disabled={locked}
              onClick={() => void selectExternal()}
            >
              选择外部模型…
            </button>
            {sourceRef && (
              <p>外部模型已暂存，可预览导入变更。原始文件不会被修改。</p>
            )}
            <label>
              模型文件
              <select
                aria-label="导入模型文件"
                value={sourcePath}
                disabled={locked}
                onChange={(event) => {
                  setSourcePath(event.target.value);
                  invalidate();
                }}
              >
                <option value="">选择项目模型文件</option>
                {files
                  .filter((path) => /\.(glb|gltf|obj)$/iu.test(path))
                  .map((path) => (
                    <option key={path} value={path}>
                      {path}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              附加依赖（项目相对路径，每行一个）
              <textarea
                aria-label="模型导入依赖"
                value={dependencies}
                disabled={locked}
                onChange={(event) => {
                  setDependencies(event.target.value);
                  invalidate();
                }}
              />
            </label>
            {!reimport && (
              <label>
                来源与许可
                <input
                  aria-label="模型来源与许可"
                  value={license}
                  maxLength={4096}
                  disabled={locked}
                  onChange={(event) => setLicense(event.target.value)}
                />
              </label>
            )}
            <label>
              缺少法线时
              <select
                aria-label="缺少法线时"
                value={missingNormals}
                disabled={locked}
                onChange={(event) => {
                  setMissingNormals(
                    event.target.value as 'reject' | 'generate-flat',
                  );
                  invalidate();
                }}
              >
                <option value="reject">拒绝并提示</option>
                <option value="generate-flat">生成平面法线（记录转换）</option>
              </select>
            </label>
            <label>
              材质兼容性
              <select
                aria-label="材质兼容性"
                value={materialPolicy}
                disabled={locked}
                onChange={(event) => {
                  setMaterialPolicy(
                    event.target.value as 'strict' | 'base-color-only',
                  );
                  invalidate();
                }}
              >
                <option value="strict">严格保留 · 不支持则阻断</option>
                <option value="base-color-only">
                  仅保留底色 · 记录外观损失
                </option>
              </select>
            </label>
            {materialPolicy === 'base-color-only' && (
              <p>
                将移除已支持简化的高光、法线、自发光等效果和切线，原始文件仍保留。透明及未知扩展等限制不会自动绕过。
              </p>
            )}
            <label>
              OBJ 单位
              <select
                aria-label="OBJ 单位"
                value={unit}
                disabled={locked}
                onChange={(event) => {
                  setUnit(event.target.value);
                  invalidate();
                }}
              >
                <option value="">请选择，不自动猜测</option>
                <option value="1">米</option>
                <option value="0.01">厘米</option>
                <option value="0.001">毫米</option>
              </select>
            </label>
            <label>
              OBJ 向上轴
              <select
                aria-label="OBJ 向上轴"
                value={upAxis}
                disabled={locked}
                onChange={(event) => {
                  setUpAxis(event.target.value as '' | 'Y' | 'Z');
                  invalidate();
                }}
              >
                <option value="">请选择</option>
                <option value="Y">Y 向上</option>
                <option value="Z">Z 向上</option>
              </select>
            </label>
            <p>
              GLB/glTF：静态三角网格。OBJ：静态多边形与 MTL
              底色/贴图，请先指定单位和向上轴。修改设置后需重新检查；外部文件请重新选择。不支持的材质会列入报告。
            </p>
            {inspection && (
              <section
                aria-label="模型兼容性报告"
                data-import-status={inspection.status}
              >
                <strong>
                  {inspection.status === 'ready-to-reimport'
                    ? '匹配完成 · 尚未重导入'
                    : inspection.status === 'preview'
                      ? inspection.report.compatibility ===
                        'converted_with_warnings'
                        ? '已简化 · 请核对外观损失 · 尚未导入'
                        : '检查通过 · 尚未导入'
                      : '导入受阻 · 需要处理限制'}
                </strong>
                <p>
                  {inspection.report.format} · {inspection.report.triangleCount}{' '}
                  三角形 · {inspection.nodes.length} 节点 ·{' '}
                  {inspection.materials.length} 材质
                </p>
                <p>单位：米 · 右手坐标 · Y 向上</p>
                <ModelSurfaceDetails report={inspection.surface} />
                {inspection.kind === 'reimport' && (
                  <section aria-label="重导入身份匹配">
                    <p>
                      新增 {inspection.identity.added.length} 项 · 移除{' '}
                      {inspection.identity.removed.length} 项
                    </p>
                    {inspection.identity.added.map((id) => (
                      <p key={id}>
                        新增：
                        {
                          inspection.identity.mapping?.entries.find(
                            (entry) => entry.id === id,
                          )?.name
                        }{' '}
                        · {id}
                      </p>
                    ))}
                    {inspection.identity.removed.map((id) => (
                      <p key={id}>
                        移除：
                        {
                          inspection.previousMapping?.entries.find(
                            (entry) => entry.id === id,
                          )?.name
                        }{' '}
                        · {id}
                      </p>
                    ))}
                    <details aria-label="重导入资源引用">
                      <summary>
                        重新发布后影响{' '}
                        {inspection.affectedReferences.references.length} 处引用
                        {!inspection.affectedReferences.complete &&
                          '（扫描不完整）'}
                      </summary>
                      <p>
                        只统计场景与 Prefab
                        的稳定模型引用；本次重导入不修改已发布资源或这些场景。
                      </p>
                      {inspection.affectedReferences.diagnostics.map((item) => (
                        <p role="alert" key={`${item.code}:${item.path}`}>
                          {item.path} · {item.message}
                        </p>
                      ))}
                      {inspection.affectedReferences.references.map((item) => (
                        <p
                          key={`${item.documentPath}:${item.objectId}:${item.componentId}`}
                        >
                          {item.documentPath} · {item.objectName} ·{' '}
                          {item.objectId}
                        </p>
                      ))}
                    </details>
                    {inspection.identity.conflicts.map((conflict, index) => (
                      <div key={`${conflict.code}:${index}`}>
                        <p role="alert">
                          {conflict.code === 'EDITED_IDENTITY_REMOVED'
                            ? '已编辑对象在新源中缺失，请明确选择承接对象；无合适对象时应取消并修正源文件。'
                            : '存在身份歧义，请明确选择对应对象。'}
                        </p>
                        {conflict.previousIds.map((previousId) => {
                          const previous =
                            inspection.previousMapping?.entries.find(
                              (entry) => entry.id === previousId,
                            );
                          return (
                            <label key={previousId}>
                              {previous?.name || previousId} · {previousId}
                              <select
                                aria-label={`重导入匹配 ${previousId}`}
                                disabled={locked}
                                value={resolutions[previousId] ?? ''}
                                onChange={(event) => {
                                  setResolutions((value) => ({
                                    ...value,
                                    [previousId]: event.target.value,
                                  }));
                                  setResolutionDirty(true);
                                }}
                              >
                                <option value="">请选择，不自动替换</option>
                                {inspection.report.identityCandidates
                                  .filter(
                                    (candidate) =>
                                      candidate.kind === previous?.kind,
                                  )
                                  .map((candidate) => (
                                    <option
                                      key={candidate.sourceKey}
                                      value={candidate.sourceKey}
                                      disabled={Object.entries(
                                        resolutions,
                                      ).some(
                                        ([id, key]) =>
                                          id !== previousId &&
                                          key === candidate.sourceKey,
                                      )}
                                    >
                                      {candidate.name || candidate.kind} ·{' '}
                                      {candidate.sourceKey.slice(0, 12)}
                                    </option>
                                  ))}
                              </select>
                            </label>
                          );
                        })}
                      </div>
                    ))}
                    {resolutionDirty && <p>匹配选择已修改，请重新检查。</p>}
                  </section>
                )}
                {inspection.report.conversions.map((item) => (
                  <p key={item}>转换：{item}</p>
                ))}
                {inspection.report.limitations.map((item) => (
                  <p
                    role={
                      inspection.report.blockingLimitations.includes(item)
                        ? 'alert'
                        : undefined
                    }
                    key={item}
                  >
                    {inspection.report.blockingLimitations.includes(item)
                      ? '阻断：'
                      : '已明确简化：'}
                    {item}
                  </p>
                ))}
                <details>
                  <summary>依赖与哈希</summary>
                  <ul>
                    {inspection.report.dependencies.map((file) => (
                      <li key={file.path}>
                        <span>{file.path}</span>
                        <small>{file.sha256}</small>
                      </li>
                    ))}
                  </ul>
                </details>
              </section>
            )}
            {proposal && (
              <section aria-label="模型导入文件变更">
                <strong>状态：{proposal.status}</strong>
                <ul>
                  {proposal.files.map((file) => (
                    <li key={file.path}>
                      <span>{file.path}</span>
                      <small>
                        {file.beforeHash ? '更新' : '新建'} ·{' '}
                        {file.afterHash?.slice(0, 12)}
                      </small>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {error && <p role="alert">{error}</p>}
            {busy && (
              <output>
                {busy === 'inspect' ? phase : '正在处理模型导入事务…'}
              </output>
            )}
          </div>
          <div className="model-import-preview">
            {inspection?.preview ? (
              <ModelEditor
                path="import-report.json"
                source={JSON.stringify(inspection.report, null, 2)}
                inspection={
                  inspection as (
                    | ModelImportInspection
                    | ModelImportReimport
                  ) & {
                    preview: NonNullable<ModelImportInspection['preview']>;
                  }
                }
                assets={[]}
                dirty={false}
                disabled={true}
                onChange={noop}
                onSave={noop}
                onDelete={noop}
                onDiagnostics={noop}
                onReload={noop}
                selectedPartId={selected.at(-1) ?? null}
                selectedPartIds={selected}
                onSelectParts={setSelected}
                onSelectPart={(id) => setSelected(id ? [id] : [])}
                onTransform={async () => false}
                editing={false}
                editError={null}
                canUndo={false}
                canRedo={false}
                onUndo={noop}
                onRedo={noop}
                onCancelEdit={noop}
              />
            ) : (
              <p className="panel-empty">
                {busy === 'inspect'
                  ? '正在检查，模型预览将在校验后显示。'
                  : inspection?.kind === 'reimport' &&
                      inspection.status === 'conflict'
                    ? '重导入存在冲突。请在左侧报告选择对应对象，再重新检查；当前模型尚未修改。'
                    : '检查模型后，在这里观察网格、贴图、朝向与尺寸。'}
              </p>
            )}
          </div>
        </div>
        <footer>
          {!proposal && (
            <button
              type="button"
              aria-label="检查导入模型"
              disabled={!!busy || (!sourcePath && !(reimport && sourceRef))}
              onClick={() => void inspect()}
            >
              检查与预览
            </button>
          )}
          {busy === 'inspect' && (
            <button type="button" onClick={cancel}>
              取消检查
            </button>
          )}
          {!proposal && (
            <button
              type="button"
              aria-label="预览模型导入变更"
              disabled={
                !!busy ||
                resolutionDirty ||
                (reimport
                  ? inspection?.status !== 'ready-to-reimport'
                  : inspection?.status !== 'preview' || !license.trim())
              }
              onClick={() =>
                void run('write', async () => {
                  if (!inspection) return;
                  setProposal(
                    unwrap(
                      await api.changeSets.propose({
                        summary: `${reimport ? '重导入' : '导入'}模型 ${sourcePath || '外部模型'}`,
                        operations: [
                          {
                            command: reimport
                              ? 'model.import.reimport'
                              : 'model.import.create',
                            input: {
                              ...(reimport
                                ? reimportSource()
                                : sourceRef
                                  ? {
                                      importId: source.importId,
                                      modelId: source.modelId,
                                      resourceId: source.resourceId,
                                      sourceRef,
                                    }
                                  : source),
                              ...(!reimport ? { license: license.trim() } : {}),
                              ...inspection.report.settings,
                              expectedSettingsHash:
                                inspection.report.settingsHash,
                              expectedSnapshotHash:
                                inspection.report.snapshotHash,
                            },
                          },
                        ],
                      }),
                    ),
                  );
                })
              }
            >
              {reimport ? '预览重导入变更' : '预览导入变更'}
            </button>
          )}
          {(proposal?.status === 'awaitingApproval' ||
            proposal?.status === 'approved') && (
            <button
              type="button"
              aria-label="确认导入模型"
              disabled={!!busy}
              onClick={() =>
                void run('write', async () => {
                  if (proposal.status === 'awaitingApproval')
                    setProposal(
                      unwrap(
                        await api.changeSets.requestApproval(
                          proposal.id,
                          proposal.operations.map((operation) => operation.id),
                        ),
                      ),
                    );
                  setProposal(unwrap(await api.changeSets.apply(proposal.id)));
                })
              }
            >
              {reimport ? '确认重导入' : '确认导入'}
            </button>
          )}
          {proposal?.status === 'applied' && (
            <>
              <button
                type="button"
                disabled={!!busy}
                aria-label="打开已导入模型"
                onClick={() =>
                  void run('write', async () => {
                    await onImported(source.importId);
                    onClose();
                  })
                }
              >
                打开模型
              </button>
              <button
                type="button"
                disabled={!!busy}
                aria-label="撤销本次模型导入"
                onClick={() =>
                  void run('write', async () => {
                    unwrap(await api.changeSets.rollback(proposal.id));
                    setProposal(null);
                  })
                }
              >
                撤销本次导入
              </button>
            </>
          )}
        </footer>
      </form>
    </dialog>
  );
}
