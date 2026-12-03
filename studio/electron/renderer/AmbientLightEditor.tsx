import type { CommandResult } from '../../contracts/commands/result.ts';
import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';
import { useRef, useState } from 'react';
import { ambientIntensity } from '../../resource-validation/ambient-light.ts';

function unwrap<T>(result: CommandResult<T>): T {
  if (!result.ok) throw Error(result.error.message);
  return result.value;
}
export function AmbientLightEditor({
  scene,
  objectId,
  componentId,
  value,
  disabled,
  onChanged,
}: {
  scene: string;
  objectId: string;
  componentId: string;
  value: unknown;
  disabled: boolean;
  onChanged: () => Promise<void>;
}) {
  const base = JSON.stringify(value ?? null),
    [draft, setDraft] = useState<{
      base: string;
      text: string;
      reset: boolean;
    } | null>(null);
  const [proposal, setProposal] = useState<StudioChangeSet | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null),
    running = useRef(false);
  let valid = true,
    saved: number | undefined;
  try {
    saved = ambientIntensity(value);
  } catch {
    valid = false;
  }
  const current = draft ?? { base, text: String(saved ?? 0.22), reset: false };
  const stale = !!draft && draft.base !== base,
    locked = disabled || busy || !!proposal;
  const api = window.aiGameStudio.workspace.changeSets;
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
  return (
    <section
      className="directional-shadow-editor ambient-light-editor"
      aria-label="环境底光编辑"
    >
      <p>环境底光 · 首个启用方向光生效。0 关闭，默认 0.22；不是环境反射。</p>
      {!valid && <p role="alert">现有底光配置无效，请重新设置。</p>}
      <label className="component-field">
        <span>底光强度</span>
        <input
          aria-label="底光强度"
          inputMode="decimal"
          disabled={locked || current.reset}
          value={current.text}
          onChange={(e) => setDraft({ ...current, text: e.target.value })}
        />
      </label>
      <label className="component-field">
        <span>恢复默认值</span>
        <input
          aria-label="底光恢复默认值"
          type="checkbox"
          checked={current.reset}
          disabled={locked}
          onChange={(e) => setDraft({ ...current, reset: e.target.checked })}
        />
      </label>
      {stale && !proposal && (
        <p role="alert">配置已被其他操作修改，请重置草稿。</p>
      )}
      {error && <p role="alert">{error}</p>}
      {proposal && (
        <output className="import-model-edit-status">
          {proposal.status === 'applied'
            ? '已保存底光配置。'
            : '底光差异已校验，确认后保存。'}{' '}
          · {proposal.files.length} 个文件
        </output>
      )}
      <div className="model-part-actions">
        {!proposal && (
          <>
            <button
              disabled={locked || !draft || stale}
              onClick={() =>
                void run(async () => {
                  if (!current.reset && !current.text.trim())
                    throw Error('底光强度不能为空。');
                  const fill = current.reset
                    ? null
                    : ambientIntensity(Number(current.text));
                  setProposal(
                    unwrap(
                      await api.propose({
                        summary: '修改环境底光',
                        operations: [
                          {
                            command: 'scene.light.ambient',
                            input: {
                              scene,
                              objectId,
                              componentId,
                              ambientIntensity: fill,
                            },
                          },
                        ],
                      }),
                    ),
                  );
                })
              }
            >
              {busy ? '正在校验…' : '预览底光修改'}
            </button>
            <button
              disabled={busy || !draft}
              onClick={() => {
                setDraft(null);
                setError(null);
              }}
            >
              重置底光草稿
            </button>
          </>
        )}
        {(proposal?.status === 'awaitingApproval' ||
          proposal?.status === 'approved') && (
          <>
            <button
              disabled={disabled || busy}
              onClick={() =>
                void run(async () => {
                  if (proposal.status === 'awaitingApproval')
                    setProposal(
                      unwrap(
                        await api.approve(
                          proposal.id,
                          proposal.operations.map((o) => o.id),
                        ),
                      ),
                    );
                  setProposal(unwrap(await api.apply(proposal.id)));
                  setDraft(null);
                  await onChanged();
                })
              }
            >
              {busy ? '正在保存…' : '确认底光修改'}
            </button>
            <button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  unwrap(await api.reject(proposal.id));
                  setProposal(null);
                })
              }
            >
              取消底光修改
            </button>
          </>
        )}
        {proposal?.status === 'applied' && (
          <>
            <button
              disabled={disabled || busy}
              onClick={() => {
                setProposal(null);
                setDraft(null);
              }}
            >
              继续编辑底光
            </button>
            <button
              disabled={disabled || busy}
              onClick={() =>
                void run(async () => {
                  unwrap(await api.rollback(proposal.id));
                  setProposal(null);
                  setDraft(null);
                  await onChanged();
                })
              }
            >
              撤销底光修改
            </button>
          </>
        )}
      </div>
    </section>
  );
}
