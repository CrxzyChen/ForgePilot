import type { CommandResult } from '../../contracts/commands/result.ts';
import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';
import { useAnimationQuery } from './use-animation-query.ts';
import { useRef, useState } from 'react';
import type { AnimationSource } from '../../contracts/animation-source.ts';
import { applyAnimationConstraints, type AnimationConstraintSet } from '../../animation/animation-constraints.ts';

import { AnimationHistory } from './AnimationHistory.tsx';
const unwrap = <T,>(r: CommandResult<T>) => {
  if (!r.ok) throw Error(r.error.message);
  return r.value;
};
type Props = {
  path: string;
  sourceText: string;
  sourceHash: string;
  disabled: boolean;
  files: string[];
};
export function AnimationConstraintEditor(props: Props) {
  let source: AnimationSource;
  try {
    source = JSON.parse(props.sourceText) as AnimationSource;
    if (!Array.isArray(source.skeletons)) throw Error();
  } catch {
    return <p>请先修正动画源，再编辑约束。</p>;
  }
  return (
    <ConstraintFields
      key={props.path + props.sourceHash}
      {...props}
      source={source}
    />
  );
}
function ConstraintFields({
  path,
  sourceHash,
  source,
  disabled,
  files,
}: Props & { source: AnimationSource }) {
  const api = window.aiGameStudio.workspace;
  const background = useAnimationQuery();
  const [resourcePath, setPath] = useState(
    'animations/constraints/reach.constraints.json',
  );
  const [draft, setDraft] = useState<AnimationConstraintSet | null>(null),
    [hash, setHash] = useState<string | null>(null);
  const [selected, setSelected] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [proposal, setProposal] = useState<StudioChangeSet | null>(null);
  const running = useRef(false);
  const pending =
    proposal?.status === 'awaitingApproval' || proposal?.status === 'approved';
  const locked = disabled || busy || pending;
  const run = async (work: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (e) {
      setError(String(e));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  const load = async () => {
    const file = unwrap(await api.readText(resourcePath));
    const value = JSON.parse(file.source) as AnimationConstraintSet;
    unwrap(
      await background.execute('animation.constraints.preview', {
        path,
        expectedSourceHash: sourceHash,
        constraintPath: resourcePath,
        expectedConstraintHash: file.hash,
        constraints: value,
      }),
    );
    setDraft(value);
    setHash(file.hash);
    setSelected(0);
  };
  const update = (mutate: (value: AnimationConstraintSet) => void) =>
    setDraft((prior) => {
      if (!prior) return prior;
      const next = structuredClone(prior);
      mutate(next);
      return next;
    });
  const current = draft?.constraints[selected];
  const skeleton = source.skeletons.find((s) => s.id === current?.skeletonId);
  let report = '',
    invalid = '';
  if (draft)
    try {
      report = applyAnimationConstraints(source, new Map(), draft)
        .reports.map(
          (r) =>
            `${r.id} · 末端 ${r.actualTip.map((v) => v.toFixed(3)).join(', ')} · 残差 ${r.residual.toFixed(4)}${r.clamped ? ' · 已达到角度/距离限制' : ''}`,
        )
        .join('\n');
    } catch (e) {
      invalid = String(e);
    }
  const add = () => {
    const s = source.skeletons[0];
    if (!s) return;
    const tip = s.bones.find(
        (b) => s.bones.find((p) => p.id === b.parentId)?.parentId != null,
      ),
      joint = s.bones.find((b) => b.id === tip?.parentId);
    if (!tip || !joint?.parentId) {
      setError('需要连续三个关节的骨链。');
      return;
    }
    update((d) =>
      d.constraints.push({
        id: 'constraint:' + crypto.randomUUID(),
        kind: 'two-bone-ik',
        skeletonId: s.id,
        enabled: true,
        rootBoneId: joint.parentId!,
        jointBoneId: joint.id,
        tipBoneId: tip.id,
        target: [1, 1, 0],
        pole: [0, 1, 0],
        minBend: 0,
        maxBend: Math.PI,
        weight: 1,
      }),
    );
    setSelected(draft?.constraints.length ?? 0);
  };
  return (
    <section
      className="directional-shadow-editor animation-machine-editor animation-constraint-editor"
      aria-label="IK 与约束编辑"
      aria-busy={busy}
    >
      <label className="component-field">
        <span>约束文件</span>
        <input
          aria-label="约束文件路径"
          value={resourcePath}
          disabled={locked}
          list="animation-constraint-files"
          onChange={(e) => {
            setPath(e.target.value);
            setDraft(null);
            setHash(null);
          }}
        />
      </label>
      <datalist id="animation-constraint-files">
        {files
          .filter((p) => p.endsWith('.constraints.json'))
          .map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
      </datalist>
      <div className="model-part-actions">
        <button disabled={locked} onClick={() => void run(load)}>
          读取约束
        </button>
        <button
          disabled={locked || files.includes(resourcePath)}
          onClick={() => {
            setDraft({
              schemaVersion: '1.0.0',
              id: 'constraint-set:' + crypto.randomUUID(),
              animationId: source.animationId,
              constraints: [],
            });
            setHash(null);
            setSelected(0);
            setError('');
          }}
        >
          新建约束文件
        </button>
      </div>
      {draft && (
        <>
          <label className="component-field">
            <span>约束</span>
            <select
              aria-label="选择 IK 约束"
              value={selected}
              disabled={locked || !draft.constraints.length}
              onChange={(e) => setSelected(Number(e.target.value))}
            >
              {draft.constraints.map((c, i) => (
                <option key={c.id} value={i}>
                  {i + 1} · {c.id}
                </option>
              ))}
            </select>
          </label>
          <div className="model-part-actions">
            <button
              disabled={locked || draft.constraints.length >= 128}
              onClick={add}
            >
              添加双骨链
            </button>
            <button
              disabled={locked || !current}
              onClick={() => {
                update((d) => d.constraints.splice(selected, 1));
                setSelected(0);
              }}
            >
              删除约束
            </button>
          </div>
          {current && (
            <>
              <label className="component-field">
                <span>启用</span>
                <input
                  type="checkbox"
                  aria-label="启用 IK 约束"
                  checked={current.enabled}
                  disabled={locked}
                  onChange={(e) =>
                    update((d) => {
                      d.constraints[selected].enabled = e.target.checked;
                    })
                  }
                />
              </label>
              <label className="component-field">
                <span>骨架</span>
                <select
                  aria-label="IK 骨架"
                  value={current.skeletonId}
                  disabled={locked}
                  onChange={(e) =>
                    update((d) => {
                      d.constraints[selected].skeletonId = e.target.value;
                    })
                  }
                >
                  {source.skeletons.map((s) => (
                    <option key={s.id}>{s.id}</option>
                  ))}
                </select>
              </label>
              {(['rootBoneId', 'jointBoneId', 'tipBoneId'] as const).map(
                (field, i) => (
                  <label key={field} className="component-field">
                    <span>{['根关节', '中间关节', '末端关节'][i]}</span>
                    <select
                      aria-label={'IK ' + field}
                      value={current[field]}
                      disabled={locked}
                      onChange={(e) =>
                        update((d) => {
                          d.constraints[selected][field] = e.target.value;
                        })
                      }
                    >
                      {skeleton?.bones.map((b) => (
                        <option key={b.id}>{b.id}</option>
                      ))}
                    </select>
                  </label>
                ),
              )}
              {(['target', 'pole'] as const).map((field) => (
                <div key={field}>
                  {[0, 1, 2].map((axis) => (
                    <label key={axis} className="component-field">
                      <span>
                        {field === 'target' ? '目标' : '极向量'} {'XYZ'[axis]}
                      </span>
                      <input
                        type="number"
                        step="0.05"
                        aria-label={`${field} ${'XYZ'[axis]}`}
                        value={current[field][axis]}
                        disabled={locked}
                        onChange={(e) =>
                          update((d) => {
                            d.constraints[selected][field][axis] =
                              e.target.valueAsNumber;
                          })
                        }
                      />
                    </label>
                  ))}
                </div>
              ))}
              {(['minBend', 'maxBend', 'weight'] as const).map((field) => (
                <label key={field} className="component-field">
                  <span>
                    {
                      {
                        minBend: '最小弯曲角 °',
                        maxBend: '最大弯曲角 °',
                        weight: '权重',
                      }[field]
                    }
                  </span>
                  <input
                    type="number"
                    aria-label={'IK ' + field}
                    min="0"
                    max={field === 'weight' ? 1 : 180}
                    step={field === 'weight' ? 0.05 : 1}
                    disabled={locked}
                    value={
                      field === 'weight'
                        ? current[field]
                        : (current[field] * 180) / Math.PI
                    }
                    onChange={(e) =>
                      update((d) => {
                        d.constraints[selected][field] =
                          e.target.valueAsNumber *
                          (field === 'weight' ? 1 : Math.PI / 180);
                      })
                    }
                  />
                </label>
              ))}
            </>
          )}
          <p>
            目标与极向量使用骨架空间。下方为静止姿态求解，不是场景播放。保存后需刷新使用此文件的场景绑定修订。
          </p>
          {invalid ? (
            <p role="alert">{invalid}</p>
          ) : (
            <output>{report || '当前没有启用的约束。'}</output>
          )}
          <div className="model-part-actions">
            <button
              disabled={locked || !!invalid}
              onClick={() =>
                void run(async () => {
                  const preview = unwrap(
                    await background.execute('animation.constraints.preview', {
                      path,
                      expectedSourceHash: sourceHash,
                      constraintPath: resourcePath,
                      expectedConstraintHash: hash,
                      constraints: draft,
                    }),
                  ).data as {
                    operations: {
                      command: string;
                      input: Record<string, unknown>;
                    }[];
                  };
                  setProposal(
                    unwrap(
                      await background.propose({
                        summary: '编辑 IK 约束',
                        operations: preview.operations,
                      }),
                    ),
                  );
                })
              }
            >
              预览约束编辑
            </button>
          </div>
        </>
      )}
      {pending && proposal && (
        <>
          <details open>
            <summary>查看约束变更</summary>
            <pre>{proposal.files.map((f) => f.afterText).join('\n')}</pre>
          </details>
          <div className="model-part-actions">
            <button
              disabled={disabled || busy}
              onClick={() =>
                void run(async () => {
                  if (proposal.status === 'awaitingApproval')
                    unwrap(
                      await api.changeSets.requestApproval(
                        proposal.id,
                        proposal.operations.map((o) => o.id),
                      ),
                    );
                  unwrap(await api.changeSets.apply(proposal.id));
                  setProposal(null);
                  await load();
                })
              }
            >
              确认约束编辑
            </button>
            <button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  unwrap(await api.changeSets.reject(proposal.id));
                  setProposal(null);
                })
              }
            >
              取消约束编辑
            </button>
          </div>
        </>
      )}
      {background.phase && (
        <div className="model-part-actions">
          <output>{background.phase}</output>
          <button
            disabled={background.cancelling}
            onClick={() => void background.cancel()}
          >
            取消动画预览
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {hash && (
        <AnimationHistory
          path={resourcePath}
          sourceHash={hash}
          disabled={!!locked}
          onChanged={async () => {
            try {
              await load();
            } catch {
              setDraft(null);
              setHash(null);
            }
          }}
        />
      )}
    </section>
  );
}
