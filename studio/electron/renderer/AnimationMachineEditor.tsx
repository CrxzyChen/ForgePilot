import type { CommandResult } from '../../contracts/commands/result.ts';
import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';
import { useAnimationQuery } from './use-animation-query.ts';
import { AnimationHistory } from './AnimationHistory.tsx';
import { useEffect, useRef, useState } from 'react';
import type { AnimationMachine } from '../../animation/animation-state-machine.ts';
import type { AnimationSource } from '../../contracts/animation-source.ts';

const unwrap = <T,>(r: CommandResult<T>): T => {
  if (!r.ok) throw Error(r.error.message);
  return r.value;
};
export function AnimationMachineEditor({
  path,
  sourceText,
  sourceHash,
  files,
  disabled,
  onChanged,
}: {
  path: string;
  sourceText: string;
  sourceHash: string;
  files: string[];
  disabled: boolean;
  onChanged: () => Promise<void>;
}) {
  const sources = files.filter((p) =>
    /^animations\/.+\.animation\.json$/.test(p),
  );
  const [sourcePath, setSourcePath] = useState(sources[0] ?? '');
  const [loadedState, setLoaded] = useState<{
    key: string;
    source: AnimationSource;
    hash: string;
    machine: AnimationMachine;
  } | null>(null);
  const [proposal, setProposal] = useState<StudioChangeSet | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const running = useRef(false),
    generation = useRef(0);
  useEffect(() => {
    const token = generation.current + 1;
    generation.current = token;
    return () => {
      generation.current = token + 1;
    };
  }, [path, sourceHash, sourcePath]);
  const loadIdentity = JSON.stringify([path, sourceHash, sourcePath]);
  const loaded = loadedState?.key === loadIdentity ? loadedState : null;
  const api = window.aiGameStudio.workspace;
  const background = useAnimationQuery();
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
  const pending =
    proposal?.status === 'awaitingApproval' || proposal?.status === 'approved';
  const locked = disabled || busy || pending;
  return (
    <section
      className="directional-shadow-editor animation-machine-editor"
      aria-label="状态机定义编辑"
      aria-busy={busy}
    >
      <strong>状态机定义</strong>
      <label className="component-field">
        <span>动画源</span>
        <select
          aria-label="状态机动画源"
          value={sourcePath}
          disabled={locked}
          onChange={(e) => setSourcePath(e.target.value)}
        >
          {sources.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
      </label>
      <div className="model-part-actions">
        <button
          disabled={locked || !sourcePath}
          onClick={() =>
            void run(async () => {
              const token = generation.current;
              const file = unwrap(await api.readText(sourcePath));
              const result = unwrap(
                await api.execute('animation.query', {
                  path: sourcePath,
                  expectedSourceHash: file.hash,
                }),
              ).data as { source: AnimationSource };
              const machine = JSON.parse(sourceText) as AnimationMachine;
              unwrap(
                await background.execute('animation.machine.preview', {
                  path: sourcePath,
                  expectedSourceHash: file.hash,
                  machinePath: path,
                  expectedMachineHash: sourceHash,
                  machine,
                }),
              );
              if (token === generation.current)
                setLoaded({
                  key: loadIdentity,
                  source: result.source,
                  hash: file.hash,
                  machine,
                });
            })
          }
        >
          读取状态机
        </button>
      </div>
      {disabled && <p>请先保存源文件修改，再编辑定义。</p>}
      {loaded && (
        <MachineFields
          key={JSON.stringify([sourceHash, loaded.hash, sourcePath])}
          machine={loaded.machine}
          source={loaded.source}
          disabled={locked}
          onPreview={(machine) =>
            void run(async () => {
              const result = unwrap(
                await background.execute('animation.machine.preview', {
                  path: sourcePath,
                  expectedSourceHash: loaded.hash,
                  machinePath: path,
                  expectedMachineHash: sourceHash,
                  machine,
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
                    summary: '编辑动画状态机',
                    operations: result.operations,
                  }),
                ),
              );
            })
          }
        />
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
      {pending && (
        <>
          <p>状态机变更已预览，确认后保存；已有运行检查点需要重新校验。</p>
          <details>
            <summary>查看定义变更</summary>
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
                  setProposal(unwrap(await api.changeSets.apply(proposal.id)));
                  await onChanged();
                })
              }
            >
              确认状态机编辑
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
              取消状态机编辑
            </button>
          </div>
        </>
      )}
      <AnimationHistory
        key={path}
        path={path}
        sourceHash={sourceHash}
        disabled={Boolean(locked)}
        onChanged={onChanged}
      />
    </section>
  );
}
function MachineFields({
  machine,
  source,
  disabled,
  onPreview,
}: {
  machine: AnimationMachine;
  source: AnimationSource;
  disabled: boolean;
  onPreview: (machine: AnimationMachine) => void;
}) {
  const [draft, setDraft] = useState(() => structuredClone(machine));
  const update = (mutate: (draft: AnimationMachine) => void) =>
    setDraft((prior) => {
      const next = structuredClone(prior);
      mutate(next);
      return next;
    });
  const id = (prefix: string) => prefix + ':' + crypto.randomUUID();
  return (
    <div className="animation-machine-fields">
      <label className="component-field">
        <span>入口状态</span>
        <select
          aria-label="入口状态"
          value={draft.entryStateId}
          disabled={disabled}
          onChange={(e) =>
            update((d) => {
              d.entryStateId = e.target.value;
            })
          }
        >
          {draft.states.map((s) => (
            <option key={s.id}>{s.id}</option>
          ))}
        </select>
      </label>
      <details open>
        <summary>状态</summary>
        {draft.states.map((state) => (
          <div className="animation-definition-row" key={state.id}>
            <strong>{state.id}</strong>
            <label className="component-field">
              <span>片段</span>
              <select
                aria-label={`状态片段 ${state.id}`}
                value={state.clipId}
                disabled={disabled}
                onChange={(e) =>
                  update((d) => {
                    d.states.find((s) => s.id === state.id)!.clipId =
                      e.target.value;
                  })
                }
              >
                {source.clips.map((c) => (
                  <option key={c.id}>{c.id}</option>
                ))}
              </select>
            </label>
            <label className="component-field">
              <span>循环</span>
              <select
                aria-label={`状态循环 ${state.id}`}
                value={String(state.loop)}
                disabled={disabled}
                onChange={(e) =>
                  update((d) => {
                    d.states.find((s) => s.id === state.id)!.loop =
                      e.target.value === 'true';
                  })
                }
              >
                <option value="true">循环</option>
                <option value="false">单次</option>
              </select>
            </label>
            <button
              disabled={disabled || draft.states.length === 1}
              onClick={() =>
                update((d) => {
                  d.states = d.states.filter((s) => s.id !== state.id);
                })
              }
            >
              删除状态 {state.id}
            </button>
          </div>
        ))}
        <button
          disabled={disabled || !source.clips.length}
          onClick={() =>
            update((d) => {
              d.states.push({
                id: id('state'),
                clipId: source.clips[0].id,
                loop: true,
              });
            })
          }
        >
          添加状态
        </button>
      </details>
      <details>
        <summary>参数</summary>
        {draft.parameters.map((parameter) => (
          <div className="animation-definition-row" key={parameter.id}>
            <strong>{parameter.id}</strong>
            <label className="component-field">
              <span>类型</span>
              <select
                aria-label={`参数类型 ${parameter.id}`}
                value={typeof parameter.default}
                disabled={disabled}
                onChange={(e) =>
                  update((d) => {
                    const value = e.target.value === 'boolean' ? false : 0;
                    d.parameters.find((p) => p.id === parameter.id)!.default =
                      value;
                    for (const transition of d.transitions)
                      for (const condition of transition.conditions)
                        if (condition.parameterId === parameter.id) {
                          condition.value = value;
                          condition.operator = 'eq';
                        }
                  })
                }
              >
                <option value="boolean">布尔</option>
                <option value="number">数值</option>
              </select>
            </label>
            <label className="component-field">
              <span>默认值</span>
              {typeof parameter.default === 'boolean' ? (
                <select
                  aria-label={`参数默认值 ${parameter.id}`}
                  value={String(parameter.default)}
                  disabled={disabled}
                  onChange={(e) =>
                    update((d) => {
                      d.parameters.find((p) => p.id === parameter.id)!.default =
                        e.target.value === 'true';
                    })
                  }
                >
                  <option value="false">否</option>
                  <option value="true">是</option>
                </select>
              ) : (
                <input
                  aria-label={`参数默认值 ${parameter.id}`}
                  type="number"
                  step="any"
                  value={parameter.default}
                  disabled={disabled}
                  onChange={(e) =>
                    update((d) => {
                      d.parameters.find((p) => p.id === parameter.id)!.default =
                        e.target.valueAsNumber;
                    })
                  }
                />
              )}
            </label>
            <button
              disabled={disabled}
              onClick={() =>
                update((d) => {
                  d.parameters = d.parameters.filter(
                    (p) => p.id !== parameter.id,
                  );
                })
              }
            >
              删除参数 {parameter.id}
            </button>
          </div>
        ))}
        <button
          disabled={disabled}
          onClick={() =>
            update((d) => {
              d.parameters.push({
                id: 'parameter_' + crypto.randomUUID().replaceAll('-', ''),
                default: false,
              });
            })
          }
        >
          添加参数
        </button>
      </details>
      <details open>
        <summary>过渡</summary>
        {draft.transitions.map((transition) => (
          <div className="animation-definition-row" key={transition.id}>
            <strong>{transition.id}</strong>
            {(['from', 'to'] as const).map((field) => (
              <label className="component-field" key={field}>
                <span>{field === 'from' ? '来源' : '目标'}</span>
                <select
                  aria-label={`${field === 'from' ? '过渡来源' : '过渡目标'} ${transition.id}`}
                  value={transition[field]}
                  disabled={disabled}
                  onChange={(e) =>
                    update((d) => {
                      d.transitions.find((t) => t.id === transition.id)![
                        field
                      ] = e.target.value;
                    })
                  }
                >
                  {draft.states.map((s) => (
                    <option key={s.id}>{s.id}</option>
                  ))}
                </select>
              </label>
            ))}
            {(['durationTicks', 'priority'] as const).map((field) => (
              <label className="component-field" key={field}>
                <span>
                  {field === 'durationTicks' ? '混合时长（tick）' : '优先级'}
                </span>
                <input
                  aria-label={`${field} ${transition.id}`}
                  type="number"
                  step={1}
                  value={transition[field]}
                  disabled={disabled}
                  onChange={(e) =>
                    update((d) => {
                      d.transitions.find((t) => t.id === transition.id)![
                        field
                      ] = e.target.valueAsNumber;
                    })
                  }
                />
              </label>
            ))}
            {transition.conditions.map((condition, index) => (
              <div className="animation-definition-condition" key={index}>
                <label className="component-field">
                  <span>参数</span>
                  <select
                    aria-label={`条件参数 ${transition.id} ${index}`}
                    value={condition.parameterId}
                    disabled={disabled}
                    onChange={(e) =>
                      update((d) => {
                        const c = d.transitions.find(
                          (t) => t.id === transition.id,
                        )!.conditions[index];
                        c.parameterId = e.target.value;
                        c.operator = 'eq';
                        c.value = d.parameters.find(
                          (p) => p.id === e.target.value,
                        )!.default;
                      })
                    }
                  >
                    {draft.parameters.map((p) => (
                      <option key={p.id}>{p.id}</option>
                    ))}
                  </select>
                </label>
                <label className="component-field">
                  <span>比较</span>
                  <select
                    aria-label={`条件比较 ${transition.id} ${index}`}
                    value={condition.operator}
                    disabled={disabled}
                    onChange={(e) =>
                      update((d) => {
                        d.transitions.find(
                          (t) => t.id === transition.id,
                        )!.conditions[index].operator = e.target
                          .value as typeof condition.operator;
                      })
                    }
                  >
                    {(typeof condition.value === 'boolean'
                      ? ['eq']
                      : ['eq', 'gt', 'lt']
                    ).map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
                <label className="component-field">
                  <span>值</span>
                  {typeof condition.value === 'boolean' ? (
                    <select
                      aria-label={`条件值 ${transition.id} ${index}`}
                      value={String(condition.value)}
                      disabled={disabled}
                      onChange={(e) =>
                        update((d) => {
                          d.transitions.find(
                            (t) => t.id === transition.id,
                          )!.conditions[index].value =
                            e.target.value === 'true';
                        })
                      }
                    >
                      <option value="false">否</option>
                      <option value="true">是</option>
                    </select>
                  ) : (
                    <input
                      aria-label={`条件值 ${transition.id} ${index}`}
                      type="number"
                      step="any"
                      value={condition.value}
                      disabled={disabled}
                      onChange={(e) =>
                        update((d) => {
                          d.transitions.find(
                            (t) => t.id === transition.id,
                          )!.conditions[index].value = e.target.valueAsNumber;
                        })
                      }
                    />
                  )}
                </label>
                <button
                  disabled={disabled}
                  onClick={() =>
                    update((d) => {
                      d.transitions
                        .find((t) => t.id === transition.id)!
                        .conditions.splice(index, 1);
                    })
                  }
                >
                  删除条件
                </button>
              </div>
            ))}
            <div className="model-part-actions">
              <button
                disabled={disabled || !draft.parameters.length}
                onClick={() =>
                  update((d) => {
                    d.transitions
                      .find((t) => t.id === transition.id)!
                      .conditions.push({
                        parameterId: d.parameters[0].id,
                        operator: 'eq',
                        value: d.parameters[0].default,
                      });
                  })
                }
              >
                添加条件
              </button>
              <button
                disabled={disabled}
                onClick={() =>
                  update((d) => {
                    d.transitions = d.transitions.filter(
                      (t) => t.id !== transition.id,
                    );
                  })
                }
              >
                删除过渡 {transition.id}
              </button>
            </div>
          </div>
        ))}
        <button
          disabled={disabled}
          onClick={() =>
            update((d) => {
              d.transitions.push({
                id: id('transition'),
                from: d.states[0].id,
                to: (d.states[1] ?? d.states[0]).id,
                priority: 0,
                durationTicks: 6,
                conditions: [],
              });
            })
          }
        >
          添加过渡
        </button>
      </details>
      <p>删除后请修正相关入口、条件和过渡引用；预览会检查完整定义。</p>
      <div className="model-part-actions">
        <button disabled={disabled} onClick={() => onPreview(draft)}>
          预览状态机编辑
        </button>
      </div>
    </div>
  );
}
