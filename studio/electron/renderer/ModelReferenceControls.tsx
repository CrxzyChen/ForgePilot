import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { ModelRecipe } from '../../model/model-types.ts';
import { materialRemovalOperations, parameterRemovalOperations, type ModelReferenceOwner } from '../../model/model-reference-operations.ts';

type Props = {
  recipe: ModelRecipe;
  id: string;
  references: ModelReferenceOwner[];
  disabled: boolean;
  onEdit: (operations: unknown[]) => Promise<boolean>;
};
function ReferenceSummary({
  references,
}: {
  references: ModelReferenceOwner[];
}) {
  return (
    <small
      title={references.map((item) => `${item.name} (${item.id})`).join('\n')}
    >
      {references.length
        ? `${references.length} 个引用来源：${references
            .slice(0, 3)
            .map((item) => item.name)
            .join('、')}${references.length > 3 ? '…' : ''}`
        : '当前未被引用'}
    </small>
  );
}
export function ParameterRemovalControl({
  recipe,
  id,
  references,
  disabled,
  onEdit,
}: Props) {
  const [error, setError] = useState('');
  return (
    <div className="model-reference-actions">
      <ReferenceSummary references={references} />
      <button
        aria-label={`删除参数 ${id}`}
        disabled={disabled}
        onClick={async () => {
          setError('');
          try {
            await onEdit(
              parameterRemovalOperations(
                JSON.stringify(recipe),
                id,
                references.length > 0,
              ),
            );
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : String(reason));
          }
        }}
      >
        <Trash2 />
        {references.length ? '保留当前值并删除参数' : '删除参数'}
      </button>
      {error && <small role="alert">{error}</small>}
    </div>
  );
}
export function MaterialRemovalControl({
  recipe,
  id,
  references,
  disabled,
  onEdit,
}: Props) {
  const [choice, setChoice] = useState('');
  const [error, setError] = useState('');
  const replacement = recipe.materials.some(
    (item) => item.id === choice && item.id !== id,
  )
    ? choice
    : '';
  const last = recipe.materials.length === 1;
  return (
    <div className="model-reference-actions">
      <ReferenceSummary references={references} />
      {last ? (
        <small>至少保留一个材质槽。</small>
      ) : (
        references.length > 0 && (
          <label className="model-property">
            <span>删除前替换引用</span>
            <select
              aria-label={`替代材质 ${id}`}
              value={replacement}
              disabled={disabled}
              onChange={(event) => setChoice(event.target.value)}
            >
              <option value="">请选择替代材质</option>
              {recipe.materials
                .filter((item) => item.id !== id)
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
            </select>
          </label>
        )
      )}
      <button
        aria-label={`删除材质 ${id}`}
        disabled={disabled || last || (references.length > 0 && !replacement)}
        onClick={async () => {
          setError('');
          try {
            await onEdit(
              materialRemovalOperations(
                JSON.stringify(recipe),
                id,
                replacement || undefined,
              ),
            );
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : String(reason));
          }
        }}
      >
        <Trash2 />
        {references.length ? '替换引用并删除材质' : '删除材质'}
      </button>
      {error && <small role="alert">{error}</small>}
    </div>
  );
}
