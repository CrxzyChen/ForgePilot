import type { CommandResult } from '../../contracts/commands/result.ts';
import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';
import { useRef, useState } from 'react';
import { useAnimationQuery } from './use-animation-query.ts';
import { AnimationHistory } from './AnimationHistory.tsx';
import type { AnimationSource, AnimationNode } from '../../contracts/animation-source.ts';
import type { AnimationSkeletonEdit } from '../../animation/animation-skeleton-edit.ts';

const unwrap = <T,>(r: CommandResult<T>) => {
  if (!r.ok) throw Error(r.error.message);
  return r.value;
};
type Props = {
  path: string;
  sourceText: string;
  sourceHash: string;
  disabled: boolean;
  onChanged: () => Promise<void>;
};
export function AnimationSkeletonEditor(props: Props) {
  let source: AnimationSource;
  try {
    source = JSON.parse(props.sourceText) as AnimationSource;
    if (!Array.isArray(source.skeletons) || !Array.isArray(source.skins))
      throw Error();
  } catch {
    return <p>请先修正动画源，再编辑骨架。</p>;
  }
  return (
    <SkeletonFields
      key={props.path + props.sourceHash}
      {...props}
      source={source}
    />
  );
}
function SkeletonFields({
  path,
  sourceHash,
  source,
  disabled,
  onChanged,
}: Props & { source: AnimationSource }) {
  const [draft, setDraft] = useState(() => structuredClone(source.skeletons));
  const [skeletonId, setSkeletonId] = useState(source.skeletons[0]?.id ?? '');
  const [boneId, setBoneId] = useState('');
  const [rebind, setRebind] = useState<string[]>([]);
  const [bindings, setBindings] = useState<
    Record<
      string,
      {
        skeletonId: string;
        boneMap: Record<string, string>;
      }
    >
  >({});
  const [proposal, setProposal] = useState<StudioChangeSet | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<{
    complete: boolean;
    scope: string;
    references: { path: string; pointer: string; id: string }[];
    diagnostics: { path: string; message: string }[];
  } | null>(null);
  const running = useRef(false);
  const api = window.aiGameStudio.workspace;
  const background = useAnimationQuery();
  const pending =
    proposal?.status === 'awaitingApproval' || proposal?.status === 'approved';
  const locked = disabled || busy || pending;
  const skeleton = draft.find((s) => s.id === skeletonId) ?? draft[0];
  const bone =
    skeleton?.bones.find((b) => b.id === boneId) ?? skeleton?.bones[0];
  const update = (mutate: (value: typeof draft) => void) =>
    setDraft((prior) => {
      const next = structuredClone(prior);
      mutate(next);
      return next;
    });
  const updateBone = (mutate: (value: AnimationNode) => void) =>
    update((d) =>
      mutate(
        d
          .find((s) => s.id === skeleton.id)!
          .bones.find((b) => b.id === bone.id)!,
      ),
    );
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
  const edits: AnimationSkeletonEdit[] = [
    ...draft
      .filter(
        (s) =>
          JSON.stringify(s) !==
          JSON.stringify(source.skeletons.find((old) => old.id === s.id)),
      )
      .map((s) => ({ kind: 'skeleton.upsert' as const, skeleton: s })),
    ...source.skeletons
      .filter((s) => !draft.some((d) => d.id === s.id))
      .map((s) => ({ kind: 'skeleton.remove' as const, skeletonId: s.id })),
    ...rebind
      .filter((skinId) => !bindings[skinId])
      .map((skinId) => ({ kind: 'skin.rebind' as const, skinId })),
    ...Object.entries(bindings).map(([skinId, binding]) => ({
      kind: 'skin.bind_skeleton' as const,
      skinId,
      skeletonId: binding.skeletonId,
      boneMap: Object.entries(binding.boneMap).map(
        ([fromBoneId, toBoneId]) => ({ fromBoneId, toBoneId }),
      ),
    })),
  ];
  const mappingIncomplete = Object.entries(bindings).some(
    ([skinId, binding]) => {
      const target = draft.find((s) => s.id === binding.skeletonId);
      const skin = source.skins.find((s) => s.id === skinId)!;
      const values = skin.bindings.map((b) => binding.boneMap[b.boneId]);
      return (
        !target ||
        new Set(values).size !== values.length ||
        values.some((id) => !target.bones.some((b) => b.id === id))
      );
    },
  );
  const createBone = (parentId: string | null): AnimationNode => ({
    id: 'bone:' + crypto.randomUUID(),
    parentId,
    pose: { translation: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
  });
  return (
    <section
      className="animation-machine-editor animation-skeleton-editor"
      aria-label="骨架编辑"
      aria-busy={busy}
    >
      <label className="component-field">
        <span>骨架</span>
        <select
          aria-label="编辑骨架"
          value={skeleton?.id ?? ''}
          disabled={locked}
          onChange={(e) => {
            setSkeletonId(e.target.value);
            setBoneId('');
            setReport(null);
          }}
        >
          {draft.map((s) => (
            <option key={s.id}>{s.id}</option>
          ))}
        </select>
      </label>
      <div className="model-part-actions">
        <button
          disabled={locked}
          onClick={() => {
            const id = 'skeleton:' + crypto.randomUUID();
            update((d) => d.push({ id, bones: [createBone(null)] }));
            setSkeletonId(id);
            setReport(null);
          }}
        >
          新建骨架
        </button>
        <button
          disabled={locked || !skeleton}
          onClick={() => {
            const id = 'skeleton:' + crypto.randomUUID();
            const ids = new Map(
              skeleton.bones.map((b) => [b.id, 'bone:' + crypto.randomUUID()]),
            );
            update((d) =>
              d.push({
                id,
                bones: skeleton.bones.map((b) => ({
                  ...structuredClone(b),
                  id: ids.get(b.id)!,
                  parentId: b.parentId ? ids.get(b.parentId)! : null,
                })),
              }),
            );
            setSkeletonId(id);
            setBoneId('');
            setReport(null);
          }}
        >
          复制骨架
        </button>
        <button
          disabled={locked || !skeleton}
          onClick={() =>
            update((d) => {
              const i = d.findIndex((s) => s.id === skeleton.id);
              d.splice(i, 1);
            })
          }
        >
          删除骨架
        </button>
      </div>
      {skeleton && (
        <>
          <label className="component-field">
            <span>骨骼</span>
            <select
              aria-label="编辑骨骼"
              value={bone?.id ?? ''}
              disabled={locked}
              onChange={(e) => {
                setBoneId(e.target.value);
                setReport(null);
              }}
            >
              {skeleton.bones.map((b) => (
                <option key={b.id}>{b.id}</option>
              ))}
            </select>
          </label>
          {bone && (
            <>
              <label className="component-field">
                <span>父骨骼</span>
                <select
                  aria-label="骨骼父级"
                  value={bone.parentId ?? ''}
                  disabled={locked}
                  onChange={(e) =>
                    updateBone((b) => {
                      b.parentId = e.target.value || null;
                    })
                  }
                >
                  <option value="">根节点</option>
                  {skeleton.bones
                    .filter((b) => b.id !== bone.id)
                    .map((b) => (
                      <option key={b.id}>{b.id}</option>
                    ))}
                </select>
              </label>
              {(['translation', 'rotation', 'scale'] as const).map((field) => (
                <div key={field}>
                  <strong>
                    {field === 'translation'
                      ? '位置'
                      : field === 'rotation'
                        ? '旋转 XYZW'
                        : '缩放'}
                  </strong>
                  {bone.pose[field].map((value, index) => (
                    <label className="component-field" key={index}>
                      <span>{'XYZW'[index]}</span>
                      <input
                        type="number"
                        step="any"
                        aria-label={`骨骼 ${field} ${index}`}
                        value={value}
                        disabled={locked}
                        onChange={(e) =>
                          updateBone((b) => {
                            b.pose[field][index] = e.target.valueAsNumber;
                          })
                        }
                      />
                    </label>
                  ))}
                </div>
              ))}
            </>
          )}
          <div className="model-part-actions">
            <button
              disabled={locked}
              onClick={() => {
                const b = createBone(bone?.id ?? null);
                update((d) =>
                  d.find((s) => s.id === skeleton.id)!.bones.push(b),
                );
                setBoneId(b.id);
                setReport(null);
              }}
            >
              添加骨骼
            </button>
            <button
              disabled={locked || !bone}
              onClick={() =>
                update((d) => {
                  const s = d.find((s) => s.id === skeleton.id)!;
                  s.bones = s.bones.filter((b) => b.id !== bone.id);
                })
              }
            >
              删除骨骼
            </button>
            <button
              disabled={
                locked ||
                !bone ||
                !source.skeletons.some((s) =>
                  s.bones.some((b) => b.id === bone.id),
                )
              }
              onClick={() =>
                void run(async () => {
                  setReport(
                    unwrap(
                      await background.execute(
                        'animation.skeleton.references',
                        {
                          path,
                          expectedSourceHash: sourceHash,
                          ids: [bone.id],
                        },
                      ),
                    ).data as NonNullable<typeof report>,
                  );
                })
              }
            >
              检查骨骼引用
            </button>
          </div>
        </>
      )}
      <details>
        <summary>重新绑定</summary>
        <p>
          修改静止姿态后，显式选择需要重算逆绑定矩阵的蒙皮；顶点权重和动画键保持不变。
        </p>
        {source.skins.map((s) => (
          <label key={s.id} className="component-field">
            <span>{s.id}</span>
            <input
              type="checkbox"
              aria-label={`重绑 ${s.id}`}
              checked={rebind.includes(s.id)}
              disabled={locked || Boolean(bindings[s.id])}
              onChange={(e) =>
                setRebind((prior) =>
                  e.target.checked
                    ? [...prior, s.id]
                    : prior.filter((id) => id !== s.id),
                )
              }
            />
          </label>
        ))}
      </details>
      <details className="animation-skeleton-mapping">
        <summary>绑定到其他骨架</summary>
        <p>
          选择目标骨架，并逐一指定绑定骨骼。保留权重数值，重新计算逆绑定矩阵；动画轨道保持原目标。
        </p>
        {source.skins.map((skin) => {
          const binding = bindings[skin.id];
          const target = draft.find((s) => s.id === binding?.skeletonId);
          return (
            <div key={skin.id}>
              <label className="component-field">
                <span title={skin.id}>{skin.id}</span>
                <select
                  aria-label={`绑定目标 ${skin.id}`}
                  value={binding?.skeletonId ?? ''}
                  disabled={locked}
                  onChange={(e) => {
                    const id = e.target.value;
                    setBindings((prior) => {
                      const next = { ...prior };
                      if (id)
                        next[skin.id] = {
                          skeletonId: id,
                          boneMap: Object.fromEntries(
                            skin.bindings.map((b) => [b.boneId, '']),
                          ),
                        };
                      else delete next[skin.id];
                      return next;
                    });
                  }}
                >
                  <option value="">保留当前骨架</option>
                  {draft
                    .filter((s) => s.id !== skin.skeletonId)
                    .map((s) => (
                      <option key={s.id}>{s.id}</option>
                    ))}
                </select>
              </label>
              {binding &&
                skin.bindings.map((b) => (
                  <label key={b.boneId} className="component-field">
                    <span title={b.boneId}>{b.boneId}</span>
                    <select
                      aria-label={`骨骼映射 ${skin.id} ${b.boneId}`}
                      disabled={locked}
                      value={binding.boneMap[b.boneId] ?? ''}
                      onChange={(e) => {
                        const value = e.target.value;
                        setBindings((prior) => ({
                          ...prior,
                          [skin.id]: {
                            ...prior[skin.id],
                            boneMap: {
                              ...prior[skin.id].boneMap,
                              [b.boneId]: value,
                            },
                          },
                        }));
                      }}
                    >
                      <option value="">选择目标骨骼</option>
                      {target?.bones.map((bone) => (
                        <option
                          key={bone.id}
                          disabled={Object.entries(binding.boneMap).some(
                            ([from, to]) => from !== b.boneId && to === bone.id,
                          )}
                        >
                          {bone.id}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
            </div>
          );
        })}
        {mappingIncomplete && (
          <output>请为每个绑定骨骼选择不同且有效的目标骨骼。</output>
        )}
      </details>
      {report && (
        <details open>
          <summary>
            引用报告 · {report.complete ? '扫描完成' : '扫描不完整'}
          </summary>
          <p>{report.scope}</p>
          {report.references.map((r, i) => (
            <p key={i}>
              {r.path} · {r.pointer}
            </p>
          ))}
          {report.diagnostics.map((d, i) => (
            <p role="alert" key={i}>
              {d.path}：{d.message}
            </p>
          ))}
        </details>
      )}
      <p>不自动删除依赖或迁移动画轨道。预览会检查层级、蒙皮和片段引用。</p>
      {background.phase && (
        <div className="model-part-actions">
          <output>{background.phase}</output>
          <button
            disabled={background.cancelling}
            onClick={() => void background.cancel()}
          >
            取消骨架计算
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="model-part-actions">
        <button
          disabled={locked || !edits.length || mappingIncomplete}
          onClick={() =>
            void run(async () => {
              const preview = unwrap(
                await background.execute('animation.skeleton.edit_preview', {
                  path,
                  expectedSourceHash: sourceHash,
                  edits,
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
                    summary: '编辑骨架与重新绑定',
                    operations: preview.operations,
                  }),
                ),
              );
            })
          }
        >
          预览骨架编辑
        </button>
      </div>
      {pending && (
        <>
          <details>
            <summary>查看骨架变更</summary>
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
                  await onChanged();
                })
              }
            >
              确认骨架编辑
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
              取消骨架编辑
            </button>
          </div>
        </>
      )}
      <AnimationHistory
        path={path}
        sourceHash={sourceHash}
        disabled={Boolean(locked)}
        onChanged={onChanged}
      />
    </section>
  );
}
