import type { Vector3 } from '../../contracts/model-geometry.ts';
import type { MaterialSource } from '../../contracts/material-source.ts';
import { useMemo, useState, type CSSProperties } from 'react';
import { modelSelectionRange } from './model-selection-range.ts';
import type { ControlSelection } from '../../model/control-selection.ts';
import { defaultLoft } from '../../model/model-loft.ts';
import { LoftEditor } from './LoftEditor.tsx';
import { defaultSweep } from '../../model/model-sweep.ts';
import { SweepEditor } from './SweepEditor.tsx';
import { SharedMaterialBinding } from './SharedMaterialBinding.tsx';

import { ControlMeshMirrorEditor } from './ControlMeshMirrorEditor.tsx';
import { describeModelReferences } from '../../model/model-reference-operations.ts';
import {
  ParameterRemovalControl,
  MaterialRemovalControl,
} from './ModelReferenceControls.tsx';
import {
  Box,
  ChevronDown,
  ChevronRight,
  Copy,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  modelEulerDegreesToQuaternion,
  modelQuaternionToEulerDegrees,
} from '../../model/model-rotation.ts';
import { createScalarResolver } from '../../model/model-recipe.ts';
import type {
  Geometry,
  ModelPart,
  ModelRecipe,
  Scalar,
} from '../../model/model-types.ts';

export type ModelPanelActions = {
  controlSelection?: ControlSelection | null;
  onControlSelect?: (selection: ControlSelection) => void;
  pathSelection?:
    | import('../../model/control-selection.ts').SweepPathSelection
    | null;
  onPathSelect?: (
    selection: import('../../model/control-selection.ts').SweepPathSelection,
  ) => void;
  assets?: Record<string, unknown>[];
  recipe: ModelRecipe;
  selected: string | null;
  selectedIds?: string[];
  disabled: boolean;
  onSelect: (id: string, additive?: boolean) => void;
  onSelectMany?: (ids: string[]) => void;
  onEdit: (operations: unknown[]) => Promise<boolean>;
  onCreateMaterial?: (material: MaterialSource) => Promise<string>;
};
type PrimitiveKind = Geometry['kind'];
const geometryDefaults: Record<PrimitiveKind, Geometry> = {
  loft: defaultLoft(),
  sweep: defaultSweep(),
  controlMesh: {
    kind: 'controlMesh',
    mesh: {
      schemaVersion: '1.0.0',
      vertices: [
        { id: 'vertex:a', position: [-0.5, -0.5, 0] },
        { id: 'vertex:b', position: [0.5, -0.5, 0] },
        { id: 'vertex:c', position: [0.5, 0.5, 0] },
        { id: 'vertex:d', position: [-0.5, 0.5, 0] },
      ],
      edges: [
        { id: 'edge:ab', vertices: ['vertex:a', 'vertex:b'] },
        { id: 'edge:bc', vertices: ['vertex:b', 'vertex:c'] },
        { id: 'edge:cd', vertices: ['vertex:c', 'vertex:d'] },
        { id: 'edge:da', vertices: ['vertex:d', 'vertex:a'] },
      ],
      faces: [
        {
          id: 'face:surface',
          vertices: ['vertex:a', 'vertex:b', 'vertex:c', 'vertex:d'],
          edges: ['edge:ab', 'edge:bc', 'edge:cd', 'edge:da'],
        },
      ],
    },
  },
  box: { kind: 'box', size: [1, 1, 1] },
  plane: { kind: 'plane', size: [1, 1] },
  sphere: { kind: 'sphere', radius: 0.5, segments: 16, rings: 8 },
  cylinder: { kind: 'cylinder', radius: 0.5, height: 1, segments: 16 },
  extrusion: {
    kind: 'extrusion',
    depth: 0.5,
    outline: [
      [-0.5, -0.5],
      [0.5, -0.5],
      [0.5, 0.5],
      [-0.5, 0.5],
    ],
  },
};
const labels = {
  loft: '截面放样',
  sweep: '路径扫掠',
  controlMesh: '控制网格平面',
  box: '长方体',
  plane: '平面',
  sphere: '球体',
  cylinder: '圆柱',
  extrusion: '轮廓挤出',
};

