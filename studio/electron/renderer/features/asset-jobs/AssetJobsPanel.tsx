import { useMemo, useState, useSyncExternalStore } from 'react';
import {
  Image,
  Box,
  CircleAlert,
  Sparkles,
  RotateCcw,
  Library,
} from 'lucide-react';
import { AssetCandidateReviewDialog } from './AssetCandidateReviewDialog.tsx';
import { LocalCharacterPanel } from '../external-art/LocalCharacterPanel.tsx';
import {
  AssetJobsSession,
  assetJobViews,
  assetJobMatchesView,
  type AssetJobView,
} from './asset-jobs-session.ts';
import {
  providerCatalogModels,
  providerCatalogTime,
  type GenerationToolId,
} from '../settings/index.ts';
import type { SettingsSession } from '../settings/index.ts';
import type {
  AssetGenerationCapability,
  StudioAssetJob,
} from '../../../../contracts/commands/asset-jobs.ts';
import type {
  WorkspaceSnapshot,
  WorkspaceFile,
} from '../../../../workspace/workspace-types.ts';
import type { ProviderModelCatalog } from '../../../../settings/provider-model-catalog-service.ts';
type Props = {
  session: AssetJobsSession;
  settingsSession: SettingsSession;
  workspace: WorkspaceSnapshot;
  onOpenLibrary: () => void;
  guarded: (operation: () => Promise<void>) => Promise<void>;
  importAsset: () => void;
  scanMissingResources: () => void;
  repairMissingResource: (path: string) => void;
  missingResources: Array<{ path: string; referencedBy: string[] }>;
  openFile: (file: WorkspaceFile) => Promise<void>;
  refreshCredentialModels: (
    providerId: string,
    credentialId: string,
    refresh?: boolean,
  ) => Promise<ProviderModelCatalog | undefined>;
  submitAssetJob: () => void;
  runAssetJob: (job: StudioAssetJob, retry?: boolean) => void;
  onAssetImported: () => Promise<void>;
  rejectAssetCandidate: (jobId: string, candidateId: string) => void;
  regenerateAssetCandidate: (jobId: string, candidateId: string) => void;
};
const displayValue = (value: unknown): string =>
  typeof value === 'string' ? value : JSON.stringify(value);
