import { animationPreviewFraming } from './animation-preview-framing.ts';
import { useEffect, useRef, useState } from 'react';
import { useViewportVisibility } from './use-viewport-visibility.ts';
import { EngineViewport } from './EngineViewport.tsx';
import type { AnimationSource } from '../../contracts/animation-source.ts';
import type { RuntimeAssetReference, RuntimeRenderSnapshot } from '../../contracts/runtime-session-protocol.ts';

/** Disposable observation snapshot; never creates an authored scene binding. */
export function AnimationTimelineMesh({
  path,
  sourceHash,
  source,
  clipId,
  sourceTick,
}: {
  path: string;
  sourceHash: string;
  source: AnimationSource;
  clipId: string;
  sourceTick: number;
}) {
  const container = useRef<HTMLDivElement>(null);
  const visible = useViewportVisibility(container);
  const [width, setWidth] = useState(320);
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) =>
      setWidth(Math.max(1, entries[0].contentRect.width)),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const [selected, setSelected] = useState('');
  const [showBounds, setShowBounds] = useState(false);
  const [weightBoneId, setWeightBoneId] = useState('');
  const skin = source.skins.find((s) => s.id === selected) ?? source.skins[0];
  const skinId = skin?.id,
    resourceId = skin?.meshResourceId;
  const key = JSON.stringify([path, sourceHash, skin?.id]);
  const [retry, setRetry] = useState(0);
  const [loaded, setLoaded] = useState<{
    key: string;
    asset?: RuntimeAssetReference;
    bounds?: { min: readonly number[]; max: readonly number[] };
    error?: string;
  } | null>(null);
  useEffect(() => {
    let current = true;
    const requestId = `timeline_fit_${crypto.randomUUID().replaceAll('-', '')}`;
    if (!visible || !skinId || !resourceId) return;
    const load = async () => {
      const api = window.aiGameStudio.workspace;
      const file = await api.readText('assets/asset-manifest.json');
      if (!file.ok) throw Error(file.error.message);
      const assets = JSON.parse(file.value.source).assets as {
        id: string;
        path: string;
        sha256: string;
        kind: string;
        status: string;
      }[];
      const asset = assets.find((a) => a.id === resourceId);
      if (
        !asset ||
        asset.kind !== 'mesh' ||
        asset.status !== 'ready' ||
        !asset.id.startsWith('mesh:') ||
        !/^assets\/.+\.glb$/.test(asset.path) ||
        !/^[a-f0-9]{64}$/.test(asset.sha256)
      )
        throw Error('蒙皮对应的已发布模型不可用，请先检查模型资源。');
      const model = await api.modelResourcePreview({
        requestId,
        resourceId: asset.id,
        expectedArtifactHash: asset.sha256,
      });
      if (!model.ok) throw Error(model.error.message);
      const bounds = model.value.preview.draw.geometry.bounds;
      if (!bounds) throw Error('模型没有可用于取景的几何边界。');
      const latest = await api.readText(path);
      if (!latest.ok || latest.value.hash !== sourceHash)
        throw Error('动画源已变化，请重新读取。');
      if (current)
        setLoaded({
          key,
          bounds,
          asset: {
            id: asset.id as `mesh:${string}`,
            kind: 'mesh',
            projectPath: asset.path,
            sourceHash: asset.sha256,
            derivedHash: asset.sha256,
            variant: 'default',
          },
        });
    };
    void load().catch((error) => {
      if (current) setLoaded({ key, error: String(error) });
    });
    return () => {
      current = false;
      void window.aiGameStudio.workspace.modelResourcePreviewCancel(requestId);
    };
  }, [visible, key, path, sourceHash, skinId, resourceId, source.animationId, retry]);
  const ready = loaded?.key === key ? loaded : null;
  let snapshot: RuntimeRenderSnapshot | null = null;
  if (skin && ready?.asset && ready.bounds) {
    const transform = {
      position: [0, 0, 0],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    } as const;
    const framing = animationPreviewFraming(ready.bounds, width / 260);
    snapshot = {
      protocolVersion: '3.0.0-preview.1',
      kind: 'render.snapshot',
      sessionId: 'session:animation-timeline',
      generation: 1,
      sequence: 0,
      tick: 0,
      payload: {
        activeSceneId: 'scene:animation-timeline',
        lights: [],
        resources: [ready.asset],
        cameras: [
          {
            id: 'camera:animation-timeline',
            space: '3d',
            primary: true,
            transform3d: { ...transform, position: framing.position },
            near: framing.near,
            far: framing.far,
            verticalFovRadians: framing.verticalFovRadians,
            clearColor: [0.031, 0.051, 0.075, 1],
          },
        ],
        drawables: [
          {
            id: 'component:animation-timeline',
            objectId: 'object:animation-timeline',
            space: '3d',
            primitive: 'mesh3d',
            visible: true,
            layer: 0,
            asset: ready.asset,
            transform3d: { ...transform, position: framing.offset },
            tint: [1, 1, 1, 1],
            animation: {
              schemaVersion: '1.3.0',
              descriptorPath: null,
              sourcePath: path,
              skinId: skin.id,
              state: {
                schemaVersion: '1.0.0',
                instanceId: 'animation-instance:timeline',
                animationId: source.animationId,
                clipId,
                simulationTicksPerSecond: source.ticksPerSecond,
                anchorTick: 0,
                positionTick: sourceTick,
                speed: { numerator: 1, denominator: 1 },
                playing: false,
                loop: false,
              },
            },
          },
        ],
      },
    };
  }
  return (
    <div
      ref={container}
      className="animation-timeline-mesh"
      aria-label="时间轴蒙皮预览"
    >
      {!skin ? (
        <p>动画源没有蒙皮，可使用骨架或节点观察。</p>
      ) : (
        <>
          <label>
            <span>蒙皮</span>
            <select
              aria-label="预览蒙皮"
              value={skin.id}
              onChange={(e) => setSelected(e.target.value)}
            >
              {source.skins.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>骨骼权重</span>
            <select
              aria-label="权重观察骨骼"
              value={weightBoneId}
              onChange={(e) => setWeightBoneId(e.target.value)}
            >
              <option value="">关闭</option>
              {skin.bindings.map((b) => (
                <option key={b.boneId}>{b.boneId}</option>
              ))}
            </select>
          </label>
          {weightBoneId && (
            <output>顶点权重：蓝 0 · 绿 0.5 · 红 1（表面插值显示）</output>
          )}
          <div className="file-inspector-actions">
            <button
              aria-pressed={showBounds}
              onClick={() => setShowBounds((v) => !v)}
            >
              当前帧三维包围盒
            </button>
          </div>
          {!ready ? (
            <output>正在读取蒙皮资源…</output>
          ) : ready.error ? (
            <p role="alert">
              {ready.error}
              <button
                onClick={() => {
                  setLoaded(null);
                  setRetry((v) => v + 1);
                }}
              >
                重试蒙皮预览
              </button>
            </p>
          ) : (
            snapshot && (
              <EngineViewport
                snapshot={snapshot}
                mode="scene"
                showGrid={false}
                showBounds={showBounds}
                weightBoneId={
                  skin.bindings.some((b) => b.boneId === weightBoneId)
                    ? weightBoneId
                    : undefined
                }
                onRefreshResources={() => {
                  setLoaded(null);
                  setRetry((v) => v + 1);
                }}
              />
            )
          )}
        </>
      )}
    </div>
  );
}