function Field({
  label,
  value,
  disabled,
  onCommit,
  text = false,
}: {
  label: string;
  value: unknown;
  disabled: boolean;
  onCommit: (value: unknown) => unknown;
  text?: boolean;
}) {
  const initial = text ? String(value) : JSON.stringify(value);
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState('');
  const commit = async () => {
    if (disabled || draft === initial) return;
    try {
      const value = text ? draft : JSON.parse(draft);
      setError('');
      const accepted = await onCommit(value);
      if (accepted === false) {
        setDraft(initial);
        setError('修改未通过校验，已恢复原值。');
      }
    } catch (reason) {
      setError(
        reason instanceof SyntaxError
          ? '请输入数字或合法 JSON 表达式。'
          : reason instanceof Error
            ? reason.message
            : '修改失败，请检查输入。',
      );
    }
  };
  return (
    <label className="model-property">
      <span>{label}</span>
      <input
        aria-label={label}
        value={draft}
        disabled={disabled}
        aria-invalid={!!error}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
          }
          if (event.key === 'Escape') {
            setDraft(initial);
            setError('');
          }
        }}
      />
      {error && <small role="alert">{error}</small>}
    </label>
  );
}

function ScalarField({
  label,
  value,
  recipe,
  disabled,
  onCommit,
}: {
  label: string;
  value: Scalar;
  recipe: ModelRecipe;
  disabled: boolean;
  onCommit: (value: Scalar) => unknown;
}) {
  const source =
    typeof value === 'number'
      ? 'number'
      : 'parameter' in value
        ? `parameter:${value.parameter}`
        : 'expression';
  const evaluated = createScalarResolver(recipe)(value, '');
  return (
    <div className="model-scalar-field">
      {source.startsWith('parameter:') ? (
        <label className="model-property">
          <span>{label}</span>
          <output aria-label={`${label}求值`}>{evaluated}</output>
        </label>
      ) : (
        <Field
          label={label}
          value={value}
          disabled={disabled}
          onCommit={(next) => onCommit(next as Scalar)}
        />
      )}
      <label className="model-property">
        <span>值来源</span>
        <select
          aria-label={`${label}值来源`}
          value={source}
          disabled={disabled}
          onChange={(event) => {
            const next = event.target.value;
            if (next === 'number') onCommit(evaluated);
            else if (next === 'expression')
              onCommit({ op: 'add', left: value, right: 0 });
            else onCommit({ parameter: next.slice('parameter:'.length) });
          }}
        >
          <option value="number">数值</option>
          {recipe.parameters.map((parameter) => (
            <option key={parameter.id} value={`parameter:${parameter.id}`}>
              {parameter.id}
            </option>
          ))}
          <option value="expression">高级表达式</option>
        </select>
      </label>
    </div>
  );
}

