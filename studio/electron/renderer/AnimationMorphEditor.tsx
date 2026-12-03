import type { CommandResult } from '../../contracts/commands/result.ts';
import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';
import { useAnimationQuery } from './use-animation-query.ts';
import { useId, useMemo, useRef, useState } from 'react';
import type { AnimationSource } from '../../contracts/animation-source.ts';
import type { AnimationMorphSet } from '../../animation/animation-morph.ts';

import { AnimationHistory } from './AnimationHistory.tsx';
const unwrap = <T,>(r: CommandResult<T>) => {
  if (!r.ok) throw Error(r.error.message);
  return r.value;
};
type Props = {
  path: string;
  sourceText: string;
  sourceHash: string;
  files: string[];
  disabled: boolean;
};
export function AnimationMorphEditor(props: Props) {
  let source: AnimationSource;
  try {
    source = JSON.parse(props.sourceText);
    if (!source.skins?.length && !source.meshes?.length) throw Error();
  } catch {
    return <p>当前动画没有可编辑的网格变形资源。</p>;
  }
  return (
    <Fields key={props.path + props.sourceHash} {...props} source={source} />
  );
}
function Fields({
  path,
  sourceHash,
  source,
  files,
  disabled,
}: Props & { source: AnimationSource }) {
  const api = window.aiGameStudio.workspace;
  const background = useAnimationQuery();
  const vertexOptionsId = useId();
  const [resourcePath, setPath] = useState(
    files.find((p) => p.endsWith('.morph.json')) ?? '',
  );
  const [draft, setDraft] = useState<AnimationMorphSet | null>(null),
    [hash, setHash] = useState<string | null>('');
  const [newPath, setNewPath] = useState(
    'animations/morphs/expression.morph.json',
  );
  const bindings = [...source.skins, ...(source.meshes ?? [])];
  const [newSkinId, setNewSkinId] = useState(bindings[0]?.id ?? '');
  const [context, setContext] = useState<{
    modelPath: string;
    expectedModelHash: string;
    skinId?: string;
    meshBindingId?: string;
  } | null>(null);
  const [targetId, setTarget] = useState(''),
    [clipId, setClip] = useState(source.clips[0]?.id ?? '');
  const [keyId, setKey] = useState(''),
    [vertexId, setVertex] = useState('');
  const [newVertexId, setNewVertexId] = useState('');
  const [savedTargets, setSavedTargets] = useState<string[]>([]);
  const [migrationTarget, setMigrationTarget] = useState('');
  const [newTick, setNewTick] = useState('0'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [proposal, setProposal] = useState<StudioChangeSet | null>(null),
    running = useRef(false);
  const pending =
      proposal?.status === 'awaitingApproval' ||
      proposal?.status === 'approved',
    locked = disabled || busy || pending;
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
  const resolveContext = async (skinId: string) => {
    const dependencies = unwrap(
      await api.execute('animation.dependencies', {
        path,
        expectedSourceHash: sourceHash,
      }),
    ).data as {
      meshes: { skinId: string; sourcePath: string; sourceHash: string }[];
      nodeMeshes?: {
        meshBindingId: string;
        sourcePath: string;
        sourceHash: string;
      }[];
    };
    const node = source.meshes?.some((m) => m.id === skinId);
    const model = node
      ? dependencies.nodeMeshes?.find((m) => m.meshBindingId === skinId)
      : dependencies.meshes.find((m) => m.skinId === skinId);
    if (!model) throw Error('找不到变形资源的模型源。');
    return {
      ...(node ? { meshBindingId: skinId } : { skinId }),
      modelPath: model.sourcePath,
      expectedModelHash: model.sourceHash,
    };
  };
  const load = async () => {
    const file = unwrap(await api.readText(resourcePath)),
      value = JSON.parse(file.source) as AnimationMorphSet;
    const skin = bindings.find(
      (s) =>
        s.meshResourceId === value.meshResourceId &&
        s.meshPartId === value.meshPartId,
    );
    if (!skin) throw Error('变形资源与当前动画的网格不匹配。');
    const next = await resolveContext(skin.id);
    unwrap(
      await background.execute('animation.morph.preview', {
        sourcePath: path,
        expectedSourceHash: sourceHash,
        morphPath: resourcePath,
        expectedMorphHash: file.hash,
        ...next,
        morph: value,
      }),
    );
    setContext(next);
    setDraft(value);
    setSavedTargets(value.targets.map((t) => t.id));
    setMigrationTarget('');
    setHash(file.hash);
    setTarget(value.targets[0].id);
    setKey('');
    setVertex(value.targets[0].deltas[0]?.vertexId ?? '');
  };
  const update = (mutate: (d: AnimationMorphSet) => void) =>
    setDraft((prior) => {
      if (!prior) return prior;
      const next = structuredClone(prior);
      mutate(next);
      return next;
    });
  const target = draft?.targets.find((t) => t.id === targetId),
    track = draft?.tracks.find(
      (t) => t.targetId === targetId && t.clipId === clipId,
    );
  const key = track?.keys.find((k) => k.id === keyId),
    delta = target?.deltas.find((d) => d.vertexId === vertexId);
  const duration =
    source.clips.find((c) => c.id === clipId)?.durationTicks ?? 0;
  const vertices = useMemo(
    () =>
      new Set(
        context?.meshBindingId
          ? (source.meshes?.find((m) => m.id === context.meshBindingId)
              ?.vertexIds ?? [])
          : (source.skins
              .find((s) => s.id === context?.skinId)
              ?.vertices.map((v) => v.vertexId) ?? []),
      ),
    [source, context],
  );
  const canAddVertex =
    !!target &&
    vertices.has(newVertexId) &&
    !target.deltas.some((d) => d.vertexId === newVertexId) &&
    target.deltas.length < 250000 &&
    (draft?.targets.reduce((n, t) => n + t.deltas.length, 0) ?? 0) < 1000000;
  const finite = (v: number) => Number.isFinite(v);
  const invalid =
    draft?.targets.some(
      (t) =>
        !t.name.trim() ||
        !finite(t.defaultWeight) ||
        Math.abs(t.defaultWeight) > 1e6 ||
        t.deltas.some((d) =>
          [...d.position, ...(d.normal ?? []), ...(d.tangent ?? [])].some(
            (v) => !finite(v),
          ),
        ),
    ) ||
    draft?.tracks.some((t) =>
      t.keys.some(
        (k, i) =>
          !finite(k.tick) ||
          k.tick < 0 ||
          k.tick >
            (source.clips.find((c) => c.id === t.clipId)?.durationTicks ?? 0) ||
          (i > 0 && t.keys[i - 1].tick >= k.tick) ||
          !finite(k.value) ||
          Math.abs(k.value) > 1e6 ||
          [k.inTangent, k.outTangent].some(
            (v) => v !== undefined && !finite(v),
          ),
      ),
    );
  const tick = Number(newTick),
    canAdd =
      !!target &&
      !!clipId &&
      newTick.trim() !== '' &&
      finite(tick) &&
      tick >= 0 &&
      tick <= duration &&
      (track?.keys.length ?? 0) < 4096 &&
      (draft?.tracks.reduce((n, t) => n + t.keys.length, 0) ?? 0) < 65536 &&
      (!!track || (draft?.tracks.length ?? 0) < 4096) &&
      !track?.keys.some((k) => k.tick === tick);
  return (
    <section
      className="directional-shadow-editor animation-machine-editor"
      aria-label="变形目标编辑"
      aria-busy={busy}
    >
      <label className="component-field">
        <span>变形文件</span>
        <select
          aria-label="变形文件"
          value={resourcePath}
          disabled={locked}
          onChange={(e) => {
            setPath(e.target.value);
            setDraft(null);
            setContext(null);
            setHash('');
            setSavedTargets([]);
          }}
        >
          {!resourcePath && <option value="">选择变形资源</option>}
          {resourcePath && !files.includes(resourcePath) && (
            <option value={resourcePath}>{resourcePath}</option>
          )}
          {files
            .filter((p) => p.endsWith('.morph.json'))
            .map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
        </select>
      </label>
      <div className="model-part-actions">
        <button
          disabled={locked || !resourcePath}
          onClick={() => void run(load)}
        >
          {busy ? '处理中…' : '读取变形'}
        </button>
      </div>
      <details>
        <summary>新建变形资源</summary>
        <label className="component-field">
          <span>资源路径</span>
          <input
            aria-label="新变形资源路径"
            value={newPath}
            disabled={locked}
            onChange={(e) => setNewPath(e.target.value)}
          />
        </label>
        <label className="component-field">
          <span>网格模型</span>
          <select
            aria-label="新变形资源蒙皮"
            value={newSkinId}
            disabled={locked}
            onChange={(e) => setNewSkinId(e.target.value)}
          >
            {bindings.map((s) => (
              <option key={s.id} value={s.id}>
                {s.meshPartId}
              </option>
            ))}
          </select>
        </label>
        <div className="model-part-actions">
          <button
            disabled={
              locked ||
              !/^animations\/morphs\/[a-z0-9][a-z0-9_-]*\.morph\.json$/.test(
                newPath,
              ) ||
              newPath.length > 240 ||
              !newSkinId
            }
            onClick={() =>
              void run(async () => {
                const next = await resolveContext(newSkinId),
                  skin = bindings.find((s) => s.id === newSkinId)!;
                const target = {
                  id: 'morph-target:' + crypto.randomUUID(),
                  name: '新变形目标',
                  defaultWeight: 0,
                  deltas: [],
                };
                const value: AnimationMorphSet = {
                  schemaVersion: '1.0.0',
                  id: 'morph-set:' + crypto.randomUUID(),
                  animationId: source.animationId,
                  meshResourceId: skin.meshResourceId,
                  meshPartId: skin.meshPartId,
                  meshSourceHash: next.expectedModelHash,
                  targets: [target],
                  tracks: [],
                };
                unwrap(
                  await background.execute('animation.morph.preview', {
                    sourcePath: path,
                    expectedSourceHash: sourceHash,
                    morphPath: newPath,
                    expectedMorphHash: null,
                    ...next,
                    morph: value,
                  }),
                );
                setPath(newPath);
                setHash(null);
                setContext(next);
                setDraft(value);
                setSavedTargets([]);
                setTarget(target.id);
                setKey('');
                setVertex('');
                setNewVertexId('');
              })
            }
          >
            创建变形草稿
          </button>
        </div>
      </details>
      {draft && target && (
        <>
          <div className="model-part-actions">
            <button
              disabled={locked || draft.targets.length >= 64}
              onClick={() => {
                const id = 'morph-target:' + crypto.randomUUID();
                update((d) => {
                  d.targets.push({
                    id,
                    name: '新变形目标',
                    defaultWeight: 0,
                    deltas: [],
                  });
                });
                setTarget(id);
                setKey('');
                setVertex('');
                setNewVertexId('');
              }}
            >
              新建变形目标
            </button>
          </div>
          <label className="component-field">
            <span>目标</span>
            <select
              aria-label="变形目标"
              value={targetId}
              disabled={locked}
              onChange={(e) => {
                setTarget(e.target.value);
                setKey('');
                setVertex(
                  draft.targets.find((t) => t.id === e.target.value)?.deltas[0]
                    ?.vertexId ?? '',
                );
              }}
            >
              {draft.targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label className="component-field">
            <span>名称</span>
            <input
              aria-label="变形名称"
              disabled={locked}
              value={target.name}
              onChange={(e) =>
                update((d) => {
                  d.targets.find((t) => t.id === targetId)!.name =
                    e.target.value;
                })
              }
            />
          </label>
          <details>
            <summary>移除变形目标</summary>
            <p>
              移除当前目标及其关键帧。已保存目标的场景与预制体覆盖将按下方选择迁移；其他草稿编辑也会进入本次预览。
            </p>
            {savedTargets.includes(targetId) && (
              <label className="component-field">
                <span>实例覆盖</span>
                <select
                  aria-label="移除目标的实例覆盖"
                  value={migrationTarget}
                  disabled={locked}
                  onChange={(e) => setMigrationTarget(e.target.value)}
                >
                  <option value="">选择处理方式</option>
                  <option value="discard">丢弃此目标的覆盖</option>
                  {draft.targets
                    .filter((t) => t.id !== targetId)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        迁移到 {t.name}
                      </option>
                    ))}
                </select>
              </label>
            )}
            <div className="model-part-actions">
              <button
                disabled={
                  locked ||
                  !!invalid ||
                  !context ||
                  draft.targets.length < 2 ||
                  (savedTargets.includes(targetId) &&
                    (!migrationTarget || migrationTarget === targetId))
                }
                onClick={() =>
                  void run(async () => {
                    const next = structuredClone(draft);
                    next.targets = next.targets.filter(
                      (t) => t.id !== targetId,
                    );
                    next.tracks = next.tracks.filter(
                      (t) => t.targetId !== targetId,
                    );
                    if (!savedTargets.includes(targetId)) {
                      setDraft(next);
                      setTarget(next.targets[0].id);
                      setKey('');
                      setVertex('');
                      return;
                    }
                    if (!context || !hash)
                      throw Error('变形资源版本或网格依赖尚未就绪。');
                    const preview = unwrap(
                      await background.execute(
                        'animation.morph.migrate_preview',
                        {
                          sourcePath: path,
                          expectedSourceHash: sourceHash,
                          morphPath: resourcePath,
                          expectedMorphHash: hash,
                          ...context,
                          morph: next,
                          targetMap: {
                            [targetId]:
                              migrationTarget === 'discard'
                                ? null
                                : migrationTarget,
                          },
                        },
                      ),
                    ).data as {
                      operations: {
                        command: string;
                        input: Record<string, unknown>;
                      }[];
                    };
                    setProposal(
                      unwrap(
                        await background.propose({
                          summary: `移除变形目标 ${target.name} 并迁移实例覆盖`,
                          operations: preview.operations,
                        }),
                      ),
                    );
                  })
                }
              >
                {savedTargets.includes(targetId)
                  ? '预览目标移除与迁移'
                  : '移除未保存目标'}
              </button>
            </div>
            {draft.targets.length < 2 && <p>资源至少需要保留一个变形目标。</p>}
          </details>
          <label className="component-field">
            <span>默认权重</span>
            <input
              aria-label="变形默认权重"
              type="number"
              step="0.05"
              disabled={locked}
              value={finite(target.defaultWeight) ? target.defaultWeight : ''}
              onChange={(e) =>
                update((d) => {
                  d.targets.find((t) => t.id === targetId)!.defaultWeight =
                    e.target.valueAsNumber;
                })
              }
            />
          </label>
          <label className="component-field">
            <span>新增顶点</span>
            <input
              aria-label="新增变形顶点"
              list={vertexOptionsId}
              value={newVertexId}
              disabled={locked}
              onChange={(e) => setNewVertexId(e.target.value)}
              placeholder="顶点语义 ID"
            />
            <datalist id={vertexOptionsId}>
              {[...vertices]
                .filter((id) => id.includes(newVertexId))
                .slice(0, 100)
                .map((id) => (
                  <option key={id} value={id}>
                    {id}
                  </option>
                ))}
            </datalist>
          </label>
          <div className="model-part-actions">
            <button
              disabled={locked || !canAddVertex}
              onClick={() => {
                update((d) => {
                  d.targets
                    .find((t) => t.id === targetId)!
                    .deltas.push({
                      vertexId: newVertexId,
                      position: [0, 0, 0],
                    });
                });
                setVertex(newVertexId);
              }}
            >
              添加顶点偏移
            </button>
            <button
              disabled={locked || !delta}
              onClick={() => {
                update((d) => {
                  const t = d.targets.find((t) => t.id === targetId)!;
                  t.deltas = t.deltas.filter((v) => v.vertexId !== vertexId);
                });
                setVertex('');
              }}
            >
              移除顶点偏移
            </button>
          </div>
          <label className="component-field">
            <span>顶点偏移</span>
            <select
              aria-label="变形顶点"
              value={vertexId}
              disabled={locked || !target.deltas.length}
              onChange={(e) => setVertex(e.target.value)}
            >
              <option value="">
                {target.deltas.length ? '选择顶点偏移' : '没有顶点偏移'}
              </option>
              {target.deltas.map((d) => (
                <option key={d.vertexId} value={d.vertexId}>
                  {d.vertexId}
                </option>
              ))}
            </select>
          </label>
          {delta &&
            (['position', 'normal', 'tangent'] as const)
              .filter((field) => delta[field])
              .map((field) => (
                <div key={field}>
                  {[0, 1, 2].map((axis) => (
                    <label className="component-field" key={axis}>
                      <span>
                        {
                          { position: '位置', normal: '法线', tangent: '切线' }[
                            field
                          ]
                        }{' '}
                        {'XYZ'[axis]}
                      </span>
                      <input
                        aria-label={'变形' + field + 'XYZ'[axis]}
                        type="number"
                        step="0.01"
                        disabled={locked}
                        value={
                          finite(delta[field]![axis]) ? delta[field]![axis] : ''
                        }
                        onChange={(e) =>
                          update((d) => {
                            d.targets
                              .find((t) => t.id === targetId)!
                              .deltas.find((v) => v.vertexId === vertexId)![
                              field
                            ]![axis] = e.target.valueAsNumber;
                          })
                        }
                      />
                    </label>
                  ))}
                </div>
              ))}
          <label className="component-field">
            <span>片段</span>
            <select
              aria-label="变形片段"
              value={clipId}
              disabled={locked}
              onChange={(e) => {
                setClip(e.target.value);
                setKey('');
              }}
            >
              {source.clips.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.id}
                </option>
              ))}
            </select>
          </label>
          <label className="component-field">
            <span>关键帧</span>
            <select
              aria-label="变形关键帧"
              value={keyId}
              disabled={locked}
              onChange={(e) => setKey(e.target.value)}
            >
              <option value="">选择关键帧</option>
              {track?.keys.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.tick} · {k.value}
                </option>
              ))}
            </select>
          </label>
          {track && (
            <label className="component-field">
              <span>插值</span>
              <select
                aria-label="变形插值"
                value={track.interpolation}
                disabled={locked}
                onChange={(e) =>
                  update((d) => {
                    const t = d.tracks.find((t) => t.id === track.id)!;
                    t.interpolation = e.target.value as typeof t.interpolation;
                    for (const k of t.keys) {
                      if (t.interpolation === 'CUBICSPLINE') {
                        k.inTangent ??= 0;
                        k.outTangent ??= 0;
                      } else {
                        delete k.inTangent;
                        delete k.outTangent;
                      }
                    }
                  })
                }
              >
                {['STEP', 'LINEAR', 'CUBICSPLINE'].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
          )}
          {key &&
            (
              [
                'tick',
                'value',
                ...(track?.interpolation === 'CUBICSPLINE'
                  ? ['inTangent', 'outTangent']
                  : []),
              ] as ('tick' | 'value' | 'inTangent' | 'outTangent')[]
            ).map((field) => (
              <label className="component-field" key={field}>
                <span>
                  {
                    {
                      tick: '时间 tick',
                      value: '权重',
                      inTangent: '入切线 / tick',
                      outTangent: '出切线 / tick',
                    }[field]
                  }
                </span>
                <input
                  aria-label={'变形关键帧 ' + field}
                  type="number"
                  step="0.05"
                  disabled={locked}
                  value={finite(key[field]!) ? key[field] : ''}
                  onChange={(e) =>
                    update((d) => {
                      d.tracks
                        .find((t) => t.id === track!.id)!
                        .keys.find((k) => k.id === keyId)![field] =
                        e.target.valueAsNumber;
                    })
                  }
                />
              </label>
            ))}
          <label className="component-field">
            <span>新增帧 tick</span>
            <input
              aria-label="新增变形帧 tick"
              type="number"
              value={newTick}
              disabled={locked}
              onChange={(e) => setNewTick(e.target.value)}
            />
          </label>
          <div className="model-part-actions">
            <button
              disabled={locked || !canAdd}
              onClick={() => {
                const id = 'key:' + crypto.randomUUID();
                update((d) => {
                  let t = d.tracks.find(
                    (t) => t.targetId === targetId && t.clipId === clipId,
                  );
                  if (!t) {
                    t = {
                      id: 'track:' + crypto.randomUUID(),
                      targetId,
                      clipId,
                      interpolation: 'LINEAR',
                      keys: [],
                    };
                    d.tracks.push(t);
                  }
                  t.keys.push({
                    id,
                    tick,
                    value: target.defaultWeight,
                    ...(t.interpolation === 'CUBICSPLINE'
                      ? { inTangent: 0, outTangent: 0 }
                      : {}),
                  });
                  t.keys.sort((a, b) => a.tick - b.tick);
                });
                setKey(id);
              }}
            >
              添加变形帧
            </button>
            <button
              disabled={locked || !key}
              onClick={() => {
                update((d) => {
                  const t = d.tracks.find((t) => t.id === track!.id)!;
                  t.keys = t.keys.filter((k) => k.id !== keyId);
                  if (!t.keys.length)
                    d.tracks = d.tracks.filter((v) => v.id !== t.id);
                });
                setKey('');
              }}
            >
              删除变形帧
            </button>
            <button
              disabled={locked || !!invalid || !context}
              onClick={() =>
                void run(async () => {
                  if (!context) throw Error('网格依赖尚未就绪。');
                  const preview = unwrap(
                    await background.execute('animation.morph.preview', {
                      sourcePath: path,
                      expectedSourceHash: sourceHash,
                      morphPath: resourcePath,
                      expectedMorphHash: hash || null,
                      ...context,
                      morph: draft,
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
                        summary: '编辑变形目标与动画',
                        operations: preview.operations,
                      }),
                    ),
                  );
                })
              }
            >
              预览变形编辑
            </button>
          </div>
          <p>顶点偏移使用模型局部空间。保存后需刷新场景的变形资源版本。</p>
          {invalid && (
            <p role="alert">请检查数值、权重范围及关键帧时间顺序。</p>
          )}
        </>
      )}
      {pending && proposal && (
        <>
          <details open>
            <summary>查看变形变更</summary>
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
              确认变形编辑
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
              取消变形编辑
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
      {hash !== '' && (
        <AnimationHistory
          path={resourcePath}
          sourceHash={hash}
          disabled={!!locked}
          onChanged={async (change) => {
            if (
              change?.files.some(
                (f) => f.path === resourcePath && f.afterHash === null,
              )
            ) {
              setDraft(null);
              setHash(null);
              setTarget('');
              setKey('');
              setVertex('');
            } else await load();
          }}
        />
      )}
    </section>
  );
}
