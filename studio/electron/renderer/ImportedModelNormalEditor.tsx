import { useState } from 'react';
import { ImportedModelEditForm } from './ImportedModelEditForm.tsx';

export function ImportedModelNormalEditor({
  importId,
  descriptorHash,
  id,
  scale,
  disabled,
}: {
  importId: string;
  descriptorHash: string;
  id: string;
  scale: number | undefined;
  disabled: boolean;
}) {
  const [draft, setDraft] = useState<{ hash: string; value: string } | null>(
    null,
  );
  return (
    <ImportedModelEditForm
      importId={importId}
      descriptorHash={descriptorHash}
      disabled={disabled || scale === undefined}
      custom={{
        label: '法线强度',
        changed: !!draft,
        expectedHash: draft?.hash ?? descriptorHash,
        reset: () => setDraft(null),
        fields: (locked) => (
          <>
            <label className="model-property">
              <span>法线强度（0–4）</span>
              <input
                aria-label="导入法线强度"
                inputMode="decimal"
                maxLength={64}
                disabled={locked}
                value={draft?.value ?? String(scale ?? 1)}
                onChange={(event) =>
                  setDraft({
                    hash: draft?.hash ?? descriptorHash,
                    value: event.target.value,
                  })
                }
              />
            </label>
            <p>
              {scale === undefined
                ? '先指定法线贴图，再调整强度。'
                : '线性 RGB 法线；0 关闭、1 原始强度。只改变光照细节，不改变轮廓。'}
            </p>
            {draft && (
              <button disabled={locked} onClick={() => setDraft(null)}>
                重置法线强度草稿
              </button>
            )}
          </>
        ),
        operation: () => {
          if (draft?.hash !== descriptorHash)
            throw new Error('材质版本已改变，请重置法线强度草稿。');
          const value = Number(draft.value);
          if (
            !draft.value.trim() ||
            !Number.isFinite(value) ||
            value < 0 ||
            value > 4
          )
            throw new Error('法线强度必须在 0 到 4 之间。');
          return { kind: 'material.normal-scale', id, value };
        },
      }}
    />
  );
}
