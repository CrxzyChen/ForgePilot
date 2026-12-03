import type { Vector3 } from '../../contracts/model-geometry.ts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { DenseCageCanvas } from './DenseCageCanvas.tsx';
import { flushSync } from 'react-dom';
import { parseModelRecipe } from '../../model/model-recipe.ts';
import {
  modelPartTransforms,
  transformModelPoint,
} from '../../model/model-geometry.ts';

import type { ModelGizmoView } from './ModelGizmo.tsx';
import { modelCameraBasis, MODEL_PROJECTION } from './model-picking.ts';
import { createControlVertexDrag } from './control-vertex-drag.ts';
import { pickControlCage } from './control-mesh-picking.ts';
import { buildControlMesh } from '../../model/control-mesh-build.ts';
import { pickControlFace } from './control-face-picking.ts';
import type {
  ControlSelection,
  SweepPathSelection,
} from '../../model/control-selection.ts';
import './control-cage.css';
import { sweepPathControls, sweepPathMove } from './sweep-path-controls.ts';

// SVG faces/edges need their geometric hit regions; HTML buttons cannot replace
// these primitives. Both expose button semantics and Enter/Space activation.
/* oxlint-disable jsx-a11y/prefer-tag-over-role */

export function ControlCageOverlay({
  source,
  partId,
  view,
  disabled,
  onCommit,
  onPreview,
  previewStatus,
  kind = 'vertex',
  selection,
  onSelect,
  pathSelection,
  onPathSelect,
}: {
  source: string;
  partId: string | null;
  view: ModelGizmoView;
  disabled: boolean;
  onCommit: (operations: unknown[], source: string) => Promise<boolean>;
  onPreview?: (operations: unknown[] | null) => void;
  previewStatus?: string;
  kind?: 'vertex' | 'edge' | 'face';
  selection?: ControlSelection | null;
  onSelect?: (selection: ControlSelection) => void;
  pathSelection?: SweepPathSelection | null;
  onPathSelect?: (selection: SweepPathSelection) => void;
}) {
  const data = useMemo(() => {
    try {
      const recipe = parseModelRecipe(source),
        part = recipe.parts.find((p) => p.id === partId);
      if (!part || !['controlMesh', 'sweep'].includes(part.geometry.kind))
        return null;
      if (part.geometry.kind === 'sweep')
        return {
          mesh: sweepPathControls(part.geometry),
          matrix: modelPartTransforms(recipe).get(part.id)!,
          triangles: [],
          sweep: part.geometry,
        };
      if (part.geometry.kind !== 'controlMesh') return null;
      return {
        sweep: null,
        mesh: part.geometry.mesh,
        matrix: modelPartTransforms(recipe).get(part.id)!,
        triangles: kind === 'face' ? buildControlMesh(part.geometry.mesh) : [],
      };
    } catch {
      return null;
    }
  }, [source, partId, kind]);
  const [localPathSelection, setLocalPathSelection] = useState<string | null>(
    null,
  );
  const selectedPathId =
    pathSelection?.partId === partId
      ? pathSelection.nodeId
      : localPathSelection;
  const operationsFor = useCallback(
    (id: string, position: Vector3) =>
      data?.sweep && partId
        ? sweepPathMove(partId, data.sweep, id, position)
        : [{ kind: 'mesh.vertices.set', partId, vertices: [{ id, position }] }],
    [data, partId],
  );
  const [preview, setPreview] = useState<{
    id: string;
    position: Vector3;
  } | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const previewCallback = useRef(onPreview);
  useEffect(() => {
    previewCallback.current = onPreview;
  }, [onPreview]);
  const previewEdit = useMemo(() => {
    try {
      return {
        operations:
          preview && partId
            ? operationsFor(preview.id, preview.position)
            : null,
        error: '',
      };
    } catch (error) {
      return {
        operations: null,
        error: error instanceof Error ? error.message : '路径预览无效',
      };
    }
  }, [preview, partId, operationsFor]);
  useEffect(() => {
    previewCallback.current?.(previewEdit.operations);
  }, [previewEdit]);
  useEffect(() => () => previewCallback.current?.(null), []);
  const gesture = useRef<{
    pointer: number;
    id: string;
    start: Vector3;
    next: Vector3;
    drag: (x: number, y: number) => Vector3 | null;
    left: number;
    top: number;
    viewSignature: string;
  } | null>(null);
  const cancel = () => {
    gesture.current = null;
    setPreview(null);
  };
  useEffect(() => {
    if (
      gesture.current &&
      gesture.current.viewSignature !== JSON.stringify(view)
    ) {
      gesture.current = null;
      setPreview(null);
      setMessage('视口已改变，顶点拖动已取消。');
    }
  }, [view]);
  async function commit(id: string, position: Vector3) {
    if (disabled || pending.current || !partId) return;
    pending.current = true;
    setBusy(true);
    setMessage('正在校验并应用顶点…');
    try {
      const applied = await onCommit(operationsFor(id, position), source);
      setMessage(applied ? '顶点已应用' : '顶点未应用，请查看诊断后重试。');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '顶点修改失败。');
    } finally {
      pending.current = false;
      setBusy(false);
      setPreview(null);
    }
  }
  const selectVertex = (id: string) => {
    if (data?.sweep && partId) {
      setLocalPathSelection(id);
      onPathSelect?.({ partId, nodeId: id });
    } else if (partId) onSelect?.({ partId, kind: 'vertex', id });
  };
  const projection = useMemo(() => {
    if (!data) return null;
    const basis = modelCameraBasis(view.camera);
    const project = (local: Vector3) => {
      const p = transformModelPoint(data.matrix, local).map(
        (v, i) => v - basis.eye[i],
      );
      const dot = (a: Vector3) => p.reduce((sum, v, i) => sum + v * a[i], 0),
        depth = -dot(basis.back);
      if (
        depth <= view.camera.distance * 0.0001 ||
        depth > view.camera.distance * 10
      )
        return null;
      return [
        view.width / 2 +
          (dot(basis.right) * MODEL_PROJECTION * view.height) / 2 / depth,
        view.height / 2 -
          (dot(basis.up) * MODEL_PROJECTION * view.height) / 2 / depth,
      ];
    };
    return {
      project,
      points: new Map(
        data.mesh.vertices.map((v) => [v.id, project(v.position)]),
      ),
    };
  }, [data, view]);
  if (!data || !projection)
    return (
      <output className="control-cage-message">
        请选择控制网格或路径扫掠部件以编辑控制点。
      </output>
    );
  if (data.sweep && kind !== 'vertex')
    return (
      <output className="control-cage-message">
        路径扫掠请使用“控制顶点”模式操作路径点；控制边/面仅适用于控制网格。
      </output>
    );
  const dense = data.mesh.vertices.length > 2000;
  const { project } = projection;
  const points =
    preview && !dense ? new Map(projection.points) : projection.points;
  if (preview && !dense) points.set(preview.id, project(preview.position));
  const pointerDown = (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || e.shiftKey || disabled || pending.current) return;

    const bounds = e.currentTarget.parentElement!.getBoundingClientRect();
    const hit = pickControlCage(
      data.mesh,
      view.camera,
      e.clientX - bounds.left,
      e.clientY - bounds.top,
      view.width,
      view.height,
      'vertex',
      20,
      (point) => transformModelPoint(data.matrix, point),
    );
    const vertex = data.mesh.vertices.find(
      (candidate) => candidate.id === hit?.id,
    );
    if (!vertex) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.focus();
    selectVertex(vertex.id);
    const target = Array.from(e.currentTarget.parentElement!.children).find(
      (child) =>
        child instanceof HTMLButtonElement &&
        child.dataset.vertexId === vertex.id,
    );
    if (target instanceof HTMLButtonElement) target.focus();
    const drag = createControlVertexDrag(
      view.camera,
      view.width,
      view.height,
      data.matrix,
      vertex.position,
      [e.clientX - bounds.left, e.clientY - bounds.top],
    );
    if (!drag) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    gesture.current = {
      pointer: e.pointerId,
      id: vertex.id,
      start: [...vertex.position],
      next: [...vertex.position],
      drag,
      left: bounds.left,
      top: bounds.top,
      viewSignature: JSON.stringify(view),
    };
    setMessage('拖动控制顶点；Escape 取消，松手提交一次。');
  };
  const pointerMove = (e: PointerEvent<HTMLElement>) => {
    const g = gesture.current;
    if (!g || g.pointer !== e.pointerId) return;
    const next = g.drag(e.clientX - g.left, e.clientY - g.top);
    if (next) {
      g.next = next;
      // Keep the bounded cage feedback in this input frame. Surface
      // construction stays asynchronous; source commits only on release.
      flushSync(() => setPreview({ id: g.id, position: next }));
    }
  };
  const pointerUp = (e: PointerEvent<HTMLElement>) => {
    const g = gesture.current;
    if (!g || g.pointer !== e.pointerId) return;
    gesture.current = null;
    const final = g.drag(e.clientX - g.left, e.clientY - g.top);
    if (final && final.some((n, i) => Math.abs(n - g.start[i]) > 1e-10))
      void commit(g.id, final);
    else setPreview(null);
  };
  const keyDown = (
    e: KeyboardEvent<HTMLElement>,
    v: { id: string; position: Vector3 },
    p: number[],
  ) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      selectVertex(v.id);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      cancel();
      setMessage('已取消顶点拖动。');
      return;
    }
    if (
      disabled ||
      pending.current ||
      gesture.current ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)
    )
      return;
    e.preventDefault();
    e.stopPropagation();
    const drag = createControlVertexDrag(
      view.camera,
      view.width,
      view.height,
      data.matrix,
      v.position,
      [p[0], p[1]],
    );
    const step = e.shiftKey ? 10 : 1;
    const next = drag?.(
      p[0] +
        (e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0),
      p[1] + (e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0),
    );
    if (next) void commit(v.id, next);
  };
  if (dense) {
    const selected = data.mesh.vertices.find(
      (v) => selection?.kind === 'vertex' && v.id === selection.id,
    );
    const marker = preview
      ? project(preview.position)
      : selected && points.get(selected.id);
    return (
      <div
        className="control-cage-overlay"
        aria-label="控制顶点穿透编辑"
        aria-busy={busy}
      >
        <DenseCageCanvas
          mesh={data.mesh}
          points={points}
          view={view}
          kind={kind}
          selection={selection}
          disabled={disabled || busy}
          onPointerDown={(e) => {
            if (kind === 'vertex') {
              pointerDown(e);
              return;
            }
            if (disabled || busy || e.button !== 0 || e.shiftKey || !partId)
              return;
            const bounds = e.currentTarget.getBoundingClientRect(),
              x = e.clientX - bounds.left,
              y = e.clientY - bounds.top;
            const toWorld = (p: Vector3) => transformModelPoint(data.matrix, p);
            const id =
              kind === 'face'
                ? pickControlFace(
                    data.triangles,
                    view.camera,
                    x,
                    y,
                    view.width,
                    view.height,
                    toWorld,
                  )
                : pickControlCage(
                    data.mesh,
                    view.camera,
                    x,
                    y,
                    view.width,
                    view.height,
                    'edge',
                    8,
                    toWorld,
                  )?.id;
            if (id) {
              e.preventDefault();
              e.stopPropagation();
              e.currentTarget.focus();
              onSelect?.({ partId, kind, id });
            }
          }}
          onPointerMove={pointerMove}
          onPointerUp={pointerUp}
          onPointerCancel={cancel}
          onLostPointerCapture={() => {
            if (gesture.current) cancel();
          }}
          onKeyDown={(e) => {
            if (selected && marker && kind === 'vertex')
              keyDown(e, selected, marker);
            else if (e.key === 'Escape') cancel();
          }}
        />
        {marker && kind === 'vertex' && (
          <span
            aria-hidden="true"
            className="dense-cage-marker"
            style={{ left: marker[0], top: marker[1] }}
          />
        )}
        <output className="control-cage-message">
          {previewEdit.error ||
            message ||
            (kind === 'vertex'
              ? '点击并拖动控制顶点；滚轮放大，Shift 拖动平移。'
              : '点击选择控制' + (kind === 'face' ? '面' : '边'))}
        </output>
      </div>
    );
  }
  // Vertex mode needs edge strokes, not thousands of independent hit regions.
  // Keep interactive semantic edge elements in edge mode; batch decoration only.
  const wireSegments: string[] = [];
  let selectedWire = '';
  if (kind === 'vertex') {
    for (const edge of data.mesh.edges) {
      const a = points.get(edge.vertices[0]);
      const b = points.get(edge.vertices[1]);
      if (!a || !b) continue;
      const segment = `M${a[0]},${a[1]}L${b[0]},${b[1]}`;
      if (selection?.kind === 'edge' && selection.id === edge.id)
        selectedWire = segment;
      else wireSegments.push(segment);
    }
  }
  return (
    <div
      className="control-cage-overlay"
      aria-label="控制顶点穿透编辑"
      aria-busy={busy}
    >
      <svg width={view.width} height={view.height} aria-label="控制网格选择层">
        {kind === 'face' &&
          data.mesh.faces.map((face) => {
            const corners = face.vertices.map((id) => points.get(id));
            if (corners.some((p) => !p)) return null;
            return (
              <polygon
                key={face.id}
                className="control-cage-face"
                data-control-face={face.id}
                points={corners.map((p) => `${p![0]},${p![1]}`).join(' ')}
                role="button"
                tabIndex={disabled ? -1 : 0}
                aria-label={`选择控制面 ${face.id}`}
                aria-pressed={
                  selection?.kind === 'face' && selection.id === face.id
                }
                aria-disabled={disabled}
                onPointerDown={(event) => {
                  if (disabled || event.button !== 0) return;
                  event.preventDefault();
                  event.stopPropagation();
                  const bounds =
                    event.currentTarget.ownerSVGElement!.getBoundingClientRect();
                  const id = pickControlFace(
                    data.triangles,
                    view.camera,
                    event.clientX - bounds.left,
                    event.clientY - bounds.top,
                    view.width,
                    view.height,
                    (p) => transformModelPoint(data.matrix, p),
                  );
                  if (id && partId) onSelect?.({ partId, kind: 'face', id });
                  event.currentTarget.focus();
                }}
                onKeyDown={(event) => {
                  if (
                    !disabled &&
                    (event.key === 'Enter' || event.key === ' ')
                  ) {
                    event.preventDefault();
                    event.stopPropagation();
                    if (partId)
                      onSelect?.({ partId, kind: 'face', id: face.id });
                  }
                }}
              />
            );
          })}
        {kind === 'vertex' && (
          <>
            <path className="control-cage-wire" d={wireSegments.join('')} />
            {selectedWire && (
              <path
                className="control-cage-wire"
                data-selected="true"
                d={selectedWire}
              />
            )}
          </>
        )}
        {kind !== 'vertex' &&
          data.mesh.edges.map((e) => {
            const a = points.get(e.vertices[0]),
              b = points.get(e.vertices[1]);
            return a && b ? (
              <g key={e.id}>
                <line
                  x1={a[0]}
                  y1={a[1]}
                  x2={b[0]}
                  y2={b[1]}
                  data-selected={
                    selection?.kind === 'edge' && selection.id === e.id
                  }
                />
                {kind === 'edge' && (
                  <line
                    className="control-cage-edge-hit"
                    data-control-edge={e.id}
                    x1={a[0]}
                    y1={a[1]}
                    x2={b[0]}
                    y2={b[1]}
                    role="button"
                    tabIndex={disabled ? -1 : 0}
                    aria-label={`选择控制边 ${e.id}`}
                    aria-pressed={
                      selection?.kind === 'edge' && selection.id === e.id
                    }
                    aria-disabled={disabled}
                    onPointerDown={(event) => {
                      if (disabled || event.button !== 0) return;
                      event.preventDefault();
                      event.stopPropagation();
                      const bounds =
                        event.currentTarget.ownerSVGElement!.getBoundingClientRect();
                      const hit = pickControlCage(
                        data.mesh,
                        view.camera,
                        event.clientX - bounds.left,
                        event.clientY - bounds.top,
                        view.width,
                        view.height,
                        'edge',
                        8,
                        (p) => transformModelPoint(data.matrix, p),
                      );
                      if (hit && partId)
                        onSelect?.({ partId, kind: 'edge', id: hit.id });
                      event.currentTarget.focus();
                    }}
                    onKeyDown={(event) => {
                      if (
                        !disabled &&
                        (event.key === 'Enter' || event.key === ' ')
                      ) {
                        event.preventDefault();
                        event.stopPropagation();
                        if (partId)
                          onSelect?.({ partId, kind: 'edge', id: e.id });
                      }
                    }}
                  />
                )}
              </g>
            ) : null;
          })}
      </svg>
      {kind === 'vertex' &&
        data.mesh.vertices.map((v) => {
          const p = points.get(v.id);
          if (
            !p ||
            p[0] < 0 ||
            p[1] < 0 ||
            p[0] > view.width ||
            p[1] > view.height
          )
            return null;
          return (
            <button
              key={v.id}
              type="button"
              className="control-cage-vertex"
              aria-label={`${data.sweep ? '路径点' : '控制顶点'} ${v.id}`}
              data-path-node={data.sweep ? v.id : undefined}
              data-vertex-id={v.id}
              aria-pressed={
                data.sweep
                  ? selectedPathId === v.id
                  : selection?.kind === 'vertex' && selection.id === v.id
              }
              title={`${v.id} · 拖动或方向键移动，Shift 加速，Escape 取消`}
              disabled={disabled || busy}
              style={{ left: p[0], top: p[1] }}
              onPointerDown={pointerDown}
              onPointerMove={pointerMove}
              onPointerUp={pointerUp}
              onPointerCancel={cancel}
              onLostPointerCapture={() => {
                if (gesture.current) cancel();
              }}
              onKeyDown={(e) => keyDown(e, v, p)}
            />
          );
        })}
      <output className="control-cage-message">
        {kind !== 'vertex' ? (
          `穿透选择控制${kind === 'edge' ? '边' : '面'} · 选中后在 Inspector ${kind === 'edge' ? '分割' : '挤出'} · ${selection?.kind === kind ? selection.id : '尚未选择'}`
        ) : (
          <>
            {previewStatus && <span>{previewStatus} · </span>}
            {data.sweep && <span>路径控制点 · </span>}
            {previewEdit.error ||
              message ||
              '穿透控制笼 · 拖动或方向键移动，Shift 加速，Escape 取消；精确坐标可在 Inspector 编辑。'}
          </>
        )}
      </output>
    </div>
  );
}
