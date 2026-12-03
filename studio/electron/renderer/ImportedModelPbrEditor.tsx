import type { MaterialPbr } from '../../contracts/material-source.ts';
import { useState } from 'react';
import { ImportedModelEditForm } from './ImportedModelEditForm.tsx';
import { validateMaterialPbr } from '../../model/material-pbr.ts';

export function ImportedModelPbrEditor({
  importId,
  descriptorHash,
  id,
  pbr,
  disabled,
}: {
  importId: string;
  descriptorHash: string;
  id: string;
  pbr?: MaterialPbr;
  disabled: boolean;
}) {
  const [draft, setDraft] = useState<{
    hash: string;
    enabled: boolean;
    metallic: string;
    roughness: string;
  } | null>(null);
  const value = draft ?? {
    hash: descriptorHash,
    enabled: !!pbr,
    metallic: String(pbr?.metallic ?? 0),
    roughness: String(pbr?.roughness ?? 0.5),
  };
  return (
    <ImportedModelEditForm
      importId={importId}
      descriptorHash={descriptorHash}
      disabled={disabled}
      custom={{
        label: 'PBR 材质',
        changed: !!draft,
        expectedHash: value.hash,
        reset: () => setDraft(null),
        fields: (locked) => (
          <>
            <label className="model-property">
              <span>PBR 着色</span>
              <select
                aria-label="导入 PBR 着色"
                disabled={locked}
                value={value.enabled ? 'on' : 'off'}
                onChange={(event) =>
                  setDraft({ ...value, enabled: event.target.value === 'on' })
                }
              >
                <option value="off">不启用 PBR</option>
                <option value="on">金属／粗糙度</option>
              </select>
            </label>
            {(['metallic', 'roughness'] as const).map((field, index) => (
              <label className="model-property" key={field}>
                <span>{index === 0 ? '金属度' : '粗糙度'}（0–1）</span>
                <input
                  aria-label={index === 0 ? '导入金属度' : '导入粗糙度'}
                  inputMode="decimal"
                  maxLength={64}
                  disabled={locked || !value.enabled}
                  value={value[field]}
                  onChange={(event) =>
                    setDraft({ ...value, [field]: event.target.value })
                  }
                />
              </label>
            ))}
            <p>
              启用 PBR 会移除
              Toon；关闭会移除金属／粗糙度贴图。当前仅直接光照，尚无环境反射。
            </p>
            {draft && (
              <button disabled={locked} onClick={() => setDraft(null)}>
                重置 PBR 草稿
              </button>
            )}
          </>
        ),
        operation: () => {
          if (!draft || draft.hash !== descriptorHash)
            throw new Error('材质版本已改变，请重置 PBR 草稿。');
          if (!draft.enabled) return { kind: 'material.pbr', id, value: null };
          const settings = {
            metallic: Number(draft.metallic),
            roughness: Number(draft.roughness),
          };
          if (!draft.metallic.trim() || !draft.roughness.trim())
            throw new Error('金属度和粗糙度不能为空。');
          validateMaterialPbr(settings);
          return { kind: 'material.pbr', id, value: settings };
        },
      }}
    />
  );
}
