import type { ModelMesh } from '../../contracts/model-geometry.ts';
import type { ModelCamera } from './model-picking.ts';

export type ModelBoundsEntry = Pick<ModelMesh, 'sourcePartId' | 'bounds'>;

export function modelPreviewDimensions(
  meshes: readonly ModelBoundsEntry[],
  selected: readonly string[],
) {
  const ids = new Set(selected);
  const selection = meshes.filter((mesh) => ids.has(mesh.sourcePartId));
  const measured = selection.length ? selection : meshes;
  if (!measured.length) return null;
  return {
    scope: selection.length ? '选中部件' : '整个模型',
    size: [0, 1, 2].map(
      (axis) =>
        Math.max(...measured.map((mesh) => mesh.bounds.max[axis])) -
        Math.min(...measured.map((mesh) => mesh.bounds.min[axis])),
    ),
  };
}

/** View state only: no model mutation, keeps focus point and distance. */
export function axisModelCamera(
  camera: ModelCamera,
  axis: 'x' | 'y' | 'z',
): ModelCamera {
  return {
    ...camera,
    target: [...camera.target],
    yaw: axis === 'x' ? Math.PI / 2 : 0,
    pitch: axis === 'y' ? Math.PI / 2 : 0,
  };
}
