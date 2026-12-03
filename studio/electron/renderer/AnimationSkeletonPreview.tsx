import { useMemo, useState } from 'react';
import { animationWorldMatrices } from '../../engine-math/animation-math.ts';
import type { AnimationSource } from '../../contracts/animation-source.ts';
import type { AnimationSample } from '../../animation/animation-sampler.ts';
import { sampleAnimationRootTrajectory } from '../../animation/animation-root-trajectory.ts';

export function AnimationSkeletonPreview({
  source,
  sample,
}: {
  source: AnimationSource;
  sample: AnimationSample;
}) {
  const [selected, setSelected] = useState('');
  const [plane, setPlane] = useState<'xy' | 'zy' | 'xz'>('xy');
  const [zoom, setZoom] = useState(1);
  const [showTrajectory, setShowTrajectory] = useState(false);
  const [rootId, setRootId] = useState('');
  const groups = useMemo(
    () => [
      ...source.skeletons.map((s) => ({ id: s.id, nodes: s.bones })),
      { id: 'scene:nodes', nodes: source.nodes },
    ],
    [source],
  );
  const group = groups.find((g) => g.id === selected) ?? groups[0];
  const roots = group.nodes.filter((n) => n.parentId === null);
  const root = roots.find((n) => n.id === rootId) ?? roots[0];
  const targetId = root?.id;
  const targetKind = group.id === 'scene:nodes' ? 'node' : 'bone';
  const clipId = sample.clipId;
  const trajectory =
    showTrajectory && targetId
      ? sampleAnimationRootTrajectory(source, clipId, {
          kind: targetKind,
          id: targetId,
        })
      : [];
  const indices = plane === 'xy' ? [0, 1] : plane === 'zy' ? [2, 1] : [0, 2];
  const rest = useMemo(() => animationWorldMatrices(group.nodes), [group]);
  const world = animationWorldMatrices(
    group.nodes,
    new Map(sample.poses.map((p) => [p.id, p.pose])),
  );
  // Camera is fitted to the bind pose, not each animated frame: root translation
  // must remain visible instead of being canceled by automatic recentering.
  const points = [...rest.values()].map((m) => [
    m[12 + indices[0]],
    m[12 + indices[1]],
  ]);
  points.push(
    ...trajectory.map((p) => [p.position[indices[0]], p.position[indices[1]]]),
  );
  const min = [0, 1].map((c) => Math.min(0, ...points.map((p) => p[c])));
  const max = [0, 1].map((c) => Math.max(0, ...points.map((p) => p[c])));
  const span = (Math.max(2, max[0] - min[0], max[1] - min[1]) * 1.8) / zoom;
  const center = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2];
  const project = (point: number[]) => [
    160 + ((point[indices[0]] - center[0]) * 180) / span,
    110 - ((point[indices[1]] - center[1]) * 180) / span,
  ];
  const origin = project([0, 0, 0]);
  return (
    <div className="animation-skeleton-preview">
      <div className="file-inspector-actions">
        <select
          aria-label="预览骨架"
          value={group.id}
          onChange={(e) => setSelected(e.target.value)}
        >
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.id}
            </option>
          ))}
        </select>
        <select
          aria-label="骨架观察方向"
          value={plane}
          onChange={(e) => setPlane(e.target.value as typeof plane)}
        >
          <option value="xy">正视 XY</option>
          <option value="zy">侧视 ZY</option>
          <option value="xz">俯视 XZ</option>
        </select>
        <button disabled={zoom <= 0.25} onClick={() => setZoom((v) => v / 2)}>
          缩小
        </button>
        <button disabled={zoom >= 4} onClick={() => setZoom((v) => v * 2)}>
          放大
        </button>
        <button
          aria-pressed={showTrajectory}
          disabled={!roots.length}
          onClick={() => setShowTrajectory((v) => !v)}
        >
          根运动轨迹
        </button>
        {showTrajectory && (
          <select
            aria-label="轨迹根节点"
            value={root?.id ?? ''}
            onChange={(e) => setRootId(e.target.value)}
          >
            {roots.map((n) => (
              <option key={n.id}>{n.id}</option>
            ))}
          </select>
        )}
      </div>
      <svg
        viewBox="0 0 320 220"
        aria-label="当前帧骨架姿态"
        data-source-tick={sample.sourceTick}
      >
        <title>骨架与局部轴 · 源 tick {sample.sourceTick}</title>
        <path
          className="skeleton-grid"
          d={`M0 ${origin[1]} H320 M${origin[0]} 0 V220`}
        />
        {trajectory.length > 0 && (
          <polyline
            className="skeleton-trajectory"
            aria-label="源片段根运动轨迹"
            data-target-id={root.id}
            data-samples={JSON.stringify(trajectory)}
            points={trajectory
              .map((p) => project(p.position).join(','))
              .join(' ')}
          >
            <title>单周期根节点平移轨迹 · {root.id}</title>
          </polyline>
        )}
        {group.nodes.slice(0, 512).map((node) => {
          const matrix = world.get(node.id)!;
          const position = matrix.slice(12, 15),
            p = project(position),
            parent = node.parentId ? world.get(node.parentId) : undefined;
          const q = parent ? project(parent.slice(12, 15)) : p;
          return (
            <g
              key={node.id}
              data-joint-id={node.id}
              data-world-position={position.join(',')}
            >
              <title>{node.id}</title>
              {parent && (
                <line
                  className="skeleton-bone"
                  x1={q[0]}
                  y1={q[1]}
                  x2={p[0]}
                  y2={p[1]}
                />
              )}
              {[0, 1, 2].map((axis) => {
                const end = project(
                  position.map((v, c) => v + matrix[axis * 4 + c] * 0.2),
                );
                return (
                  <line
                    key={axis}
                    className={`skeleton-axis axis-${axis}`}
                    x1={p[0]}
                    y1={p[1]}
                    x2={end[0]}
                    y2={end[1]}
                  />
                );
              })}
              <circle className="skeleton-joint" cx={p[0]} cy={p[1]} r="2.5" />
            </g>
          );
        })}
      </svg>
      <output>
        骨架线框 · X 红 / Y 绿 / Z 蓝 · {group.nodes.length} 个关节
        {group.nodes.length > 512 ? '（仅显示前 512）' : ''}
      </output>
      {!group.nodes.length && <p>当前层级没有节点。</p>}
      {showTrajectory && (
        <p>
          源片段单周期平移轨迹，{trajectory.length}{' '}
          个采样点；不包含角色世界位移、循环累积或碰撞修正。
        </p>
      )}
    </div>
  );
}
