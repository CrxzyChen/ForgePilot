import type { CommandResult } from '../../contracts/commands/result.ts';
import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';
import { useAnimationQuery } from './use-animation-query.ts';
import { useRef, useState } from 'react';
import type { AnimationSource } from '../../contracts/animation-source.ts';
import type { AnimationRetargetProfile } from '../../animation/animation-retarget-profile.ts';
import { animationRetargetSkeletons } from '../../animation/animation-retarget-profile.ts';
import { retargetAnimationPose } from '../../animation/animation-retarget.ts';

import { AnimationHistory } from './AnimationHistory.tsx';

type Props = {
  path: string;
  sourceText: string;
  sourceHash: string;
  files: string[];
  disabled: boolean;
};
const unwrap = <T,>(r: CommandResult<T>) => {
  if (!r.ok) throw Error(r.error.message);
  return r.value;
};
export function AnimationRetargetEditor(props: Props) {
  let target: AnimationSource;
  try {
    target = JSON.parse(props.sourceText) as AnimationSource;
  } catch {
    return <p>请先修正动画源，再编辑动作映射。</p>;
  }
  if (!target.skeletons?.length) return <p>当前动画源没有目标骨架。</p>;
  return (
    <RetargetFields
      key={props.path + props.sourceHash}
      {...props}
      target={target}
    />
  );
}
function RetargetFields({
  path,
  sourceHash,
  files,
  disabled,
  target,
}: Props & { target: AnimationSource }) {
  const api = window.aiGameStudio.workspace;
  const background = useAnimationQuery();
  const [sourcePath, setSourcePath] = useState('');
  const [donor, setDonor] = useState<{
    source: AnimationSource;
    hash: string;
  } | null>(null);
  const [profilePath, setProfilePath] = useState(
    'animations/retarget/motion.retarget.json',
  );
  const [draft, setDraft] = useState<AnimationRetargetProfile | null>(null);
  const [hash, setHash] = useState<string | null>(null);
  const [proposal, setProposal] = useState<StudioChangeSet | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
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
  const args = (
    profile: AnimationRetargetProfile,
    expectedProfileHash: string | null,
    expectedSourceHash = donor?.hash,
  ) => {
    if (!expectedSourceHash) throw Error('源动画版本尚未就绪。');
    return {
      sourcePath,
      targetPath: path,
      profilePath,
      expectedSourceHash,
      expectedTargetHash: sourceHash,
      expectedProfileHash,
      profile,
    };
  };
  const load = async () => {
    const file = unwrap(await api.readText(profilePath));
    const sourceFile = unwrap(await api.readText(sourcePath));
    const profile = JSON.parse(file.source) as AnimationRetargetProfile;
    unwrap(
      await background.execute(
        'animation.retarget.preview',
        args(profile, file.hash, sourceFile.hash),
      ),
    );
    setDonor({
      source: JSON.parse(sourceFile.source) as AnimationSource,
      hash: sourceFile.hash,
    });
    setDraft(profile);
    setHash(file.hash);
  };
  const update = (mutate: (next: AnimationRetargetProfile) => void) =>
    setDraft((prior) => {
      if (!prior) return prior;
      const next = structuredClone(prior);
      mutate(next);
      return next;
    });
  const sourceSkeleton = donor?.source.skeletons.find(
    (s) => s.id === draft?.sourceSkeletonId,
  );
  const targetSkeleton = target.skeletons.find(
    (s) => s.id === draft?.targetSkeletonId,
  );
  let invalid = '',
    report = '';
  if (draft && donor)
    try {
      const pair = animationRetargetSkeletons(donor.source, target, draft);
      const result = retargetAnimationPose(
        pair.sourceSkeleton,
        pair.targetSkeleton,
        new Map(),
        draft.mapping,
      );
      report = `已映射 ${draft.mapping.length} 根骨骼；${result.unmappedTargetBones.length} 根目标骨骼保留局部静止姿态。`;
      if (!draft.mapping.length) invalid = '请至少添加一组骨骼映射。';
    } catch (e) {
      invalid = String(e);
    }
  return (
    <section
      className="directional-shadow-editor animation-machine-editor animation-retarget-editor"
      aria-label="动作重定向编辑"
      aria-busy={busy}
    >
      <p>当前文件为目标体型。选择提供动作的动画源，再逐一对应两套骨架。</p>
      <label className="component-field">
        <span>动作源</span>
        <input
          aria-label="重定向动作源路径"
          list="retarget-source-files"
          value={sourcePath}
          disabled={locked}
          onChange={(e) => {
            setSourcePath(e.target.value);
            setDonor(null);
            setDraft(null);
            setHash(null);
          }}
        />
      </label>
      <datalist id="retarget-source-files">
        {files
          .filter((p) => p.endsWith('.json') && p !== path)
          .map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
      </datalist>
      <label className="component-field">
        <span>映射文件</span>
        <input
          aria-label="重定向映射文件路径"
          list="retarget-profile-files"
          value={profilePath}
          disabled={locked}
          onChange={(e) => {
            setProfilePath(e.target.value);
            setDraft(null);
            setHash(null);
          }}
        />
      </label>
      <datalist id="retarget-profile-files">
        {files
          .filter((p) => p.endsWith('.retarget.json'))
          .map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
      </datalist>
      <div className="model-part-actions">
        <button disabled={locked || !sourcePath} onClick={() => void run(load)}>
          读取动作映射
        </button>
        <button
          disabled={locked || !sourcePath || files.includes(profilePath)}
          onClick={() =>
            void run(async () => {
              const file = unwrap(await api.readText(sourcePath));
              const source = JSON.parse(file.source) as AnimationSource;
              if (!source.skeletons?.length)
                throw Error('动作源没有可用骨架。');
              setDonor({ source, hash: file.hash });
              setHash(null);
              setDraft({
                schemaVersion: '1.0.0',
                id: 'retarget:' + crypto.randomUUID(),
                sourceAnimationId: source.animationId,
                targetAnimationId: target.animationId,
                sourceSkeletonId: source.skeletons[0].id,
                targetSkeletonId: target.skeletons[0].id,
                mapping: [],
              });
            })
          }
        >
          新建动作映射
        </button>
      </div>
      {draft && donor && (
        <>
          {(['sourceSkeletonId', 'targetSkeletonId'] as const).map((field) => (
            <label key={field} className="component-field">
              <span>
                {field === 'sourceSkeletonId' ? '动作源骨架' : '目标骨架'}
              </span>
              <select
                aria-label={
                  field === 'sourceSkeletonId' ? '动作源骨架' : '目标骨架'
                }
                disabled={locked}
                value={draft[field]}
                onChange={(e) =>
                  update((d) => {
                    d[field] = e.target.value;
                    d.mapping = [];
                  })
                }
              >
                {(field === 'sourceSkeletonId'
                  ? donor.source
                  : target
                ).skeletons.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.id}
                  </option>
                ))}
              </select>
            </label>
          ))}
          {draft.mapping.map((m, index) => (
            <fieldset key={index} disabled={locked}>
              <legend>骨骼映射 {index + 1}</legend>
              {(['sourceBoneId', 'targetBoneId'] as const).map((field) => (
                <label key={field} className="component-field">
                  <span>
                    {field === 'sourceBoneId' ? '动作源骨骼' : '目标骨骼'}
                  </span>
                  <select
                    aria-label={`${field} ${index + 1}`}
                    value={m[field]}
                    onChange={(e) =>
                      update((d) => {
                        d.mapping[index][field] = e.target.value;
                      })
                    }
                  >
                    {(field === 'sourceBoneId'
                      ? sourceSkeleton
                      : targetSkeleton
                    )?.bones.map((b) => (
                      <option
                        key={b.id}
                        value={b.id}
                        disabled={draft.mapping.some(
                          (entry, i) => i !== index && entry[field] === b.id,
                        )}
                      >
                        {b.id}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <label className="component-field">
                <span>位移比例</span>
                <input
                  type="number"
                  min="0"
                  step="0.05"
                  aria-label={`位移比例 ${index + 1}`}
                  value={
                    Number.isFinite(m.translationScale)
                      ? m.translationScale
                      : ''
                  }
                  onChange={(e) =>
                    update((d) => {
                      d.mapping[index].translationScale =
                        e.target.valueAsNumber;
                    })
                  }
                />
              </label>
              <div className="model-part-actions">
                <button
                  onClick={() =>
                    update((d) => {
                      d.mapping.splice(index, 1);
                    })
                  }
                >
                  移除映射 {index + 1}
                </button>
              </div>
            </fieldset>
          ))}
          <div className="model-part-actions">
            <button
              disabled={
                locked ||
                draft.mapping.length >=
                  Math.min(
                    sourceSkeleton?.bones.length ?? 0,
                    targetSkeleton?.bones.length ?? 0,
                    512,
                  )
              }
              onClick={() =>
                update((d) => {
                  const from = sourceSkeleton?.bones.find(
                    (b) => !d.mapping.some((m) => m.sourceBoneId === b.id),
                  );
                  const to = targetSkeleton?.bones.find(
                    (b) => !d.mapping.some((m) => m.targetBoneId === b.id),
                  );
                  if (from && to)
                    d.mapping.push({
                      sourceBoneId: from.id,
                      targetBoneId: to.id,
                      translationScale: 0,
                    });
                })
              }
            >
              添加骨骼映射
            </button>
          </div>
          <p>
            位移比例为 0
            时保留目标骨长。根骨位移可按体型设置比例；保存映射后需显式绑定到场景。
          </p>
          {invalid ? <p role="alert">{invalid}</p> : <output>{report}</output>}
          <div className="model-part-actions">
            <button
              disabled={locked || !!invalid}
              onClick={() =>
                void run(async () => {
                  const preview = unwrap(
                    await background.execute(
                      'animation.retarget.preview',
                      args(draft, hash),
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
                        summary: '编辑动作重定向映射',
                        operations: preview.operations,
                      }),
                    ),
                  );
                })
              }
            >
              预览动作映射
            </button>
          </div>
        </>
      )}
      {pending && proposal && (
        <>
          <details open>
            <summary>查看动作映射变更</summary>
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
              确认动作映射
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
              取消动作映射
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
      {hash && (
        <AnimationHistory
          path={profilePath}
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
