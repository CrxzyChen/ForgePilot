import { useEffect, useRef, type ComponentProps } from 'react';
import type { ControlMesh } from '../../model/control-mesh.ts';
import type { ControlSelection } from '../../model/control-selection.ts';
import type { ModelGizmoView } from './ModelGizmo.tsx';

type Props = Pick<
  ComponentProps<'canvas'>,
  | 'onPointerDown'
  | 'onPointerMove'
  | 'onPointerUp'
  | 'onPointerCancel'
  | 'onLostPointerCapture'
  | 'onKeyDown'
> & {
  mesh: ControlMesh;
  points: ReadonlyMap<string, number[] | null>;
  view: ModelGizmoView;
  kind: 'vertex' | 'edge' | 'face';
  selection?: ControlSelection | null;
  disabled: boolean;
};

/** One drawing surface for a dense cage. Picking and edits still use source control IDs. */
export function DenseCageCanvas({
  mesh,
  points,
  view,
  kind,
  selection,
  disabled,
  ...handlers
}: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current,
      ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(view.width * ratio);
    canvas.height = Math.round(view.height * ratio);
    if (canvas.width === 0 || canvas.height === 0) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const style = getComputedStyle(canvas);
    function stroke(ids: string[]) {
      const poly = ids.map((id) => points.get(id));
      if (poly.some((v) => !v)) return;
      const [first, ...rest] = poly;
      ctx!.moveTo(first![0], first![1]);
      for (const v of rest) ctx!.lineTo(v![0], v![1]);
      if (ids.length > 2) ctx!.closePath();
    }
    ctx.strokeStyle = style.getPropertyValue('--muted');
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    for (const edge of mesh.edges) {
      const a = points.get(edge.vertices[0]),
        b = points.get(edge.vertices[1]);
      if (
        !a ||
        !b ||
        Math.max(a[0], b[0]) < 0 ||
        Math.min(a[0], b[0]) > view.width ||
        Math.max(a[1], b[1]) < 0 ||
        Math.min(a[1], b[1]) > view.height
      )
        continue;
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
    }
    ctx.stroke();
    if (kind === 'vertex') {
      ctx.fillStyle = style.getPropertyValue('--text');
      ctx.globalAlpha = 0.82;
      for (const p of points.values())
        if (
          p &&
          p[0] >= 0 &&
          p[0] <= view.width &&
          p[1] >= 0 &&
          p[1] <= view.height
        )
          ctx.fillRect(p[0] - 1, p[1] - 1, 2, 2);
    } else if (selection?.kind === kind) {
      const item = (kind === 'edge' ? mesh.edges : mesh.faces).find(
        (e) => e.id === selection.id,
      );
      if (item) {
        ctx.strokeStyle = style.getPropertyValue('--accent');
        ctx.lineWidth = 2;
        ctx.globalAlpha = 1;
        ctx.beginPath();
        stroke(item.vertices);
        ctx.stroke();
      }
    }
  }, [mesh, points, view, kind, selection?.kind, selection?.id]);
  return (
    <canvas
      ref={ref}
      className="dense-control-cage"
      tabIndex={disabled ? -1 : 0}
      aria-label="密集控制网格"
      aria-disabled={disabled}
      {...handlers}
    />
  );
}
