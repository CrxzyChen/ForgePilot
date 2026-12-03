/* oxlint-disable next/no-img-element -- Verified local PNGs in Electron. */
/* oxlint-disable jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex -- The named role=application is a direct-manipulation 3D viewport, with pointer capture and Home reset; ordinary actions remain buttons. */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { SceneObserverCamera, SceneTransformEdit } from '../../contracts/scene-render-preview.ts';
import {
  NativeScenePreviewOwner,
  type NativeScenePreviewState,
} from './native-scene-preview-owner.ts';
import type { SceneDocument } from '../../contracts/scene-documents.ts';
import {
  nativeTransformGizmo,
  hitNativeTransform,
  beginNativeTransform,
} from './native-scene-transform.ts';
import type { AnimationMatrix } from '../../contracts/animation-bindings.ts';
import { invertAnimationMatrix } from '../../engine-math/animation-math.ts';
import { viewportCameraFromProjection } from './viewport-camera.ts';
import {
  defaultViewportNavigation,
  moveViewportNavigation,
  zoomViewportNavigation,
} from './viewport-navigation.ts';
import './scene-render-preview.css';
import {
  nativeSelectionEdges,
  prepareSceneSelection,
  sceneImagePoint,
} from './native-scene-selection.ts';

/** Saved-source rendering with a private, coalesced editing camera. */
export function SceneRenderPreview({
  projectRoot,
  path,
  sourceHash,
  contextError,
  scene,
  tool,
  onTransformCommit,
  selectedObjectIds,
  selectableObjectIds,
  onPick,
}: {
  projectRoot: string;
  path: string;
  sourceHash?: string;
  contextError?: string;
  scene?: SceneDocument | null;
  tool: 'select' | SceneTransformEdit['tool'];
  onTransformCommit: (
    edit: SceneTransformEdit,
    expectedSourceHash: string,
  ) => Promise<void>;
  selectedObjectIds: readonly string[];
  selectableObjectIds: readonly string[];
  onPick: (objectId: string | null, additive: boolean) => void;
}) {
  const [retry, setRetry] = useState(0),
    [elapsed, setElapsed] = useState(0);
  const key = JSON.stringify([projectRoot, path, retry]);
  const [state, setState] = useState<NativeScenePreviewState & { key: string }>(
    { key: '', status: 'loading', sequence: 0, transforming: false },
  );
  const owner = useRef<NativeScenePreviewOwner | null>(null);
  const observerCamera = useRef<SceneObserverCamera | null | undefined>(undefined);
  const authoredCamera = useRef<SceneObserverCamera | null | undefined>(undefined);
  const transformDrag = useRef<{
    pointerId: number;
    sample: ReturnType<typeof beginNativeTransform>;
    edit: SceneTransformEdit | null;
  } | null>(null);
  const skipClick = useRef(false);
  const commitCallback = useRef(onTransformCommit);
  const cancelTransform = useRef<() => void>(() => {});
  const selectionCallback = useRef({ onPick, selectableObjectIds });
  useEffect(() => {
    selectionCallback.current = { onPick, selectableObjectIds };
  }, [onPick, selectableObjectIds]);
  const navigation = useRef(defaultViewportNavigation());
  const drag = useRef<{
    pointerId: number;
    mode: 'orbit' | 'pan';
    x: number;
    y: number;
  } | null>(null);
  useEffect(() => {
    commitCallback.current = onTransformCommit;
  }, [onTransformCommit]);
  const selectionKey = selectedObjectIds.join('\n');
  useEffect(() => {
    cancelTransform.current();
  }, [tool, selectionKey]);
  useEffect(() => {
    const blur = () => cancelTransform.current();
    window.addEventListener('blur', blur);
    return () => window.removeEventListener('blur', blur);
  }, []);
  useEffect(() => {
    navigation.current = defaultViewportNavigation();
    observerCamera.current = undefined;
    authoredCamera.current = undefined;
    drag.current = null;
    transformDrag.current = null;
    const session = new NativeScenePreviewOwner({
      api: window.aiGameStudio.workspace,
      root: projectRoot,
      path,
      publish: (next) => setState({ ...next, key }),
      choose: (id, additive) => selectionCallback.current.onPick(id, additive),
      known: (id) => selectionCallback.current.selectableObjectIds.includes(id),
      commit: (edit, hash) => commitCallback.current(edit, hash),
    });
    owner.current = session;
    cancelTransform.current = () => {
      transformDrag.current = null;
      session.transform(null, 'cancel');
    };
    return () => {
      session.dispose();
      if (owner.current === session) owner.current = null;
    };
  }, [key, projectRoot, path]);
  useEffect(() => {
    owner.current?.source(sourceHash, contextError);
  }, [key, sourceHash, contextError]);
  useEffect(() => {
    if (state.key !== key || !state.result) return;
    authoredCamera.current = state.result.observerCamera;
    // A source rebase preserves the private observation. Re-anchor navigation
    // only on the first frame or explicit reset, otherwise the next drag jumps.
    if (observerCamera.current === undefined)
      observerCamera.current = state.result.observerCamera;
  }, [key, state.key, state.result]);
  const status = state.key === key ? state.status : 'loading';
  const interactive =
    status === 'ready' ||
    status === 'updating' ||
    status === 'picking' ||
    status === 'committing';
  const selection = useMemo(
    () => (state.geometry ? prepareSceneSelection(state.geometry) : undefined),
    [state.geometry],
  );
  const overlay = useMemo(() => {
    if (!selection || !state.result) return { paths: [] };
    try {
      return {
        paths: nativeSelectionEdges(
          selection,
          state.result.selectionView,
          new Set(selectedObjectIds),
        ),
      };
    } catch (error) {
      return { paths: [], error: String(error) };
    }
  }, [selection, state.result, selectedObjectIds]);
  const gizmo = useMemo(() => {
    if (
      !scene ||
      tool === 'select' ||
      selectedObjectIds.length !== 1 ||
      !state.result ||
      state.result.sourceHash !== sourceHash ||
      status === 'revalidating'
    )
      return {};
    try {
      return {
        value: nativeTransformGizmo(
          scene,
          selectedObjectIds[0],
          tool,
          state.result.selectionView,
        ),
      };
    } catch (error) {
      return { error: String(error) };
    }
  }, [scene, tool, selectedObjectIds, state.result, sourceHash, status]);
  const requestView = () => {
    if (!owner.current?.canView || observerCamera.current === undefined) return;
    try {
      owner.current.view(
        Array.from(
          invertAnimationMatrix(
            Array.from(
              viewportCameraFromProjection(
                observerCamera.current,
                960,
                540,
                navigation.current,
              ).view,
            ) as AnimationMatrix,
          ),
        ),
      );
    } catch (error) {
      owner.current.fail(error);
    }
  };
  const reset = () => {
    if (!owner.current?.canView || authoredCamera.current === undefined) return;
    navigation.current = defaultViewportNavigation();
    observerCamera.current = authoredCamera.current;
    owner.current.view(null);
  };
  useEffect(() => {
    if (status !== 'loading') return;
    const start = performance.now(),
      timer = setInterval(
        () => setElapsed(Math.floor((performance.now() - start) / 1000)),
        1000,
      );
    return () => clearInterval(timer);
  }, [key, status]);
  return (
    <div
      className="scene-render-preview"
      data-status={status}
      data-source-hash={state.result?.sourceHash}
      data-pending-source-hash={sourceHash}
      data-state-hash={state.result?.stateHash}
      data-transform-tool={tool}
      data-view-sequence={state.key === key ? (state.sequence ?? -1) : -1}
      data-selection-shapes={interactive ? (selection?.shapes.length ?? 0) : 0}
    >
      <div
        className="scene-render-preview-image"
        role="application"
        tabIndex={interactive ? 0 : -1}
        aria-label="原生场景观察视口"
        onContextMenu={(event) => event.preventDefault()}
        onClick={(event) => {
          if (skipClick.current) {
            skipClick.current = false;
            return;
          }
          if (
            status !== 'ready' ||
            state.transforming ||
            event.button !== 0 ||
            !state.result
          )
            return;
          const r = event.currentTarget.getBoundingClientRect();
          const point = sceneImagePoint(
            r.width,
            r.height,
            event.clientX - r.x,
            event.clientY - r.y,
          );
          if (point)
            void owner.current?.pick(
              [point.x, point.y],
              event.ctrlKey || event.metaKey || event.shiftKey,
            );
        }}
        onPointerDown={(event) => {
          if (
            event.button === 0 &&
            status === 'ready' &&
            !state.transforming &&
            gizmo.value
          ) {
            const r = event.currentTarget.getBoundingClientRect(),
              p = sceneImagePoint(
                r.width,
                r.height,
                event.clientX - r.x,
                event.clientY - r.y,
              );
            const axis = p ? hitNativeTransform(gizmo.value, p) : null;
            if (axis && p) {
              try {
                const sample = beginNativeTransform(gizmo.value, axis, p);
                if (!owner.current?.beginTransform()) return;
                transformDrag.current = {
                  pointerId: event.pointerId,
                  sample,
                  edit: null,
                };
                skipClick.current = true;
                event.currentTarget.focus();
                event.currentTarget.setPointerCapture(event.pointerId);
                event.preventDefault();
              } catch (error) {
                setState((previous) => ({
                  ...previous,
                  pickNote: String(error),
                }));
              }
              return;
            }
          }
          if (
            !interactive ||
            !owner.current?.canView ||
            state.transforming ||
            (event.button !== 1 && event.button !== 2)
          )
            return;
          drag.current = {
            pointerId: event.pointerId,
            mode: event.button === 2 ? 'orbit' : 'pan',
            x: event.clientX,
            y: event.clientY,
          };
          event.currentTarget.setPointerCapture(event.pointerId);
          event.preventDefault();
        }}
        onPointerMove={(event) => {
          const t = transformDrag.current;
          if (t && t.pointerId === event.pointerId) {
            const r = event.currentTarget.getBoundingClientRect(),
              p = sceneImagePoint(
                r.width,
                r.height,
                event.clientX - r.x,
                event.clientY - r.y,
              );
            if (p)
              try {
                t.edit = t.sample(p);
                owner.current?.transform(t.edit);
              } catch (error) {
                cancelTransform.current();
                setState((previous) => ({
                  ...previous,
                  pickNote: String(error),
                }));
              }
            return;
          }
          const d = drag.current;
          if (!owner.current?.canView || !d || d.pointerId !== event.pointerId)
            return;
          moveViewportNavigation(
            navigation.current,
            d.mode,
            event.clientX - d.x,
            event.clientY - d.y,
          );
          d.x = event.clientX;
          d.y = event.clientY;
          requestView();
        }}
        onPointerUp={(event) => {
          const t = transformDrag.current;
          if (t?.pointerId === event.pointerId) {
            transformDrag.current = null;
            if (
              t.edit &&
              Object.values(t.edit.delta).some((v) => Math.abs(v) > 1e-8)
            )
              owner.current?.transform(t.edit, 'commit');
            else owner.current?.transform(null, 'cancel');
            event.currentTarget.releasePointerCapture(event.pointerId);
            return;
          }
          if (drag.current?.pointerId === event.pointerId) {
            drag.current = null;
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
        }}
        onLostPointerCapture={() => {
          if (transformDrag.current) cancelTransform.current();
        }}
        onPointerCancel={() => {
          cancelTransform.current();
          drag.current = null;
        }}
        onBlur={() => {
          if (transformDrag.current) cancelTransform.current();
          drag.current = null;
        }}
        onWheel={(event) => {
          if (!interactive || !owner.current?.canView || state.transforming)
            return;
          zoomViewportNavigation(navigation.current, event.deltaY);
          requestView();
          event.preventDefault();
        }}
        onKeyDown={(event) => {
          if (interactive && status !== 'picking' && event.code === 'Escape') {
            if (state.transforming) cancelTransform.current();
            else onPick(null, false);
            event.stopPropagation();
            event.preventDefault();
          }
          if (interactive && event.code === 'Home') {
            reset();
            event.preventDefault();
          }
        }}
      >
        {state.key === key &&
          state.result &&
          status !== 'error' &&
          status !== 'cancelled' && (
            <img
              src={state.result.dataUrl}
              draggable={false}
              alt="已保存场景的原生引擎画面"
              onError={() => {
                owner.current?.fail(Error('预览图片无法解码。'));
              }}
            />
          )}
        {interactive && (
          <svg
            className="scene-native-selection"
            viewBox="0 0 960 540"
            preserveAspectRatio="xMidYMid meet"
            aria-hidden="true"
          >
            {overlay.paths.map((p, i) => (
              <path
                key={`${p.objectId}:${i}`}
                data-object-id={p.objectId}
                d={p.path}
              />
            ))}
            {gizmo.value?.axes.map((a) => (
              <g
                key={a.axis}
                className={`scene-native-axis axis-${a.axis}`}
                data-axis={a.axis}
              >
                <path d={a.path} />
                {tool !== 'rotate' && (
                  <>
                    <circle
                      cx={a.points.at(-1)!.x}
                      cy={a.points.at(-1)!.y}
                      r={4}
                    />
                    <text x={a.points.at(-1)!.x + 7} y={a.points.at(-1)!.y - 5}>
                      {a.axis.toUpperCase()}
                    </text>
                  </>
                )}
              </g>
            ))}
          </svg>
        )}
      </div>
      <div
        className="scene-render-preview-status"
        role={status === 'error' ? 'alert' : 'status'}
      >
        <span>
          {status === 'loading'
            ? sourceHash
              ? `正在准备已保存场景… ${elapsed}秒`
              : '等待场景资源版本…'
            : status === 'error'
              ? state.error
              : status === 'cancelled'
                ? '已取消画面预览'
                : status === 'revalidating'
                  ? '正在校验新版本，暂时保留上一版本画面…'
                  : `已保存场景 · 左键几何选择 / Shift多选 · 右键旋转 / 中键平移 / 滚轮缩放${tool !== 'select' ? ' · 拖动彩色轴，Esc取消' : ''}${status === 'updating' ? ' · 正在更新预览…' : ''}${status === 'committing' ? ' · 正在提交变换…' : ''}${gizmo.error ? ' · ' + gizmo.error : ''}${status === 'picking' ? ' · 正在查询…' : ''}${state.pickNote ? ' · ' + state.pickNote : ''}${selection?.unavailable ? ` · ${selection.unavailable}项无可用选择边界` : ''}${overlay.error ? ' · ' + overlay.error : ''}`}
        </span>
        {interactive && (
          <button
            type="button"
            disabled={status !== 'ready' || state.transforming}
            onClick={reset}
          >
            复位观察视角
          </button>
        )}
        {status === 'loading' && sourceHash ? (
          <button type="button" onClick={() => owner.current?.cancel()}>
            取消预览
          </button>
        ) : (
          <button
            type="button"
            disabled={
              !sourceHash ||
              state.transforming ||
              status === 'committing' ||
              status === 'revalidating'
            }
            onClick={() => setRetry((r) => r + 1)}
          >
            {status === 'error' ? '重试渲染' : '刷新画面'}
          </button>
        )}
      </div>
    </div>
  );
}
