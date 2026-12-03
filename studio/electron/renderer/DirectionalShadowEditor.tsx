import type { CommandResult } from '../../contracts/commands/result.ts';
import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';
import { useRef, useState } from 'react';
import { directionalShadowSettings } from '../../resource-validation/model-shadow-settings.ts';

function unwrap<T>(result: CommandResult<T>): T {
  if (!result.ok) throw Error(result.error.message);
  return result.value;
}
export function DirectionalShadowEditor({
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
  const [draft, setDraft] = useState<{
    base: string;
    enabled: boolean;
    center: string[];
    radius: string;
    resolution: string;
    bias: string;
  } | null>(null);
  const [proposal, setProposal] = useState<StudioChangeSet | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const running = useRef(false),
    base = JSON.stringify(value ?? null);
  let saved;
  try {
    saved = directionalShadowSettings(value);
  } catch {
    /* Show an explicit repairable error below. */
  }
  const current = draft ?? {
    base,
    enabled: !!saved,
    center: (saved?.center ?? [0, 1, 0]).map(String),
    radius: String(saved?.radius ?? 3),
    resolution: String(saved?.resolution ?? 1024),
    bias: String(saved?.bias ?? 0.002),
  };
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
      setError(String(reason instanceof Error ? reason.message : reason));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return (
    <section className="directional-shadow-editor" aria-label="方向光阴影编辑">
      <p>
        实验：首个启用方向光；场景投影目前仅支持 GLB。范围和偏移均为世界米制。
      </p>
      {value !== undefined && !saved && (
        <p role="alert">现有阴影配置无效，请重设后预览。</p>
      )}
      <label className="component-field">
        <span>投射阴影</span>
        <input
          aria-label="投射阴影"
          type="checkbox"
          disabled={locked}
          checked={current.enabled}
          onChange={(e) => setDraft({ ...current, enabled: e.target.checked })}
        />
      </label>
      <label className="component-field vector-field">
        <span>中心（m）</span>
        <span>
          {['X', 'Y', 'Z'].map((axis, i) => (
            <input
              key={axis}
              aria-label={`阴影中心 ${axis}`}
              disabled={locked || !current.enabled}
              inputMode="decimal"
              value={current.center[i]}
              onChange={(e) =>
                setDraft({
                  ...current,
                  center: current.center.map((n, j) =>
                    j === i ? e.target.value : n,
                  ),
                })
              }
            />
          ))}
        </span>
      </label>
      {(['radius', 'bias'] as const).map((field) => (
        <label key={field} className="component-field">
          <span>{field === 'radius' ? '半径（m）' : '偏移（m）'}</span>
          <input
            aria-label={field === 'radius' ? '阴影半径' : '阴影偏移'}
            disabled={locked || !current.enabled}
            inputMode="decimal"
            value={current[field]}
            onChange={(e) => setDraft({ ...current, [field]: e.target.value })}
          />
        </label>
      ))}
      <label className="component-field">
        <span>分辨率</span>
        <select
          aria-label="阴影分辨率"
          disabled={locked || !current.enabled}
          value={current.resolution}
          onChange={(e) => setDraft({ ...current, resolution: e.target.value })}
        >
          {[256, 512, 1024, 2048].map((n) => (
            <option key={n} value={n}>
              {n} × {n}
            </option>
          ))}
        </select>
      </label>
      {stale && !proposal && (
        <p role="alert">配置已被其他操作修改，请重置草稿。</p>
      )}
      {error && <p role="alert">{error}</p>}
      {proposal && (
        <output className="import-model-edit-status">
          {proposal.status === 'applied'
            ? '已保存阴影配置。'
            : '配置差异已校验，确认后保存。'}{' '}
          · {proposal.files.length} 个文件
        </output>
      )}
      <div className="model-part-actions">
        {!proposal && (
          <>
            <button
              disabled={disabled || busy || !draft || stale}
              onClick={() =>
                void run(async () => {
                  if (
                    current.enabled &&
                    [...current.center, current.radius, current.bias].some(
                      (s) => !s.trim(),
                    )
                  )
                    throw Error('中心、半径和偏移不能为空。');
                  const shadow = current.enabled
                    ? directionalShadowSettings({
                        version: 1,
                        center: current.center.map(Number),
                        radius: Number(current.radius),
                        resolution: Number(current.resolution),
                        bias: Number(current.bias),
                      })
                    : null;
                  setProposal(
                    unwrap(
                      await api.propose({
                        summary: '修改方向光阴影',
                        operations: [
                          {
                            command: 'scene.light.shadow',
                            input: { scene, objectId, componentId, shadow },
                          },
                        ],
                      }),
                    ),
                  );
                })
              }
            >
              {busy ? '正在校验…' : '预览阴影修改'}
            </button>
            <button
              disabled={busy || !draft}
              onClick={() => {
                setDraft(null);
                setError(null);
              }}
            >
              重置草稿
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
              {busy ? '正在保存…' : '确认阴影修改'}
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
              取消阴影修改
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
              继续编辑阴影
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
              撤销阴影修改
            </button>
          </>
        )}
      </div>
    </section>
  );
}
