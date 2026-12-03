import { useEffect, useMemo, useRef, useState } from 'react';
import type { AnimationSource } from '../../contracts/animation-source.ts';
import type { Vector3 } from '../../contracts/model-geometry.ts';
import type { ControlMesh } from '../../model/control-mesh.ts';
import { transformModelPoint } from '../../model/model-geometry.ts';
import { sampleAnimationSourceTick } from '../../animation/animation-sampler.ts';
import { skinAnimationPositions } from '../../animation/animation-skinning.ts';
import { modelCameraBasis, type ModelCamera } from './model-picking.ts';
import { useAnimationQuery } from './use-animation-query.ts';

type Face = ControlMesh['faces'][number];
export function RemeshPose({
  paths,
  resourceIds,
  partId,
  vertices,
  matrix,
  before,
  after,
  camera,
}: {
  paths: string[];
  resourceIds: string[];
  partId: string;
  vertices: ControlMesh['vertices'];
  matrix: number[];
  before: Face[];
  after: Face[];
  camera: ModelCamera;
}) {
  const [path, setPath] = useState(paths.length === 1 ? paths[0] : '');
  const [revision, setRevision] = useState(0);
  useEffect(
    () =>
      window.aiGameStudio.workspace.onExternalChange((p) => {
        if (p === path) setRevision((r) => r + 1);
      }),
    [path],
  );
  return (
    <section className="remesh-pose" aria-label="选区动作对照">
      <label>
        动作源{' '}
        <select
          aria-label="重拓扑动作源"
          value={path}
          onChange={(e) => setPath(e.target.value)}
        >
          <option value="">选择动画文件</option>
          {paths.map((p) => (
            <option key={p} value={p}>
              {p.split('/').pop()}
            </option>
          ))}
        </select>
      </label>
      {path && (
        <BoundPose
          key={JSON.stringify([path, revision, partId, resourceIds])}
          {...{
            path,
            resourceIds,
            partId,
            vertices,
            matrix,
            before,
            after,
            camera,
          }}
        />
      )}
    </section>
  );
}
function BoundPose({
  path,
  resourceIds,
  partId,
  vertices,
  matrix,
  before,
  after,
  camera,
}: {
  path: string;
  resourceIds: string[];
  partId: string;
  vertices: ControlMesh['vertices'];
  matrix: number[];
  before: Face[];
  after: Face[];
  camera: ModelCamera;
}) {
  const [anim, setAnim] = useState<AnimationSource | null>(null),
    [message, setMessage] = useState('正在读取蒙皮…');
  const [clipId, setClip] = useState(''),
    [tick, setTick] = useState(0);
  const query = useAnimationQuery();
  const vertexIds = useMemo(
    () => new Set(before.flatMap((f) => f.vertices)),
    [before],
  );
  const positions = useMemo(
    () =>
      new Map(
        vertices
          .filter((v) => vertexIds.has(v.id))
          .map((v) => [v.id, transformModelPoint(matrix, v.position)]),
      ),
    [vertices, matrix, vertexIds],
  );
  useEffect(() => {
    let alive = true;
    void (async () => {
      const file = await window.aiGameStudio.workspace.readText(path);
      if (!alive) return;
      if (!file.ok) throw Error(file.error.message);
      const response = await query.execute('animation.validate', {
        path,
        expectedSourceHash: file.value.hash,
      });
      if (!alive) return;
      if (!(response.value.data as { valid: boolean }).valid)
        throw Error('动画源校验失败');
      const source: AnimationSource = JSON.parse(file.value.source);
      const skin = source.skins.find(
        (s) =>
          resourceIds.includes(s.meshResourceId) && s.meshPartId === partId,
      );
      if (!skin) throw Error('此动画没有绑定当前部件。');
      const weights = skin.vertices.filter((v) => vertexIds.has(v.vertexId));
      if (weights.length !== vertexIds.size)
        throw Error('选区顶点与该蒙皮的绑定不完整。');
      if (!source.clips.length) throw Error('此动画源没有动作片段。');
      setAnim({ ...source, skins: [{ ...skin, vertices: weights }] });
      setClip(source.clips[0].id);
      setMessage('');
    })().catch((e) => {
      if (alive) setMessage(e instanceof Error ? e.message : String(e));
    });
    return () => {
      alive = false;
    };
    // The parent keys the source/part/revision; a new patch remounts this review.
    // oxlint-disable-next-line react/exhaustive-deps
  }, []);
  const sample = useMemo(() => {
    if (!anim || !clipId) return null;
    try {
      const poses = sampleAnimationSourceTick(anim, clipId, tick).poses;
      const deformed = skinAnimationPositions(
        anim,
        anim.skins[0].id,
        positions,
        new Map(poses.map((p) => [p.id, p.pose])),
      );
      const basis = modelCameraBasis(camera),
        coords = new Map<string, Vector3>();
      let minX = Infinity,
        maxX = -Infinity,
        minY = Infinity,
        maxY = -Infinity;
      for (const [id, p] of deformed) {
        const dot = (v: Vector3) => v[0] * p[0] + v[1] * p[1] + v[2] * p[2];
        const x = dot(basis.right),
          y = -dot(basis.up);
        coords.set(id, [x, y, dot(basis.back)]);
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
      const k = Math.min(
        113 / Math.max(1e-12, maxX - minX),
        82 / Math.max(1e-12, maxY - minY),
      );
      for (const p of coords.values()) {
        p[0] = 62 + (p[0] - (minX + maxX) / 2) * k;
        p[1] = 47 + (p[1] - (minY + maxY) / 2) * k;
      }
      const polygons = (faces: Face[]) =>
        faces
          .map((f) => {
            const p = f.vertices.map((id) => coords.get(id)!);
            return {
              points: p,
              depth: p.reduce((s, v) => s + v[2], 0),
              id: f.id,
            };
          })
          .sort((a, b) => a.depth - b.depth);
      return { old: polygons(before), next: polygons(after) };
    } catch (e) {
      return { error: String(e) };
    }
  }, [anim, clipId, tick, positions, camera, before, after]);
  if (message) return <output>{message}</output>;
  if (!anim) return null;
  const clip = anim.clips.find((c) => c.id === clipId);
  return (
    <>
      <select
        aria-label="对照动作"
        value={clipId}
        onChange={(e) => {
          setTick(0);
          setClip(e.target.value);
        }}
      >
        {anim.clips.map((c) => (
          <option key={c.id}>{c.id}</option>
        ))}
      </select>
      <label>
        动作帧 {tick} / {clip?.durationTicks}{' '}
        <input
          aria-label="动作帧"
          type="range"
          min={0}
          max={clip?.durationTicks ?? 0}
          value={tick}
          onChange={(e) => setTick(Number(e.target.value))}
        />
      </label>
      {sample &&
        ('error' in sample ? (
          <output>{sample.error}</output>
        ) : (
          <div className="remesh-comparison">
            {[sample.old, sample.next].map((faces, i) => (
              <figure key={i}>
                <figcaption>{i ? '重排后' : '原布线'}</figcaption>
                <PoseCanvas faces={faces} after={i === 1} />
              </figure>
            ))}
          </div>
        ))}
    </>
  );
}
function PoseCanvas({
  faces,
  after,
}: {
  faces: { points: Vector3[] }[];
  after: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current,
      ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(124 * ratio);
    canvas.height = Math.round(94 * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const style = getComputedStyle(canvas);
    ctx.fillStyle = style.getPropertyValue('--surface-3');
    ctx.strokeStyle = style.getPropertyValue(after ? '--accent' : '--muted');
    ctx.lineWidth = 0.65;
    for (const {
      points: [a, b, c],
    } of faces) {
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.lineTo(c[0], c[1]);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }, [faces, after]);
  return (
    <canvas ref={ref} aria-label={after ? '重排后动作网格' : '原动作网格'} />
  );
}
