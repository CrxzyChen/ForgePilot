import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  RotateCcw,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ChangeSetResourceModelReview } from '../contracts.ts';
import type { ChangeSetResourceReview } from '../../contracts/changeset-resource-review.ts';
import {
  ModelPreviewRenderer,
  fitModelCamera,
  panModelCamera,
} from './model-preview-renderer.ts';
import { loadImportedModelTextures } from './model-import-texture-loader.ts';
import type { AssetCandidatePreviewAnimation } from '../../contracts/asset-candidate-preview.ts';
import { assertAssetCandidateAnimationBudget } from '../../model/asset-candidate-preview-budget.ts';
import { DEFAULT_MODEL_LIGHTING } from '../../model/model-observation-lighting.ts';

export function useChangeSetModelReview(
  review: ChangeSetResourceReview,
  prepared?: ChangeSetResourceModelReview | null,
) {
  const [attempt, setAttempt] = useState(0);
  const [model, setModel] = useState<ChangeSetResourceModelReview | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!attempt) return;
    const requestId = crypto.randomUUID();
    let active = true;
    void window.aiGameStudio.workspace.changeSets
      .readResourceModelReview(
        { id: review.id, proposalHash: review.proposalHash, path: review.path },
        requestId,
      )
      .then((result) => {
        if (!active) return;
        if (!result.ok) throw Error(result.error.message);
        const value = result.value;
        if (
          value.id !== review.id ||
          value.proposalHash !== review.proposalHash ||
          value.path !== review.path
        )
          throw Error('模型审阅版本不一致，请重新打开。');
        for (const side of ['before', 'after'] as const) {
          const expected = review[side],
            actual = value[side];
          if (
            actual.side !== side ||
            actual.fileHash !== expected.fileHash ||
            (expected.bytes === null) !== (actual.model === null)
          )
            throw Error('模型几何与提案内容不一致。');
          if (
            actual.model &&
            (expected.inspection?.kind !== 'static-glb' ||
              actual.model.draw.geometry.triangleCount !==
                expected.inspection.triangles ||
              actual.model.draw.geometry.meshes.length !==
                expected.inspection.parts)
          )
            throw Error('模型几何与原生解码证据不一致。');
        }
        setModel(value);
        setLoading(false);
      })
      .catch((error) => {
        if (!active) return;
        setError(error instanceof Error ? error.message : String(error));
        setLoading(false);
      });
    return () => {
      active = false;
      void window.aiGameStudio.workspace.cancelModelImportPreview(requestId);
    };
  }, [attempt, review]);
  return {
    model: attempt ? model : (prepared ?? model),
    error,
    loading,
    attempt,
    request() {
      setModel(null);
      setError('');
      setLoading(true);
      setAttempt((value) => value + 1);
    },
  };
}

