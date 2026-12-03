import type { CommandResult } from '../../contracts/commands/result.ts';
import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';
import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { ModelResourceService } from '../../model/model-resource-service.ts';
import type { queryModelResourceReferences } from '../../model/model-resource-references.ts';

function unwrap<T>(result: CommandResult<T>): T {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}
type ResourceState = ReturnType<ModelResourceService['query']>;
export type ModelBindingTarget = {
  scene: string;
  objectId: string;
  componentId: string;
  expectedSceneHash: string;
  resources: Array<{ id: string; path: string }>;
};
export function ModelResourceDialog({
  path: initialPath,
  initialResourceId,
  dirty,
  onClose,
  binding,
  onChanged,
}: {
  path: string;
  initialResourceId: string;
  dirty: boolean;
  onClose: () => void;
  binding?: ModelBindingTarget;
  onChanged?: () => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const running = useRef(false);
  const [resourceId, setResourceId] = useState(initialResourceId);
  const [path, setPath] = useState(initialPath);
  const action = binding ? '绑定' : '发布';
  const [state, setState] = useState<ResourceState | null>(null);
  const [references, setReferences] = useState<ReturnType<
    typeof queryModelResourceReferences
  > | null>(null);
  const [proposal, setProposal] = useState<StudioChangeSet | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const run = async (action: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  const inspect = async () => {
    setState(null);
    setReferences(null);
    const response = unwrap(
      await window.aiGameStudio.workspace.execute('model.resource.query', {
        path,
        resourceId,
      }),
    );
    const referenceResponse = unwrap(
      await window.aiGameStudio.workspace.execute('model.resource.references', {
        resourceId,
      }),
    );
    setState(response.data as ResourceState);
    setReferences(
      referenceResponse.data as ReturnType<typeof queryModelResourceReferences>,
    );
  };
  const close = () =>
    void run(async () => {
      if (proposal?.status === 'awaitingApproval')
        unwrap(
          await window.aiGameStudio.workspace.changeSets.reject(proposal.id),
        );
      onClose();
    });
  return (
    <dialog
      ref={dialog}
      className="studio-text-dialog model-resource-dialog"
      aria-labelledby="model-resource-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) close();
      }}
    >
      <form onSubmit={(event) => event.preventDefault()}>
        <header>
          <strong id="model-resource-title">模型资源{action}</strong>
          <button
            type="button"
            aria-label={`关闭模型资源${action}`}
            disabled={busy}
            onClick={close}
          >
            <X />
          </button>
        </header>
        <div className="model-resource-body">
          <p className="model-resource-path">{path}</p>
          <label>
            {binding ? '已发布的模型' : '资源 ID'}
            {binding ? (
              <select
                aria-label="选择已发布模型"
                value={resourceId}
                disabled={busy || !!proposal}
                onChange={(event) => {
                  const resource = binding.resources.find(
                    (item) => item.id === event.target.value,
                  );
                  if (!resource) return;
                  setResourceId(resource.id);
                  setPath(resource.path);
                  setState(null);
                  setReferences(null);
                  setError(null);
                }}
              >
                {binding.resources.map((resource) => (
                  <option key={resource.id} value={resource.id}>
                    {resource.id} · {resource.path}
                  </option>
                ))}
              </select>
            ) : (
              <input
                aria-label="模型资源 ID"
                value={resourceId}
                readOnly={path.endsWith('/model.import.json')}
                disabled={busy || !!proposal}
                onChange={(event) => {
                  setResourceId(event.target.value);
                  setState(null);
                  setReferences(null);
                }}
              />
            )}
          </label>
          <p>
            {binding
              ? '只改变选中对象的 mesh 引用，保留脚本、其他组件及手工碰撞体。共享资源更新会影响所有引用实例。'
              : '发布 GLB、资源清单与来源记录。不修改场景、脚本或碰撞体。'}
          </p>
          {binding && (
            <p className="model-resource-path">
              {binding.scene} · {binding.objectId}
            </p>
          )}
          {dirty && (
            <p role="alert">请先保存模型草稿并处理外部修改，再发布资源。</p>
          )}
          {state && (
            <output data-model-resource-status={state.status}>
              <strong>
                {
                  {
                    unpublished: '尚未发布',
                    ready: '资源已发布',
                    stale: '资源已过期，需要重新发布',
                    invalid: '资源异常，请先修复',
                  }[state.status]
                }
              </strong>
              <p className="model-resource-path">{state.artifactPath}</p>
              {state.diagnostics.map((item) => (
                <p key={`${item.code}:${item.path}`}>
                  {item.code} · {item.message}
                </p>
              ))}
            </output>
          )}
          {references && (
            <section
              className="model-resource-references"
              aria-label="模型资源引用"
              data-model-references-complete={String(references.complete)}
            >
              <strong data-model-reference-count={references.references.length}>
                当前引用 · {references.references.length} 处
                {!references.complete && '（扫描不完整）'}
              </strong>
              <p>
                仅统计场景与 Prefab
                的稳定模型引用，包含禁用对象；不包含脚本文字或旧路径引用。
              </p>
              {!references.complete && (
                <p role="alert">
                  不能确认完整影响范围，请修复以下问题后重新检查。
                </p>
              )}
              {references.diagnostics.map((item) => (
                <p role="alert" key={`${item.code}:${item.path}`}>
                  {item.path} · {item.message}
                </p>
              ))}
              {references.complete && references.references.length === 0 && (
                <p>尚无场景或 Prefab 引用此资源。</p>
              )}
              <ul>
                {references.references.map((item) => (
                  <li
                    data-model-reference-row
                    key={`${item.documentPath}:${item.objectId}:${item.componentId}`}
                  >
                    <span>
                      {item.kind === 'prefab' ? 'Prefab' : '场景'} ·{' '}
                      {item.documentPath}
                    </span>
                    <span>
                      {item.objectName} · {item.objectId}
                    </span>
                    <small>
                      {item.componentId} · mesh
                      {(!item.objectEnabled || !item.componentEnabled) &&
                        ' · 已禁用'}
                    </small>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {proposal && (
            <section aria-label={`模型${action}文件预览`}>
              <strong>本次文件变更</strong>
              <ul>
                {proposal.files.map((file) => (
                  <li key={file.path} data-resource-file={file.path}>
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
          {busy && <output>正在处理，请稍候…</output>}
        </div>
        <footer>
          {!proposal && (
            <button
              type="button"
              aria-label="检查模型资源"
              disabled={busy || !resourceId}
              onClick={() => void run(inspect)}
            >
              检查状态
            </button>
          )}
          {!proposal && (
            <button
              type="button"
              aria-label={`预览模型${action}`}
              disabled={
                busy ||
                dirty ||
                !references?.complete ||
                (binding ? state?.status !== 'ready' : !state?.canPublish)
              }
              onClick={() =>
                void run(async () => {
                  if (!state) return;
                  setProposal(
                    unwrap(
                      await window.aiGameStudio.workspace.changeSets.propose({
                        summary: `${action}模型资源 ${resourceId}`,
                        operations: [
                          {
                            command: binding
                              ? 'model.resource.bind'
                              : 'model.resource.publish',
                            input: {
                              path,
                              resourceId,
                              expectedSourceHash: state.sourceHash,
                              expectedManifestHash: state.manifestHash,
                              expectedArtifactHash: state.artifactHash,
                              ...(!binding && references
                                ? {
                                    expectedReferenceRevision:
                                      references.revision,
                                  }
                                : {}),
                              ...(binding
                                ? {
                                    scene: binding.scene,
                                    objectId: binding.objectId,
                                    componentId: binding.componentId,
                                    expectedSceneHash:
                                      binding.expectedSceneHash,
                                  }
                                : {}),
                            },
                          },
                        ],
                      }),
                    ),
                  );
                })
              }
            >
              预览{action}
            </button>
          )}
          {(proposal?.status === 'awaitingApproval' ||
            proposal?.status === 'approved') && (
            <button
              type="button"
              aria-label={`确认${action}模型资源`}
              disabled={busy || dirty}
              onClick={() =>
                void run(async () => {
                  const api = window.aiGameStudio.workspace.changeSets;
                  if (proposal.status === 'awaitingApproval')
                    setProposal(
                      unwrap(
                        await api.approve(
                          proposal.id,
                          proposal.operations.map((operation) => operation.id),
                        ),
                      ),
                    );
                  setProposal(unwrap(await api.apply(proposal.id)));
                  await inspect();
                  await onChanged?.();
                })
              }
            >
              确认{action}
            </button>
          )}
          {proposal?.status === 'applied' && (
            <button
              type="button"
              aria-label={`撤销本次模型${action}`}
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  unwrap(
                    await window.aiGameStudio.workspace.changeSets.rollback(
                      proposal.id,
                    ),
                  );
                  setProposal(null);
                  await inspect();
                  await onChanged?.();
                })
              }
            >
              撤销本次{action}
            </button>
          )}
        </footer>
      </form>
    </dialog>
  );
}
