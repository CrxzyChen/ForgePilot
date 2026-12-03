import type { Vector3 } from '../../contracts/model-geometry.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import './model-gizmo.css';
import {
  modelPartTransforms,
  multiplyModelMatrices,
} from '../../model/model-geometry.ts';
import { parseModelRecipe } from '../../model/model-recipe.ts';
import {
  createModelTransformPreview,
  modelSelectionRoots,
  type ModelTransformAxis,
  type ModelTransformMode,
} from '../../model/model-transform-preview.ts';

import { createModelAxisDrag } from './model-axis-drag.ts';
import {
  MODEL_PROJECTION,
  modelCameraBasis,
  type ModelCamera,
} from './model-picking.ts';

export type ModelGizmoView = {
  camera: ModelCamera;
  width: number;
  height: number;
};
const axes = ['x', 'y', 'z'] as const;
function project(
  point: Vector3,
  view: ModelGizmoView,
): [number, number] | null {
  const basis = modelCameraBasis(view.camera);
  const relative = point.map((value, index) => value - basis.eye[index]);
  const dot = (v: Vector3) =>
    relative.reduce((sum, value, index) => sum + value * v[index], 0);
  const depth = -dot(basis.back);
  if (depth <= view.camera.distance * 0.0001) return null;
  return [
    view.width / 2 +
      (dot(basis.right) * MODEL_PROJECTION * view.height) / 2 / depth,
    view.height / 2 -
      (dot(basis.up) * MODEL_PROJECTION * view.height) / 2 / depth,
  ];
}

