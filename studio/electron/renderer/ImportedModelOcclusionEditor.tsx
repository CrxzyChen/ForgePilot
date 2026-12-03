import { useState } from 'react';
import { ImportedModelEditForm } from './ImportedModelEditForm.tsx';
export function ImportedModelOcclusionEditor({
  importId,
  descriptorHash,
  id,
  strength,
  disabled,
}: {
  importId: string;
  descriptorHash: string;
  id: string;
  strength: number | undefined;
  disabled: boolean;
}) {
  const [draft, setDraft] = useState<{ hash: string; value: string } | null>(
    null,
  );
  return (
    <ImportedModelEditForm
      importId={importId}
      descriptorHash={descriptorHash}
      disabled={disabled || strength === undefined}
      custom={{
        label: 'AO 强度',
        changed: !!draft,
        expectedHash: draft?.hash ?? descriptorHash,
        reset: () => setDraft(null),
        fields: (locked) => (
          <>
            <label className="model-property">
              <span>AO 强度（0–1）</span>
              <input
                aria-label="导入 AO 强度"
                inputMode="decimal"
                maxLength={64}
                disabled={locked}
                value={draft?.value ?? String(strength ?? 1)}
                onChange={(event) =>
                  setDraft({
                    hash: draft?.hash ?? descriptorHash,
                    value: event.target.value,
                  })
                }
              />
            </label>
            <p>
              {strength === undefined
                ? '先指定 AO 贴图，再调整强度。'
                : '线性红通道；0 关闭、1 原始强度。仅影响环境底光，不改变直接光照或自发光。'}
            </p>
            {draft && (
              <button disabled={locked} onClick={() => setDraft(null)}>
                重置 AO 强度草稿
              </button>
            )}
          </>
        ),
        operation: () => {
          if (draft?.hash !== descriptorHash)
            throw Error('材质版本已改变，请重置 AO 草稿。');
          const value = Number(draft.value);
          if (
            !draft.value.trim() ||
            !Number.isFinite(value) ||
            value < 0 ||
            value > 1
          )
            throw Error('AO 强度必须在 0 到 1 之间。');
          return { kind: 'material.occlusion-strength', id, value };
        },
      }}
    />
  );
}
