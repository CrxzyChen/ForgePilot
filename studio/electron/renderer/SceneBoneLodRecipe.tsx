import type { CommandResult } from '../../contracts/commands/result.ts';
import { useState } from 'react';
import { useAnimationQuery } from './use-animation-query.ts';
import type { AnimationSource, AnimationSkeleton } from '../../contracts/animation-source.ts';
import type { inspectAnimationBoneLod } from '../../animation/animation-bone-lod-command.ts';

type Inspection = {
  path: string;
  expectedSourceHash: string;
  skeletonId: string;
  keepBoneIds: string[];
  maxPositionError: number;
  sampleStepTicks: number;
};
type Report = ReturnType<typeof inspectAnimationBoneLod>;
type Operations = { command: string; input: Record<string, unknown> }[];
type Props = {
  sourcePath: string;
  skinId?: string;
  selectedPath: string;
  files: string[];
  locked: boolean;
  validDistance: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
  save: (
    path: string,
    content: string,
    operations: Operations,
  ) => Promise<void>;
};
const unwrap = <T,>(r: CommandResult<T>) => {
  if (!r.ok) throw Error(r.error.message);
  return r.value;
};
export function SceneBoneLodRecipe(props: Props) {
  return (
    <Fields
      key={props.sourcePath + ':' + props.skinId + ':' + props.selectedPath}
      {...props}
    />
  );
}
function Fields({
  sourcePath,
  skinId,
  selectedPath,
  files,
  locked,
  validDistance,
  run,
  save,
}: Props) {
  const api = window.aiGameStudio.workspace;
  const query = useAnimationQuery();
  const [path, setPath] = useState(
    selectedPath || 'animations/lod/reduced.bone-lod.json',
  );
  const [draft, setDraft] = useState<{
    id: string;
    hash: string | null;
    inspection: Inspection;
    skeleton: AnimationSkeleton;
  } | null>(null);
  const [tolerance, setTolerance] = useState('0.01'),
    [step, setStep] = useState('0.25');
  const [bone, setBone] = useState('');
  const [report, setReport] = useState<Report | null>(null);
  const valid =
    tolerance.trim() !== '' &&
    Number.isFinite(Number(tolerance)) &&
    Number(tolerance) >= 0 &&
    Number(tolerance) <= 1e9 &&
    step.trim() !== '' &&
    Number(step) >= 0.0001 &&
    Number(step) <= 1;
  const load = async (create: boolean) => {
    setReport(null);
    setDraft(null);
    const sourceFile = unwrap(await api.readText(sourcePath));
    const source = (
      unwrap(
        await api.execute('animation.query', {
          path: sourcePath,
          expectedSourceHash: sourceFile.hash,
        }),
      ).data as { source: AnimationSource }
    ).source;
    const skin = source.skins.find((s) => s.id === skinId),
      skeleton = source.skeletons.find((s) => s.id === skin?.skeletonId);
    if (!skeleton) throw Error('无法确定当前实例的骨架，请先绑定蒙皮动画。');
    if (create) {
      setDraft({
        id: 'bone-lod:' + crypto.randomUUID(),
        hash: null,
        skeleton,
        inspection: {
          path: sourcePath,
          expectedSourceHash: sourceFile.hash,
          skeletonId: skeleton.id,
          keepBoneIds: skeleton.bones
            .filter((b) => b.parentId !== null)
            .map((b) => b.id),
          maxPositionError: 0.01,
          sampleStepTicks: 0.25,
        },
      });
      setTolerance('0.01');
      setStep('0.25');
    } else {
      const file = unwrap(await api.readText(path));
      const value = unwrap(
        await query.execute('animation.bone_lod.read', {
          resourcePath: path,
          expectedResourceHash: file.hash,
        }),
      ).data as {
        resource: { id: string; inspection: Inspection };
        report: Report;
      };
      if (
        value.resource.inspection.path !== sourcePath ||
        value.resource.inspection.skeletonId !== skeleton.id
      )
        throw Error('配置不属于当前动画骨架。');
      setDraft({
        id: value.resource.id,
        hash: file.hash,
        skeleton,
        inspection: value.resource.inspection,
      });
      setTolerance(String(value.resource.inspection.maxPositionError));
      setStep(String(value.resource.inspection.sampleStepTicks));
      setReport(value.report);
    }
    setBone('');
  };
  const inspection = () => ({
    ...draft!.inspection,
    maxPositionError: Number(tolerance),
    sampleStepTicks: Number(step),
  });
  const updateKeep = (keepBoneIds: string[]) => {
    setDraft({ ...draft!, inspection: { ...draft!.inspection, keepBoneIds } });
    setReport(null);
  };
  return (
    <details className="animation-key-details" aria-label="骨骼 LOD 配置编辑">
      <summary>创建或编辑骨骼裁减配置</summary>
      <p>
        根骨骼和所选骨骼的祖先自动保留。移除的权重合并到最近保留祖先，按所有片段和相关蒙皮测量位置误差。
      </p>
      <label className="component-field">
        <span>裁减配置路径</span>
        <input
          aria-label="裁减配置路径"
          value={path}
          disabled={locked}
          onChange={(e) => {
            setPath(e.target.value);
            setDraft(null);
            setReport(null);
          }}
        />
      </label>
      <div className="model-part-actions">
        <button
          disabled={
            locked ||
            !/^animations\/lod\/[a-z0-9][a-z0-9_-]*\.bone-lod\.json$/.test(
              path,
            ) ||
            files.includes(path) ||
            selectedPath === path
          }
          onClick={() => void run(() => load(true))}
        >
          新建骨骼裁减配置
        </button>
        <button
          disabled={locked || !path}
          onClick={() => void run(() => load(false))}
        >
          读取骨骼裁减配置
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
      {draft && (
        <>
          <p>
            骨架 <code>{draft.skeleton.id}</code> · 根骨骼自动保留
          </p>
          <label className="component-field">
            <span>添加保留骨骼</span>
            <select
              aria-label="添加保留骨骼"
              value={bone}
              disabled={locked}
              onChange={(e) => setBone(e.target.value)}
            >
              <option value="">选择骨骼</option>
              {draft.skeleton.bones
                .filter(
                  (b) =>
                    b.parentId !== null &&
                    !draft.inspection.keepBoneIds.includes(b.id),
                )
                .map((b) => (
                  <option key={b.id}>{b.id}</option>
                ))}
            </select>
          </label>
          <div className="model-part-actions">
            <button
              disabled={locked || !bone}
              onClick={() => {
                updateKeep([...draft.inspection.keepBoneIds, bone]);
                setBone('');
              }}
            >
              保留所选骨骼
            </button>
          </div>
          {draft.inspection.keepBoneIds.map((id) => (
            <div className="model-part-actions" key={id}>
              <code>{id}</code>
              <button
                aria-label={`取消保留 ${id}`}
                disabled={locked}
                onClick={() =>
                  updateKeep(
                    draft.inspection.keepBoneIds.filter((b) => b !== id),
                  )
                }
              >
                取消显式保留
              </button>
            </div>
          ))}
          <label className="component-field">
            <span>位置误差上限</span>
            <input
              aria-label="骨骼位置误差上限"
              inputMode="decimal"
              value={tolerance}
              disabled={locked}
              onChange={(e) => {
                setTolerance(e.target.value);
                setReport(null);
              }}
            />
          </label>
          <label className="component-field">
            <span>采样间隔（tick）</span>
            <input
              aria-label="骨骼误差采样间隔"
              inputMode="decimal"
              value={step}
              disabled={locked}
              onChange={(e) => {
                setStep(e.target.value);
                setReport(null);
              }}
            />
          </label>
          <div className="model-part-actions">
            <button
              disabled={locked || !valid}
              onClick={() =>
                void run(async () => {
                  setReport(null);
                  setReport(
                    unwrap(
                      await query.execute(
                        'animation.bone_lod.inspect',
                        inspection(),
                      ),
                    ).data as Report,
                  );
                })
              }
            >
              检测骨骼裁减误差
            </button>
            <button
              disabled={locked || !valid || !validDistance || !report?.accepted}
              onClick={() =>
                void run(async () => {
                  const data = unwrap(
                    await query.execute('animation.bone_lod.preview', {
                      resourcePath: path,
                      expectedResourceHash: draft.hash,
                      id: draft.id,
                      inspection: inspection(),
                    }),
                  ).data as {
                    content: string;
                    operations: Operations;
                    report: Report;
                  };
                  setReport(data.report);
                  await save(path, data.content, data.operations);
                })
              }
            >
              预览骨骼配置并绑定
            </button>
          </div>
          {report && (
            <output aria-label="骨骼裁减质量报告">
              {report.accepted ? '误差检查通过' : '误差超限，不能保存'} ·
              最大采样位置误差 {report.maxMeasuredError.toPrecision(6)} / 上限{' '}
              {report.maxPositionError} · 保留{' '}
              {report.reduction.retainedBoneIds.length} 骨骼，移除{' '}
              {report.reduction.removedBoneIds.length} 骨骼 · 权重项{' '}
              {report.reduction.beforeInfluences} →{' '}
              {report.reduction.afterInfluences}
            </output>
          )}
          <p>
            这是模型局部空间的离散位置检查，不是连续或最终画面误差保证。修改条件后须重新检查；保存时再次校验源、模型和配置修订。
          </p>
        </>
      )}
    </details>
  );
}
