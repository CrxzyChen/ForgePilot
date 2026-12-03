import type { Vector3 } from '../../contracts/model-geometry.ts';
import { useState } from 'react';
import { decomposeImportedTransform } from '../../model/model-import-transform.ts';
import {
  modelEulerDegreesToQuaternion,
  modelQuaternionToEulerDegrees,
} from '../../model/model-rotation.ts';
import type { ModelPart } from '../../model/model-types.ts';
import { ImportedModelEditForm } from './ImportedModelEditForm.tsx';

type Props = {
  importId: string;
  descriptorHash: string;
  id: string;
  matrix: number[];
  disabled: boolean;
};
type Draft = { hash: string; values: string[] };

/** UI and agents author the same local TRS overlay, not renderer matrices. */
export function ImportedModelTransformEditor(props: Props) {
  const [draft, setDraft] = useState<Draft | null>(null);
  let transform: ReturnType<typeof decomposeImportedTransform>;
  try {
    transform = decomposeImportedTransform(props.matrix);
  } catch {
    return (
      <p role="alert">
        该部件包含剪切或退化变换，不能无损转换为位置、旋转和缩放。请先在源模型修复后重新导入。
      </p>
    );
  }
  const angles = modelQuaternionToEulerDegrees(
    transform.rotation as ModelPart['transform']['rotation'],
  );
  const values =
    draft?.values ??
    [...transform.translation, ...angles, ...transform.scale].map(String);
  const labels = [
    '位置 X（米）',
    '位置 Y（米）',
    '位置 Z（米）',
    '旋转 X（度）',
    '旋转 Y（度）',
    '旋转 Z（度）',
    '缩放 X',
    '缩放 Y',
    '缩放 Z',
  ];
  return (
    <ImportedModelEditForm
      importId={props.importId}
      descriptorHash={props.descriptorHash}
      id={props.id}
      disabled={props.disabled}
      custom={{
        label: '部件变换',
        changed: !!draft,
        expectedHash: draft?.hash ?? props.descriptorHash,
        reset: () => setDraft(null),
        fields: (locked) => (
          <>
            <h4>局部变换 · XYZ</h4>
            {draft && draft.hash !== props.descriptorHash && (
              <p role="alert">
                模型版本已改变，草稿不能覆盖新版本。请重置后重新编辑。
              </p>
            )}
            {['位置（米）', '旋转（度）', '缩放'].map((group, groupIndex) => (
              <div key={group}>
                <h4>{group}</h4>
                <div className="import-model-vector">
                  {values
                    .slice(groupIndex * 3, groupIndex * 3 + 3)
                    .map((value, axis) => {
                      const index = groupIndex * 3 + axis;
                      return (
                        <label className="model-property" key={labels[index]}>
                          <span>{'XYZ'[axis]}</span>
                          <input
                            aria-label={`导入${labels[index]}`}
                            value={value}
                            disabled={locked}
                            inputMode="decimal"
                            maxLength={64}
                            onChange={(event) => {
                              const next = [...values];
                              next[index] = event.target.value;
                              setDraft({
                                hash: draft?.hash ?? props.descriptorHash,
                                values: next,
                              });
                            }}
                          />
                        </label>
                      );
                    })}
                </div>
              </div>
            ))}
            {draft && (
              <button disabled={locked} onClick={() => setDraft(null)}>
                重置变换草稿
              </button>
            )}
          </>
        ),
        operation: () => {
          if (draft?.hash !== props.descriptorHash)
            throw new Error('模型版本已改变，请重置变换草稿。');
          if (
            values.some(
              (value) => !value.trim() || !Number.isFinite(Number(value)),
            )
          )
            throw new Error('位置、旋转和缩放必须是有限数字。');
          const numbers = values.map(Number);
          if (numbers.slice(6).some((value) => value === 0))
            throw new Error('缩放不能为零；镜像可使用负数。');
          return {
            kind: 'node.transform',
            id: props.id,
            translation: numbers.slice(0, 3),
            rotation: modelEulerDegreesToQuaternion(
              numbers.slice(3, 6) as Vector3,
            ),
            scale: numbers.slice(6),
          };
        },
      }}
    />
  );
}
