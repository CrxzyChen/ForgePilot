import { useState } from 'react';
import type { Geometry, ModelRecipe } from '../../model/model-types.ts';
import type { ImportedModelSummary } from './ModelEditor.tsx';
import { ImportedModelEditForm } from './ImportedModelEditForm.tsx';

type PrimitiveKind = Exclude<
  Geometry['kind'],
  'controlMesh' | 'loft' | 'sweep'
>;
const presets: Record<
  PrimitiveKind,
  { label: string; geometry: Geometry; parameters: ModelRecipe['parameters'] }
> = {
  box: {
    label: '方块',
    geometry: {
      kind: 'box',
      size: [
        { parameter: 'parameter:width' },
        { parameter: 'parameter:height' },
        { parameter: 'parameter:depth' },
      ],
    },
    parameters: [
      { id: 'parameter:width', value: 1 },
      { id: 'parameter:height', value: 1 },
      { id: 'parameter:depth', value: 1 },
    ],
  },
  plane: {
    label: '平面',
    geometry: {
      kind: 'plane',
      size: [
        { parameter: 'parameter:width' },
        { parameter: 'parameter:depth' },
      ],
    },
    parameters: [
      { id: 'parameter:width', value: 1 },
      { id: 'parameter:depth', value: 1 },
    ],
  },
  sphere: {
    label: '球体',
    geometry: {
      kind: 'sphere',
      radius: { parameter: 'parameter:radius' },
      segments: 24,
      rings: 12,
    },
    parameters: [{ id: 'parameter:radius', value: 0.5 }],
  },
  cylinder: {
    label: '圆柱',
    geometry: {
      kind: 'cylinder',
      radius: { parameter: 'parameter:radius' },
      height: { parameter: 'parameter:height' },
      segments: 24,
    },
    parameters: [
      { id: 'parameter:radius', value: 0.5 },
      { id: 'parameter:height', value: 1 },
    ],
  },
  extrusion: {
    label: '矩形拉伸',
    geometry: {
      kind: 'extrusion',
      outline: [
        [-0.5, -0.5],
        [0.5, -0.5],
        [0.5, 0.5],
        [-0.5, 0.5],
      ],
      depth: { parameter: 'parameter:depth' },
    },
    parameters: [{ id: 'parameter:depth', value: 1 }],
  },
};

export function ImportedModelLocalPartEditor({
  model,
  selected,
  importId,
  disabled,
}: {
  model: ImportedModelSummary;
  selected: string | null;
  importId: string;
  disabled: boolean;
}) {
  const [draft, setDraft] = useState<null | {
    hash: string;
    id: string;
    name: string;
    parentId: string | null;
    materialId: string;
    kind: PrimitiveKind;
    values: string[];
  }>(null);
  if (!draft)
    return (
      <button
        aria-label="添加本地参数部件"
        disabled={disabled || !model.materials.length}
        onClick={() =>
          setDraft({
            hash: model.descriptorHash,
            id: `part:local-${crypto.randomUUID()}`,
            name: '本地部件',
            parentId: selected,
            materialId: model.materials[0].id,
            kind: 'box',
            values: ['1', '1', '1'],
          })
        }
      >
        添加本地参数部件
      </button>
    );
  const preset = presets[draft.kind];
  return (
    <ImportedModelEditForm
      importId={importId}
      descriptorHash={model.descriptorHash}
      disabled={disabled}
      custom={{
        label: '本地部件',
        changed: true,
        expectedHash: draft.hash,
        resetOnApply: false,
        reset: () => setDraft(null),
        fields: (locked) => (
          <>
            <h3>附加本地参数部件</h3>
            <label className="model-property">
              <span>名称</span>
              <input
                aria-label="本地部件名称"
                value={draft.name}
                disabled={locked}
                maxLength={4096}
                onChange={(event) =>
                  setDraft({ ...draft, name: event.target.value })
                }
              />
            </label>
            <label className="model-property">
              <span>形状</span>
              <select
                aria-label="本地部件形状"
                value={draft.kind}
                disabled={locked}
                onChange={(event) => {
                  const kind = event.target.value as PrimitiveKind;
                  setDraft({
                    ...draft,
                    kind,
                    values: presets[kind].parameters.map((parameter) =>
                      JSON.stringify(parameter.value),
                    ),
                  });
                }}
              >
                {Object.entries(presets).map(([kind, value]) => (
                  <option key={kind} value={kind}>
                    {value.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="model-property">
              <span>材质</span>
              <select
                aria-label="本地部件材质"
                value={draft.materialId}
                disabled={locked}
                onChange={(event) =>
                  setDraft({ ...draft, materialId: event.target.value })
                }
              >
                {model.materials.map((material) => (
                  <option key={material.id} value={material.id}>
                    {material.name || material.id}
                  </option>
                ))}
              </select>
            </label>
            <p>
              父部件：
              {model.nodes.find((node) => node.id === draft.parentId)?.name ??
                '模型根'}{' '}
              · 尺寸单位：米
            </p>
            {preset.parameters.map((parameter, index) => (
              <label className="model-property" key={parameter.id}>
                <span>{parameter.id.replace('parameter:', '')}</span>
                <input
                  aria-label={`本地部件参数 ${parameter.id}`}
                  type="number"
                  step="any"
                  min="0.000001"
                  value={draft.values[index]}
                  disabled={locked}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      values: draft.values.map((value, at) =>
                        at === index ? event.target.value : value,
                      ),
                    })
                  }
                />
              </label>
            ))}
            <p>原始模型不变；确认后加入可编辑、可撤销的本地部件。</p>
            <button disabled={locked} onClick={() => setDraft(null)}>
              取消添加
            </button>
          </>
        ),
        operation: () => {
          if (draft.hash !== model.descriptorHash)
            throw new Error('模型版本已变化，请取消添加并重试。');
          const parameters = preset.parameters.map((parameter, index) => {
            const value = Number(draft.values[index]);
            if (
              !draft.values[index].trim() ||
              !Number.isFinite(value) ||
              value <= 0
            )
              throw new Error('尺寸必须为大于零的有限数值。');
            return { id: parameter.id, value };
          });
          return {
            kind: 'node.add-parametric',
            id: draft.id,
            value: {
              name: draft.name,
              parentId: draft.parentId,
              materialId: draft.materialId,
              geometry: preset.geometry,
              parameters,
            },
          };
        },
      }}
    />
  );
}
