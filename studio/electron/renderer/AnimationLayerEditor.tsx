import type { CommandResult } from '../../contracts/commands/result.ts';
import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';
import { useAnimationQuery } from './use-animation-query.ts';
import { AnimationHistory } from './AnimationHistory.tsx';
import { AnimationBlendTreeEditor, newAnimationClipNode } from './AnimationBlendTreeEditor.tsx';
import { useEffect, useRef, useState } from 'react';
import type { AnimationLayerStack } from '../../animation/animation-layer-stack.ts';
import type { AnimationSource } from '../../contracts/animation-source.ts';

const unwrap = <T,>(r: CommandResult<T>): T => {
  if (!r.ok) throw Error(r.error.message);
  return r.value;
};
export function AnimationLayerEditor({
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
    stack: AnimationLayerStack;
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
      className="directional-shadow-editor animation-machine-editor animation-layer-editor"
      aria-label="动画分层定义编辑"
      aria-busy={busy}
    >
      <strong>动画分层定义</strong>
      <label className="component-field">
        <span>动画源</span>
        <select
          aria-label="动画分层动画源"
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
              const stack = JSON.parse(sourceText) as AnimationLayerStack;
              unwrap(
                await background.execute('animation.layer_stack.preview', {
                  path: sourcePath,
                  expectedSourceHash: file.hash,
                  stackPath: path,
                  expectedStackHash: sourceHash,
                  stack,
                }),
              );
              if (token === generation.current)
                setLoaded({
                  key: loadIdentity,
                  source: result.source,
                  hash: file.hash,
                  stack,
                });
            })
          }
        >
          读取动画分层
        </button>
      </div>
      {disabled && <p>请先保存源文件修改，再编辑定义。</p>}
      {loaded && (
        <LayerFields
          key={JSON.stringify([sourceHash, loaded.hash, sourcePath])}
          stack={loaded.stack}
          source={loaded.source}
          disabled={locked}
          onPreview={(stack) =>
            void run(async () => {
              const result = unwrap(
                await background.execute('animation.layer_stack.preview', {
                  path: sourcePath,
                  expectedSourceHash: loaded.hash,
                  stackPath: path,
                  expectedStackHash: sourceHash,
                  stack,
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
                    summary: '编辑动画动画分层',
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
          <p>动画分层变更已预览，确认后保存；已有运行检查点需要重新校验。</p>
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
              确认动画分层编辑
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
              取消动画分层编辑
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
function LayerFields({
  stack,
  source,
  disabled,
  onPreview,
}: {
  stack: AnimationLayerStack;
  source: AnimationSource;
  disabled: boolean;
  onPreview: (stack: AnimationLayerStack) => void;
}) {
  const [draft, setDraft] = useState(() => structuredClone(stack));
  const update = (mutate: (draft: AnimationLayerStack) => void) =>
    setDraft((prior) => {
      const next = structuredClone(prior);
      mutate(next);
      return next;
    });
  const trees = draft.trees;
  const clock =
    trees.flatMap((t) => t.nodes).find((n) => n.kind === 'clip')?.playback
      .simulationTicksPerSecond ?? 60;
  return (
    <div className="animation-machine-fields">
      <label className="component-field">
        <span>基础树</span>
        <select
          aria-label="分层基础树"
          value={draft.baseTreeId}
          disabled={disabled}
          onChange={(e) =>
            update((d) => {
              d.baseTreeId = e.target.value;
            })
          }
        >
          {trees.map((t) => (
            <option key={t.id}>{t.id}</option>
          ))}
        </select>
      </label>
      {draft.layers.map((layer, index) => (
        <div className="animation-definition-row" key={layer.id}>
          <strong>{layer.id}</strong>
          <label className="component-field">
            <span>动画树</span>
            <select
              aria-label={`层动画树 ${layer.id}`}
              value={layer.treeId}
              disabled={disabled}
              onChange={(e) =>
                update((d) => {
                  d.layers.find((l) => l.id === layer.id)!.treeId =
                    e.target.value;
                })
              }
            >
              {trees.map((t) => (
                <option key={t.id}>{t.id}</option>
              ))}
            </select>
          </label>
          <label className="component-field">
            <span>混合方式</span>
            <select
              aria-label={`层混合方式 ${layer.id}`}
              value={layer.mode}
              disabled={disabled}
              onChange={(e) =>
                update((d) => {
                  const i = d.layers.findIndex((l) => l.id === layer.id),
                    l = d.layers[i];
                  const { id, treeId, weight, mask } = l;
                  d.layers[i] =
                    e.target.value === 'additive'
                      ? {
                          id,
                          treeId,
                          weight,
                          mask,
                          mode: 'additive',
                          referenceTreeId: null,
                        }
                      : { id, treeId, weight, mask, mode: 'override' };
                })
              }
            >
              <option value="override">覆盖</option>
              <option value="additive">附加</option>
            </select>
          </label>
          {layer.mode === 'additive' && (
            <label className="component-field">
              <span>参考姿态</span>
              <select
                aria-label={`层参考姿态 ${layer.id}`}
                disabled={disabled}
                value={layer.referenceTreeId ?? ''}
                onChange={(e) =>
                  update((d) => {
                    const l = d.layers.find((l) => l.id === layer.id)!;
                    if (l.mode === 'additive')
                      l.referenceTreeId = e.target.value || null;
                  })
                }
              >
                <option value="">静止姿态</option>
                {trees.map((t) => (
                  <option key={t.id}>{t.id}</option>
                ))}
              </select>
            </label>
          )}
          <label className="component-field">
            <span>权重来源</span>
            <select
              aria-label={`层权重来源 ${layer.id}`}
              value={
                typeof layer.weight === 'number' ? 'constant' : 'parameter'
              }
              disabled={disabled}
              onChange={(e) =>
                update((d) => {
                  d.layers.find((l) => l.id === layer.id)!.weight =
                    e.target.value === 'constant'
                      ? 1
                      : { parameterId: 'weight' };
                })
              }
            >
              <option value="constant">固定数值</option>
              <option value="parameter">参数</option>
            </select>
          </label>
          <label className="component-field">
            <span>{typeof layer.weight === 'number' ? '权重' : '参数 ID'}</span>
            {typeof layer.weight === 'number' ? (
              <input
                aria-label={`层权重 ${layer.id}`}
                type="number"
                min={0}
                max={1}
                step="any"
                value={layer.weight}
                disabled={disabled}
                onChange={(e) =>
                  update((d) => {
                    d.layers.find((l) => l.id === layer.id)!.weight =
                      e.target.valueAsNumber;
                  })
                }
              />
            ) : (
              <input
                aria-label={`层权重参数 ${layer.id}`}
                value={layer.weight.parameterId}
                disabled={disabled}
                onChange={(e) =>
                  update((d) => {
                    d.layers.find((l) => l.id === layer.id)!.weight = {
                      parameterId: e.target.value,
                    };
                  })
                }
              />
            )}
          </label>
          <LayerMask
            mask={layer.mask}
            source={source}
            disabled={disabled}
            layerId={layer.id}
            onChange={(mask) =>
              update((d) => {
                d.layers.find((l) => l.id === layer.id)!.mask = mask;
              })
            }
          />
          <div className="model-part-actions">
            <button
              disabled={disabled || index === 0}
              onClick={() =>
                update((d) => {
                  const i = d.layers.findIndex((l) => l.id === layer.id);
                  [d.layers[i - 1], d.layers[i]] = [
                    d.layers[i],
                    d.layers[i - 1],
                  ];
                })
              }
            >
              上移 {layer.id}
            </button>
            <button
              disabled={disabled || index === draft.layers.length - 1}
              onClick={() =>
                update((d) => {
                  const i = d.layers.findIndex((l) => l.id === layer.id);
                  [d.layers[i + 1], d.layers[i]] = [
                    d.layers[i],
                    d.layers[i + 1],
                  ];
                })
              }
            >
              下移 {layer.id}
            </button>
            <button
              disabled={disabled}
              onClick={() =>
                update((d) => {
                  d.layers = d.layers.filter((l) => l.id !== layer.id);
                })
              }
            >
              删除层 {layer.id}
            </button>
          </div>
        </div>
      ))}
      <div className="model-part-actions">
        <button
          disabled={disabled || draft.layers.length >= 32}
          onClick={() =>
            update((d) => {
              d.layers.push({
                id: 'layer:' + crypto.randomUUID(),
                treeId: d.baseTreeId,
                mode: 'override',
                weight: 1,
                mask: null,
              });
            })
          }
        >
          添加动画层
        </button>
      </div>
      <details className="animation-blend-trees">
        <summary>混合树结构</summary>
        {trees.map((tree) => (
          <AnimationBlendTreeEditor
            key={tree.id}
            tree={tree}
            source={source}
            clock={clock}
            disabled={disabled}
            onChange={(next) =>
              update((d) => {
                d.trees = d.trees.map((t) => (t.id === tree.id ? next : t));
              })
            }
            onDelete={() =>
              update((d) => {
                d.trees = d.trees.filter((t) => t.id !== tree.id);
              })
            }
          />
        ))}
        <div className="model-part-actions">
          <button
            disabled={disabled || !source.clips.length || trees.length >= 32}
            onClick={() =>
              update((d) => {
                const node = newAnimationClipNode(source, clock);
                d.trees.push({
                  schemaVersion: '1.0.0',
                  id: 'tree:' + crypto.randomUUID(),
                  rootId: node.id,
                  nodes: [node],
                });
              })
            }
          >
            添加片段树
          </button>
        </div>
        <p>
          每个混合节点至少两个不同阈值。删除节点或树后请修正根、分支和层引用；预览会拒绝循环或悬空引用。
        </p>
      </details>
      <p>层按列表顺序合成。更改定义后，已有播放检查点需重新校验。</p>
      <div className="model-part-actions">
        <button disabled={disabled} onClick={() => onPreview(draft)}>
          预览动画分层编辑
        </button>
      </div>
    </div>
  );
}
function LayerMask({
  mask,
  source,
  disabled,
  layerId,
  onChange,
}: {
  mask: AnimationLayerStack['layers'][number]['mask'];
  source: AnimationSource;
  disabled: boolean;
  layerId: string;
  onChange: (mask: AnimationLayerStack['layers'][number]['mask']) => void;
}) {
  const targets = [
    ...source.nodes.map((n) => ({ id: n.id, kind: 'node' as const })),
    ...source.skeletons.flatMap((s) =>
      s.bones.map((b) => ({ id: b.id, kind: 'bone' as const })),
    ),
  ];
  const [target, setTarget] = useState(targets[0]?.id ?? '');
  return (
    <details>
      <summary>遮罩</summary>
      <label className="component-field">
        <span>范围</span>
        <select
          aria-label={`层遮罩范围 ${layerId}`}
          value={mask === null ? 'all' : 'selected'}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value === 'all' ? null : [])}
        >
          <option value="all">全部目标</option>
          <option value="selected">指定目标</option>
        </select>
      </label>
      {mask !== null && (
        <>
          <p>
            只影响列出的目标；空列表不影响任何目标，父骨骼选择不自动扩展到子骨骼。
          </p>
          {mask.map((entry, i) => (
            <label className="component-field" key={entry.id}>
              <span title={entry.id}>{entry.id}</span>
              <input
                aria-label={`遮罩权重 ${layerId} ${entry.id}`}
                type="number"
                min={0}
                max={1}
                step="any"
                value={entry.weight}
                disabled={disabled}
                onChange={(e) =>
                  onChange(
                    mask.map((m, j) =>
                      j === i ? { ...m, weight: e.target.valueAsNumber } : m,
                    ),
                  )
                }
              />
              <button
                disabled={disabled}
                onClick={() => onChange(mask.filter((_, j) => j !== i))}
              >
                移除
              </button>
            </label>
          ))}
          <label className="component-field">
            <span>目标</span>
            <select
              aria-label={`新增遮罩目标 ${layerId}`}
              value={target}
              disabled={disabled}
              onChange={(e) => setTarget(e.target.value)}
            >
              {targets.map((t) => (
                <option key={t.id}>{t.id}</option>
              ))}
            </select>
          </label>
          <div className="model-part-actions">
            <button
              disabled={
                disabled || !target || mask.some((m) => m.id === target)
              }
              onClick={() => {
                const entry = targets.find((t) => t.id === target);
                if (entry) onChange([...mask, { ...entry, weight: 1 }]);
              }}
            >
              添加遮罩目标
            </button>
          </div>
        </>
      )}
    </details>
  );
}
