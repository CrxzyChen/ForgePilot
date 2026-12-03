import { Box } from 'lucide-react';
import type { CSSProperties } from 'react';
import type { ImportedModelSummary } from './ModelEditor.tsx';
import { ImportedModelNameEditor } from './ImportedModelNameEditor.tsx';
import { ImportedModelTransformEditor } from './ImportedModelTransformEditor.tsx';
import { ImportedModelStructureEditor } from './ImportedModelStructureEditor.tsx';
import { ImportedModelColorEditor } from './ImportedModelColorEditor.tsx';
import { ImportedModelTextureEditor } from './ImportedModelTextureEditor.tsx';
import { ImportedModelNormalEditor } from './ImportedModelNormalEditor.tsx';
import { ImportedModelOcclusionEditor } from './ImportedModelOcclusionEditor.tsx';
import { ImportedModelAlphaEditor } from './ImportedModelAlphaEditor.tsx';
import { ImportedModelPbrEditor } from './ImportedModelPbrEditor.tsx';
import { ImportedModelLocalPartEditor } from './ImportedModelLocalPartEditor.tsx';
import { ImportedModelParameterEditor } from './ImportedModelParameterEditor.tsx';

export function ImportedModelParts({
  model,
  selected,
  onSelect,
}: {
  model: ImportedModelSummary | null;
  selected: string[];
  onSelect: (id: string, additive: boolean) => void;
}) {
  const nodes = model?.nodes ?? [];
  const rows: { id: string; name: string; depth: number }[] = [];
  const append = (parent: string | null, depth: number) => {
    for (const node of nodes.filter((node) => node.parentId === parent)) {
      rows.push({ id: node.id, name: node.name || node.id, depth });
      append(node.id, depth + 1);
    }
  };
  append(null, 0);
  const active = selected.at(-1) ?? rows[0]?.id;
  return (
    <section className="outline-section">
      <div className="panel-section-title">
        <span>导入模型 · 部件</span>
      </div>
      {!model ? (
        <p className="empty-note">部件结构尚未可用，请查看模型视口状态。</p>
      ) : (
        <div
          role="tree"
          aria-label="导入模型部件"
          aria-multiselectable="true"
          className="model-parts-tree"
        >
          {rows.map((row, index) => (
            <button
              key={row.id}
              role="treeitem"
              aria-level={row.depth + 1}
              aria-selected={selected.includes(row.id)}
              data-model-part={row.id}
              className="model-part-row"
              tabIndex={active === row.id ? 0 : -1}
              style={
                { '--model-depth': Math.min(row.depth, 8) } as CSSProperties
              }
              title={row.name}
              onClick={(event) =>
                onSelect(row.id, event.ctrlKey || event.metaKey)
              }
              onKeyDown={(event) => {
                const next =
                  event.key === 'ArrowDown'
                    ? Math.min(rows.length - 1, index + 1)
                    : event.key === 'ArrowUp'
                      ? Math.max(0, index - 1)
                      : event.key === 'Home'
                        ? 0
                        : event.key === 'End'
                          ? rows.length - 1
                          : -1;
                if (next < 0) return;
                event.preventDefault();
                onSelect(rows[next].id, false);
                event.currentTarget.parentElement
                  ?.querySelectorAll<HTMLButtonElement>('[data-model-part]')
                  [next]?.focus();
              }}
            >
              <Box />
              <span>{row.name}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

export function ImportedModelInspector({
  model,
  selected,
  importId,
  disabled,
  selectedIds,
  assets,
}: {
  model: ImportedModelSummary | null;
  selected: string | null;
  importId: string;
  disabled: boolean;
  selectedIds: string[];
  assets: Array<Record<string, unknown>>;
}) {
  const node = model?.nodes.find((node) => node.id === selected);
  return (
    <div
      className="model-inspector"
      data-import-descriptor-hash={model?.descriptorHash}
    >
      <header>
        <Box />
        <strong>导入模型 Inspector</strong>
      </header>
      {!model ? (
        <p>模型尚未完成校验，请查看视口状态。</p>
      ) : (
        <>
          <code>{model.modelId}</code>
          {disabled && <output>正在校验或等待文档就绪，暂不可修改。</output>}
          <p>
            原始网格与依赖快照保留。名称与变换通过预览、确认写入覆盖层；可在工具栏发布资源。
          </p>
          <ImportedModelStructureEditor
            model={model}
            selected={selectedIds}
            importId={importId}
            disabled={disabled}
          />
          <ImportedModelLocalPartEditor
            model={model}
            selected={selected}
            importId={importId}
            disabled={disabled}
          />
          {node && (
            <section>
              <h3>部件 · {node.name || node.id}</h3>
              <code>{node.id}</code>
              <ImportedModelNameEditor
                key={node.id}
                importId={importId}
                descriptorHash={model.descriptorHash}
                id={node.id}
                value={node.name}
                kind="node.rename"
                disabled={disabled}
              />
              <label className="model-property">
                <span>父部件</span>
                <input
                  value={
                    model.nodes.find((parent) => parent.id === node.parentId)
                      ?.name ?? '模型根'
                  }
                  readOnly
                />
              </label>
              <ImportedModelTransformEditor
                key={`transform:${node.id}`}
                importId={importId}
                descriptorHash={model.descriptorHash}
                id={node.id}
                matrix={node.localMatrix}
                disabled={disabled}
              />
              {node.localParametric && (
                <ImportedModelParameterEditor
                  key={`parameters:${node.id}`}
                  importId={importId}
                  descriptorHash={model.descriptorHash}
                  id={node.id}
                  recipe={node.localParametric}
                  disabled={disabled}
                />
              )}
            </section>
          )}
          <section>
            <h3>材质槽 · {model.materials.length}</h3>
            {model.materials.map((material) => (
              <section key={material.id}>
                <h3>{material.name || material.id}</h3>
                <code>{material.id}</code>
                <ImportedModelNameEditor
                  key={material.id}
                  importId={importId}
                  descriptorHash={model.descriptorHash}
                  id={material.id}
                  value={material.name}
                  kind="material.rename"
                  disabled={disabled}
                />
                <ImportedModelColorEditor
                  importId={importId}
                  descriptorHash={model.descriptorHash}
                  id={material.id}
                  color={material.baseColor}
                  alphaEditable={
                    material.alphaMode === 'MASK' ||
                    material.alphaMode === 'BLEND'
                  }
                  disabled={disabled}
                />
                <ImportedModelAlphaEditor
                  importId={importId}
                  descriptorHash={model.descriptorHash}
                  id={material.id}
                  alphaMode={material.alphaMode}
                  alphaCutoff={material.alphaCutoff}
                  disabled={disabled}
                />
                <label className="model-property">
                  <span>表面</span>
                  <input
                    value={material.doubleSided ? '双面' : '单面'}
                    readOnly
                  />
                </label>
                <ImportedModelTextureEditor
                  importId={importId}
                  descriptorHash={model.descriptorHash}
                  id={material.id}
                  imageHash={material.baseColorTexture?.imageHash ?? null}
                  assets={assets}
                  disabled={disabled}
                />
                <ImportedModelColorEditor
                  importId={importId}
                  descriptorHash={model.descriptorHash}
                  id={material.id}
                  color={material.emissiveFactor ?? [0, 0, 0]}
                  disabled={disabled}
                  emission
                />
                <ImportedModelTextureEditor
                  importId={importId}
                  descriptorHash={model.descriptorHash}
                  id={material.id}
                  imageHash={material.emissiveTexture?.imageHash ?? null}
                  assets={assets}
                  disabled={disabled}
                  channel="emissiveTexture"
                />
                <ImportedModelTextureEditor
                  importId={importId}
                  descriptorHash={model.descriptorHash}
                  id={material.id}
                  imageHash={material.normalTexture?.imageHash ?? null}
                  assets={assets}
                  disabled={disabled}
                  channel="normalTexture"
                />
                {material.pbr && (
                  <ImportedModelTextureEditor
                    importId={importId}
                    descriptorHash={model.descriptorHash}
                    id={material.id}
                    imageHash={
                      material.metallicRoughnessTexture?.imageHash ?? null
                    }
                    assets={assets}
                    disabled={disabled}
                    channel="metallicRoughnessTexture"
                  />
                )}
                <ImportedModelTextureEditor
                  importId={importId}
                  descriptorHash={model.descriptorHash}
                  id={material.id}
                  imageHash={material.occlusionTexture?.imageHash ?? null}
                  assets={assets}
                  disabled={disabled}
                  channel="occlusionTexture"
                />
                <ImportedModelOcclusionEditor
                  importId={importId}
                  descriptorHash={model.descriptorHash}
                  id={material.id}
                  strength={material.occlusionTexture?.strength}
                  disabled={disabled}
                />
                <ImportedModelNormalEditor
                  importId={importId}
                  descriptorHash={model.descriptorHash}
                  id={material.id}
                  scale={material.normalTexture?.scale}
                  disabled={disabled}
                />
                <ImportedModelPbrEditor
                  key={`pbr:${material.id}`}
                  importId={importId}
                  descriptorHash={model.descriptorHash}
                  id={material.id}
                  pbr={material.pbr}
                  disabled={disabled}
                />
              </section>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
