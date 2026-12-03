import type { Vector3 } from '../../contracts/model-geometry.ts';
import type { ControlMesh } from '../../model/control-mesh.ts';

import { ModelDocumentError } from '../../contracts/model-error.ts';
import { validateSweep, type SweepGeometry } from '../../model/model-sweep.ts';

/** Disposable picking/line geometry only. It is never persisted as a control mesh. */
export function sweepPathControls(geometry: SweepGeometry): ControlMesh {
  return {
    schemaVersion: '1.0.0',
    vertices: geometry.path.map(({ id, position }) => ({
      id,
      position: [...position],
    })),
    edges: geometry.path.slice(1).map((node, index) => ({
      id: `path-link:${index}`,
      vertices: [geometry.path[index].id, node.id],
    })),
    faces: [],
  };
}

export function sweepPathMove(
  partId: string,
  geometry: SweepGeometry,
  nodeId: string,
  position: Vector3,
) {
  const candidate = structuredClone(geometry);
  const node = candidate.path.find((entry) => entry.id === nodeId);
  if (!node)
    throw new ModelDocumentError(
      'MODEL_SWEEP_NODE_MISSING',
      nodeId,
      '路径节点已失效，请重新选择。',
    );
  node.position = [...position];
  return [
    {
      kind: 'part.update',
      partId,
      patch: { geometry: validateSweep(candidate) },
    },
  ];
}