export function AssetJobsPanel({
  session: assetJobsSession,
  settingsSession,
  workspace,
  onOpenLibrary,
  guarded,
  importAsset,
  scanMissingResources,
  repairMissingResource,
  missingResources,
  openFile,
  refreshCredentialModels,
  submitAssetJob,
  runAssetJob,
  onAssetImported,
  rejectAssetCandidate,
  regenerateAssetCandidate,
}: Props) {
  const {
    assetJobs,
    assetProviders,
    assetJobView,
    assetCandidatePreviews,
    assetCandidatePreviewStates,
    assetJobDraft,
    assetJobManualModel,
  } = useSyncExternalStore(
    assetJobsSession.subscribe,
    assetJobsSession.getSnapshot,
  );
  const {
    credentials,
    modelCatalogs,
    modelCatalogErrors,
    modelCatalogLoading,
  } = useSyncExternalStore(
    settingsSession.subscribe,
    settingsSession.getSnapshot,
  );
  const setAssetJobView = assetJobsSession.setView;
  const setAssetJobDraft = assetJobsSession.updateDraft;
  const setAssetJobManualModel = assetJobsSession.setManualModel;
  const [reviewTarget, setReviewTarget] = useState<{
    root: string;
    jobId: string;
    candidateId: string;
  } | null>(null);
  const reviewable = assetJobs
    .filter(
      (job) =>
        assetJobMatchesView(job, assetJobView) ||
        (reviewTarget?.root === workspace.root &&
          job.id === reviewTarget.jobId),
    )
    .flatMap((job) => job.candidates.map((candidate) => ({ job, candidate })));
  const reviewIndex =
    reviewTarget?.root === workspace.root
      ? reviewable.findIndex(
          ({ job, candidate }) =>
            job.id === reviewTarget.jobId &&
            candidate.id === reviewTarget.candidateId,
        )
      : -1;
  const review = reviewable[reviewIndex];
  const openReview = (index: number) => {
    const item = reviewable[index];
    if (item)
      setReviewTarget({
        root: workspace.root,
        jobId: item.job.id,
        candidateId: item.candidate.id,
      });
  };

  const assetJobCredentials = credentials.filter(
    (credential) => credential.provider === assetJobDraft.providerId,
  );
  const assetJobCredentialId = assetJobCredentials.some(
    (credential) => credential.id === assetJobDraft.credentialRef,
  )
    ? assetJobDraft.credentialRef
    : (assetJobCredentials[0]?.id ?? '');
  const assetJobCapability: GenerationToolId = assetJobDraft.kind;
  const assetJobCatalog = assetJobCredentialId
    ? modelCatalogs[assetJobCredentialId]
    : undefined;
  const assetJobCatalogModels = providerCatalogModels(
    assetJobCatalog,
    assetJobDraft.providerId,
    assetJobCredentialId,
    assetJobCapability,
  );
  const assetJobStaticModels =
    assetProviders
      .find((provider) => provider.id === assetJobDraft.providerId)
      ?.models.filter((model) => model.kind === assetJobDraft.kind) ?? [];
  const assetJobIsLocal = assetJobDraft.providerId === 'local-placeholder';
  const assetJobModelOptions = assetJobIsLocal
    ? assetJobStaticModels.map((model) => ({
        id: model.id,
        label: model.label,
      }))
    : assetJobCatalogModels;
  const assetJobModelInCatalog = assetJobModelOptions.some(
    (model) => model.id === assetJobDraft.modelId,
  );
  const assetJobUsesManualModel =
    !assetJobIsLocal &&
    (assetJobManualModel ||
      Boolean(
        assetJobDraft.modelId &&
        (assetJobCatalog || modelCatalogErrors[assetJobCredentialId]) &&
        !assetJobModelInCatalog,
      ));
  const assetJobCatalogLoading =
    modelCatalogLoading.includes(assetJobCredentialId);
  const assetJobCatalogError = modelCatalogErrors[assetJobCredentialId];
  const assetJobModelSource = assetJobIsLocal
    ? 'local-catalog'
    : assetJobUsesManualModel
      ? 'manual'
      : (assetJobCatalog?.source ??
        (assetJobCatalogError ? 'error' : 'pending'));
  const visibleAssetJobs = useMemo(
    () => assetJobs.filter((job) => assetJobMatchesView(job, assetJobView)),
    [assetJobView, assetJobs],
  );
  const assetJobViewCounts = useMemo(
    () =>
      Object.fromEntries(
        assetJobViews.map((view) => [
          view.id,
          assetJobs.filter((job) => assetJobMatchesView(job, view.id)).length,
        ]),
      ) as Record<AssetJobView, number>,
    [assetJobs],
  );

  return (
    <div className="side-tool asset-workflow">
      {reviewable.length > 0 && (
        <button data-action="review-models" onClick={() => openReview(0)}>
          <Box /> 审阅资源候选（{reviewable.length}）
        </button>
      )}
      <button onClick={onOpenLibrary}>
        <Library /> 素材库管理器
      </button>
      <button onClick={importAsset}>
        <Image /> 导入资源
      </button>
      <button onClick={scanMissingResources}>
        <CircleAlert /> 扫描缺失引用
      </button>
      <LocalCharacterPanel
        key={workspace.root}
        projectRoot={workspace.root}
        onReview={async (jobId, candidateId) => {
          const lifetime = assetJobsSession.actionsForCurrentLifetime();
          await assetJobsSession.refresh();
          if (!lifetime.current()) return;
          setAssetJobView('review');
          setReviewTarget({ root: workspace.root, jobId, candidateId });
        }}
      />
      <section className="asset-generation-form">
        <header>
          <Sparkles />
          <div>
            <strong>AI 资源生成</strong>
            <small>候选先进入草稿，审阅后才写入资源清单</small>
          </div>
        </header>
        <select
          aria-label="资源生成 Provider"
          value={assetJobDraft.providerId}
          onChange={(event) => {
            const provider = assetProviders.find(
              (item) => item.id === event.target.value,
            );
            const credentialRef =
              credentials.find(
                (credential) => credential.provider === provider?.id,
              )?.id ?? '';
            const discovered = providerCatalogModels(
              modelCatalogs[credentialRef],
              provider?.id ?? '',
              credentialRef,
              assetJobCapability,
            )[0];
            const model = provider?.models.find(
              (item) => item.kind === assetJobDraft.kind,
            );
            if (!provider) return;
            const isLocal = provider.id === 'local-placeholder';
            setAssetJobManualModel(false);
            setAssetJobDraft((current) => ({
              ...current,
              providerId: provider.id,
              credentialRef,
              modelId: isLocal ? (model?.id ?? '') : (discovered?.id ?? ''),
              parameters: model
                ? structuredClone(model.defaults)
                : current.parameters,
              variants: model
                ? Math.min(current.variants, model.maxVariants)
                : current.variants,
              outputName:
                current.kind === 'threeD'
                  ? 'generated-model.glb'
                  : (model?.kind ?? current.kind) === 'image'
                    ? 'generated-asset.png'
                    : 'generated-audio.wav',
            }));
            if (credentialRef)
              void refreshCredentialModels(provider.id, credentialRef);
          }}
        >
          {assetProviders.map((provider) => (
            <option key={provider.id} value={provider.id}>
              {provider.id}
              {provider.testOnly ? ' · 仅测试' : provider.paid ? ' · 付费' : ''}
            </option>
          ))}
        </select>
        <label>
          调用凭证
          <select
            aria-label="资源生成调用凭证"
            disabled={assetJobDraft.providerId === 'local-placeholder'}
            value={
              assetJobDraft.providerId === 'local-placeholder'
                ? ''
                : assetJobCredentialId
            }
            onChange={(event) => {
              const credentialRef = event.target.value;
              const discovered = providerCatalogModels(
                modelCatalogs[credentialRef],
                assetJobDraft.providerId,
                credentialRef,
                assetJobCapability,
              )[0];
              setAssetJobManualModel(false);
              setAssetJobDraft((current) => ({
                ...current,
                credentialRef,
                modelId: discovered?.id ?? '',
              }));
              void refreshCredentialModels(
                assetJobDraft.providerId,
                credentialRef,
              );
            }}
          >
            <option value="">
              {assetJobDraft.providerId === 'local-placeholder'
                ? '不需要凭证'
                : '选择凭证'}
            </option>
            {assetJobCredentials.map((credential) => (
              <option key={credential.id} value={credential.id}>
                {credential.label}
              </option>
            ))}
          </select>
          {assetJobDraft.providerId !== 'local-placeholder' && (
            <button
              disabled={
                !assetJobCredentialId ||
                modelCatalogLoading.includes(assetJobCredentialId)
              }
              onClick={() =>
                void refreshCredentialModels(
                  assetJobDraft.providerId,
                  assetJobCredentialId,
                  true,
                )
              }
            >
              <RotateCcw />
              {modelCatalogLoading.includes(assetJobCredentialId)
                ? '读取模型中'
                : '刷新供应商模型'}
            </button>
          )}
        </label>
        {assetProviders
          .filter((provider) => provider.id === assetJobDraft.providerId)
          .map((provider) => (
            <div
              className={`provider-health ${provider.available ? 'ready' : 'unavailable'}`}
              key={provider.id}
            >
              <strong>{provider.available ? '可用' : '不可用'}</strong>
              <small>{provider.reason}</small>
              <span>
                {assetJobModelOptions.length} 个当前能力模型 ·
                凭证配置存于用户安全存储
              </span>
            </div>
          ))}
        <select
          aria-label="资源类型"
          value={assetJobDraft.kind}
          onChange={(event) => {
            const kind = event.target.value as AssetGenerationCapability;
            const provider = assetProviders.find(
              (item) => item.id === assetJobDraft.providerId,
            );
            const capability = kind;
            const discovered = providerCatalogModels(
              modelCatalogs[assetJobCredentialId],
              assetJobDraft.providerId,
              assetJobCredentialId,
              capability,
            )[0];
            const model = provider?.models.find((item) => item.kind === kind);
            setAssetJobManualModel(false);
            setAssetJobDraft((current) => ({
              ...current,
              kind,
              modelId:
                current.providerId === 'local-placeholder'
                  ? (model?.id ?? '')
                  : (discovered?.id ?? ''),
              parameters: model
                ? structuredClone(model.defaults)
                : current.parameters,
              variants: model
                ? Math.min(current.variants, model.maxVariants)
                : current.variants,
              outputName:
                kind === 'threeD'
                  ? 'generated-model.glb'
                  : kind === 'image'
                    ? 'generated-asset.png'
                    : 'generated-audio.wav',
            }));
          }}
        >
          <option value="image">图片</option>
          <option value="soundEffect">游戏音效</option>
          <option value="music">音乐</option>
          <option value="speechGeneration">语音生成</option>
          <option value="threeD">3D 模型生成</option>
        </select>
        <label
          className="asset-generation-model-field"
          data-model-source={assetJobModelSource}
        >
          <span className="asset-generation-model-heading">
            <span>模型</span>
            {!assetJobIsLocal && (
              <button
                type="button"
                className="model-mode-button"
                disabled={
                  !assetJobCredentialId ||
                  (assetJobUsesManualModel && assetJobModelOptions.length === 0)
                }
                onClick={() => {
                  const manual = !assetJobUsesManualModel;
                  setAssetJobManualModel(manual);
                  if (!manual) {
                    setAssetJobDraft((current) => ({
                      ...current,
                      modelId: assetJobModelOptions[0]?.id ?? '',
                    }));
                  }
                }}
              >
                {assetJobUsesManualModel ? '使用接口目录' : '手动模型 ID'}
              </button>
            )}
          </span>
          {assetJobUsesManualModel ? (
            <input
              className="asset-generation-model-manual"
              aria-label="资源生成手动模型 ID"
              placeholder="输入供应商接受的模型 ID"
              value={assetJobDraft.modelId}
              onChange={(event) => {
                setAssetJobManualModel(true);
                setAssetJobDraft((current) => ({
                  ...current,
                  modelId: event.target.value,
                }));
              }}
            />
          ) : (
            <select
              className="asset-generation-model"
              aria-label="资源生成供应商接口模型"
              disabled={
                !assetJobIsLocal &&
                (!assetJobCredentialId || assetJobCatalogLoading)
              }
              value={assetJobModelInCatalog ? assetJobDraft.modelId : ''}
              onChange={(event) => {
                const model = assetJobStaticModels.find(
                  (item) => item.id === event.target.value,
                );
                setAssetJobDraft((current) => ({
                  ...current,
                  modelId: event.target.value,
                  parameters: model
                    ? structuredClone(model.defaults)
                    : current.parameters,
                  variants: model
                    ? Math.min(current.variants, model.maxVariants)
                    : current.variants,
                }));
              }}
            >
              <option value="">
                {assetJobCatalogLoading
                  ? '正在读取供应商模型…'
                  : assetJobModelOptions.length === 0
                    ? '没有兼容模型'
                    : '选择模型'}
              </option>
              {assetJobModelOptions.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.label === model.id
                    ? model.id
                    : `${model.label} · ${model.id}`}
                </option>
              ))}
            </select>
          )}
          <small className="asset-generation-model-source">
            {assetJobDraft.providerId === 'tripo'
              ? '来源：Tripo 官方文档目录 · 不代表账号已验证'
              : assetJobIsLocal
                ? `来源：内置本地测试目录 · ${assetJobModelOptions.length} 个模型`
                : assetJobUsesManualModel
                  ? assetJobManualModel
                    ? '来源：手动模型 ID · 不作为接口返回模型显示'
                    : '当前项目值（供应商接口未返回）· 已进入手动模式'
                  : assetJobCatalogError
                    ? `供应商接口读取失败：${assetJobCatalogError}`
                    : assetJobCatalogLoading
                      ? '正在调用供应商模型目录接口'
                      : assetJobCatalog
                        ? `来源：供应商接口 · 当前能力 ${assetJobModelOptions.length} / 全部 ${assetJobCatalog.models.length} · ${providerCatalogTime(assetJobCatalog.fetchedAt)}`
                        : '尚未读取供应商模型目录'}
          </small>
          {assetProviders
            .find((item) => item.id === assetJobDraft.providerId)
            ?.models.filter((model) => model.id === assetJobDraft.modelId)
            .map((model) => (
              <small key={model.id}>
                {model.costConfigured
                  ? `项目估价：¥${model.costPerCandidateCny.toFixed(2)}/候选`
                  : '未配置人民币估价 · 费用以供应商账单为准'}
              </small>
            ))}
          {!assetJobIsLocal &&
            !assetJobStaticModels.some(
              (model) => model.id === assetJobDraft.modelId,
            ) && <small>当前无本地估价，费用以供应商账单为准</small>}
        </label>
        {assetJobDraft.kind === 'threeD' ? (
          <label>
            参考图片（可选，留空使用文字生成）
            <input
              aria-label="3D 模型参考图片路径"
              placeholder="references/character.png"
              value={String(assetJobDraft.parameters.imagePath ?? '')}
              onChange={(event) =>
                setAssetJobDraft((current) => {
                  const parameters = { ...current.parameters };
                  delete parameters.imagePath;
                  if (event.target.value.trim())
                    parameters.imagePath = event.target.value.trim();
                  return { ...current, parameters };
                })
              }
            />
            <small>
              项目内 PNG/JPEG，最多 20 MiB；将上传到
              Tripo。模型预览是供应商渲染图，导入后仍需检查真实 3D 效果。
            </small>
          </label>
        ) : assetJobDraft.kind === 'image' ? (
          <label>
            输出尺寸
            <input
              aria-label="图片输出尺寸"
              value={String(assetJobDraft.parameters.size ?? '1280*1280')}
              onChange={(event) =>
                setAssetJobDraft((current) => ({
                  ...current,
                  parameters: {
                    ...current.parameters,
                    size: event.target.value,
                  },
                }))
              }
            />
          </label>
        ) : assetJobDraft.kind === 'speechGeneration' ? (
          <label>
            音色 ID
            <input
              aria-label="百炼音色 ID"
              value={String(
                assetJobDraft.parameters.voice ?? 'longanhuan_v3.6',
              )}
              onChange={(event) =>
                setAssetJobDraft((current) => ({
                  ...current,
                  parameters: {
                    ...current.parameters,
                    voice: event.target.value,
                  },
                }))
              }
            />
          </label>
        ) : assetJobDraft.kind === 'soundEffect' ? (
          <label>
            音效时长（秒）
            <input
              aria-label="音效时长"
              type="number"
              min="0.5"
              max="30"
              step="0.5"
              value={Number(assetJobDraft.parameters.durationSeconds ?? 1)}
              onChange={(event) =>
                setAssetJobDraft((current) => ({
                  ...current,
                  parameters: {
                    ...current.parameters,
                    durationSeconds: event.target.valueAsNumber,
                  },
                }))
              }
            />
          </label>
        ) : (
          <label>
            音乐时长（毫秒）
            <input
              aria-label="音乐时长"
              type="number"
              min="3000"
              max="600000"
              step="1000"
              value={Number(assetJobDraft.parameters.musicLengthMs ?? 30000)}
              onChange={(event) =>
                setAssetJobDraft((current) => ({
                  ...current,
                  parameters: {
                    ...current.parameters,
                    musicLengthMs: event.target.valueAsNumber,
                  },
                }))
              }
            />
          </label>
        )}
        <textarea
          aria-label="资源提示词"
          value={assetJobDraft.prompt}
          placeholder="描述资源内容、构图、风格和透明背景要求"
          onChange={(event) =>
            setAssetJobDraft((current) => ({
              ...current,
              prompt: event.target.value,
            }))
          }
        />
        <input
          aria-label="资源输出名"
          value={assetJobDraft.outputName}
          onChange={(event) =>
            setAssetJobDraft((current) => ({
              ...current,
              outputName: event.target.value,
            }))
          }
        />
        <label>
          候选数
          <input
            type="number"
            min="1"
            max="4"
            value={assetJobDraft.variants}
            onChange={(event) =>
              setAssetJobDraft((current) => ({
                ...current,
                variants: event.target.valueAsNumber,
              }))
            }
          />
        </label>
        <button
          disabled={
            !assetJobDraft.prompt.trim() ||
            !assetJobDraft.modelId.trim() ||
            (assetJobDraft.providerId !== 'local-placeholder' &&
              !assetJobCredentialId)
          }
          onClick={submitAssetJob}
        >
          创建生成任务
        </button>
      </section>
      <section className="asset-job-browser" aria-label="生成任务筛选">
        <header>
          <strong>生成任务</strong>
          <small>
            显示 {visibleAssetJobs.length} / {assetJobs.length}
          </small>
        </header>
        <fieldset aria-label="按任务状态筛选">
          {assetJobViews.map((view) => (
            <button
              key={view.id}
              aria-label={`${view.label}任务 ${assetJobViewCounts[view.id]} 个`}
              aria-pressed={assetJobView === view.id}
              onClick={() => setAssetJobView(view.id)}
            >
              <span>{view.label}</span>
              <output>{assetJobViewCounts[view.id]}</output>
            </button>
          ))}
        </fieldset>
      </section>
      {visibleAssetJobs.length === 0 && (
        <output className="asset-job-empty">
          当前筛选没有任务；可切换“全部”查看历史记录。
        </output>
      )}
      {visibleAssetJobs.map((job) => (
        <article
          className="asset-job-card"
          key={job.id}
          data-status={job.status}
        >
          <header>
            <strong>{job.outputName}</strong>
            <span>{job.status}</span>
          </header>
          <small>
            {job.providerId} · {job.modelId} · {job.kind} ·{' '}
            {job.costEstimateConfigured
              ? `预估 ¥${Number(job.estimatedCostCny ?? 0).toFixed(2)}`
              : '费用以供应商账单为准'}
          </small>
          <small>
            {job.progress.message} · 尝试 {job.attemptHistory.length} 次 ·
            幂等键 {job.idempotencyKey}
          </small>
          {typeof job.progress.fraction === 'number' && (
            <progress
              aria-label={`${job.outputName} 生成进度`}
              max={1}
              value={job.progress.fraction}
            />
          )}
          <p>{job.prompt}</p>
          <small>参数：{JSON.stringify(job.parameters)}</small>
          {job.failure && (
            <code>
              {job.failure.category} · {job.failure.code} ·{' '}
              {job.failure.message}
            </code>
          )}
          <div className="asset-job-actions">
            {['queued', 'awaitingApproval'].includes(job.status) && (
              <button onClick={() => runAssetJob(job)}>运行生成</button>
            )}
            {job.status === 'running' && job.providerId === 'tripo' && (
              <button onClick={() => runAssetJob(job)}>恢复查询</button>
            )}
            {job.status === 'running' && (
              <button
                onClick={() =>
                  void guarded(async () => {
                    await assetJobsSession
                      .actionsForCurrentLifetime()
                      .cancel(job.id);
                  })
                }
              >
                取消
              </button>
            )}
            {['failed', 'cancelled'].includes(job.status) && (
              <button
                disabled={
                  job.failure?.category === 'timeout-ambiguous' &&
                  !job.providerOperationId
                }
                onClick={() => runAssetJob(job, true)}
              >
                重试
              </button>
            )}
            {job.failure?.category === 'timeout-ambiguous' && (
              <>
                <button
                  onClick={() =>
                    void guarded(async () => {
                      await assetJobsSession
                        .actionsForCurrentLifetime()
                        .reconcile(job.id, 'confirmed-not-run');
                    })
                  }
                >
                  确认原请求未执行
                </button>
                <button
                  onClick={() =>
                    void guarded(async () => {
                      if (
                        !window.confirm(
                          '确认供应商已执行原请求？确认后会继续禁止重复调用，等待找回原结果。',
                        )
                      )
                        return;
                      await assetJobsSession
                        .actionsForCurrentLifetime()
                        .reconcile(job.id, 'confirmed-run');
                    })
                  }
                >
                  确认原请求已执行
                </button>
              </>
            )}
          </div>
          {job.candidates.length > 0 && (
            <div className="asset-candidates">
              {job.candidates.map((candidate) => (
                <div key={candidate.id}>
                  {assetCandidatePreviews[candidate.id] &&
                  candidate.mime.startsWith('audio/') ? (
                    // Draft music/SFX can have no speech transcript.
                    // oxlint-disable-next-line jsx-a11y/media-has-caption
                    <audio
                      controls
                      aria-label={`试听音频候选 ${candidate.path}`}
                      preload="metadata"
                      src={assetCandidatePreviews[candidate.id]}
                    />
                  ) : assetCandidatePreviews[candidate.id] ? (
                    // oxlint-disable-next-line next/no-img-element
                    <img
                      src={assetCandidatePreviews[candidate.id]}
                      alt={candidate.path}
                    />
                  ) : (
                    <small
                      className={
                        assetCandidatePreviewStates?.[candidate.id]?.status ===
                        'error'
                          ? 'asset-candidate-preview-error'
                          : ''
                      }
                    >
                      {assetCandidatePreviewStates?.[candidate.id]?.message ??
                        (assetCandidatePreviewStates?.[candidate.id]?.status ===
                        'queued'
                          ? '等待加载预览…'
                          : assetCandidatePreviewStates?.[candidate.id]
                                ?.status === 'loading'
                            ? '正在加载预览…'
                            : candidate.media.kind === 'model'
                              ? '暂无缩略图 · 可打开实际模型'
                              : '正在准备预览…')}
                    </small>
                  )}
                  <small>{candidate.path}</small>
                  <small>
                    {candidate.media.kind === 'image'
                      ? `${candidate.media.width}×${candidate.media.height} · ${candidate.media.format} · ${candidate.media.hasAlpha ? '透明通道' : '无透明通道'}`
                      : candidate.media.kind === 'model'
                        ? `GLB · ${candidate.media.meshes} 个网格 · ${candidate.media.materials} 个材质 · ${candidate.media.animations} 个动画`
                        : `${(candidate.media.durationMs / 1000).toFixed(2)}s · ${candidate.media.codec} · ${candidate.media.sampleRateHz}Hz · ${candidate.media.channels}ch`}
                  </small>
                  <small>
                    SHA-256 {candidate.sha256.slice(0, 12)}… ·{' '}
                    {candidate.reviewState}
                  </small>
                  {candidate.modelRevision && (
                    <small>
                      本地修订 · 原稿保留：{candidate.modelRevision.reason}
                    </small>
                  )}
                  {candidate.recommendation?.recommended && (
                    <small>
                      Copilot 推荐：
                      {candidate.recommendation.reasons.join('；')}
                    </small>
                  )}
                  <button
                    data-action={
                      candidate.media.kind === 'model'
                        ? 'review-model'
                        : 'open-candidate-review'
                    }
                    data-candidate-id={candidate.id}
                    onClick={() =>
                      setReviewTarget({
                        root: workspace.root,
                        jobId: job.id,
                        candidateId: candidate.id,
                      })
                    }
                  >
                    {job.status === 'awaitingImportApproval' &&
                    job.selectedCandidateId === candidate.id
                      ? '核对并确认导入'
                      : job.selectedCandidateId === candidate.id &&
                          job.status === 'imported'
                        ? '查看已导入候选'
                        : candidate.reviewState === 'rejected' ||
                            candidate.reviewState === 'superseded'
                          ? '查看候选'
                          : '审阅并导入'}
                  </button>
                  <button
                    disabled={
                      candidate.reviewState === 'rejected' ||
                      job.status === 'imported'
                    }
                    onClick={() => rejectAssetCandidate(job.id, candidate.id)}
                  >
                    拒绝
                  </button>
                  <button
                    disabled={
                      candidate.reviewState !== 'rejected' ||
                      job.status === 'imported'
                    }
                    onClick={() =>
                      regenerateAssetCandidate(job.id, candidate.id)
                    }
                  >
                    按意见再生成
                  </button>
                </div>
              ))}
            </div>
          )}
        </article>
      ))}
      <h3>已导入资源</h3>
      {workspace.assets.map((asset, index) => {
        const assetId =
          typeof asset.id === 'string' ? asset.id : `asset-${index}`;
        const path = typeof asset.path === 'string' ? asset.path : null;
        const file = path
          ? workspace.files.find((candidate) => candidate.path === path)
          : undefined;
        return (
          <button
            key={assetId}
            onClick={() => file && void openFile(file)}
            title={path ?? assetId}
          >
            <Image />
            <span>{path ?? assetId}</span>
            <small>{displayValue(asset.status ?? 'unknown')}</small>
          </button>
        );
      })}
      {missingResources.map((missing) => (
        <button
          key={missing.path}
          className="missing-resource"
          onClick={() => repairMissingResource(missing.path)}
        >
          <CircleAlert />
          <span>{missing.path}</span>
          <small>{missing.referencedBy.length} 个引用 · 点击修复</small>
        </button>
      ))}
      {review && (
        <AssetCandidateReviewDialog
          key={`${workspace.root}:${review.job.id}:${review.candidate.id}:${review.candidate.sha256}`}
          job={review.job}
          candidate={review.candidate}
          thumbnail={assetCandidatePreviews[review.candidate.id]}
          position={reviewIndex}
          total={reviewable.length}
          onPrevious={() => openReview(reviewIndex - 1)}
          onNext={() => openReview(reviewIndex + 1)}
          onClose={() => setReviewTarget(null)}
          onImported={onAssetImported}
        />
      )}
    </div>
  );
}
