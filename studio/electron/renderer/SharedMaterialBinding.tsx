import type { MaterialSource } from '../../contracts/material-source.ts';
import { useState } from 'react';
import type { ModelRecipe } from '../../model/model-types.ts';

import { materialChannels } from '../../model/material-channels.ts';

export function SharedMaterialBinding({
  material,
  version,
  assets,
  disabled,
  onEdit,
  onCreate,
}: {
  material: ModelRecipe['materials'][number];
  version: ModelRecipe['schemaVersion'];
  assets: Record<string, unknown>[];
  disabled: boolean;
  onEdit: (operations: unknown[]) => Promise<boolean>;
  onCreate?: (material: MaterialSource) => Promise<string>;
}) {
  const [pending, setPending] = useState(false),
    [error, setError] = useState('');
  const candidates = assets.filter(
    (a) => a.kind === 'material' && a.status === 'ready',
  );
  const run = async (action: () => Promise<void>) => {
    if (pending) return;
    setPending(true);
    setError('');
    try {
      await action();
    } catch (reason) {
      setError(String(reason));
    } finally {
      setPending(false);
    }
  };
  const resolve = async () => {
    const asset = candidates.find((a) => a.id === material.sourceMaterialId);
    if (!asset) throw new Error('共享材质不可用，不能猜测原来的颜色。');
    const response = await window.aiGameStudio.workspace.execute(
      'material.query',
      { path: asset.path },
    );
    if (!response.ok) throw new Error(response.error.message);
    return (response.value.data as { material: MaterialSource }).material;
  };
  const bind = async (id: string) => {
    const { sourceMaterialId: _source, ...local } = material;
    const resolved = !id && material.sourceMaterialId ? await resolve() : null;
    const next = id
      ? { ...local, sourceMaterialId: id }
      : resolved
        ? { id: local.id, name: local.name, ...materialChannels(resolved) }
        : local;
    const {
      materialId: _id,
      schemaVersion: _version,
      ...slot
    } = next as typeof next & Partial<MaterialSource>;
    if (
      !(await onEdit([
        ...(id && version === '1.0.0'
          ? [{ kind: 'model.upgrade', schemaVersion: '1.1.0' }]
          : []),
        { kind: 'material.set', material: slot },
      ]))
    )
      throw new Error('材质绑定未应用，请查看模型诊断。');
  };
  return (
    <div aria-label={`材质绑定 ${material.id}`} aria-busy={pending}>
      <label className="model-property">
        <span>材质来源</span>
        <select
          aria-label={`选择共享材质 ${material.id}`}
          disabled={disabled || pending}
          value={material.sourceMaterialId ?? ''}
          onChange={(event) => void run(() => bind(event.target.value))}
        >
          <option value="">模型内嵌材质</option>
          {material.sourceMaterialId &&
            !candidates.some((a) => a.id === material.sourceMaterialId) && (
              <option value={material.sourceMaterialId}>
                不可用：{material.sourceMaterialId}
              </option>
            )}
          {candidates.map((a) => (
            <option key={String(a.id)} value={String(a.id)}>
              {String(a.name ?? a.id)}
            </option>
          ))}
        </select>
      </label>
      {onCreate && (
        <button
          disabled={disabled || pending}
          onClick={() =>
            void run(async () => {
              const source = material.sourceMaterialId
                ? await resolve()
                : material;
              const materialId = `material:${crypto.randomUUID()}`;
              const id = await onCreate({
                schemaVersion: '1.0.0',
                materialId,
                name: material.name,
                ...materialChannels(source),
              });
              try {
                await bind(id);
              } catch (reason) {
                throw new Error(
                  `共享资源已创建为 ${id}，但绑定未应用：${String(reason)}`,
                );
              }
            })
          }
        >
          {pending ? '正在处理…' : '新建共享副本并绑定'}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
