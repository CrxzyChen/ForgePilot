import type { CommandResult } from '../../contracts/commands/result.ts';
import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';
import { useState } from 'react';
import { useAnimationQuery } from './use-animation-query.ts';
import { SceneBoneLodRecipe } from './SceneBoneLodRecipe.tsx';
import { selectAnimationLod, type AnimationLodPolicy } from '../../animation/animation-lod.ts';
import type { AnimationLodBinding } from '../../contracts/animation-bindings.ts';
import type { AnimationBoneLodBinding } from '../../contracts/animation-bindings.ts';

type Props = {
  scene: string;
  objectId: string;
  componentId: string;
  binding: { schemaVersion: string; sourcePath: string; skinId?: string };
  animationLod?: unknown;
  boneLod?: unknown;
  rootMotion?: unknown;
  constraints?: unknown;
  morph?: unknown;
  files: string[];
  locked: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
  propose: (value: StudioChangeSet) => void;
};
const unwrap = <T,>(r: CommandResult<T>) => {
  if (!r.ok) throw Error(r.error.message);
  return r.value;
};
async function hash(text: string) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)),
  );
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
export function SceneAnimationLod(props: Props) {
  return (
    <Fields
      key={JSON.stringify([
        props.scene,
        props.objectId,
        props.componentId,
        props.binding,
        props.animationLod,
        props.boneLod,
      ])}
      {...props}
    />
  );
}
function Fields({
  scene,
  objectId,
  componentId,
  binding,
  animationLod,
  boneLod,
  rootMotion,
  constraints,
  morph,
  files,
  locked,
  run,
  propose,
}: Props) {
  const api = window.aiGameStudio.workspace;
  const query = useAnimationQuery();
  const saved = animationLod as AnimationLodBinding | undefined;
  const bones = boneLod as AnimationBoneLodBinding | undefined;
  const timePaths = [
    ...new Set([
      ...files.filter((p) => p.endsWith('.lod.json')),
      ...(saved ? [saved.lodPath] : []),
    ]),
  ];
  const [path, setPath] = useState(
    saved?.lodPath ?? 'animations/lod/distance.lod.json',
  );
  const [bonePath, setBonePath] = useState(bones?.resourcePath ?? '');
  const [distance, setDistance] = useState(
    String(bones?.minimumDistance ?? 20),
  );
  const [policy, setPolicy] = useState<AnimationLodPolicy | null>(null);
  const [baseHash, setBaseHash] = useState<string | null>(null);
  const [report, setReport] = useState('');
  const plain =
    ['1.0.0', '1.3.0', '1.5.0'].includes(binding.schemaVersion) &&
    !rootMotion &&
    !constraints;
  const boneSupported = plain && binding.schemaVersion !== '1.5.0' && !morph;
  const validDistance =
    distance.trim() !== '' &&
    Number.isFinite(Number(distance)) &&
    Number(distance) > 0 &&
    Number(distance) <= 1e9;
  let invalid = '';
  if (policy) {
    try {
      selectAnimationLod(policy, 0);
    } catch {
      invalid =
        '首级需为距离 0、每 tick 更新；后续距离递增，采样间隔为 1–120 的递增整数。';
    }
  }
  const submit = async (
    field: 'animationLod' | 'boneLod',
    value: unknown,
    operations: { command: string; input: Record<string, unknown> }[] = [],
  ) => {
    propose(
      unwrap(
        await query.propose({
          summary: value ? '保存场景动画 LOD' : '解除场景动画 LOD',
          operations: [
            ...operations,
            {
              command:
                field === 'animationLod'
                  ? 'scene.mesh.animation_lod'
                  : 'scene.mesh.bone_lod',
              input: { scene, objectId, componentId, [field]: value },
            },
          ],
        }),
      ),
    );
  };
  const bindTime = async (write: boolean) => {
    const source = unwrap(await api.readText(binding.sourcePath));
    let lodHash: string,
      operations: { command: string; input: Record<string, unknown> }[] = [];
    if (write) {
      const data = unwrap(
        await api.execute('animation.lod.preview', {
          path: binding.sourcePath,
          expectedSourceHash: source.hash,
          lodPath: path,
          expectedLodHash: baseHash,
          policy,
        }),
      ).data as { content: string; operations: typeof operations };
      lodHash = await hash(data.content);
      operations = data.operations;
    } else {
      const file = unwrap(await api.readText(path));
      lodHash = file.hash;
      const data = unwrap(
        await api.execute('animation.lod.read', {
          lodPath: path,
          expectedLodHash: lodHash,
        }),
      ).data as { policy: AnimationLodPolicy };
      setReport(
        data.policy.levels
          .map(
            (l) =>
              `距离 ≥ ${l.minimumDistance}：每 ${l.sampleEveryTicks} tick 更新`,
          )
          .join('；'),
      );
    }
    await submit(
      'animationLod',
      {
        schemaVersion: '1.0.0',
        lodPath: path,
        lodHash,
        sourceHash: source.hash,
      },
      operations,
    );
  };
  return (
    <details className="animation-key-details" aria-label="场景动画 LOD">
      <summary>动画与骨骼 LOD</summary>
      <p>按相机距离降低视觉更新频率或骨骼数量，保留模拟与播放时钟。</p>
      {!plain && <p>当前动画组合尚不支持 LOD；已有绑定可解除。</p>}
      <label className="component-field">
        <span>时间 LOD 文件</span>
        <input
          aria-label="时间 LOD 文件"
          value={path}
          disabled={locked || !plain}
          onChange={(e) => {
            setPath(e.target.value);
            setPolicy(null);
            setReport('');
          }}
        />
      </label>
      <label className="component-field">
        <span>已有时间 LOD</span>
        <select
          aria-label="已有时间 LOD"
          value={timePaths.includes(path) ? path : ''}
          disabled={locked || !plain}
          onChange={(e) => {
            setPath(e.target.value);
            setPolicy(null);
            setReport('');
          }}
        >
          <option value="">选择配置</option>
          {timePaths.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
      </label>
      <div className="model-part-actions">
        <button
          disabled={locked || !plain || !path}
          onClick={() =>
            void run(async () => {
              const file = unwrap(await api.readText(path));
              const value = unwrap(
                await api.execute('animation.lod.read', {
                  lodPath: path,
                  expectedLodHash: file.hash,
                }),
              ).data as { policy: AnimationLodPolicy };
              setPolicy(value.policy);
              setBaseHash(file.hash);
            })
          }
        >
          编辑时间 LOD
        </button>
        <button
          disabled={locked || !plain || !path || timePaths.includes(path)}
          onClick={() => {
            setBaseHash(null);
            setPolicy({
              schemaVersion: '1.0.0',
              id: 'animation-lod:' + crypto.randomUUID(),
              levels: [
                {
                  id: 'lod-level:near',
                  minimumDistance: 0,
                  sampleEveryTicks: 1,
                },
                {
                  id: 'lod-level:far',
                  minimumDistance: 20,
                  sampleEveryTicks: 4,
                },
              ],
            });
          }}
        >
          新建时间 LOD
        </button>
        <button
          disabled={locked || !plain || !path}
          onClick={() => void run(() => bindTime(false))}
        >
          预览时间 LOD 绑定
        </button>
        <button
          disabled={locked || !saved}
          onClick={() => void run(() => submit('animationLod', null))}
        >
          解除时间 LOD
        </button>
      </div>
      {policy && (
        <>
          {policy.levels.map((level, i) => (
            <div key={level.id}>
              <label className="component-field">
                <span>第 {i + 1} 级起始距离</span>
                <input
                  aria-label={`LOD ${i + 1} 距离`}
                  type="number"
                  value={
                    Number.isNaN(level.minimumDistance)
                      ? ''
                      : level.minimumDistance
                  }
                  disabled={locked || i === 0}
                  onChange={(e) =>
                    setPolicy({
                      ...policy,
                      levels: policy.levels.map((l, n) =>
                        n === i
                          ? { ...l, minimumDistance: e.target.valueAsNumber }
                          : l,
                      ),
                    })
                  }
                />
              </label>
              <label className="component-field">
                <span>采样间隔（tick）</span>
                <input
                  aria-label={`LOD ${i + 1} 间隔`}
                  type="number"
                  value={
                    Number.isNaN(level.sampleEveryTicks)
                      ? ''
                      : level.sampleEveryTicks
                  }
                  disabled={locked || i === 0}
                  onChange={(e) =>
                    setPolicy({
                      ...policy,
                      levels: policy.levels.map((l, n) =>
                        n === i
                          ? { ...l, sampleEveryTicks: e.target.valueAsNumber }
                          : l,
                      ),
                    })
                  }
                />
              </label>
              {i > 0 && (
                <button
                  disabled={locked}
                  onClick={() =>
                    setPolicy({
                      ...policy,
                      levels: policy.levels.filter((_, n) => n !== i),
                    })
                  }
                >
                  移除第 {i + 1} 级
                </button>
              )}
            </div>
          ))}
          {invalid && <p role="alert">{invalid}</p>}
          <div className="model-part-actions">
            <button
              disabled={locked || policy.levels.length >= 16 || !!invalid}
              onClick={() => {
                const last = policy.levels.at(-1)!;
                setPolicy({
                  ...policy,
                  levels: [
                    ...policy.levels,
                    {
                      id: 'lod-level:' + crypto.randomUUID(),
                      minimumDistance: last.minimumDistance + 20,
                      sampleEveryTicks: Math.min(
                        120,
                        last.sampleEveryTicks + 1,
                      ),
                    },
                  ],
                });
              }}
            >
              添加距离级别
            </button>
            <button
              disabled={locked || !plain || !!invalid}
              onClick={() => void run(() => bindTime(true))}
            >
              预览配置并绑定
            </button>
          </div>
          <p>
            配置和当前实例一并保存。其他实例仍引用旧修订时，需统一刷新后才能应用。
          </p>
        </>
      )}
      <label className="component-field">
        <span>骨骼 LOD 文件</span>
        <select
          aria-label="骨骼 LOD 文件"
          value={bonePath}
          disabled={locked || !boneSupported}
          onChange={(e) => {
            setBonePath(e.target.value);
            setReport('');
          }}
        >
          <option value="">选择已校验配置</option>
          {[
            ...new Set([
              ...files.filter((p) => p.endsWith('.bone-lod.json')),
              ...(bones ? [bones.resourcePath] : []),
            ]),
          ].map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
      </label>
      <label className="component-field">
        <span>骨骼裁减起始距离</span>
        <input
          aria-label="骨骼裁减起始距离"
          inputMode="decimal"
          value={distance}
          disabled={locked || !boneSupported}
          onChange={(e) => setDistance(e.target.value)}
        />
      </label>
      {!boneSupported && (
        <p>骨骼裁减目前支持无根运动、约束或变形目标的普通蒙皮片段。</p>
      )}
      <div className="model-part-actions">
        <button
          disabled={locked || !boneSupported || !bonePath || !validDistance}
          onClick={() =>
            void run(async () => {
              const file = unwrap(await api.readText(bonePath));
              const data = unwrap(
                await query.execute('animation.bone_lod.read', {
                  resourcePath: bonePath,
                  expectedResourceHash: file.hash,
                }),
              ).data as {
                report: { maxMeasuredError: number; maxPositionError: number };
              };
              setReport(
                `骨骼裁减采样位置误差 ${data.report.maxMeasuredError} / 上限 ${data.report.maxPositionError}（模型局部空间，非连续界）`,
              );
              await submit('boneLod', {
                schemaVersion: '1.0.0',
                resourcePath: bonePath,
                resourceHash: file.hash,
                minimumDistance: Number(distance),
              });
            })
          }
        >
          预览骨骼 LOD 绑定
        </button>
        <button
          disabled={locked || !bones}
          onClick={() => void run(() => submit('boneLod', null))}
        >
          解除骨骼 LOD
        </button>
      </div>
      {query.phase && (
        <div className="model-part-actions">
          <output>{query.phase}</output>
          <button
            disabled={query.cancelling}
            onClick={() => void query.cancel()}
          >
            取消动画计算
          </button>
        </div>
      )}
      {boneSupported && (
        <SceneBoneLodRecipe
          sourcePath={binding.sourcePath}
          skinId={binding.skinId}
          selectedPath={bonePath}
          files={files}
          locked={locked}
          validDistance={validDistance}
          run={run}
          save={async (resourcePath, content, operations) => {
            await submit(
              'boneLod',
              {
                schemaVersion: '1.0.0',
                resourcePath,
                resourceHash: await hash(content),
                minimumDistance: Number(distance),
              },
              operations,
            );
          }}
        />
      )}
      {report && <output aria-label="LOD 校验报告">{report}</output>}
    </details>
  );
}
