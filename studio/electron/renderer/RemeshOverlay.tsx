import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import {
  remeshControlPatch,
  type RemeshGeometry,
} from '../../model/control-mesh-remesh.ts';
import type {
  ModelGeometryResult,
  Vector3,
} from '../../contracts/model-geometry.ts';
import type { ModelGizmoView } from './ModelGizmo.tsx';
import { remeshProjection, type ScreenPoint } from './remesh-picking.ts';
import { RemeshPose } from './RemeshPose.tsx';
import './remesh-overlay.css';

type Candidate = ReturnType<typeof remeshControlPatch>;
type Mode = 'box' | 'guide1' | 'guide2' | 'view';
type Gesture = {
  start: ScreenPoint;
  points: ScreenPoint[];
  id: number;
  view: ModelGizmoView;
};
export function RemeshOverlay({
  geometry,
  partId,
  source,
  matrix,
  scene,
  view,
  disabled,
  paths,
  resourceIds,
  onSurface,
  surfaceStatus,
  onCommit,
  onClose,
}: {
  geometry: RemeshGeometry;
  partId: string;
  source: string;
  matrix: number[];
  scene: ModelGeometryResult | null;
  view: ModelGizmoView;
  disabled: boolean;
  paths: string[];
  resourceIds: string[];
  onSurface: (ops: unknown[] | null) => void;
  surfaceStatus: string;
  onCommit: (ops: unknown[], source: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<Mode>('box'),
    [faceIds, setFaces] = useState<string[]>([]),
    [guides, setGuides] = useState<[Vector3[], Vector3[]]>([[], []]);
  const [candidate, setCandidate] = useState<Candidate | null>(null),
    [posed, setPosed] = useState(false),
    [message, setMessage] = useState('');
  const [pending, setPending] = useState(false),
    pendingRef = useRef(false);
  const [drag, setDrag] = useState<Gesture | null>(null),
    gesture = useRef<Gesture | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const projection = useMemo(
    () => remeshProjection(geometry.mesh, matrix, view, scene, partId),
    [geometry, matrix, view, scene, partId],
  );
  const mask = useMemo(() => new Set(faceIds), [faceIds]);
  const before = useMemo(
    () => geometry.mesh.faces.filter((f) => mask.has(f.id)),
    [geometry, mask],
  );
  const after = useMemo(
    () =>
      candidate?.geometry.mesh.faces.filter((f) => mask.has(f.id)) ?? before,
    [candidate, before, mask],
  );
  const clearCandidate = () => {
    onSurface(null);
    setCandidate(null);
    setPosed(false);
    setMessage('');
  };
  useEffect(() => {
    const canvas = canvasRef.current,
      ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(view.width * ratio);
    canvas.height = Math.round(view.height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const style = getComputedStyle(canvas);
    const accent = style.getPropertyValue('--accent'),
      text = style.getPropertyValue('--text'),
      muted = style.getPropertyValue('--muted');
    const path = (points: (number[] | null | undefined)[], close = false) => {
      if (!points.length || !points.every((p) => p)) return;
      ctx.moveTo(points[0]![0], points[0]![1]);
      for (const p of points.slice(1)) ctx.lineTo(p![0], p![1]);
      if (close) ctx.closePath();
    };
    const screen = (id: string) => projection.vertices.get(id)?.screen;
    ctx.strokeStyle = muted;
    ctx.lineWidth = 0.8;
    ctx.globalAlpha = 0.7;
    ctx.beginPath();
    for (const f of after) path(f.vertices.map(screen), true);
    ctx.stroke();
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.globalAlpha = 1;
    if (candidate) {
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (const flip of candidate.flips) path(flip.after.map(screen));
      ctx.stroke();
    }
    for (const [i, line] of guides.entries()) {
      ctx.setLineDash(i ? [5, 3] : []);
      ctx.strokeStyle = text;
      ctx.lineWidth = 2;
      ctx.beginPath();
      path(line.map(projection.project));
      ctx.stroke();
    }
    ctx.setLineDash([]);
    if (drag && drag.view === view) {
      const last = drag.points.at(-1)!;
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.5;
      if (mode === 'box')
        ctx.strokeRect(
          ...drag.start,
          last[0] - drag.start[0],
          last[1] - drag.start[1],
        );
      else {
        ctx.beginPath();
        path(drag.points);
        ctx.stroke();
      }
    }
  }, [view, after, projection, candidate, guides, drag, mode]);
  function point(e: PointerEvent<HTMLCanvasElement>): ScreenPoint {
    const rect = e.currentTarget.getBoundingClientRect();
    return [
      ((e.clientX - rect.left) * view.width) / rect.width,
      ((e.clientY - rect.top) * view.height) / rect.height,
    ];
  }
  function end(e: PointerEvent<HTMLCanvasElement>) {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    gesture.current = null;
    setDrag(null);
    if (g.view !== view || disabled || pendingRef.current) return;
    const p = point(e);
    if (mode === 'box') {
      const ids = projection.select(g.start, p);
      clearCandidate();
      setFaces(ids);
      setGuides([[], []]);
      if (ids.length > 1) setMode('guide1');
      else setMessage('请放大网格，框住至少两个可见三角面。');
      return;
    }
    const stroke = [...g.points, p];
    const count = Math.min(64, stroke.length),
      line: Vector3[] = [];
    for (let i = 0; i < count; i++) {
      const hit = projection.pick(
        ...stroke[Math.round((i * (stroke.length - 1)) / (count - 1))],
      );
      if (!hit || !mask.has(hit.id)) {
        setMessage('请沿选区内可见的曲面重新画这条线。');
        return;
      }
      if (!line.length || line.at(-1)!.some((v, j) => v !== hit.point[j]))
        line.push(hit.point);
    }
    if (line.length < 2) {
      setMessage('按住并拖动以指定布线方向。');
      return;
    }
    clearCandidate();
    setGuides(mode === 'guide1' ? [line, guides[1]] : [guides[0], line]);
    setMode(mode === 'guide1' && !guides[1].length ? 'guide2' : 'view');
  }
  const activeGuides = guides.filter((g) => g.length >= 2);
  const operation = () => ({
    kind: 'mesh.patch.remesh',
    partId,
    faceIds,
    guides: activeGuides,
  });
  function preview() {
    try {
      const result = remeshControlPatch(geometry, faceIds, activeGuides);
      onSurface(result.flips.length ? [operation()] : null);
      setCandidate(result);
      setPosed(false);
      setMode('view');
      setMessage(
        result.flips.length
          ? ''
          : '此方向没有可安全翻转的边，可调整选区或引导线。',
      );
    } catch (e) {
      setMessage(String(e));
    }
  }
  async function apply() {
    if (!candidate?.flips.length || pendingRef.current || disabled) return;
    pendingRef.current = true;
    setPending(true);
    try {
      if (await onCommit([operation()], source)) onClose();
      else setMessage('应用失败，请查看模型文档诊断。');
    } catch (e) {
      setMessage(String(e));
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }
  const locked = disabled || pending;
  return (
    <div className="control-cage-overlay remesh-overlay">
      <canvas
        ref={canvasRef}
        aria-label="局部重拓扑选区"
        tabIndex={0}
        style={{ pointerEvents: mode === 'view' ? 'none' : 'auto' }}
        onPointerDown={(e) => {
          if (locked || e.button !== 0 || e.shiftKey || mode === 'view') return;
          e.stopPropagation();
          e.currentTarget.focus();
          e.currentTarget.setPointerCapture(e.pointerId);
          const start = point(e);
          const g = { id: e.pointerId, start, points: [start], view };
          gesture.current = g;
          setDrag(g);
        }}
        onPointerMove={(e) => {
          const g = gesture.current;
          if (!g || g.id !== e.pointerId) return;
          const p = point(e),
            last = g.points.at(-1)!;
          if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 2) return;
          const next = {
            ...g,
            points: mode === 'box' ? [g.start, p] : [...g.points, p],
          };
          gesture.current = next;
          setDrag(next);
        }}
        onPointerUp={end}
        onLostPointerCapture={() => {
          gesture.current = null;
          setDrag(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            if (!locked) onClose();
          }
        }}
      />
      <fieldset
        className="model-editor-toolbar remesh-tools"
        aria-label="局部重拓扑工具"
      >
        <div>
          {(['box', 'guide1', 'guide2', 'view'] as const).map((tool, i) => (
            <button
              key={tool}
              aria-pressed={mode === tool}
              disabled={locked || ((i === 1 || i === 2) && faceIds.length < 2)}
              onClick={() => {
                setMode(tool);
                setMessage('');
              }}
            >
              {['框选面', '引导线一', '引导线二', '观察'][i]}
            </button>
          ))}
        </div>
        <output>
          {message ||
            (candidate
              ? '已重排 ' + candidate.flips.length + ' 条边 · 亮线为新布线'
              : mode === 'box'
                ? '拖框选择可见三角面'
                : mode === 'guide1'
                  ? '沿虎口或关节弯折方向拖画'
                  : mode === 'guide2'
                    ? '可画第二条线，或直接预览'
                    : '拖动旋转，滚轮缩放')}
        </output>
        <small>
          {faceIds.length} 面 · {activeGuides.length} 条引导线 · 边界锁定
        </small>
        {candidate && surfaceStatus && <output>{surfaceStatus}</output>}
        <div>
          <button disabled={locked || !activeGuides.length} onClick={preview}>
            预览布线
          </button>
          <button
            disabled={
              locked ||
              !candidate?.flips.length ||
              !paths.length ||
              !resourceIds.length
            }
            aria-pressed={posed}
            onClick={() => setPosed(!posed)}
          >
            动作对照
          </button>
          <button
            disabled={locked || !candidate?.flips.length}
            onClick={() => void apply()}
          >
            应用布线
          </button>
          <button disabled={pending} onClick={onClose}>
            取消
          </button>
        </div>
        {posed && (
          <RemeshPose
            paths={paths}
            resourceIds={resourceIds}
            partId={partId}
            vertices={geometry.mesh.vertices}
            matrix={matrix}
            before={before}
            after={after}
            camera={view.camera}
          />
        )}
      </fieldset>
    </div>
  );
}
