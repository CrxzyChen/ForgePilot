import { useState } from 'react';
import { Copy, FolderPlus, Trash2 } from 'lucide-react';
import type { ImportedModelSummary } from './ModelEditor.tsx';
import { ImportedModelEditForm } from './ImportedModelEditForm.tsx';

type Action = 'copy' | 'delete' | 'group';
type Request = {
  action: Action;
  hash: string;
  ids: string[];
  names: string[];
  name: string;
  operation: Record<string, unknown>;
};

/** Stable semantic targets captured before preview; selection never retargets a proposal. */
export function ImportedModelStructureEditor({
  model,
  selected,
  importId,
  disabled,
}: {
  model: ImportedModelSummary;
  selected: string[];
  importId: string;
  disabled: boolean;
}) {
  const [request, setRequest] = useState<Request | null>(null);
  const selection = [...new Set(selected)].filter((id) =>
    model.nodes.some((node) => node.id === id),
  );
  const start = (action: Action) => {
    const ids = [...selection];
    const names = ids.map(
      (id) => model.nodes.find((node) => node.id === id)!.name || id,
    );
    const name = action === 'copy' ? `${names[0]} 副本` : '新组合';
    let operation: Record<string, unknown>;
    if (action === 'copy') {
      const subtree = new Set(ids);
      for (let pass = 0; pass < model.nodes.length; pass++) {
        const size = subtree.size;
        for (const node of model.nodes)
          if (node.parentId && subtree.has(node.parentId)) subtree.add(node.id);
        if (size === subtree.size) break;
      }
      operation = {
        kind: 'node.duplicate',
        id: ids[0],
        value: {
          name,
          ids: [...subtree].map((sourceId) => ({
            sourceId,
            id: `part:${crypto.randomUUID()}`,
          })),
        },
      };
    } else if (action === 'delete')
      operation = { kind: 'node.delete', id: ids[0] };
    else
      operation = {
        kind: 'node.group',
        id: `part:${crypto.randomUUID()}`,
        value: { name, children: ids },
      };
    setRequest({
      action,
      hash: model.descriptorHash,
      ids,
      names,
      name,
      operation,
    });
  };
  return (
    <section aria-label="导入部件结构操作">
      <h3>部件操作 · 已选 {selection.length}</h3>
      {!request ? (
        <>
          <div className="model-part-actions">
            <button
              aria-label="复制导入部件"
              disabled={disabled || selection.length !== 1}
              onClick={() => start('copy')}
            >
              <Copy />
              复制
            </button>
            <button
              aria-label="组合导入部件"
              disabled={disabled || selection.length < 2}
              onClick={() => start('group')}
            >
              <FolderPlus />
              组合
            </button>
            <button
              aria-label="删除导入部件"
              className="model-destructive"
              disabled={disabled || selection.length !== 1}
              onClick={() => start('delete')}
            >
              <Trash2 />
              删除
            </button>
          </div>
          <p>
            复制和删除包含子部件；组合需选择互不包含的部件。原始外部文件不会更改。
          </p>
        </>
      ) : (
        <ImportedModelEditForm
          importId={importId}
          descriptorHash={model.descriptorHash}
          disabled={disabled}
          custom={{
            label: '部件结构',
            changed: true,
            expectedHash: request.hash,
            resetOnApply: false,
            destructive: request.action === 'delete',
            reset: () => setRequest(null),
            fields: (locked) => (
              <>
                <p>
                  {request.action === 'copy'
                    ? '复制'
                    : request.action === 'delete'
                      ? '删除子树'
                      : '组合'}
                  ：{request.names.join('、')}
                </p>
                {request.action === 'delete' ? (
                  <p>确认后移除这些部件的覆盖层结果；可撤销恢复。</p>
                ) : (
                  <label className="model-property">
                    <span>新名称</span>
                    <input
                      aria-label="导入结构新名称"
                      disabled={locked}
                      maxLength={4096}
                      value={request.name}
                      onChange={(event) =>
                        setRequest({ ...request, name: event.target.value })
                      }
                    />
                  </label>
                )}
                <button disabled={locked} onClick={() => setRequest(null)}>
                  取消结构操作
                </button>
              </>
            ),
            operation: () => {
              if (request.hash !== model.descriptorHash)
                throw new Error('模型版本已改变，请取消后重新选择部件。');
              if (request.action === 'delete') return request.operation;
              if (!request.name.trim()) throw new Error('新名称不能为空。');
              return {
                ...request.operation,
                value: {
                  ...(request.operation.value as Record<string, unknown>),
                  name: request.name,
                },
              };
            },
          }}
        />
      )}
    </section>
  );
}
