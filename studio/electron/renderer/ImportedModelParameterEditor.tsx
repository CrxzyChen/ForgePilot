import { useState } from 'react';
import type { Geometry, ModelRecipe } from '../../model/model-types.ts';
import { ImportedModelEditForm } from './ImportedModelEditForm.tsx';

/** Numeric values and explicit scalar expressions share the same source command. */
export function ImportedModelParameterEditor({
  importId,
  descriptorHash,
  id,
  recipe,
  disabled,
}: {
  importId: string;
  descriptorHash: string;
  id: string;
  recipe: { geometry: Geometry; parameters: ModelRecipe['parameters'] };
  disabled: boolean;
}) {
  const [draft, setDraft] = useState<{ hash: string; values: string[] } | null>(
    null,
  );
  const values =
    draft?.values ??
    recipe.parameters.map((parameter) => JSON.stringify(parameter.value));
  return (
    <ImportedModelEditForm
      importId={importId}
      descriptorHash={descriptorHash}
      disabled={disabled}
      custom={{
        label: '本地参数',
        expectedHash: draft?.hash ?? descriptorHash,
        changed: !!draft,
        reset: () => setDraft(null),
        fields: (locked) => (
          <>
            <h3>本地几何参数 · {recipe.geometry.kind}</h3>
            {!recipe.parameters.length && (
              <p>此部件没有公开参数；可通过模型源命令调整几何。</p>
            )}
            {recipe.parameters.map((parameter, index) => (
              <label className="model-property" key={parameter.id}>
                <span>{parameter.id.replace(/^parameter:/u, '')}</span>
                <input
                  aria-label={`本地参数 ${parameter.id}`}
                  value={values[index]}
                  disabled={locked}
                  maxLength={8192}
                  onChange={(event) =>
                    setDraft({
                      hash: draft?.hash ?? descriptorHash,
                      values: values.map((value, at) =>
                        at === index ? event.target.value : value,
                      ),
                    })
                  }
                />
              </label>
            ))}
            <p>输入数值或参数表达式 JSON；预览时校验依赖和几何。</p>
            {draft && (
              <button disabled={locked} onClick={() => setDraft(null)}>
                重置参数草稿
              </button>
            )}
          </>
        ),
        operation: () => {
          if (!draft || draft.hash !== descriptorHash)
            throw new Error('模型版本已变化，请重置参数草稿。');
          const parameters = recipe.parameters.map((parameter, index) => {
            let value: unknown;
            try {
              value = JSON.parse(draft.values[index]);
            } catch {
              throw new Error(
                `${parameter.id} 需要数值或合法参数表达式 JSON。`,
              );
            }
            return { id: parameter.id, value };
          });
          return {
            kind: 'node.geometry',
            id,
            value: { geometry: recipe.geometry, parameters },
          };
        },
      }}
    />
  );
}
