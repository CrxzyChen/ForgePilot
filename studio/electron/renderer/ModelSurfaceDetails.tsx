import type { ModelSurfaceReport } from '../../contracts/model-surface.ts';

export function ModelSurfaceDetails({
  report,
}: {
  report?: ModelSurfaceReport;
}) {
  if (!report) return null;
  const affected = report.nodes.filter(
    (node) =>
      node.boundaryEdges ||
      node.nonManifoldEdges ||
      node.inconsistentWindingEdges ||
      node.degenerateTriangles,
  );
  const format = (value: number) => Number(value.toFixed(4));
  return (
    <details aria-label="模型表面检查">
      <summary>
        表面检查 ·{' '}
        {affected.length ? `${affected.length} 个节点需复核` : '未发现异常边'}
      </summary>
      <p>
        按原始节点检查静止网格，同位置的
        UV、法线和材质接缝视为相连。衣领、袖口和薄片也可能出现开放边。
      </p>
      {affected.map((node) => (
        <section key={node.nodeId} aria-label={node.name || node.nodeId}>
          <strong>{node.name || node.nodeId}</strong>
          <p>
            {[
              node.boundaryEdges &&
                `${node.boundaryEdges} 条开放边，分布于 ${node.boundaryRegions} 处`,
              node.nonManifoldEdges &&
                `${node.nonManifoldEdges} 条边连接三个以上的面`,
              node.inconsistentWindingEdges &&
                `${node.inconsistentWindingEdges} 条边两侧绕向冲突`,
              node.degenerateTriangles &&
                `${node.degenerateTriangles} 个零面积三角形`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {node.largestBoundaries.map((region, index) => (
            <p key={index}>
              {region.closedLoop ? '边界环' : '连通边界'} · 长{' '}
              {format(region.length)} 米 · 局部中心（
              {region.bounds.min
                .map((v, i) => format((v + region.bounds.max[i]!) / 2))
                .join('，')}
              ）
            </p>
          ))}
        </section>
      ))}
    </details>
  );
}
