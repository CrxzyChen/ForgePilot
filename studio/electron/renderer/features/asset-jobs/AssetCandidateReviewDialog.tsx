import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Box, ChevronLeft, ChevronRight, RotateCcw, X } from 'lucide-react';
import type {
  AssetCandidate,
  StudioAssetJob,
} from '../../../../contracts/commands/asset-jobs.ts';
import type { AssetCandidateModelPreview } from '../../../../contracts/asset-candidate-preview.ts';
import type { AssetImportReview } from '../../../../contracts/asset-import-review.ts';
import { ChangeSetModelViewport } from '../../ChangeSetModelReview.tsx';
import { ModelSurfaceDetails } from '../../ModelSurfaceDetails.tsx';
import './asset-candidate-review.css';

type Props = {
  job: StudioAssetJob;
  candidate: AssetCandidate;
  thumbnail?: string;
  position: number;
  total: number;
  onPrevious: () => void;
  onNext: () => void;
  onClose: () => void;
  onImported: () => Promise<void>;
};

const describeError = (reason: unknown) =>
  reason instanceof Error ? reason.message : String(reason);

/** Preview and exact import scope share one candidate lifetime and one human confirmation. */
export function AssetCandidateReviewDialog({
  job,
  candidate,
  thumbnail,
  position,
  total,
  onPrevious,
  onNext,
  onClose,
  onImported,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [preview, setPreview] = useState<AssetCandidateModelPreview | null>(
    null,
  );
  const [error, setError] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [ready, setReady] = useState(false);
  const [review, setReview] = useState<AssetImportReview | null>(null);
  const [importError, setImportError] = useState('');
  const [refreshError, setRefreshError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelMessage, setCancelMessage] = useState('');
  const [cancelRequested, setCancelRequested] = useState(false);
  const [imported, setImported] = useState(false);
  const confirmingRef = useRef(false);
  const cancellingRef = useRef(false);
  const mounted = useRef(false);
  const { id: jobId } = job;
  const { id: candidateId, sha256 } = candidate;

  useEffect(() => {
    const element = dialog.current;
    mounted.current = true;
    element?.showModal();
    return () => {
      mounted.current = false;
      element?.close();
    };
  }, []);

  useEffect(() => {
    let active = true;
    const requestId = crypto.randomUUID();
    if (candidate.media.kind !== 'model') {
      void window.aiGameStudio.workspace.assetJobs
        .preview(jobId, candidateId)
        .then((result) => {
          if (!active) return;
          if (!result.ok)
            throw Error(`${result.error.code}: ${result.error.message}`);
          if (
            result.value.candidate.id !== candidateId ||
            result.value.candidate.sha256 !== sha256
          )
            throw Error('候选预览版本不一致，请重新准备。');
          setMediaUrl(result.value.dataUrl);
        })
        .catch((reason) => {
          if (active) setError(describeError(reason));
        });
      return () => {
        active = false;
      };
    }
    void window.aiGameStudio.workspace.assetJobs
      .modelPreview({
        requestId,
        jobId,
        candidateId,
        expectedSha256: sha256,
      })
      .then((result) => {
        if (!active) return;
        if (!result.ok) {
          throw Error(`${result.error.code}: ${result.error.message}`);
        }
        const value = result.value;
        if (
          value.requestId !== requestId ||
          value.jobId !== jobId ||
          value.candidateId !== candidateId ||
          value.sha256 !== sha256 ||
          (value.model.animation &&
            value.model.animation.source.sourceSha256 !== sha256)
        )
          throw Error('候选预览版本不一致，请重新打开。');
        setPreview(value);
      })
      .catch((reason) => {
        if (active) setError(describeError(reason));
      });
    return () => {
      active = false;
      void window.aiGameStudio.workspace
        .cancelModelImportPreview(requestId)
        .catch(() => {});
    };
  }, [attempt, jobId, candidateId, sha256, candidate.media.kind]);

  const alreadyImported =
    imported ||
    (job.status === 'imported' && job.selectedCandidateId === candidateId);
  const eligible =
    !alreadyImported &&
    candidate.reviewState !== 'rejected' &&
    candidate.reviewState !== 'superseded' &&
    (job.status === 'awaitingReview' ||
      (job.status === 'awaitingImportApproval' &&
        job.selectedCandidateId === candidateId));
  useEffect(() => {
    if (!eligible) return;
    let active = true;
    let reviewId: string | undefined;
    const requestId = crypto.randomUUID();
    const cancel = () =>
      void window.aiGameStudio.workspace.assetJobs
        .cancelImportReview({ requestId, reviewId })
        .catch(() => {});
    void window.aiGameStudio.workspace.assetJobs
      .prepareImportReview({
        requestId,
        jobId,
        candidateId,
        expectedSha256: sha256,
      })
      .then((result) => {
        if (!result.ok) {
          if (active)
            setImportError(`${result.error.code}: ${result.error.message}`);
          return;
        }
        reviewId = result.value.reviewId;
        if (!active) {
          cancel();
          return;
        }
        if (
          result.value.requestId !== requestId ||
          result.value.jobId !== jobId ||
          result.value.candidateId !== candidateId ||
          result.value.sha256 !== sha256
        ) {
          cancel();
          setImportError('导入范围与当前候选版本不一致，请重新准备。');
          return;
        }
        setReview(result.value);
      })
      .catch((reason) => {
        if (active) setImportError(describeError(reason));
      });
    return () => {
      active = false;
      cancel();
    };
  }, [attempt, jobId, candidateId, sha256, eligible]);

  const reload = () => {
    if (confirmingRef.current) return;
    setReady(false);
    setPreview(null);
    setError('');
    setMediaUrl('');
    setReview(null);
    setImportError('');
    setCancelMessage('');
    setCancelRequested(false);
    setAttempt((value) => value + 1);
  };
  const canConfirm =
    eligible && Boolean(review) && !importError && ready && !confirming;
  const refresh = async () => {
    try {
      await onImported();
      if (mounted.current) setRefreshError('');
    } catch (reason) {
      if (mounted.current) setRefreshError(describeError(reason));
    }
  };
  const confirm = async () => {
    if (!canConfirm || !review || confirmingRef.current) return;
    confirmingRef.current = true;
    setConfirming(true);
    try {
      const result =
        await window.aiGameStudio.workspace.assetJobs.confirmImportReview({
          reviewId: review.reviewId,
          jobId,
          candidateId,
          expectedSha256: sha256,
          scopeHash: review.scopeHash,
        });
      if (!mounted.current) return;
      if (!result.ok)
        throw Error(`${result.error.code}: ${result.error.message}`);
      setImported(true);
      await refresh();
    } catch (reason) {
      if (mounted.current) {
        setImportError(describeError(reason));
        setReview(null);
      }
    } finally {
      confirmingRef.current = false;
      if (mounted.current) setConfirming(false);
    }
  };
  const cancelImport = async () => {
    if (
      !review ||
      !confirmingRef.current ||
      cancellingRef.current ||
      cancelRequested
    )
      return;
    cancellingRef.current = true;
    setCancelling(true);
    setCancelMessage('');
    try {
      const result =
        await window.aiGameStudio.workspace.assetJobs.cancelImportReview({
          requestId: review.requestId,
          reviewId: review.reviewId,
        });
      if (!mounted.current || !confirmingRef.current) return;
      if (!result.ok)
        throw Error(`${result.error.code}: ${result.error.message}`);
      setCancelRequested(true);
      setCancelMessage(
        result.value.cancelled
          ? '已请求取消，正在等待导入结果。'
          : '导入已进入提交阶段，正在等待结果。',
      );
    } catch (reason) {
      if (mounted.current && confirmingRef.current)
        setCancelMessage(
          `取消请求未完成：${describeError(reason)}。请等待导入结果，或重试取消。`,
        );
    } finally {
      cancellingRef.current = false;
      if (mounted.current) setCancelling(false);
    }
  };
  const reference = preview?.reference;
  const displayName = candidate.modelRevision
    ? (candidate.path.split('/').at(-1) ?? job.outputName)
    : job.outputName;
  const close = () => {
    if (!confirmingRef.current) onClose();
  };

  return createPortal(
    <dialog
      ref={dialog}
      className="asset-candidate-review"
      aria-label={
        candidate.media.kind === 'model' ? '模型候选审阅' : '资源候选审阅'
      }
      aria-busy={confirming}
      data-candidate-id={candidateId}
      data-sha256={sha256}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <header>
        <div>
          <strong>
            <Box /> {displayName}
          </strong>
          <small>
            候选审阅 · {position + 1} / {total} ·{' '}
            {alreadyImported ? '已导入项目' : '尚未导入项目'}
            {candidate.modelRevision && ' · 本地修订，原稿保留'}
          </small>
        </div>
        <button
          aria-label="关闭模型审阅"
          data-action="close-candidate-review"
          disabled={confirming}
          onClick={close}
        >
          <X />
        </button>
      </header>
      <nav aria-label="候选切换">
        <button disabled={confirming || position === 0} onClick={onPrevious}>
          <ChevronLeft /> 上一件
        </button>
        <button disabled={confirming || position + 1 >= total} onClick={onNext}>
          下一件 <ChevronRight />
        </button>
        <span>
          {candidate.media.kind === 'model'
            ? '实际模型 · 原始材质 · 中性审阅光照 · 支持旋转、平移与缩放'
            : '实际候选 · 核对内容与下方导入范围'}
        </span>
        <button onClick={reload} disabled={confirming || alreadyImported}>
          <RotateCcw /> 重新载入
        </button>
      </nav>
      <main>
        <section className="asset-candidate-model" aria-label="实际候选">
          <h3>
            {candidate.media.kind === 'model'
              ? '实际 3D 模型'
              : candidate.media.kind === 'image'
                ? '实际图片'
                : '实际音频'}
          </h3>
          {preview ? (
            <ChangeSetModelViewport
              model={preview.model}
              animation={preview.model.animation}
              neutralEnvironment
              label="候选"
              onReady={setReady}
              readyText={
                preview.model.animation
                  ? '实际模型已显示 · 可核对姿态与内置动作；游戏内光照和运行效果仍需验证'
                  : '模型已显示 · 这是材质与形状预览，游戏内光照和运行效果仍需验证'
              }
            />
          ) : mediaUrl && candidate.media.kind === 'image' ? (
            // oxlint-disable-next-line next/no-img-element
            <img
              className="asset-candidate-image"
              src={mediaUrl}
              alt={displayName}
              onLoad={() => setReady(true)}
              onError={() => {
                setReady(false);
                setError('图片无法显示，请重新准备。');
                setMediaUrl('');
              }}
            />
          ) : mediaUrl && candidate.media.kind === 'audio' ? (
            <>
              {/* Draft music/SFX can have no speech transcript. */}
              {/* oxlint-disable-next-line jsx-a11y/media-has-caption */}
              <audio
                controls
                preload="auto"
                src={mediaUrl}
                aria-label={`试听音频候选 ${candidate.path}`}
                onLoadedData={() => setReady(true)}
                onError={() => {
                  setReady(false);
                  setError('音频无法载入，请重新准备。');
                  setMediaUrl('');
                }}
              />
              <p>请试听后确认导入。</p>
            </>
          ) : error ? (
            <div className="asset-candidate-review-error" role="alert">
              <strong>
                {candidate.media.kind === 'model'
                  ? '无法显示实际模型'
                  : '无法显示实际候选'}
              </strong>
              <p>{error}</p>
              <p>预览失败不会修改模型或导入项目。右侧图片若可用，仅供对照。</p>
              <button onClick={reload} disabled={confirming}>
                重试预览
              </button>
            </div>
          ) : (
            <output>正在校验并准备候选… 可随时关闭或切换候选。</output>
          )}
          <section
            className="asset-import-scope"
            aria-label="导入范围"
            aria-live="polite"
          >
            <h3>{alreadyImported ? '已导入项目' : '本次导入范围'}</h3>
            <ModelSurfaceDetails report={preview?.surface} />
            {review && (
              <>
                <p>{review.summary}</p>
                <p>
                  目标：{review.outputName} · 共 {review.files.length}{' '}
                  个文件（含依赖、资源清单和来源记录）
                </p>
                <ul>
                  {review.files.map((file) => (
                    <li key={file.path} data-import-action={file.action}>
                      <strong>
                        {file.action === 'add'
                          ? '新增'
                          : file.action === 'replace'
                            ? '覆盖'
                            : '删除'}
                      </strong>
                      <code>{file.path}</code>
                    </li>
                  ))}
                </ul>
                {review.warnings.map((warning, index) => (
                  <p key={index} className="asset-import-warning">
                    {warning}
                  </p>
                ))}
              </>
            )}
            {eligible && !review && !importError && (
              <output>
                正在准备目标文件、依赖与校验… 尚未选择或导入候选。
              </output>
            )}
            {!eligible && !alreadyImported && (
              <p>
                {job.status === 'imported'
                  ? '该任务已导入另一候选，此候选仅供查看。'
                  : '此候选当前不能导入。待导入任务仅可确认原来已选择的候选。'}
              </p>
            )}
            {importError && (
              <div className="asset-candidate-review-error" role="alert">
                <p>{importError}</p>
                <button onClick={reload} disabled={confirming}>
                  重新准备并核对
                </button>
              </div>
            )}
            {alreadyImported && (
              <p>
                已完成导入并保留变更记录，无需再次审批。可在项目资源中使用。
              </p>
            )}
            {refreshError && (
              <div className="asset-candidate-review-error" role="alert">
                <p>资源已导入，列表刷新失败：{refreshError}</p>
                <button onClick={() => void refresh()}>刷新列表</button>
              </div>
            )}
          </section>
        </section>
        <aside className="asset-candidate-reference">
          {candidate.media.kind === 'model' && (
            <>
              <h3>{reference ? '生成参考图' : '供应商缩略图'}</h3>
              {preview?.referenceError && (
                <p className="asset-candidate-preview-error" role="alert">
                  参考图不可用：{preview.referenceError}
                </p>
              )}
              {reference || thumbnail ? (
                // oxlint-disable-next-line next/no-img-element
                <img
                  src={reference?.dataUrl ?? thumbnail}
                  alt={
                    reference
                      ? `${job.outputName} 生成参考图`
                      : `${job.outputName} 供应商缩略图`
                  }
                />
              ) : (
                <p>
                  {!preview && !error
                    ? '模型就绪后显示可用的参考图。'
                    : '此候选没有可用的对照图片。'}
                </p>
              )}
              <p>
                {reference
                  ? '参考图用于核对设计；左侧为实际生成模型。'
                  : '缩略图不是实时模型，也不能证明动画可用。'}
              </p>
            </>
          )}
          <dl>
            {candidate.modelRevision && (
              <>
                <dt>本地修订说明</dt>
                <dd>{candidate.modelRevision.reason}</dd>
                <dt>原始候选 SHA-256</dt>
                <dd>{candidate.modelRevision.sourceSha256}</dd>
              </>
            )}
            <dt>文件</dt>
            <dd>{candidate.path}</dd>
            <dt>版本 SHA-256</dt>
            <dd>{sha256}</dd>
            <dt>原始资源</dt>
            <dd>
              {(candidate.bytes / 1024 / 1024).toFixed(2)} MiB
              {candidate.media.kind === 'model' &&
                ` · ${candidate.media.meshes} 网格 · ${candidate.media.materials} 材质 · ${candidate.media.animations} 动画`}
            </dd>
          </dl>
          {candidate.recommendation?.recommended && (
            <p>Copilot 推荐：{candidate.recommendation.reasons.join('；')}</p>
          )}
          <details>
            <summary>生成说明</summary>
            <p>{job.prompt}</p>
          </details>
        </aside>
      </main>
      <footer>
        <p>
          {confirming
            ? cancelMessage || '正在校验并导入，请等待完成。'
            : alreadyImported
              ? '导入完成。'
              : '确认将采用此候选并写入所列文件；不会再次要求审批。'}
        </p>
        <button onClick={close} disabled={confirming}>
          关闭
        </button>
        {confirming && (
          <button
            data-action="cancel-candidate-import"
            onClick={() => void cancelImport()}
            disabled={cancelling || cancelRequested}
          >
            {cancelling
              ? '正在请求取消…'
              : cancelRequested
                ? '等待导入结果…'
                : '取消导入'}
          </button>
        )}
        <button
          className="asset-candidate-select"
          disabled={!canConfirm}
          data-action="confirm-candidate-import"
          onClick={() => void confirm()}
        >
          {alreadyImported ? '已导入' : confirming ? '正在导入…' : '确认导入'}
        </button>
      </footer>
    </dialog>,
    document.body,
  );
}
