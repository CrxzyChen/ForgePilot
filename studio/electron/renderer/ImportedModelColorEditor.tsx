import { useState } from 'react';
import { ImportedModelEditForm } from './ImportedModelEditForm.tsx';

/** Opaque linear RGB factors; the imported texture and original bytes stay intact. */
export function ImportedModelColorEditor({
  importId,
  descriptorHash,
  id,
  color,
  disabled,
  emission = false,
  alphaEditable = false,
}: {
  importId: string;
  descriptorHash: string;
  id: string;
  color: number[];
  disabled: boolean;
  emission?: boolean;
  alphaEditable?: boolean;
}) {
  const [draft, setDraft] = useState<{ hash: string; values: string[] } | null>(
    null,
  );
  const values = draft?.values ?? color.slice(0, emission ? 3 : 4).map(String);
  return (
    <ImportedModelEditForm
      importId={importId}
      descriptorHash={descriptorHash}
      disabled={disabled}
      custom={{
        label: emission ? '材质自发光' : '材质底色',
        changed: !!draft,
        expectedHash: draft?.hash ?? descriptorHash,
        reset: () => setDraft(null),
        fields: (locked) => (
          <>
            <h4>{emission ? '自发光' : '底色'} · 线性 RGB（0–1）</h4>
            <div className="import-model-vector">
              {values.map((value, index) => (
                <label className="model-property" key={'RGBA'[index]}>
                  <span>{index === 3 ? 'A · 不透明度' : 'RGB'[index]}</span>
                  <input
                    aria-label={`导入${emission ? '自发光' : '底色'} ${'RGBA'[index]}`}
                    value={value}
                    disabled={locked || (index === 3 && !alphaEditable)}
                    inputMode="decimal"
                    maxLength={64}
                    onChange={(event) => {
                      const next = [...values];
                      next[index] = event.target.value;
                      setDraft({
                        hash: draft?.hash ?? descriptorHash,
                        values: next,
                      });
                    }}
                  />
                </label>
              ))}
            </div>
            <p>
              {emission
                ? '自发光颜色与自发光贴图相乘；零值不发光，不产生泛光。'
                : '底色与贴图相乘；透明模式保持来源设置。'}
            </p>
            {draft && (
              <button disabled={locked} onClick={() => setDraft(null)}>
                {emission ? '重置自发光草稿' : '重置底色草稿'}
              </button>
            )}
          </>
        ),
        operation: () => {
          if (draft?.hash !== descriptorHash)
            throw new Error('材质版本已改变，请重置底色草稿。');
          if (
            values.some(
              (value) =>
                !value.trim() ||
                !Number.isFinite(Number(value)) ||
                Number(value) < 0 ||
                Number(value) > 1,
            )
          )
            throw new Error('RGB 各分量必须在 0 到 1 之间。');
          return {
            kind: emission ? 'material.emissive' : 'material.color',
            id,
            value: emission
              ? values.map(Number)
              : [
                  ...values.slice(0, 3).map(Number),
                  alphaEditable ? Number(values[3] ?? 1) : 1,
                ],
          };
        },
      }}
    />
  );
}
