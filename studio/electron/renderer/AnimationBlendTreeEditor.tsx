import type { AnimationBlendTree } from '../../animation/animation-blend-tree.ts';
import type { AnimationSource } from '../../contracts/animation-source.ts';
export function newAnimationClipNode(
  source: AnimationSource,
  clock: number,
): AnimationBlendTree['nodes'][number] {
  return {
    id: 'leaf:' + crypto.randomUUID(),
    kind: 'clip',
    playback: {
      schemaVersion: '1.0.0',
      instanceId: 'animation-instance:' + crypto.randomUUID(),
      animationId: source.animationId,
      clipId: source.clips[0].id,
      simulationTicksPerSecond: clock,
      anchorTick: 0,
      positionTick: 0,
      speed: { numerator: 1, denominator: 1 },
      playing: true,
      loop: true,
    },
  };
}
export function AnimationBlendTreeEditor({
  tree,
  source,
  clock,
  disabled,
  onChange,
  onDelete,
}: {
  tree: AnimationBlendTree;
  source: AnimationSource;
  clock: number;
  disabled: boolean;
  onChange: (tree: AnimationBlendTree) => void;
  onDelete: () => void;
}) {
  const update = (mutate: (tree: AnimationBlendTree) => void) => {
    const next = structuredClone(tree);
    mutate(next);
    onChange(next);
  };
  return (
    <div
      className="animation-definition-row animation-blend-tree-editor"
      data-tree-id={tree.id}
    >
      <strong>{tree.id}</strong>
      <label className="component-field">
        <span>根节点</span>
        <select
          aria-label={`混合树根节点 ${tree.id}`}
          value={tree.rootId}
          disabled={disabled}
          onChange={(e) =>
            update((t) => {
              t.rootId = e.target.value;
            })
          }
        >
          {tree.nodes.map((n) => (
            <option key={n.id}>{n.id}</option>
          ))}
        </select>
      </label>
      {tree.nodes.map((node) => (
        <details key={node.id} data-node-id={node.id} open>
          <summary>
            {node.kind === 'clip' ? '片段' : '一维混合'} · {node.id}
          </summary>
          {node.kind === 'clip' ? (
            <>
              <label className="component-field">
                <span>片段</span>
                <select
                  aria-label={`树片段 ${tree.id} ${node.id}`}
                  value={node.playback.clipId}
                  disabled={disabled}
                  onChange={(e) =>
                    update((t) => {
                      const n = t.nodes.find((n) => n.id === node.id)!;
                      if (n.kind === 'clip') {
                        n.playback.clipId = e.target.value;
                        n.playback.positionTick = 0;
                      }
                    })
                  }
                >
                  {source.clips.map((c) => (
                    <option key={c.id}>{c.id}</option>
                  ))}
                </select>
              </label>
              <label className="component-field">
                <span>循环</span>
                <select
                  aria-label={`节点循环 ${node.id}`}
                  value={String(node.playback.loop)}
                  disabled={disabled}
                  onChange={(e) =>
                    update((t) => {
                      const n = t.nodes.find((n) => n.id === node.id)!;
                      if (n.kind === 'clip')
                        n.playback.loop = e.target.value === 'true';
                    })
                  }
                >
                  <option value="true">循环</option>
                  <option value="false">单次</option>
                </select>
              </label>
            </>
          ) : (
            <>
              <label className="component-field">
                <span>驱动参数</span>
                <input
                  aria-label={`混合参数 ${node.id}`}
                  value={node.parameterId}
                  disabled={disabled}
                  onChange={(e) =>
                    update((t) => {
                      const n = t.nodes.find((n) => n.id === node.id)!;
                      if (n.kind === 'blend1d') n.parameterId = e.target.value;
                    })
                  }
                />
              </label>
              {node.children.map((child, index) => (
                <div className="animation-definition-condition" key={index}>
                  <label className="component-field">
                    <span>阈值</span>
                    <input
                      aria-label={`混合阈值 ${node.id} ${index}`}
                      type="number"
                      step="any"
                      value={child.threshold}
                      disabled={disabled}
                      onChange={(e) =>
                        update((t) => {
                          const n = t.nodes.find((n) => n.id === node.id)!;
                          if (n.kind === 'blend1d')
                            n.children[index].threshold =
                              e.target.valueAsNumber;
                        })
                      }
                    />
                  </label>
                  <label className="component-field">
                    <span>子节点</span>
                    <select
                      aria-label={`混合子节点 ${node.id} ${index}`}
                      value={child.nodeId}
                      disabled={disabled}
                      onChange={(e) =>
                        update((t) => {
                          const n = t.nodes.find((n) => n.id === node.id)!;
                          if (n.kind === 'blend1d')
                            n.children[index].nodeId = e.target.value;
                        })
                      }
                    >
                      {tree.nodes
                        .filter((n) => n.id !== node.id)
                        .map((n) => (
                          <option key={n.id}>{n.id}</option>
                        ))}
                    </select>
                  </label>
                  <div className="model-part-actions">
                    <button
                      disabled={disabled || node.children.length <= 2}
                      onClick={() =>
                        update((t) => {
                          const n = t.nodes.find((n) => n.id === node.id)!;
                          if (n.kind === 'blend1d') n.children.splice(index, 1);
                        })
                      }
                    >
                      移除混合分支
                    </button>
                  </div>
                </div>
              ))}
              <div className="model-part-actions">
                <button
                  disabled={disabled || node.children.length >= 32}
                  onClick={() =>
                    update((t) => {
                      const n = t.nodes.find((n) => n.id === node.id)!;
                      if (n.kind === 'blend1d')
                        n.children.push({
                          threshold:
                            Math.max(...n.children.map((c) => c.threshold)) + 1,
                          nodeId: t.nodes.find((n) => n.id !== node.id)!.id,
                        });
                    })
                  }
                >
                  添加混合分支
                </button>
              </div>
            </>
          )}
          <div className="model-part-actions">
            <button
              disabled={disabled || tree.nodes.length <= 1}
              onClick={() =>
                update((t) => {
                  t.nodes = t.nodes.filter((n) => n.id !== node.id);
                })
              }
            >
              删除节点 {node.id}
            </button>
          </div>
        </details>
      ))}
      <div className="model-part-actions">
        <button
          disabled={
            disabled || !source.clips.length || tree.nodes.length >= 256
          }
          onClick={() =>
            update((t) => {
              t.nodes.push(newAnimationClipNode(source, clock));
            })
          }
        >
          添加片段节点 {tree.id}
        </button>
        <button
          disabled={
            disabled || tree.nodes.length < 2 || tree.nodes.length >= 256
          }
          onClick={() =>
            update((t) => {
              t.nodes.push({
                id: 'blend:' + crypto.randomUUID(),
                kind: 'blend1d',
                parameterId: 'blend',
                children: t.nodes
                  .slice(0, 2)
                  .map((n, i) => ({ threshold: i, nodeId: n.id })),
              });
            })
          }
        >
          添加混合节点 {tree.id}
        </button>
        <button disabled={disabled} onClick={onDelete}>
          删除树 {tree.id}
        </button>
      </div>
    </div>
  );
}
