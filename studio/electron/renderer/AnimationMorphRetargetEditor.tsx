import type { CommandResult } from '../../contracts/commands/result.ts';
import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';
import { useAnimationQuery } from './use-animation-query.ts';
import { useRef, useState } from 'react';
import type { AnimationSource } from '../../contracts/animation-source.ts';
import type { AnimationMorphSet } from '../../animation/animation-morph.ts';
import { retargetAnimationMorphWeights, type AnimationMorphRetargetProfile } from '../../animation/animation-morph-retarget.ts';

import { AnimationHistory } from './AnimationHistory.tsx';
type Props = {
  path: string;
  sourceHash: string;
  files: string[];
  disabled: boolean;
};
type Reference = {
  sourcePath: string;
  modelPath: string;
  morphPath: string;
  skinId: string;
  expectedSourceHash: string;
  expectedModelHash: string;
  expectedMorphHash: string;
};
type Side = { reference: Reference; morph: AnimationMorphSet };
const unwrap = <T,>(r: CommandResult<T>) => {
  if (!r.ok) throw Error(r.error.message);
  return r.value;
};
export function AnimationMorphRetargetEditor(props: Props) {
  return <Fields key={props.path + props.sourceHash} {...props} />;
}
function Fields({ path, sourceHash, files, disabled }: Props) {
  const api = window.aiGameStudio.workspace;
  const background = useAnimationQuery();
  const [sourcePath, setSourcePath] = useState('');
  const [sourceMorph, setSourceMorph] = useState(''),
    [targetMorph, setTargetMorph] = useState('');
  const [sourceSkin, setSourceSkin] = useState(''),
    [targetSkin, setTargetSkin] = useState('');
  const [profilePath, setProfilePath] = useState(
    'animations/morph-retarget/expression.morph-retarget.json',
  );
  const [pair, setPair] = useState<{ source: Side; target: Side } | null>(null);
  const [draft, setDraft] = useState<AnimationMorphRetargetProfile | null>(
    null,
  );
  const [hash, setHash] = useState<string | null>(null),
    [loaded, setLoaded] = useState(false);
  const [proposal, setProposal] = useState<StudioChangeSet | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const running = useRef(false);
  const pending =
    proposal?.status === 'awaitingApproval' || proposal?.status === 'approved';
  const locked = disabled || busy || pending;
  const run = async (work: () => Promise<void>) => {
    if (running.current || disabled) return;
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
  const reset = () => {
    setDraft(null);
    setPair(null);
    setLoaded(false);
    setHash(null);
  };
  const readSide = async (
    animationPath: string,
    morphPath: string,
    skinId: string,
  ): Promise<Side> => {
    const animationFile = unwrap(await api.readText(animationPath)),
      file = unwrap(await api.readText(morphPath));
    if (animationPath === path && animationFile.hash !== sourceHash)
      throw Error('目标动画已修改，请重新打开编辑器。');
    const source = JSON.parse(animationFile.source) as AnimationSource,
      morph = JSON.parse(file.source) as AnimationMorphSet;
    const skins = source.skins.filter(
      (s) =>
        s.meshResourceId === morph.meshResourceId &&
        s.meshPartId === morph.meshPartId,
    );
    const skin = skinId
      ? skins.find((s) => s.id === skinId)
      : skins.length === 1
        ? skins[0]
        : undefined;
    if (!skin) throw Error('变形资源没有唯一匹配的蒙皮，请填写对应的蒙皮 ID。');
    const dependencies = unwrap(
      await api.execute('animation.dependencies', {
        path: animationPath,
        expectedSourceHash: animationFile.hash,
      }),
    ).data as {
      meshes: { skinId: string; sourcePath: string; sourceHash: string }[];
    };
    const model = dependencies.meshes.find((m) => m.skinId === skin.id);
    if (!model) throw Error('缺少变形模型资源。');
    return {
      morph,
      reference: {
        sourcePath: animationPath,
        morphPath,
        skinId: skin.id,
        modelPath: model.sourcePath,
        expectedModelHash: model.sourceHash,
        expectedSourceHash: animationFile.hash,
        expectedMorphHash: file.hash,
      },
    };
  };
  const args = (
    sides: NonNullable<typeof pair>,
    profile: AnimationMorphRetargetProfile,
    expectedProfileHash: string | null,
  ) => ({
    source: sides.source.reference,
    target: sides.target.reference,
    profilePath,
    expectedProfileHash,
    profile,
  });
  const load = async (create = false) => {
    const sides = {
      source: await readSide(sourcePath, sourceMorph, sourceSkin),
      target: await readSide(path, targetMorph, targetSkin),
    };
    const file = create ? null : unwrap(await api.readText(profilePath));
    const profile = file
      ? (JSON.parse(file.source) as AnimationMorphRetargetProfile)
      : {
          schemaVersion: '1.0.0' as const,
          id: 'morph-retarget:' + crypto.randomUUID(),
          sourceMorphId: sides.source.morph.id,
          targetMorphId: sides.target.morph.id,
          mapping: [],
        };
    if (file)
      unwrap(
        await background.execute(
          'animation.morph.retarget.preview',
          args(sides, profile, file.hash),
        ),
      );
    setPair(sides);
    setDraft(profile);
    setHash(file?.hash ?? null);
    setLoaded(true);
  };
  const update = (mutate: (next: AnimationMorphRetargetProfile) => void) =>
    setDraft((prior) => {
      if (!prior) return prior;
      const next = structuredClone(prior);
      mutate(next);
      return next;
    });
  let invalid = '';
  if (draft && pair)
    try {
      retargetAnimationMorphWeights(
        pair.source.morph,
        pair.target.morph,
        {},
        draft,
      );
    } catch (e) {
      invalid = String(e);
    }
  const morphs = files.filter((p) => p.endsWith('.morph.json'));
  return (
    <section
      className="directional-shadow-editor animation-machine-editor animation-retarget-editor"
      aria-label="表情重定向编辑"
      aria-busy={busy}
    >
      <p>将源表情权重映射到当前动画的变形目标；未映射的目标保留默认权重。</p>
      {(
        [
          [
            '表情动作源',
            sourcePath,
            setSourcePath,
            files.filter((p) => p.endsWith('.animation.json')),
          ],
          ['映射源表情', sourceMorph, setSourceMorph, morphs],
          ['映射目标表情', targetMorph, setTargetMorph, morphs],
        ] as const
      ).map(([label, value, setter, paths]) => (
        <label className="component-field" key={label}>
          <span>{label}</span>
          <select
            aria-label={label}
            value={value}
            disabled={locked}
            onChange={(e) => {
              setter(e.target.value);
              reset();
            }}
          >
            <option value="">选择文件</option>
            {paths.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
      ))}
      <details>
        <summary>指定源与目标蒙皮</summary>
        <p>一个变形资源匹配多个蒙皮时，填写所需蒙皮 ID。</p>
        {(
          [
            ['表情源蒙皮 ID', sourceSkin, setSourceSkin],
            ['表情目标蒙皮 ID', targetSkin, setTargetSkin],
          ] as const
        ).map(([label, value, setter]) => (
          <label className="component-field" key={label}>
            <span>{label}</span>
            <input
              aria-label={label}
              value={value}
              disabled={locked}
              onChange={(e) => {
                setter(e.target.value);
                reset();
              }}
            />
          </label>
        ))}
      </details>
      <label className="component-field">
        <span>映射文件</span>
        <input
          aria-label="表情映射文件路径"
          value={profilePath}
          disabled={locked}
          onChange={(e) => {
            setProfilePath(e.target.value);
            reset();
          }}
        />
      </label>
      <div className="model-part-actions">
        <button
          disabled={locked || !sourcePath || !sourceMorph || !targetMorph}
          onClick={() => void run(() => load())}
        >
          读取表情映射
        </button>
        <button
          disabled={
            locked ||
            !sourcePath ||
            !sourceMorph ||
            !targetMorph ||
            files.includes(profilePath)
          }
          onClick={() => void run(() => load(true))}
        >
          新建表情映射
        </button>
      </div>
      {draft && pair && (
        <>
          {draft.mapping.map((mapping, index) => (
            <fieldset key={index} disabled={locked}>
              <legend>表情映射 {index + 1}</legend>
              {(['sourceTargetId', 'targetTargetId'] as const).map((field) => (
                <label className="component-field" key={field}>
                  <span>
                    {field === 'sourceTargetId' ? '源目标' : '接收目标'}
                  </span>
                  <select
                    aria-label={`${field} ${index + 1}`}
                    value={mapping[field]}
                    onChange={(e) =>
                      update((d) => {
                        d.mapping[index][field] = e.target.value;
                      })
                    }
                  >
                    {(field === 'sourceTargetId'
                      ? pair.source
                      : pair.target
                    ).morph.targets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name || t.id}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              {(['scale', 'bias'] as const).map((field) => (
                <label className="component-field" key={field}>
                  <span>{field === 'scale' ? '倍率' : '偏移'}</span>
                  <input
                    type="number"
                    step="any"
                    aria-label={`表情${field} ${index + 1}`}
                    value={
                      Number.isFinite(mapping[field]) ? mapping[field] : ''
                    }
                    onChange={(e) =>
                      update((d) => {
                        d.mapping[index][field] =
                          e.target.value === '' ? NaN : Number(e.target.value);
                      })
                    }
                  />
                </label>
              ))}
              <button
                onClick={() =>
                  update((d) => {
                    d.mapping.splice(index, 1);
                  })
                }
              >
                移除表情映射 {index + 1}
              </button>
            </fieldset>
          ))}
          <div className="model-part-actions">
            <button
              disabled={
                locked ||
                draft.mapping.length >=
                  Math.min(pair.target.morph.targets.length, 64)
              }
              onClick={() =>
                update((d) => {
                  const target = pair.target.morph.targets.find(
                    (t) => !d.mapping.some((m) => m.targetTargetId === t.id),
                  );
                  if (target)
                    d.mapping.push({
                      sourceTargetId: pair.source.morph.targets[0].id,
                      targetTargetId: target.id,
                      scale: 1,
                      bias: 0,
                    });
                })
              }
            >
              添加表情映射
            </button>
          </div>
          <p>
            接收权重 = 源权重 × 倍率 + 偏移。保留负值与超过 1
            的权重；同一源可驱动多个目标。
          </p>
          {invalid && <p role="alert">{invalid}</p>}
          <button
            disabled={locked || !!invalid}
            onClick={() =>
              void run(async () => {
                const preview = unwrap(
                  await background.execute(
                    'animation.morph.retarget.preview',
                    args(pair, draft, hash),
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
                      summary: '编辑表情重定向映射',
                      operations: preview.operations,
                    }),
                  ),
                );
              })
            }
          >
            预览表情映射
          </button>
        </>
      )}
      {pending && proposal && (
        <>
          <details open>
            <summary>查看表情映射变更</summary>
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
              确认表情映射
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
              取消表情映射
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
            取消重定向计算
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {loaded && (
        <AnimationHistory
          path={profilePath}
          sourceHash={hash}
          disabled={!!locked}
          onChanged={async () => {
            const file = await api.readText(profilePath);
            if (file.ok) await load();
            else {
              setHash(null);
              setDraft(null);
              setPair(null);
            }
          }}
        />
      )}
    </section>
  );
}