type Model = NonNullable<ChangeSetResourceModelReview['before']['model']>;
export function ChangeSetModelViewport({
  model,
  animation,
  neutralEnvironment = false,
  label,
  onReady,
  readyText,
}: {
  model: Model;
  animation?: AssetCandidatePreviewAnimation;
  neutralEnvironment?: boolean;
  label: string;
  onReady?: (ready: boolean) => void;
  readyText?: string;
}) {
  const ready = useRef(onReady);
  useEffect(() => {
    ready.current = onReady;
  }, [onReady]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const actions = useRef<{
    orbit(x: number, y: number): void;
    pan(x: number, y: number): void;
    zoom(factor: number): void;
    reset(): void;
  } | null>(null);
  const pointer = useRef<{
    id: number;
    x: number;
    y: number;
    pan: boolean;
    buttonMask: number;
  } | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const playback = useRef<{
    select(id: string): void;
    toggle(): void;
    seek(tick: number): void;
  } | null>(null);
  const [clipId, setClipId] = useState(animation?.clips[0]?.id ?? '');
  const [playing, setPlaying] = useState(false);
  const [tick, setTick] = useState(0);
  const duration =
    animation?.source.clips.find((clip) => clip.id === clipId)?.durationTicks ??
    0;
  // Externally owned GPU/bitmap lifecycle reports readiness after its first draw.
  // oxlint-disable react/react-compiler
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const controller = new AbortController();
    let renderer: ModelPreviewRenderer | undefined;
    let textures:
      | Awaited<ReturnType<typeof loadImportedModelTextures>>
      | undefined;
    let frame = 0,
      uploaded = false,
      active = true,
      failed = false;
    let notified = false,
      running = false,
      currentTick = 0,
      lastTime = 0,
      lastStatus = 0;
    let currentClip = animation?.clips[0]?.id ?? '';
    let poseDirty = Boolean(animation);
    setClipId(currentClip);
    setPlaying(false);
    setTick(0);
    setState('loading');
    setError('');
    // Geometry is mesh-local for animated candidates. The worker prepares the
    // default pose's world bounds once; playback never traverses vertices here.
    const cameraGeometry = animation
      ? { ...model.draw.geometry, bounds: animation.bounds }
      : model.draw.geometry;
    let camera = fitModelCamera(cameraGeometry);
    const fail = (error: unknown) => {
      if (!active || failed) return;
      failed = true;
      controller.abort();
      uploaded = false;
      running = false;
      cancelAnimationFrame(frame);
      frame = 0;
      setPlaying(false);
      textures?.close();
      textures = undefined;
      renderer?.dispose();
      setError(error instanceof Error ? error.message : String(error));
      setState('error');
      ready.current?.(false);
    };
    const draw = () => {
      if (frame || !active || !uploaded) return;
      frame = requestAnimationFrame((now) => {
        frame = 0;
        if (!active || !uploaded) return;
        try {
          const bounds = canvas.getBoundingClientRect();
          if (!bounds.width || !bounds.height) return;
          if (animation && running && currentClip) {
            const length = animation.source.clips.find(
              (clip) => clip.id === currentClip,
            )!.durationTicks;
            if (lastTime)
              currentTick =
                (currentTick +
                  ((now - lastTime) * animation.source.ticksPerSecond) / 1000) %
                length;
            lastTime = now;
            poseDirty = true;
          }
          if (animation && poseDirty) {
            renderer!.setAnimationTime(currentClip || null, currentTick);
            poseDirty = false;
            if (!running || now - lastStatus >= 100) {
              setTick(currentTick);
              lastStatus = now;
            }
          }
          renderer!.draw(
            camera,
            bounds.width * devicePixelRatio,
            bounds.height * devicePixelRatio,
            null,
            null,
            neutralEnvironment
              ? { ...DEFAULT_MODEL_LIGHTING, ambientIntensity: 0.7 }
              : undefined,
          );
          if (canvas.getContext('webgl2')?.isContextLost())
            throw Error('模型预览图形上下文已丢失。');
          if (!notified) {
            notified = true;
            setState('ready');
            ready.current?.(true);
          }
          if (running) draw();
        } catch (error) {
          fail(error);
        }
      });
    };
    const zoom = (factor: number) => {
      camera.distance = Math.max(
        0.001,
        Math.min(10_000_000, camera.distance * factor),
      );
      draw();
    };
    actions.current = {
      orbit(x, y) {
        camera.yaw += x;
        camera.pitch = Math.max(-1.4, Math.min(1.4, camera.pitch + y));
        draw();
      },
      pan(x, y) {
        camera = panModelCamera(camera, x, y, canvas.clientHeight);
        draw();
      },
      zoom,
      reset() {
        camera = fitModelCamera(cameraGeometry);
        draw();
      },
    };
    const pause = () => {
      running = false;
      lastTime = 0;
      setPlaying(false);
      setTick(currentTick);
    };
    playback.current = {
      select(id) {
        if (
          !animation ||
          (id && !animation.source.clips.some((clip) => clip.id === id))
        )
          return;
        pause();
        currentClip = id;
        currentTick = 0;
        poseDirty = true;
        setClipId(id);
        setTick(0);
        draw();
      },
      toggle() {
        if (!animation || !currentClip || !uploaded || failed) return;
        running = !running;
        lastTime = 0;
        setPlaying(running);
        draw();
      },
      seek(value) {
        if (!animation || !currentClip || !Number.isFinite(value)) return;
        const length = animation.source.clips.find(
          (clip) => clip.id === currentClip,
        )!.durationTicks;
        pause();
        currentTick = Math.max(0, Math.min(length, value));
        poseDirty = true;
        setTick(currentTick);
        draw();
      },
    };
    const visibility = () => {
      if (document.hidden) pause();
    };
    document.addEventListener('visibilitychange', visibility);
    const resize = new ResizeObserver(draw);
    resize.observe(canvas);
    const lost = (event: Event) => {
      event.preventDefault();
      fail(Error('模型预览图形上下文已丢失，请重新载入。'));
    };
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      zoom(Math.exp(Math.max(-1, Math.min(1, event.deltaY * 0.001))));
    };
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('wheel', wheel, { passive: false });
    void (async () => {
      try {
        if (animation)
          assertAssetCandidateAnimationBudget({ ...model, animation });
        renderer = new ModelPreviewRenderer(canvas);
        textures = await loadImportedModelTextures(
          { images: model.images, textures: model.draw.textures },
          controller.signal,
        );
        if (!active || controller.signal.aborted) {
          textures.close();
          textures = undefined;
          return;
        }
        renderer.setGeometry(model.draw.geometry, textures.bindings, {
          ...(animation ? { animationParts: animation.parts } : {}),
          neutralEnvironment,
          samplers: new Map(
            model.draw.textures.map((texture) => [
              texture.resourceId,
              texture.sampler,
            ]),
          ),
          doubleSided: new Map(
            model.draw.materialSettings.map((material) => [
              material.id,
              material.doubleSided,
            ]),
          ),
        });
        if (animation) renderer.setAnimation(animation);
        textures.close();
        textures = undefined;
        uploaded = true;
        draw();
      } catch (error) {
        fail(error);
      }
    })();
    return () => {
      ready.current?.(false);
      active = false;
      running = false;
      controller.abort();
      actions.current = null;
      pointer.current = null;
      playback.current = null;
      resize.disconnect();
      cancelAnimationFrame(frame);
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('wheel', wheel);
      document.removeEventListener('visibilitychange', visibility);
      textures?.close();
      renderer?.dispose();
      canvas
        .getContext('webgl2')
        ?.getExtension('WEBGL_lose_context')
        ?.loseContext();
    };
  }, [model, animation, neutralEnvironment]);
  // oxlint-enable react/react-compiler
  return (
    <div
      className="changeset-model-review"
      data-model-state={state}
      data-animation-state={
        animation
          ? !clipId
            ? 'bind-pose'
            : playing
              ? 'playing'
              : 'paused'
          : undefined
      }
    >
      <div className="changeset-resource-audio changeset-model-controls">
        {[
          { name: '左', x: -40, y: 0, Icon: ArrowLeft },
          { name: '右', x: 40, y: 0, Icon: ArrowRight },
          { name: '上', x: 0, y: -40, Icon: ArrowUp },
          { name: '下', x: 0, y: 40, Icon: ArrowDown },
        ].map(({ name, x, y, Icon }) => (
          <button
            key={name}
            aria-label={`向${name}平移${label}视图`}
            title={`画面向${name}平移`}
            disabled={state !== 'ready'}
            onClick={() => actions.current?.pan(x, y)}
          >
            <Icon />
          </button>
        ))}
        <button
          aria-label={`左转${label}模型`}
          title="向左旋转"
          disabled={state !== 'ready'}
          onClick={() => actions.current?.orbit(-0.25, 0)}
        >
          <RotateCcw />
        </button>
        <button
          aria-label={`右转${label}模型`}
          title="向右旋转"
          disabled={state !== 'ready'}
          onClick={() => actions.current?.orbit(0.25, 0)}
        >
          <RotateCw />
        </button>
        <button
          aria-label={`放大${label}模型`}
          title="放大"
          disabled={state !== 'ready'}
          onClick={() => actions.current?.zoom(0.8)}
        >
          <ZoomIn />
        </button>
        <button
          aria-label={`缩小${label}模型`}
          title="缩小"
          disabled={state !== 'ready'}
          onClick={() => actions.current?.zoom(1.25)}
        >
          <ZoomOut />
        </button>
        <button
          data-action="reset-model-camera"
          disabled={state !== 'ready'}
          onClick={() => actions.current?.reset()}
        >
          重置视角
        </button>
      </div>
      <p className="changeset-model-navigation-hint">
        左键旋转 · 中键／右键或 Shift 拖动平移 · 滚轮缩放 · 方向键平移 · Home
        重置
      </p>
      {animation && (
        <div className="model-preview-animation" aria-label="模型动画预览">
          {animation.clips.length ? (
            <>
              <label>
                动作{' '}
                <select
                  aria-label="预览动作"
                  value={clipId}
                  disabled={state !== 'ready'}
                  onChange={(event) =>
                    playback.current?.select(event.target.value)
                  }
                >
                  <option value="">绑定姿态</option>
                  {animation.clips.map((clip) => (
                    <option key={clip.id} value={clip.id}>
                      {clip.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                data-action="toggle-model-animation"
                disabled={state !== 'ready' || !clipId}
                aria-pressed={playing}
                onClick={() => playback.current?.toggle()}
              >
                {playing ? '暂停' : '播放'}
              </button>
              <button
                data-action="reset-model-animation"
                disabled={state !== 'ready' || !clipId}
                onClick={() => playback.current?.seek(0)}
              >
                回到开头
              </button>
              <input
                type="range"
                aria-label="动作进度"
                min={0}
                max={duration || 1}
                step="any"
                value={tick}
                disabled={state !== 'ready' || !clipId}
                onChange={(event) =>
                  playback.current?.seek(event.currentTarget.valueAsNumber)
                }
              />
              <output data-animation-tick={tick}>
                {(tick / animation.source.ticksPerSecond).toFixed(2)} /{' '}
                {(duration / animation.source.ticksPerSecond).toFixed(2)} 秒
              </output>
            </>
          ) : (
            <span>绑定姿态 · 此文件未包含动作</span>
          )}
        </div>
      )}
      <canvas
        ref={canvasRef}
        aria-label={`${label}模型形状`}
        tabIndex={0}
        onContextMenu={(event) => event.preventDefault()}
        onKeyDown={(event) => {
          if (
            state !== 'ready' ||
            event.ctrlKey ||
            event.altKey ||
            event.metaKey
          )
            return;
          const step = event.shiftKey ? 10 : 40;
          const directions: Record<string, [number, number]> = {
            ArrowLeft: [-step, 0],
            ArrowRight: [step, 0],
            ArrowUp: [0, -step],
            ArrowDown: [0, step],
          };
          if (directions[event.key]) {
            event.preventDefault();
            actions.current?.pan(...directions[event.key]);
          } else if (event.key === 'Home') {
            event.preventDefault();
            actions.current?.reset();
          }
        }}
        onPointerDown={(event) => {
          if (![0, 1, 2].includes(event.button) || state !== 'ready') return;
          event.preventDefault();
          event.currentTarget.focus({ preventScroll: true });
          event.currentTarget.setPointerCapture(event.pointerId);
          pointer.current = {
            id: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            pan: event.button !== 0 || event.shiftKey,
            buttonMask: event.button === 1 ? 4 : event.button === 2 ? 2 : 1,
          };
        }}
        onPointerMove={(event) => {
          const previous = pointer.current;
          if (!previous || previous.id !== event.pointerId) return;
          if (!(event.buttons & previous.buttonMask)) {
            pointer.current = null;
            return;
          }
          const dx = event.clientX - previous.x;
          const dy = event.clientY - previous.y;
          if (previous.pan) actions.current?.pan(dx, dy);
          else actions.current?.orbit(dx * 0.01, dy * 0.01);
          pointer.current = {
            id: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            pan: previous.pan,
            buttonMask: previous.buttonMask,
          };
        }}
        onPointerUp={(event) => {
          if (pointer.current?.id !== event.pointerId) return;
          pointer.current = null;
          if (event.currentTarget.hasPointerCapture(event.pointerId))
            event.currentTarget.releasePointerCapture(event.pointerId);
        }}
        onPointerCancel={(event) => {
          if (pointer.current?.id === event.pointerId) pointer.current = null;
        }}
        onLostPointerCapture={() => {
          pointer.current = null;
        }}
      />
      {state === 'error' ? (
        <p role="alert">{error}</p>
      ) : (
        <p>
          {state === 'ready'
            ? (readyText ??
              '模型形状已显示 · 拖动旋转，滚轮缩放；尚无人工审阅确认')
            : '正在准备模型画面…'}
        </p>
      )}
    </div>
  );
}
