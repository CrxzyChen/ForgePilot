import type { MaterialAlpha } from '../../contracts/material-source.ts';
import { useState } from 'react';
import { ImportedModelEditForm } from './ImportedModelEditForm.tsx';

export function ImportedModelAlphaEditor({
  importId,
  descriptorHash,
  id,
  alphaMode,
  alphaCutoff,
  disabled,
}: {
  importId: string;
  descriptorHash: string;
  id: string;
  alphaMode: NonNullable<MaterialAlpha['alphaMode']>;
  alphaCutoff?: number;
  disabled: boolean;
}) {
  const [draft, setDraft] = useState<{
    hash: string;
    mode: NonNullable<MaterialAlpha['alphaMode']>;
    cutoff: string;
  } | null>(null);
  const mode = draft?.mode ?? alphaMode,
    cutoff = draft?.cutoff ?? String(alphaCutoff ?? 0.5);
  const update = (change: Partial<NonNullable<typeof draft>>) =>
    setDraft({ hash: draft?.hash ?? descriptorHash, mode, cutoff, ...change });
  return (
    <ImportedModelEditForm
      importId={importId}
      descriptorHash={descriptorHash}
      disabled={disabled}
      custom={{
        label: '透明模式',
        changed: !!draft,
        expectedHash: draft?.hash ?? descriptorHash,
        reset: () => setDraft(null),
        fields: (locked) => (
          <>
            <label className="model-property">
              <span>透明模式</span>
              <select
                aria-label="导入材质透明模式"
                disabled={locked}
                value={mode}
                onChange={(event) =>
                  update({ mode: event.target.value as typeof mode })
                }
              >
                <option value="OPAQUE">不透明</option>
                <option value="MASK">透明裁切</option>
                <option value="BLEND">透明混合</option>
              </select>
            </label>
            {mode === 'MASK' && (
              <label className="model-property">
                <span>裁切阈值（0–1）</span>
                <input
                  aria-label="导入透明裁切阈值"
                  inputMode="decimal"
                  maxLength={64}
                  disabled={locked}
                  value={cutoff}
                  onChange={(event) => update({ cutoff: event.target.value })}
                />
              </label>
            )}
            <p>
              {mode === 'BLEND'
                ? '底色 A 与贴图 alpha 相乘。按部件深度排序；相交透明面可能有误差，不投射不透明阴影，暂不兼容描边。'
                : mode === 'MASK'
                  ? '底色 A 与贴图 alpha 相乘后裁切，保留像素写入深度。'
                  : '忽略底色和贴图 alpha。'}
            </p>
            {draft && (
              <button disabled={locked} onClick={() => setDraft(null)}>
                重置透明模式草稿
              </button>
            )}
          </>
        ),
        operation: () => {
          if (draft?.hash !== descriptorHash)
            throw Error('材质版本已改变，请重置透明模式草稿。');
          if (
            mode === 'MASK' &&
            (!cutoff.trim() ||
              !Number.isFinite(Number(cutoff)) ||
              Number(cutoff) < 0 ||
              Number(cutoff) > 1)
          )
            throw Error('裁切阈值必须在 0 到 1 之间。');
          return {
            kind: 'material.alpha',
            id,
            value: {
              alphaMode: mode,
              ...(mode === 'MASK' ? { alphaCutoff: Number(cutoff) } : {}),
            },
          };
        },
      }}
    />
  );
}
