import type { ControlMesh } from './control-mesh.ts';

/** Selection of authored sweep nodes, separate from generated mesh vertices. */
export type SweepPathSelection = { partId: string; nodeId: string };

/** Editor/agent address: never a GPU buffer, triangle offset or array index. */
export type ControlSelection = {
  partId: string;
  kind: 'vertex' | 'edge' | 'face';
  id: string;
};
export function validControlSelection(
  mesh: ControlMesh,
  partId: string,
  selection?: ControlSelection | null,
): ControlSelection | null {
  if (!selection || selection.partId !== partId) return null;
  const items =
    selection.kind === 'vertex'
      ? mesh.vertices
      : selection.kind === 'edge'
        ? mesh.edges
        : mesh.faces;
  return items.some((item) => item.id === selection.id) ? selection : null;
}
