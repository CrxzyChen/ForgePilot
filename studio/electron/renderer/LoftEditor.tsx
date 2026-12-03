import { useRef, useState } from 'react';
import type { LoftGeometry } from '../../model/model-loft.ts';

export function LoftEditor({
  partId,
  geometry,
  disabled,
  onEdit,
}: {
  partId: string;
  geometry: LoftGeometry;
  disabled: boolean;
  onEdit: (operations: unknown[]) => Promise<boolean>;
}) {
  const [sectionId, setSection] = useState(geometry.sections[0].id),
    [pointId, setPoint] = useState(geometry.sections[0].points[0].id);
  const section = geometry.sections.find((s) => s.id === sectionId),
    point = section?.points.find((p) => p.id === pointId);
  return (
    <section className="control-mesh-vertices" aria-label="截面放样编辑">
      <h4>截面放样</h4>
      <p>截面按源文件顺序连接，对应点使用同一组稳定 ID。坐标为部件局部坐标。</p>
      <label>
        截面
        <select
          aria-label="放样截面"
          disabled={disabled}
          value={section?.id ?? ''}
          onChange={(e) => setSection(e.target.value)}
        >
          {!section && <option value="">原截面已失效</option>}
          {geometry.sections.map((s) => (
            <option key={s.id} value={s.id}>
              {s.id}
            </option>
          ))}
        </select>
      </label>
      <label>
        控制点
        <select
          aria-label="放样控制点"
          disabled={disabled || !section}
          value={point?.id ?? ''}
          onChange={(e) => setPoint(e.target.value)}
        >
          {!point && <option value="">请选择控制点</option>}
          {section?.points.map((p) => (
            <option key={p.id} value={p.id}>
              {p.id}
            </option>
          ))}
        </select>
      </label>
      {section && point && (
        <LoftPoint
          key={`${section.id}:${point.id}:${point.position.join(',')}`}
          partId={partId}
          sectionId={section.id}
          point={point}
          disabled={disabled}
          onEdit={onEdit}
        />
      )}
      <LoftSections
        key={sectionId}
        partId={partId}
        sectionId={sectionId}
        geometry={geometry}
        disabled={disabled}
        onEdit={onEdit}
      />
      <LoftSettings
        key={`${geometry.interpolation}:${geometry.steps}:${geometry.caps}:${geometry.thickness}:${JSON.stringify(geometry.profileSampling)}`}
        partId={partId}
        geometry={geometry}
        disabled={disabled}
        onEdit={onEdit}
      />
    </section>
  );
}
type Actions = {
  disabled: boolean;
  onEdit: (operations: unknown[]) => Promise<boolean>;
};
function useSubmit(onEdit: Actions['onEdit']) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const pending = useRef(false);
  return {
    busy,
    error,
    async submit(operation: unknown) {
      if (pending.current) return;
      pending.current = true;
      setBusy(true);
      setError('');
      try {
        if (!(await onEdit([operation])))
          setError('放样修改未应用，请查看模型诊断。');
      } catch (e) {
        setError(String(e));
      } finally {
        pending.current = false;
        setBusy(false);
      }
    },
  };
}
function LoftPoint({
  partId,
  sectionId,
  point,
  disabled,
  onEdit,
}: Actions & {
  partId: string;
  sectionId: string;
  point: LoftGeometry['sections'][number]['points'][number];
}) {
  const [position, setPosition] = useState(point.position.map(String));
  const action = useSubmit(onEdit);
  const valid = position.every(
      (v) =>
        v.trim() &&
        Number.isFinite(Number(v)) &&
        Math.abs(Number(v)) <= 1_000_000,
    ),
    changed = position.some((v, i) => Number(v) !== point.position[i]);
  return (
    <form
      aria-busy={action.busy}
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && changed && !disabled)
          void action.submit({
            kind: 'loft.point.set',
            partId,
            sectionId,
            pointId: point.id,
            position: position.map(Number),
          });
      }}
    >
      {position.map((v, i) => (
        <label key={i}>
          {'XYZ'[i]}（米）
          <input
            aria-label={`放样点 ${'XYZ'[i]}`}
            value={v}
            disabled={disabled || action.busy}
            onChange={(e) =>
              setPosition((old) =>
                old.map((n, j) => (i === j ? e.target.value : n)),
              )
            }
          />
        </label>
      ))}
      {!valid && <p role="alert">坐标必须是范围内的有限数字。</p>}
      {action.error && <p role="alert">{action.error}</p>}
      <button
        aria-label="应用放样点"
        disabled={disabled || action.busy || !valid || !changed}
      >
        应用控制点
      </button>
    </form>
  );
}
function LoftSettings({
  partId,
  geometry,
  disabled,
  onEdit,
}: Actions & { partId: string; geometry: LoftGeometry }) {
  const [interpolation, setInterpolation] = useState(geometry.interpolation),
    [steps, setSteps] = useState(String(geometry.steps)),
    [caps, setCaps] = useState(geometry.caps);
  const action = useSubmit(onEdit);
  const [thickness, setThickness] = useState(
    geometry.thickness === undefined ? '' : String(geometry.thickness),
  );
  const [profileMode, setProfileMode] = useState<
    'polygon' | 'linear' | 'catmull-rom'
  >(geometry.profileSampling?.interpolation ?? 'polygon');
  const [profileSteps, setProfileSteps] = useState(
    String(geometry.profileSampling?.steps ?? 4),
  );
  const sampledCount =
    geometry.sections[0].points.length *
    (profileMode === 'polygon' ? 1 : Number(profileSteps));
  const validProfile =
    profileMode === 'polygon' ||
    (Number.isInteger(Number(profileSteps)) &&
      Number(profileSteps) >= 1 &&
      Number(profileSteps) <= 16 &&
      (!caps || sampledCount <= 64));
  const validBudget =
    sampledCount * ((geometry.sections.length - 1) * Number(steps) + 1) <=
    50_000;
  const validSteps =
    Number.isInteger(Number(steps)) &&
    Number(steps) >= 1 &&
    Number(steps) <= 32;
  const validThickness =
    thickness.trim() === '' ||
    (!caps &&
      Number.isFinite(Number(thickness)) &&
      Number(thickness) > 0 &&
      Number(thickness) <= 1_000_000);
  const valid = validSteps && validThickness && validProfile && validBudget;
  const value = thickness.trim() === '' ? undefined : Number(thickness);
  const profile =
    profileMode === 'polygon'
      ? undefined
      : { interpolation: profileMode, steps: Number(profileSteps) };
  const changed =
    interpolation !== geometry.interpolation ||
    Number(steps) !== geometry.steps ||
    caps !== geometry.caps ||
    value !== geometry.thickness ||
    JSON.stringify(profile) !== JSON.stringify(geometry.profileSampling);
  return (
    <form
      aria-busy={action.busy}
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && changed && !disabled) {
          const next = {
            ...geometry,
            interpolation,
            steps: Number(steps),
            caps,
          };
          delete next.thickness;
          if (value !== undefined) next.thickness = value;
          delete next.profileSampling;
          if (profile) next.profileSampling = profile;
          void action.submit({
            kind: 'part.update',
            partId,
            patch: { geometry: next },
          });
        }
      }}
    >
      <label>
        连接
        <select
          aria-label="放样插值"
          value={interpolation}
          disabled={disabled || action.busy}
          onChange={(e) =>
            setInterpolation(e.target.value as LoftGeometry['interpolation'])
          }
        >
          <option value="linear">直线</option>
          <option value="catmull-rom">平滑曲线</option>
        </select>
      </label>
      <label>
        每段采样
        <input
          aria-label="放样采样数"
          value={steps}
          disabled={disabled || action.busy}
          onChange={(e) => setSteps(e.target.value)}
        />
      </label>
      <label>
        截面曲线
        <select
          aria-label="截面曲线"
          value={profileMode}
          disabled={disabled || action.busy}
          onChange={(e) => setProfileMode(e.target.value as typeof profileMode)}
        >
          <option value="polygon">原始多边形</option>
          <option value="linear">直线加密</option>
          <option value="catmull-rom">平滑闭合曲线</option>
        </select>
      </label>
      <label>
        截面每边采样
        <input
          aria-label="截面采样数"
          value={profileSteps}
          disabled={disabled || action.busy || profileMode === 'polygon'}
          onChange={(e) => setProfileSteps(e.target.value)}
        />
      </label>
      <label>
        端盖
        <select
          aria-label="放样端盖"
          value={String(caps)}
          disabled={disabled || action.busy}
          onChange={(e) => setCaps(e.target.value === 'true')}
        >
          <option value="true">封闭</option>
          <option value="false">开放两端</option>
        </select>
      </label>
      <label>
        厚度（局部米）
        <input
          aria-label="放样厚度"
          value={thickness}
          disabled={disabled || action.busy}
          placeholder="留空不生成厚度"
          onChange={(e) => setThickness(e.target.value)}
        />
      </label>
      <p>
        厚度仅适用于开放两端；留空移除厚度。较大厚度可能自交，不会自动修复。
      </p>
      <p>
        采样
        1–32。平滑曲线可能超出控制截面，请检查多视角；当前不自动修复自相交。
      </p>
      <p>
        截面采样 1–16，保留源控制点。封闭端盖最多 64 个采样点；曲线可能过冲。
      </p>
      {!validProfile && (
        <p role="alert">
          截面采样需为 1–16 的整数；有端盖时，控制点数 × 采样数不能超过 64。
        </p>
      )}
      {!validBudget && (
        <p role="alert">采样总顶点数超过 50,000，请降低采样数。</p>
      )}
      {!validSteps && <p role="alert">采样必须是 1–32 的整数。</p>}
      {!validThickness && (
        <p role="alert">厚度需为正数且端盖必须开放，或留空关闭厚度。</p>
      )}
      {action.error && <p role="alert">{action.error}</p>}
      <button
        aria-label="应用放样设置"
        disabled={disabled || action.busy || !valid || !changed}
      >
        应用放样设置
      </button>
    </form>
  );
}

