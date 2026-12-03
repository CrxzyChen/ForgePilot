import type { CommandResult } from '../../contracts/commands/result.ts';
import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';
import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { ModelSurfaceDetails } from './ModelSurfaceDetails.tsx';
import type { ModelSurfaceReport } from '../../contracts/model-surface.ts';

type Candidate = {
  surface?: ModelSurfaceReport;
  animationPath: string;
  modelPath: string;
  operations: { command: string; input: Record<string, unknown> }[];
};
function unwrap<T>(result: CommandResult<T>): T {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}
export function AnimationImportDialog({
  files,
  onClose,
  onImported,
  onChanged,
}: {
  files: string[];
  onClose: () => void;
  onImported: (path: string) => Promise<void>;
  onChanged: () => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const alive = useRef(true);
  const running = useRef(false);
  const inspection = useRef<{ requestId: string; cancelled: boolean } | null>(
    null,
  );
  const [cancelling, setCancelling] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [identity] = useState(() => crypto.randomUUID());
  const [path, setPath] = useState('');
  const [name, setName] = useState('动画资源');
  const [frequency, setFrequency] = useState('60');
  const [normals, setNormals] = useState<'reject' | 'generate-flat'>('reject');
  const [materials, setMaterials] = useState<'legacy' | 'standard-pbr'>('legacy');
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [proposal, setProposal] = useState<StudioChangeSet | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const api = window.aiGameStudio.workspace;
  useEffect(() => {
    alive.current = true;
    dialog.current?.showModal();
    return () => {
      alive.current = false;
      const active = inspection.current;
      if (active) {
        active.cancelled = true;
        void api.modelResourcePreviewCancel(active.requestId).catch(() => {});
      }
    };
  }, [api]);
  const cancelInspection = async () => {
    const active = inspection.current;
    if (!active || active.cancelled) return;
    active.cancelled = true;
    setCancelling(true);
    try {
      unwrap(await api.modelResourcePreviewCancel(active.requestId));
    } catch (reason) {
      if (alive.current)
        setError(reason instanceof Error ? reason.message : String(reason));
    }
  };
  const run = async (label: string, action: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(label);
    setError('');
    try {
      await action();
    } catch (reason) {
      if (alive.current)
        setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      running.current = false;
      if (alive.current) setBusy('');
    }
  };
  const invalidate = () => {
    setCandidate(null);
    setError('');
  };
  const close = () =>
    run('关闭…', async () => {
      if (
        proposal?.status === 'awaitingApproval' ||
        proposal?.status === 'approved'
      )
        unwrap(await api.changeSets.reject(proposal.id));
      onClose();
    });
  const locked = !!busy || !!proposal;
  const valid =
    !!path &&
    !!name.trim() &&
    Number.isInteger(Number(frequency)) &&
    Number(frequency) >= 1 &&
    Number(frequency) <= 1000;
  return (
    <dialog
      ref={dialog}
      className="studio-text-dialog model-resource-dialog"
      aria-labelledby="animation-import-title"
      aria-busy={!!busy}
      onCancel={(event) => {
        event.preventDefault();
        void close();
      }}
    >
      <form onSubmit={(event) => event.preventDefault()}>
        <header>
          <strong id="animation-import-title">导入动画 GLB</strong>
          <button
            type="button"
            aria-label="关闭动画导入"
            disabled={!!busy}
            onClick={() => void close()}
          >
            <X />
          </button>
        </header>
        <div className="model-resource-body model-import-settings">
          <p>
            选择项目内的
            GLB，导入骨架、蒙皮、片段和可编辑模型。导入后可将动画绑定到场景网格。
          </p>
          <label>
            动画文件
            <select
              aria-label="动画 GLB 文件"
              value={path}
              disabled={locked}
              onChange={(event) => {
                setPath(event.target.value);
                invalidate();
              }}
            >
              <option value="">选择项目内 GLB</option>
              {files
                .filter((file) => file.endsWith('.glb'))
                .map((file) => (
                  <option key={file} value={file}>
                    {file}
                  </option>
                ))}
            </select>
          </label>
          {!files.some((file) => file.endsWith('.glb')) && (
            <p>项目中没有 GLB，请先将源文件放入项目目录并刷新文件列表。</p>
          )}
          <label>
            资源名称
            <input
              aria-label="动画资源名称"
              maxLength={160}
              value={name}
              disabled={locked}
              onChange={(event) => {
                setName(event.target.value);
                invalidate();
              }}
            />
          </label>
          <label>
            动画时间精度（每秒 tick）
            <input
              aria-label="动画时间精度"
              type="number"
              min={1}
              max={1000}
              value={frequency}
              disabled={locked}
              onChange={(event) => {
                setFrequency(event.target.value);
                invalidate();
              }}
            />
          </label>
          <label>
            缺少法线时
            <select
              aria-label="动画缺少法线时"
              value={normals}
              disabled={locked}
              onChange={(event) => {
                setNormals(event.target.value as typeof normals);
                invalidate();
              }}
            >
              <option value="reject">拒绝并提示</option>
              <option value="generate-flat">生成平面法线</option>
            </select>
          </label>
          <label>
            材质导入
            <select aria-label="动画材质导入" value={materials} disabled={locked}
              onChange={(event) => { setMaterials(event.target.value as typeof materials); invalidate(); }}>
              <option value="legacy">基础材质（保持原行为）</option>
              <option value="standard-pbr">标准 PBR · 保留内嵌贴图与采样设置</option>
            </select>
          </label>
          <p>此入口支持内嵌图片的 GLB；外部图片依赖需通过共享导入命令明确指定。</p>
          {candidate && (
              <ModelSurfaceDetails report={candidate.surface} />
            )}
            {candidate && (
            <output>
              检查通过，将生成动画源和模型。请预览文件变更后确认。
            </output>
          )}
          {proposal && (
            <section aria-label="动画导入文件变更">
              <strong>
                {proposal.status === 'applied' ? '已导入' : '文件变更预览'}
              </strong>
              <ul>
                {proposal.files.map((file) => (
                  <li key={file.path}>
                    {file.beforeHash === null
                      ? '新增'
                      : file.afterHash === null
                        ? '删除'
                        : '修改'}{' '}
                    · {file.path}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {busy && <output>{busy}</output>}
          {error && (
            <p className="inline-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <footer>
          {!proposal && (
            <>
              <button
                type="button"
                disabled={!!busy || !valid}
                onClick={() =>
                  void run('正在后台检查动画…', async () => {
                    setCandidate(null);
                    const active = {
                      requestId: crypto.randomUUID(),
                      cancelled: false,
                    };
                    inspection.current = active;
                    setInspecting(true);
                    try {
                      const result = unwrap(
                        await api.animationImportInspect({
                          requestId: active.requestId,
                          source: {
                            sourcePath: path,
                            name: name.trim(),
                            ticksPerSecond: Number(frequency),
                            missingNormals: normals,
                            ...(materials === 'standard-pbr' ? { materialMode: materials } : {}),
                            importId: `import:${identity}`,
                            animationId: `animation:${identity}`,
                            modelId: `model:${identity}`,
                            resourceId: `mesh:${identity}`,
                          },
                        }),
                      );
                      if (alive.current && !active.cancelled)
                        setCandidate(result.data as Candidate);
                    } catch (reason) {
                      if (!active.cancelled) throw reason;
                    } finally {
                      if (inspection.current === active)
                        inspection.current = null;
                      if (alive.current) {
                        setCancelling(false);
                        setInspecting(false);
                      }
                    }
                  })
                }
              >
                检查动画
              </button>
              {inspecting && (
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={() => void cancelInspection()}
                >
                  {cancelling ? '正在取消…' : '取消检查'}
                </button>
              )}
              <button
                type="button"
                disabled={!!busy || !candidate}
                onClick={() =>
                  void run('正在后台生成变更预览…', async () => {
                    if (!candidate) return;
                    setProposal(
                      unwrap(
                        await api.changeSets.propose({
                          summary: `导入动画 ${name}`,
                          operations: candidate.operations,
                        }),
                      ),
                    );
                  })
                }
              >
                预览导入变更
              </button>
            </>
          )}
          {(proposal?.status === 'awaitingApproval' ||
            proposal?.status === 'approved') && (
            <button
              type="button"
              disabled={!!busy}
              onClick={() =>
                void run('正在导入…', async () => {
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
                  await onChanged();
                })
              }
            >
              确认导入动画
            </button>
          )}
          {proposal?.status === 'applied' && (
            <>
              <button
                type="button"
                disabled={!!busy}
                onClick={() =>
                  void run('打开动画…', async () => {
                    if (candidate) {
                      await onImported(candidate.animationPath);
                      onClose();
                    }
                  })
                }
              >
                打开动画
              </button>
              <button
                type="button"
                disabled={!!busy}
                onClick={() =>
                  void run('正在撤销导入…', async () => {
                    unwrap(await api.changeSets.rollback(proposal.id));
                    setProposal(null);
                    setCandidate(null);
                    await onChanged();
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
