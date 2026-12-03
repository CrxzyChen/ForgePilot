import type {
  SceneSelectionGeometry,
  SceneSelectionView,
} from '../../contracts/scene-render-preview.ts';
import { projectClippedBoxEdges } from './project-clipped-bounds.ts';

const transform = (m: readonly number[], p: readonly number[]) =>
  [0, 1, 2, 3].map(
    (row) =>
      m[row] * p[0] +
      m[4 + row] * p[1] +
      m[8 + row] * p[2] +
      m[12 + row] * p[3],
  );

/** CSS contain geometry; both letterbox rejection and overlay use this rectangle. */
export function sceneImageRectangle(width: number, height: number) {
  const scale = Math.min(width / 960, height / 540);
  return {
    x: (width - 960 * scale) / 2,
    y: (height - 540 * scale) / 2,
    width: 960 * scale,
    height: 540 * scale,
  };
}
export function sceneImagePoint(
  width: number,
  height: number,
  x: number,
  y: number,
) {
  if (
    ![width, height, x, y].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0
  )
    return null;
  const r = sceneImageRectangle(width, height);
  if (x < r.x || y < r.y || x > r.x + r.width || y > r.y + r.height)
    return null;
  return { x: ((x - r.x) / r.width) * 960, y: ((y - r.y) / r.height) * 540 };
}

/** Bounds are outlines only; actual picking stays with native triangle geometry. */
export function prepareSceneSelection(geometry: SceneSelectionGeometry) {
  return {
    shapes: geometry.shapes.map((source) => ({ source })),
    unavailable: geometry.unavailableDraws,
  };
}

export function nativeSelectionEdges(
  selection: ReturnType<typeof prepareSceneSelection>,
  view: SceneSelectionView,
  selected: ReadonlySet<string>,
) {
  const paths: { objectId: string; path: string }[] = [];
  let edgeCount = 0;
  for (const { source } of selection.shapes) {
    if (!selected.has(source.objectId)) continue;
    const corners: number[][] = [];
    for (const x of [source.localBounds[0][0], source.localBounds[1][0]])
      for (const y of [source.localBounds[0][1], source.localBounds[1][1]])
        for (const z of [source.localBounds[0][2], source.localBounds[1][2]]) {
          const p = transform(
            view.viewProjection,
            transform(source.worldMatrix, [x, y, z, 1]),
          );
          // Native clip depth is 0..w; the shared edge clipper uses -w..w.
          p[2] = 2 * p[2] - p[3];
          corners.push(p);
        }
    const edges = projectClippedBoxEdges(corners, 960, 540);
    edgeCount += edges.length;
    if (edgeCount > 4096)
      throw Error('选中边界超过覆盖层预算，请减少同时选择的对象。');
    if (edges.length)
      paths.push({
        objectId: source.objectId,
        path: edges
          .map(([a, b]) => `M${a[0]} ${a[1]}L${b[0]} ${b[1]}`)
          .join(''),
      });
  }
  return paths;
}