// SVG has no native button element. Each group has a name, focus target and keyboard actions.
/* oxlint-disable jsx-a11y/prefer-tag-over-role */
export function ModelGizmo({
  source,
  partId,
  partIds,
  mode,
  view,
  disabled,
  onPreview,
  onCommit,
}: {
  source: string;
  partId: string | null;
  partIds?: readonly string[];
  mode: ModelTransformMode;
  view: ModelGizmoView;
  disabled: boolean;
  onPreview: (matrices: Record<string, number[]> | null) => void;
  onCommit: (operations: unknown[], expectedSource: string) => Promise<boolean>;
}) {
  const selectionKey = JSON.stringify(partIds ?? (partId ? [partId] : []));
  const [message, setMessage] = useState('');
  const [transient, setTransient] = useState<{
    source: string;
    partId: string;
    mode: ModelTransformMode;
    matrices: Record<string, number[]>;
    revision: unknown;
  } | null>(null);
  const previewCallback = useRef(onPreview);
  useEffect(() => {
    previewCallback.current = onPreview;
  }, [onPreview]);
  const model = useMemo(() => {
    try {
      const recipe = parseModelRecipe(source);
      return {
        recipe,
        matrices: modelPartTransforms(recipe),
        roots: modelSelectionRoots(recipe, JSON.parse(selectionKey)),
      };
    } catch {
      return null;
    }
  }, [source, selectionKey]);
  const active = useRef<{
    pointerId: number;
    x: number;
    y: number;
    unit: [number, number];
    center: [number, number];
    angle: number;
    totalAngle: number;
    axis: ModelTransformAxis;
    preview: ReturnType<typeof createModelTransformPreview>;
    result: ReturnType<ReturnType<typeof createModelTransformPreview>> | null;
    source: string;
    move: ReturnType<typeof createModelAxisDrag>;
  } | null>(null);
  const cancel = () => {
    active.current = null;
    setTransient(null);
    previewCallback.current(null);
  };
  // Retire transient gesture state on authoring revision/context changes; undo can revisit identical bytes.
  // oxlint-disable react/react-compiler
  useEffect(() => {
    setTransient(null);
  }, [source, partId, mode, selectionKey]);
  useEffect(
    () => () => {
      if (active.current) {
        active.current = null;
        previewCallback.current(null);
      }
    },
    [source, partId, mode, selectionKey],
  );
  useEffect(() => {
    if (disabled && active.current) {
      active.current = null;
      setTransient(null);
      previewCallback.current(null);
    }
  }, [disabled]);
  useEffect(() => {
    if (active.current) {
      active.current = null;
      setTransient(null);
      previewCallback.current(null);
      setMessage('视口已变化，本次拖动已取消。');
    }
  }, [view]);
  // oxlint-enable react/react-compiler
  const part = model?.recipe.parts.find(
    (part) => part.id === model.roots.at(-1),
  );
  const originalMatrix = part && model?.matrices.get(part.id);
  const delta =
    transient?.source === source &&
    transient.revision === model &&
    transient.partId === part?.id &&
    transient.mode === mode
      ? transient.matrices[part!.id]
      : undefined;
  const matrix =
    originalMatrix &&
    (delta ? multiplyModelMatrices(delta, originalMatrix) : originalMatrix);
  if (!part || !model || !matrix) return null;
  const origin: Vector3 = [matrix[12], matrix[13], matrix[14]];
  const center = project(origin, view);
  if (!center) return null;
  const basis =
    mode === 'move'
      ? part.parentId
        ? model.matrices.get(part.parentId)!
        : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
      : matrix;
  return (
    <>
      <svg
        className="model-gizmo"
        viewBox={`0 0 ${view.width} ${view.height}`}
        aria-label="模型变换手柄"
      >
        {axes.map((axis, index) => {
          const end = project(
            origin.map((value, i) => value + basis[index * 4 + i]) as Vector3,
            view,
          );
          if (!end) return null;
          const unit: [number, number] = [
            end[0] - center[0],
            end[1] - center[1],
          ];
          const length = Math.hypot(...unit);
          if (length < 0.1) return null;
          // Retain the 28px target while limiting the axis span in a short viewport.
          const span = Math.min(
            58,
            Math.max(28, Math.min(view.width, view.height) / 5),
          );
          const handle = [
            center[0] + (unit[0] / length) * span,
            center[1] + (unit[1] / length) * span,
          ];
          return (
            <g
              key={axis}
              className={`model-gizmo-axis axis-${axis}`}
              role="button"
              tabIndex={disabled ? -1 : 0}
              aria-label={`${mode} ${axis.toUpperCase()} 轴`}
              aria-disabled={disabled}
              data-model-axis={axis}
              onPointerDown={(event) => {
                if (disabled || event.button !== 0) return;
                event.preventDefault();
                event.stopPropagation();
                event.currentTarget.focus();
                const rect =
                  event.currentTarget.ownerSVGElement!.getBoundingClientRect();
                const x = event.clientX - rect.x,
                  y = event.clientY - rect.y;
                try {
                  const move =
                    mode === 'move'
                      ? createModelAxisDrag(
                          view.camera,
                          view.width,
                          view.height,
                          origin,
                          basis.slice(index * 4, index * 4 + 3) as Vector3,
                          [x, y],
                        )
                      : null;
                  if (mode === 'move' && !move)
                    throw new Error(
                      '视线与移动轴过于平行，请调整观察角度后重试。',
                    );
                  active.current = {
                    pointerId: event.pointerId,
                    x,
                    y,
                    unit,
                    center,
                    angle: Math.atan2(y - center[1], x - center[0]),
                    totalAngle: 0,
                    axis,
                    preview: createModelTransformPreview(source, model.roots),
                    result: null,
                    source,
                    move,
                  };
                  setTransient(null);
                  event.currentTarget.setPointerCapture(event.pointerId);
                  setMessage('');
                } catch (error) {
                  setMessage(String(error));
                }
              }}
              onPointerMove={(event) => {
                const drag = active.current;
                if (!drag || drag.pointerId !== event.pointerId) return;
                const rect =
                  event.currentTarget.ownerSVGElement!.getBoundingClientRect();
                const x = event.clientX - rect.x,
                  y = event.clientY - rect.y;
                const pixels =
                  ((x - drag.x) * drag.unit[0] + (y - drag.y) * drag.unit[1]) /
                  Math.hypot(...drag.unit);
                let amount: number | null;
                if (mode === 'rotate') {
                  const angle = Math.atan2(
                    y - drag.center[1],
                    x - drag.center[0],
                  );
                  let delta = angle - drag.angle;
                  if (delta > Math.PI) delta -= 2 * Math.PI;
                  if (delta < -Math.PI) delta += 2 * Math.PI;
                  drag.totalAngle += delta;
                  drag.angle = angle;
                  amount = (drag.totalAngle * 180) / Math.PI;
                } else
                  amount =
                    mode === 'move'
                      ? drag.move!(x, y)
                      : Math.exp(Math.max(-7, Math.min(7, pixels / 80)));
                try {
                  if (amount === null)
                    throw new Error(
                      '当前视角无法稳定计算轴向位移，请调整观察角度。',
                    );
                  drag.result = drag.preview(mode, drag.axis, amount);
                  setTransient({
                    source: drag.source,
                    partId: part.id,
                    mode,
                    matrices: drag.result.matrices,
                    revision: model,
                  });
                  onPreview(drag.result.matrices);
                  setMessage('');
                } catch (error) {
                  drag.result = null;
                  setTransient(null);
                  onPreview(null);
                  setMessage(String(error));
                }
              }}
              onPointerUp={async (event) => {
                const drag = active.current;
                if (!drag || drag.pointerId !== event.pointerId) return;
                active.current = null;
                if (!drag.result) {
                  setTransient(null);
                  onPreview(null);
                  return;
                }
                if (!(await onCommit(drag.result.operations, drag.source))) {
                  setTransient(null);
                  onPreview(null);
                }
              }}
              onPointerCancel={cancel}
              onLostPointerCapture={() => {
                if (active.current) cancel();
              }}
              onKeyDown={async (event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  cancel();
                  return;
                }
                if (
                  disabled ||
                  !['ArrowLeft', 'ArrowRight'].includes(event.key)
                )
                  return;
                event.preventDefault();
                try {
                  const direction = event.key === 'ArrowRight' ? 1 : -1;
                  const amount =
                    mode === 'move'
                      ? direction * 0.1
                      : mode === 'rotate'
                        ? direction * 5
                        : direction > 0
                          ? 1.1
                          : 1 / 1.1;
                  const result = createModelTransformPreview(
                    source,
                    model.roots,
                  )(mode, axis, amount);
                  onPreview(result.matrices);
                  if (!(await onCommit(result.operations, source)))
                    onPreview(null);
                } catch (error) {
                  onPreview(null);
                  setMessage(String(error));
                }
              }}
            >
              <title>
                {mode === 'rotate'
                  ? '绕中心拖动旋转'
                  : mode === 'scale'
                    ? '沿轴拖动缩放'
                    : '沿轴拖动移动'}{' '}
                · {axis.toUpperCase()} · Esc 取消 · 左右键微调
              </title>
              <line
                x1={center[0]}
                y1={center[1]}
                x2={handle[0]}
                y2={handle[1]}
              />
              <circle cx={handle[0]} cy={handle[1]} r={14} />
              <text x={handle[0]} y={handle[1]}>
                {axis.toUpperCase()}
              </text>
            </g>
          );
        })}
      </svg>
      {message && (
        <div className="model-gizmo-error" role="alert">
          {message}
        </div>
      )}
    </>
  );
}