export function ModelPartsTree({
  recipe,
  selected,
  selectedIds = selected ? [selected] : [],
  disabled,
  onSelect,
  onSelectMany,
  onEdit,
}: ModelPanelActions) {
  const [kind, setKind] = useState<PrimitiveKind>('box');
  const [selectionAnchor, setSelectionAnchor] = useState<string | null>(null);
  const selectedPart = recipe.parts.find((part) => part.id === selected);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  // External viewport selection must remain discoverable in the tree.
  const ancestors = new Set<string>();
  for (const selectedId of selectedIds) {
    let parent = recipe.parts.find((part) => part.id === selectedId)?.parentId;
    while (parent && !ancestors.has(parent)) {
      ancestors.add(parent);
      parent = recipe.parts.find((part) => part.id === parent)?.parentId;
    }
  }
  const visible: {
    part: ModelPart;
    depth: number;
    position: number;
    count: number;
    children: ModelPart[];
    expanded: boolean;
  }[] = [];
  const collect = (parentId: string | null, depth: number) => {
    const siblings = recipe.parts.filter((part) => part.parentId === parentId);
    siblings.forEach((part, index) => {
      const children = recipe.parts.filter(
        (child) => child.parentId === part.id,
      );
      const expanded = !collapsed.has(part.id) || ancestors.has(part.id);
      visible.push({
        part,
        depth,
        position: index + 1,
        count: siblings.length,
        children,
        expanded,
      });
      if (expanded) collect(part.id, depth + 1);
    });
  };
  collect(null, 0);
  const tabId = visible.some(({ part }) => part.id === selected)
    ? selected
    : visible[0]?.part.id;
  const selectPart = (id: string, additive = false, range = false) => {
    if (range && onSelectMany) {
      const anchor = selectionAnchor ?? selected ?? id;
      setSelectionAnchor(anchor);
      onSelectMany(
        modelSelectionRange(
          visible.map((row) => row.part.id),
          anchor,
          id,
          additive ? selectedIds : [],
        ),
      );
    } else {
      setSelectionAnchor(id);
      onSelect(id, additive);
    }
  };
  const focusPart = (id: string, origin: HTMLButtonElement, range = false) => {
    selectPart(id, false, range);
    [
      ...(origin
        .closest('[role="tree"]')
        ?.querySelectorAll<HTMLButtonElement>('[data-model-part]') ?? []),
    ]
      .find((row) => row.dataset.modelPart === id)
      ?.focus();
  };
  const expand = (id: string, value: boolean) => {
    setCollapsed((previous) => {
      const next = new Set(
        [...previous].filter((id) =>
          recipe.parts.some((part) => part.id === id),
        ),
      );
      if (value) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const rows = visible.map(
    ({ part, depth, position, count, children, expanded }, index) => (
      <button
        key={part.id}
        role="treeitem"
        aria-selected={selectedIds.includes(part.id)}
        aria-level={depth + 1}
        aria-posinset={position}
        aria-setsize={count}
        aria-expanded={children.length ? expanded : undefined}
        tabIndex={tabId === part.id ? 0 : -1}
        className="model-part-row"
        data-model-part={part.id}
        style={{ '--model-depth': depth } as CSSProperties}
        onClick={(event) => {
          selectPart(part.id, event.ctrlKey || event.metaKey, event.shiftKey);
          if (
            children.length &&
            (event.target as Element).closest('[data-model-disclosure]')
          )
            expand(part.id, !expanded);
        }}
        onDoubleClick={() => children.length && expand(part.id, !expanded)}
        onKeyDown={(event) => {
          if (
            (event.ctrlKey || event.metaKey) &&
            event.key.toLowerCase() === 'a' &&
            onSelectMany
          ) {
            event.preventDefault();
            setSelectionAnchor(visible[0]?.part.id ?? null);
            onSelectMany(visible.map((row) => row.part.id));
            return;
          }
          if ((event.ctrlKey || event.metaKey) && event.key === ' ') {
            event.preventDefault();
            selectPart(part.id, true);
            return;
          }
          if (event.ctrlKey || event.metaKey || event.altKey) return;
          let target: string | undefined;
          switch (event.key) {
            case 'ArrowDown':
              target = visible[Math.min(index + 1, visible.length - 1)].part.id;
              break;
            case 'ArrowUp':
              target = visible[Math.max(index - 1, 0)].part.id;
              break;
            case 'Home':
              target = visible[0].part.id;
              break;
            case 'End':
              target = visible[visible.length - 1].part.id;
              break;
            case 'ArrowLeft':
              if (children.length && expanded) {
                onSelect(part.id);
                expand(part.id, false);
              } else target = part.parentId ?? undefined;
              break;
            case 'ArrowRight':
              if (children.length && !expanded) expand(part.id, true);
              else target = children[0]?.id;
              break;
            default:
              return;
          }
          event.preventDefault();
          if (target) focusPart(target, event.currentTarget, event.shiftKey);
        }}
        title={`${part.id} · 上下键导航，左右键展开/折叠；Shift 连选，Ctrl+A 全选可见，Ctrl+Space 增减选择`}
      >
        {children.length ? (
          expanded ? (
            <ChevronDown data-model-disclosure aria-hidden="true" />
          ) : (
            <ChevronRight data-model-disclosure aria-hidden="true" />
          )
        ) : (
          <Box aria-hidden="true" />
        )}
        <span>{part.name}</span>
        {part.array && <small>阵列 {part.array.instanceIds.length + 1}</small>}
      </button>
    ),
  );
  return (
    <section className="model-parts-panel">
      <div className="panel-section-title">
        模型部件 · {recipe.parts.length}
      </div>
      <div className="model-part-actions">
        <select
          aria-label="新增几何类型"
          value={kind}
          disabled={disabled}
          onChange={(event) => setKind(event.target.value as PrimitiveKind)}
        >
          {Object.entries(labels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
              {['controlMesh', 'loft', 'sweep'].includes(value) &&
              recipe.schemaVersion === '1.0.0'
                ? '（添加时升级配方 1.1）'
                : ''}
            </option>
          ))}
        </select>
        <button
          aria-label="添加模型部件"
          title={
            ['controlMesh', 'loft', 'sweep'].includes(kind) &&
            recipe.schemaVersion === '1.0.0'
              ? '添加几何并升级配方至 1.1；可一起撤销'
              : '添加模型部件'
          }
          disabled={disabled}
          onClick={async () => {
            const id = `part:${crypto.randomUUID()}`;
            const accepted = await onEdit([
              ...(['controlMesh', 'loft', 'sweep'].includes(kind) &&
              recipe.schemaVersion === '1.0.0'
                ? [{ kind: 'model.upgrade', schemaVersion: '1.1.0' }]
                : []),
              {
                kind: 'part.add',
                part: {
                  id,
                  name: labels[kind],
                  parentId: null,
                  materialId: recipe.materials[0].id,
                  geometry: structuredClone(geometryDefaults[kind]),
                  transform: {
                    translation: [0, 0, 0],
                    rotation: [0, 0, 0, 1],
                    scale: [1, 1, 1],
                  },
                },
              },
            ]);
            if (accepted) onSelect(id);
          }}
        >
          <Plus />
        </button>
        <button
          aria-label="复制模型部件"
          title="复制选中部件（不复制子部件）"
          disabled={disabled || !selectedPart}
          onClick={async () => {
            if (!selectedPart) return;
            const id = `part:${crypto.randomUUID()}`;
            const accepted = await onEdit([
              {
                kind: 'part.duplicate',
                partId: selectedPart.id,
                newPartId: id,
                name: `${selectedPart.name} 副本`,
              },
            ]);
            if (accepted) onSelect(id);
          }}
        >
          <Copy />
        </button>
        <button
          aria-label="删除模型部件"
          title="删除选中部件；仍被引用时会拒绝"
          disabled={disabled || !selectedPart}
          onClick={() =>
            selectedPart &&
            onEdit([{ kind: 'part.remove', partId: selectedPart.id }])
          }
        >
          <Trash2 />
        </button>
      </div>
      <div role="tree" aria-label="模型部件树" aria-multiselectable="true">
        {rows}
      </div>
      {!recipe.parts.length && (
        <p className="panel-empty">空模型 · 选择几何类型并添加部件。</p>
      )}
    </section>
  );
}

export function ModelInspector({
  recipe,
  assets = [],
  selected,
  disabled,
  onEdit,
  onCreateMaterial,
  controlSelection,
  onControlSelect,
  pathSelection,
  onPathSelect,
}: ModelPanelActions) {
  const references = useMemo(() => describeModelReferences(recipe), [recipe]);
  const part = recipe.parts.find((item) => item.id === selected);
  const [rotationMode, setRotationMode] = useState<'degrees' | 'quaternion'>(
    'degrees',
  );
  const patch = (value: Partial<ModelPart>) =>
    part && onEdit([{ kind: 'part.update', partId: part.id, patch: value }]);
  const field = (
    label: string,
    value: unknown,
    onCommit: (value: unknown) => unknown,
    text = false,
  ) => (
    <Field
      key={`${label}:${JSON.stringify(value)}`}
      label={label}
      value={value}
      disabled={disabled}
      onCommit={onCommit}
      text={text}
    />
  );
  const scalar = (
    label: string,
    value: Scalar,
    commit: (value: Scalar) => unknown,
  ) => (
    <ScalarField
      key={`${label}:${JSON.stringify(value)}`}
      label={label}
      value={value}
      recipe={recipe}
      disabled={disabled}
      onCommit={commit}
    />
  );
  return (
    <div className="model-inspector">
      <header>
        <Box />
        <strong>模型 Inspector</strong>
      </header>
      <code>{recipe.modelId}</code>
      {field(
        '模型名称',
        recipe.name,
        (name) => onEdit([{ kind: 'model.rename', name }]),
        true,
      )}
      {part ? (
        <section>
          <h3>部件 · {part.name}</h3>
          <code>{part.id}</code>
          {field(
            '部件名称',
            part.name,
            (name) => patch({ name: String(name) }),
            true,
          )}
          <label className="model-property">
            <span>父部件</span>
            <select
              aria-label="父部件"
              disabled={disabled}
              value={part.parentId ?? ''}
              onChange={(event) =>
                patch({ parentId: event.target.value || null })
              }
            >
              <option value="">模型根</option>
              {recipe.parts
                .filter((p) => p.id !== part.id)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </label>
          <label className="model-property">
            <span>材质槽</span>
            <select
              aria-label="材质槽"
              disabled={disabled}
              value={part.materialId}
              onChange={(event) => patch({ materialId: event.target.value })}
            >
              {recipe.materials.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          {(['translation', 'scale'] as const).map((property) => (
            <div key={property}>
              <h4>
                {property === 'translation' ? '局部位置（米）' : '局部缩放'}
              </h4>
              {part.transform[property].map((value, axis) =>
                scalar(
                  `${property === 'translation' ? '位置' : '缩放'} ${'XYZ'[axis]}`,
                  value,
                  (next) => {
                    const values = [...part.transform[property]];
                    values[axis] = next as typeof value;
                    return patch({
                      transform: { ...part.transform, [property]: values },
                    });
                  },
                ),
              )}
            </div>
          ))}
          <h4 title="角度使用局部内禀 XYZ 顺序；源文件保持 XYZW 四元数。">
            局部旋转
          </h4>
          <label className="model-property">
            <span>旋转输入</span>
            <select
              aria-label="旋转输入"
              value={rotationMode}
              disabled={disabled}
              onChange={(event) =>
                setRotationMode(event.target.value as typeof rotationMode)
              }
            >
              <option value="degrees">角度（XYZ · 度）</option>
              <option value="quaternion">精确四元数（XYZW）</option>
            </select>
          </label>
          {rotationMode === 'degrees'
            ? modelQuaternionToEulerDegrees(part.transform.rotation).map(
                (angle, axis) =>
                  field(
                    `旋转 ${'XYZ'[axis]}（度）`,
                    Math.round(angle * 1e6) / 1e6,
                    (value) => {
                      if (typeof value !== 'number' || !Number.isFinite(value))
                        throw new Error('旋转角度必须是有限数字。');
                      const degrees: Vector3 = modelQuaternionToEulerDegrees(
                        part.transform.rotation,
                      );
                      degrees[axis] = value;
                      return patch({
                        transform: {
                          ...part.transform,
                          rotation: modelEulerDegreesToQuaternion(degrees),
                        },
                      });
                    },
                  ),
              )
            : field('旋转（四元数）', part.transform.rotation, (rotation) =>
                patch({
                  transform: {
                    ...part.transform,
                    rotation: rotation as ModelPart['transform']['rotation'],
                  },
                }),
              )}
          <h4>
            几何 ·{' '}
            {part.geometry.kind === 'controlMesh'
              ? '控制网格'
              : labels[part.geometry.kind]}
          </h4>
          {'size' in part.geometry &&
            part.geometry.size.map((value, axis) =>
              scalar(`尺寸 ${'XYZ'[axis]}（米）`, value, (next) => {
                if (!('size' in part.geometry)) return;
                const size = [...part.geometry.size];
                size[axis] = next;
                return patch({
                  geometry: { ...part.geometry, size } as Geometry,
                });
              }),
            )}
          {part.geometry.kind === 'controlMesh' && (
            <ControlMeshSurfaceEditor
              key={`${part.id}:${part.geometry.shading ?? 'flat'}:${part.geometry.subdivision ?? 0}`}
              partId={part.id}
              geometry={part.geometry}
              disabled={disabled}
              onEdit={onEdit}
            />
          )}
          {part.geometry.kind === 'controlMesh' && (
            <ControlMeshVertexEditor
              selection={controlSelection}
              onSelect={onControlSelect}
              key={part.id}
              partId={part.id}
              mesh={part.geometry.mesh}
              disabled={disabled}
              onEdit={onEdit}
            />
          )}
          {part.geometry.kind === 'controlMesh' && (
            <ControlMeshRelaxEditor
              key={`relax:${part.id}:${controlSelection?.kind}:${controlSelection?.id}`}
              partId={part.id}
              mesh={part.geometry.mesh}
              disabled={disabled}
              onEdit={onEdit}
              selection={controlSelection}
            />
          )}
          {part.geometry.kind === 'controlMesh' && (
            <ControlMeshTopologyEditor
              partId={part.id}
              mesh={part.geometry.mesh}
              disabled={disabled}
              onEdit={onEdit}
              selection={controlSelection}
              onSelect={onControlSelect}
            />
          )}
          {part.geometry.kind === 'controlMesh' && (
            <ControlMeshMirrorEditor
              key={`mirror:${part.id}`}
              partId={part.id}
              mesh={part.geometry.mesh}
              disabled={disabled}
              onEdit={onEdit}
              selection={controlSelection}
            />
          )}
          {part.geometry.kind === 'controlMesh' && (
            <p>
              UV 编辑位于中央模型工具栏的「UV」工作区，与模型共用保存和撤销。
            </p>
          )}
          {part.geometry.kind === 'loft' && (
            <LoftEditor
              key={`loft:${part.id}`}
              partId={part.id}
              geometry={part.geometry}
              disabled={disabled}
              onEdit={onEdit}
            />
          )}
          {part.geometry.kind === 'sweep' && (
            <SweepEditor
              key={`sweep:${part.id}:${JSON.stringify(part.geometry)}`}
              pathSelection={pathSelection}
              onPathSelect={onPathSelect}
              partId={part.id}
              geometry={part.geometry}
              disabled={disabled}
              onEdit={onEdit}
            />
          )}
          {(['radius', 'height', 'depth'] as const).map((key) =>
            key in part.geometry
              ? scalar(
                  {
                    radius: '半径（米）',
                    height: '高度（米）',
                    depth: '挤出深度（米）',
                  }[key],
                  (part.geometry as unknown as Record<string, Scalar>)[key],
                  (next) =>
                    patch({
                      geometry: { ...part.geometry, [key]: next } as Geometry,
                    }),
                )
              : null,
          )}
          {(['segments', 'rings', 'outline'] as const).map((key) =>
            key in part.geometry
              ? field(
                  {
                    segments: '圆周分段',
                    rings: '纬线分段',
                    outline: '轮廓点（高级 JSON）',
                  }[key],
                  (part.geometry as unknown as Record<string, unknown>)[key],
                  (next) =>
                    patch({
                      geometry: { ...part.geometry, [key]: next } as Geometry,
                    }),
                )
              : null,
          )}
        </section>
      ) : (
        <p className="panel-empty">在左侧模型部件树中选择要修改的部件。</p>
      )}
      <section>
        <h3>模型参数</h3>
        {recipe.parameters.map((parameter) => (
          <div key={parameter.id}>
            {field(parameter.id, parameter.value, (value) =>
              onEdit([
                { kind: 'parameter.set', parameterId: parameter.id, value },
              ]),
            )}
            <ParameterRemovalControl
              recipe={recipe}
              id={parameter.id}
              references={references.parameters.get(parameter.id) ?? []}
              disabled={disabled}
              onEdit={onEdit}
            />
          </div>
        ))}
        <button
          disabled={disabled}
          onClick={() =>
            onEdit([
              {
                kind: 'parameter.set',
                parameterId: `parameter:${crypto.randomUUID()}`,
                value: 1,
              },
            ])
          }
        >
          添加参数
        </button>
        <p>通过“值来源”绑定参数；选择“数值”可保留当前求值并解除关联。</p>
      </section>
      <section>
        <h3>材质槽</h3>
        {recipe.materials.map((material) => (
          <div key={material.id}>
            <SharedMaterialBinding
              material={material}
              version={recipe.schemaVersion}
              assets={assets}
              disabled={disabled}
              onEdit={onEdit}
              onCreate={onCreateMaterial}
            />
            {field(
              `材质名称 ${material.id}`,
              material.name,
              (name) =>
                onEdit([
                  { kind: 'material.set', material: { ...material, name } },
                ]),
              true,
            )}
            {material.sourceMaterialId ? (
              <p aria-label={`共享材质来源 ${material.id}`}>
                共享材质：{material.sourceMaterialId}
                。颜色与贴图由该资源提供，不使用模型内的旧值。
              </p>
            ) : (
              <>
                {field(
                  `颜色 RGBA ${material.id}`,
                  material.baseColor,
                  (baseColor) =>
                    onEdit([
                      {
                        kind: 'material.set',
                        material: { ...material, baseColor },
                      },
                    ]),
                )}
                <label className="model-property">
                  <span>底色贴图（UV0）</span>
                  <select
                    aria-label={`底色贴图 ${material.id}`}
                    disabled={disabled}
                    value={material.baseColorTexture?.resourceId ?? ''}
                    onChange={(event) => {
                      const resourceId = event.target.value;
                      const { baseColorTexture: _texture, ...base } = material;
                      void onEdit([
                        {
                          kind: 'material.set',
                          material: resourceId
                            ? { ...base, baseColorTexture: { resourceId } }
                            : base,
                        },
                      ]);
                    }}
                  >
                    <option value="">无贴图 · 使用底色</option>
                    {material.baseColorTexture &&
                      !assets.some(
                        (asset) =>
                          asset.id === material.baseColorTexture!.resourceId &&
                          asset.kind === 'image' &&
                          asset.status === 'ready' &&
                          ['image/png', 'image/jpeg'].includes(
                            String(asset.mime),
                          ),
                      ) && (
                        <option value={material.baseColorTexture.resourceId}>
                          不可用：{material.baseColorTexture.resourceId}
                        </option>
                      )}
                    {assets
                      .filter(
                        (asset) =>
                          asset.kind === 'image' &&
                          asset.status === 'ready' &&
                          ['image/png', 'image/jpeg'].includes(
                            String(asset.mime),
                          ),
                      )
                      .map((asset) => (
                        <option key={String(asset.id)} value={String(asset.id)}>
                          {String(asset.id)}
                        </option>
                      ))}
                  </select>
                </label>
              </>
            )}
            <MaterialRemovalControl
              recipe={recipe}
              id={material.id}
              references={references.materials.get(material.id) ?? []}
              disabled={disabled}
              onEdit={onEdit}
            />
          </div>
        ))}
        <button
          disabled={disabled}
          onClick={() =>
            onEdit([
              {
                kind: 'material.set',
                material: {
                  id: `material:${crypto.randomUUID()}`,
                  name: '新材质',
                  baseColor: [0.6, 0.6, 0.6, 1],
                },
              },
            ])
          }
        >
          添加材质槽
        </button>
      </section>
    </div>
  );
}
import { ControlMeshVertexEditor } from './ControlMeshVertexEditor.tsx';
import { ControlMeshRelaxEditor } from './ControlMeshRelaxEditor.tsx';
import { ControlMeshSurfaceEditor } from './ControlMeshSurfaceEditor.tsx';
import { ControlMeshTopologyEditor } from './ControlMeshTopologyEditor.tsx';