function LoftSections({
  partId,
  sectionId,
  geometry,
  disabled,
  onEdit,
}: Actions & { partId: string; sectionId: string; geometry: LoftGeometry }) {
  const [newId, setNewId] = useState(''),
    [fraction, setFraction] = useState('0.5');
  const action = useSubmit(onEdit);
  const index = geometry.sections.findIndex((s) => s.id === sectionId);
  const validId =
    /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/.test(newId) &&
    newId.length <= 160 &&
    !geometry.sections.some((s) => s.id === newId);
  const validFraction =
    Number.isFinite(Number(fraction)) &&
    Number(fraction) > 0 &&
    Number(fraction) < 1;
  const insert =
    index >= 0 &&
    index < geometry.sections.length - 1 &&
    geometry.sections.length < 128 &&
    validId &&
    validFraction;
  return (
    <form
      aria-label="放样截面结构"
      aria-busy={action.busy}
      onSubmit={(e) => {
        e.preventDefault();
        if (insert && !disabled)
          void action.submit({
            kind: 'loft.section.insert',
            partId,
            afterSectionId: sectionId,
            newSectionId: newId,
            fraction: Number(fraction),
          });
      }}
    >
      <label>
        新截面 ID
        <input
          aria-label="新放样截面 ID"
          value={newId}
          disabled={disabled || action.busy}
          placeholder="section:new"
          onChange={(e) => setNewId(e.target.value)}
        />
      </label>
      <label>
        插入比例
        <input
          aria-label="截面插入比例"
          value={fraction}
          disabled={disabled || action.busy}
          onChange={(e) => setFraction(e.target.value)}
        />
      </label>
      <p>
        在选中截面与下一截面间插入；比例大于 0、小于 1。插入可能改变平滑曲线。
      </p>
      {newId && !validId && (
        <p role="alert">请使用未占用的稳定 ID，例如 section:collar。</p>
      )}
      {!validFraction && <p role="alert">插入比例必须大于 0、小于 1。</p>}
      <button
        aria-label="插入放样截面"
        disabled={disabled || action.busy || !insert}
      >
        插入截面
      </button>
      <button
        type="button"
        aria-label="删除放样截面"
        disabled={
          disabled || action.busy || index < 0 || geometry.sections.length <= 2
        }
        onClick={() =>
          void action.submit({ kind: 'loft.section.remove', partId, sectionId })
        }
      >
        删除选中截面
      </button>
      {index < 0 && (
        <p role="alert">原截面已失效，请重新选择；至少保留两个截面。</p>
      )}
      {action.error && <p role="alert">{action.error}</p>}
    </form>
  );
}
