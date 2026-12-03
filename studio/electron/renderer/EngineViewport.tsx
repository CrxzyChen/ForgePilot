import { moveViewportNavigation, zoomViewportNavigation } from './viewport-navigation.ts';
import {
  AnimationResourceLoader,
  type AnimationResourceState,
  type AnimationResourceTarget,
} from './animation-resource-loader.ts';
import { memo, useSyncExternalStore, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { createViewportFrameSource, type ViewportFrameSource } from './viewport-frame-source.ts';
import { createViewportPresentationOwner } from './viewport-presentation-scheduler.ts';
import { beginViewportDrawObservation, retireViewportDrawObservation } from './viewport-draw-observation.ts';
import { useViewportVisibility } from './use-viewport-visibility.ts';
import { useGameKeyboardInput } from './use-game-keyboard-input.ts';
import { NativeGameUi } from './NativeGameUi.tsx';
import { ObjResourceLoader } from './obj-resource-loader.ts';
import { useNativeViewportImages } from './use-native-viewport-images.ts';
import { NativeImageResourceLoader } from './native-image-resource-loader.ts';
import { createViewportResourceTargets } from './viewport-resource-targets.ts';
import { nativeMeshLodResources } from '../../resource-validation/native-mesh-lod-resources.ts';
import { sceneModelDemand } from './scene-model-demand.ts';
import { createViewportContentSource, selectViewportImages } from './viewport-content-source.ts';
import { frozenData } from '../../resource-validation/native-immutable-data.ts';
import { affineShapeGeometry, insideAffineShape } from './affine2d-shape.ts';
import { affineSpriteGeometry } from '../../presentation/affine-sprite-geometry.ts';
import { spriteAtlasPixels } from '../../engine-math/sprite-atlas-pixels.ts';
import { drawWebGl2d, disposeWebGl2d } from './webgl2d-sprites.ts';
import { retireDetachedWebGlContext } from './webgl-context-lifecycle.ts';

import type {
  LinearColor,
  RuntimeDrawableProjection,
  RuntimeRenderSnapshot,
} from '../../contracts/runtime-session-protocol.ts';
import { drawWebGl3DPresentation, preparePendingWebGl3DPresentation, prepareWebGl3DPresentation, disposeWebGl3D, webGlNeedsAnimationPresentation, webGlNeedsInputPresentation } from './webgl3d-renderer.ts';
import {
  bindViewportImages,
  disposeViewportImages,
  retryFailedViewportImages,
} from './viewport-image-cache.ts';
import {
  ModelResourceLoader,
  resourcePreviewKey,
  type ResourceLoadState,
  type ResourceTarget,
} from './model-resource-loader.ts';

type Props = {
  projectRoot?: string;
  nativeUi?: {
    projectRoot: string;
    identity: string;
    onError: (message: string) => void;
  };
  snapshot: RuntimeRenderSnapshot;
  inputPresentationRevision?: string;
  mode: 'scene' | 'game';
  sceneTexturePreview?: boolean;
  selectedObjectIds?: readonly string[];
  showGrid?: boolean;
  showBounds?: boolean;
  weightBoneId?: string;
  assetSources?: Readonly<Record<string, string>>;
  onRefreshResources?: () => void;
  onPick?: (objectId: string | null, additive: boolean) => void;
  onTransformDelta?: (
    objectId: string,
    delta: { x: number; y: number },
  ) => void | Promise<void>;
  onTransformPreview?: (
    objectId: string,
    delta: { x: number; y: number } | null,
  ) => void;
  onInput?: (input: {
    action: string;
    value: number;
    source: 'keyboard' | 'pointer';
  }) => void;
};

type HitRegion = {
  affineCorners?: readonly (readonly number[])[];
  boundsEdges?: number[][][];
  objectId: string;
  inputAction?: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
};

type EditorNavigation = {
  yaw: number;
  pitch: number;
  distance: number;
  panX: number;
  panY: number;
};

function cssColor(color: LinearColor | undefined, alpha = 1): string {
  const [r, g, b, a] = color ?? [0.55, 0.65, 0.72, 1];
  return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(
    b * 255,
  )}, ${Math.max(0, Math.min(1, a * alpha))})`;
}

function world2d(
  snapshot: RuntimeRenderSnapshot,
  aspect: number,
  navigation?: Readonly<EditorNavigation>,
) {
  const camera =
    snapshot.payload.cameras.find(
      (candidate) => candidate.space === '2d' && candidate.primary,
    ) ?? snapshot.payload.cameras.find((candidate) => candidate.space === '2d');
  const height =
    (camera?.orthographicHeight ?? 18) * (navigation?.distance ?? 1);
  const cameraCenter = camera?.transform2d?.position ?? [16, 9];
  const center = [
    cameraCenter[0] + (navigation?.panX ?? 0),
    cameraCenter[1] + (navigation?.panY ?? 0),
  ] as const;
  return {
    center,
    width: height * aspect,
    height,
    viewBasis: camera?.viewBasis2d ?? [1, 0, 0, 1],
  };
}

function drawGrid(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  spacing = 32,
) {
  context.save();
  context.strokeStyle = 'rgba(112, 144, 162, 0.13)';
  context.lineWidth = 1;
  for (let x = Math.round(width / 2) % spacing; x < width; x += spacing) {
    context.beginPath();
    context.moveTo(x + 0.5, 0);
    context.lineTo(x + 0.5, height);
    context.stroke();
  }
  for (let y = Math.round(height / 2) % spacing; y < height; y += spacing) {
    context.beginPath();
    context.moveTo(0, y + 0.5);
    context.lineTo(width, y + 0.5);
    context.stroke();
  }
  context.restore();
}

function drawWorldGrid2d(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  snapshot: RuntimeRenderSnapshot,
  navigation: Readonly<EditorNavigation>,
) {
  const world = world2d(snapshot, width / Math.max(1, height), navigation);
  const scale = height / world.height;
  let worldSpacing = 1;
  while (worldSpacing * scale < 26) worldSpacing *= 2;
  while (worldSpacing * scale > 72) worldSpacing /= 2;
  const spacing = Math.max(8, worldSpacing * scale);
  const originX = width / 2 - world.center[0] * scale;
  const originY = height / 2 + world.center[1] * scale;
  const firstX = ((originX % spacing) + spacing) % spacing;
  const firstY = ((originY % spacing) + spacing) % spacing;
  context.save();
  context.strokeStyle = 'rgba(112, 144, 162, 0.13)';
  context.lineWidth = 1;
  for (let x = firstX; x < width; x += spacing) {
    context.beginPath();
    context.moveTo(x + 0.5, 0);
    context.lineTo(x + 0.5, height);
    context.stroke();
  }
  for (let y = firstY; y < height; y += spacing) {
    context.beginPath();
    context.moveTo(0, y + 0.5);
    context.lineTo(width, y + 0.5);
    context.stroke();
  }
  context.restore();
}

function draw2d(
  context: CanvasRenderingContext2D,
  drawable: RuntimeDrawableProjection,
  width: number,
  height: number,
  world: ReturnType<typeof world2d>,
  images: ReadonlyMap<string, HTMLImageElement>,
  geometryOnly = false,
): HitRegion | null {
  if (drawable.atlasRegionUnits === 'pixels') {
    const image = drawable.asset
      ? images.get(drawable.asset.projectPath)
      : undefined;
    if (!image?.complete || image.naturalWidth < 1)
      throw new Error(
        'RUNTIME_RESOURCE_UNAVAILABLE: selected sprite image is not ready.',
      );
    if (drawable.atlasRegion)
      spriteAtlasPixels(
        drawable.atlasRegion,
        image.naturalWidth,
        image.naturalHeight,
      );
  }
  const transform = drawable.transform2d;
  if (!transform) return null;
  const scale = height / world.height;
  const ui = drawable.space === 'ui';
  const scaleX = ui ? width / 1280 : scale;
  const scaleY = ui ? height / 720 : scale;
  const x = ui
    ? transform.position[0] * scaleX
    : width / 2 + (transform.position[0] - world.center[0]) * scale;
  const y = ui
    ? height - transform.position[1] * scaleY
    : height / 2 - (transform.position[1] - world.center[1]) * scale;
  const size = drawable.size ?? [1, 1];
  const affine =
    !ui && transform.matrix
      ? drawable.atlasRegionUnits === 'pixels'
        ? affineSpriteGeometry(
            transform.matrix,
            size,
            drawable.pivot ?? [0.5, 0.5],
            scale,
            world.center,
            width,
            height,
            world.viewBasis,
          )
        : affineShapeGeometry(
            transform.matrix,
            size,
            scale,
            world.center,
            width,
            height,
            world.viewBasis,
          )
      : undefined;
  const drawWidth =
    affine?.width ?? Math.max(2, size[0] * transform.scale[0] * scaleX);
  const drawHeight =
    affine?.height ?? Math.max(2, size[1] * transform.scale[1] * scaleY);
  context.save();
  context.translate(affine?.x ?? x, affine?.y ?? y);
  if (affine) context.transform(...affine.canvas, 0, 0);
  else context.rotate((-transform.rotation * Math.PI) / 180);
  context.fillStyle = cssColor(drawable.tint);
  const left = -drawWidth * (drawable.pivot?.[0] ?? 0.5);
  const top = -drawHeight * (drawable.pivot?.[1] ?? 0.5);
  if (geometryOnly) {
    /* Selected GPU owns pixels; Canvas retains input geometry. */
  } else if (
    (drawable.primitive === 'sprite2d' || drawable.primitive === 'ui-image') &&
    drawable.asset
  ) {
    const image = images.get(drawable.asset.projectPath);
    if (image?.complete && image.naturalWidth > 0) {
      context.imageSmoothingEnabled = drawable.filter !== 'nearest';
      const region = drawable.atlasRegion;
      if (region) {
        const normalized =
          drawable.atlasRegionUnits !== 'pixels' &&
          region.every((value) => value >= 0 && value <= 1);
        const [sourceX, sourceY, sourceWidth, sourceHeight] = normalized
          ? [
              region[0] * image.naturalWidth,
              region[1] * image.naturalHeight,
              region[2] * image.naturalWidth,
              region[3] * image.naturalHeight,
            ]
          : region;
        context.drawImage(
          image,
          sourceX,
          sourceY,
          sourceWidth,
          sourceHeight,
          left,
          top,
          drawWidth,
          drawHeight,
        );
      } else {
        context.drawImage(image, left, top, drawWidth, drawHeight);
      }
      if (drawable.tint && drawable.tint.some((value) => value < 0.999)) {
        context.globalCompositeOperation = 'multiply';
        context.fillRect(left, top, drawWidth, drawHeight);
        context.globalCompositeOperation = 'source-over';
      }
    } else {
      context.strokeStyle = '#ff6b7a';
      context.strokeRect(left, top, drawWidth, drawHeight);
    }
  } else if (
    drawable.primitive === 'text2d' ||
    drawable.primitive === 'ui-text'
  ) {
    context.font = `${Math.max(10, drawWidth)}px Inter, system-ui, sans-serif`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(drawable.text ?? '', 0, 0);
  } else {
    context.fillRect(left, top, drawWidth, drawHeight);
  }
  context.restore();
  return {
    objectId: drawable.objectId,
    inputAction: drawable.inputAction,
    left: x + left,
    top: y + top,
    right: x + left + drawWidth,
    bottom: y + top + drawHeight,
    ...(affine
      ? {
          left: affine.left,
          top: affine.top,
          right: affine.right,
          bottom: affine.bottom,
          affineCorners: affine.corners,
        }
      : {}),
  };
}

const emptySelection: readonly string[] = Object.freeze([]);
const emptyAssetSources: Readonly<Record<string,string>> = Object.freeze({});

function createViewportCallbacks(owner: {
  projectRoot: Props['projectRoot']; sessionId: string; generation: number;
  nativeProject: string | undefined; nativeIdentity: string | undefined;
}) {
  let committed: Props | undefined;
  const handlers: Required<Pick<Props,
    'onInput' | 'onPick' | 'onTransformDelta' | 'onTransformPreview' | 'onRefreshResources'
  >> & { onNativeUiError: (message: string) => void } = {
    onInput: input => committed?.onInput?.(input),
    onPick: (id, additive) => committed?.onPick?.(id, additive),
    onTransformDelta: (id, delta) => committed?.onTransformDelta?.(id, delta),
    onTransformPreview: (id, delta) => committed?.onTransformPreview?.(id, delta),
    onRefreshResources: () => committed?.onRefreshResources?.(),
    onNativeUiError: message => committed?.nativeUi?.onError(message),
  };
  return {
    handlers,
    commit(props: Props) {
      if (props.projectRoot !== owner.projectRoot || props.snapshot.sessionId !== owner.sessionId ||
        props.snapshot.generation !== owner.generation || props.nativeUi?.projectRoot !== owner.nativeProject ||
        props.nativeUi?.identity !== owner.nativeIdentity) throw Error('VIEWPORT_CALLBACK_OWNER_CHANGED');
      committed = props;
    },
  };
}

export function EngineViewport(props: Props) {
  const [frameSource] = useState(() => createViewportFrameSource(props.snapshot, props.inputPresentationRevision));
  // Delayed cleanup from a retired owner must keep that owner's receivers.
  const receiver = useMemo(() => createViewportCallbacks({
    projectRoot: props.projectRoot, sessionId: props.snapshot.sessionId, generation: props.snapshot.generation,
    nativeProject: props.nativeUi?.projectRoot, nativeIdentity: props.nativeUi?.identity,
  }), [
    props.projectRoot, props.snapshot.sessionId, props.snapshot.generation,
    props.nativeUi?.projectRoot, props.nativeUi?.identity,
  ]);
  useLayoutEffect(() => {
    receiver.commit(props);
    frameSource.publish(props.snapshot, props.inputPresentationRevision);
  });
  const handlers = receiver.handlers;
  const nativeProject = props.nativeUi?.projectRoot;
  const nativeIdentity = props.nativeUi?.identity;
  const nativeUi = useMemo(() => nativeProject !== undefined && nativeIdentity !== undefined
    ? { projectRoot: nativeProject, identity: nativeIdentity, onError: handlers.onNativeUiError }
    : undefined, [nativeProject, nativeIdentity, handlers]);
  const { snapshot, ...contentProps } = props;
  void snapshot;
  return <EngineViewportContent {...contentProps} frameSource={frameSource}
    onInput={props.onInput ? handlers.onInput : undefined}
    onPick={props.onPick ? handlers.onPick : undefined}
    onTransformDelta={props.onTransformDelta ? handlers.onTransformDelta : undefined}
    onTransformPreview={props.onTransformPreview ? handlers.onTransformPreview : undefined}
    onRefreshResources={props.onRefreshResources ? handlers.onRefreshResources : undefined}
    nativeUi={nativeUi} />;
}

const EngineViewportContent = memo(function EngineViewportContent({
  frameSource,
  mode,
  sceneTexturePreview = false,
  selectedObjectIds = emptySelection,
  showGrid = mode === 'scene',
  showBounds = false,
  weightBoneId,
  assetSources: providedAssetSources = emptyAssetSources,
  projectRoot,
  onRefreshResources,
  onPick,
  onTransformDelta,
  onTransformPreview,
  onInput,
  nativeUi,
}: Omit<Props, 'snapshot'> & { frameSource: ViewportFrameSource }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewportVisible = useViewportVisibility(canvasRef);
  const contentSource = useMemo(() => createViewportContentSource(frameSource, viewportVisible, projectRoot),
    [frameSource, viewportVisible, projectRoot]);
  const content = useSyncExternalStore(contentSource.subscribe, contentSource.getSnapshot);
  const { snapshot, selection } = content;
  const [uiOwnsInput, setUiOwnsInput] = useState(false);
  const gameKeyboard = useGameKeyboardInput(
    mode === 'game' && !uiOwnsInput,
    onInput,
  );
  const [selectResourceTargets] = useState(createViewportResourceTargets);
  const { objTargets, animationTargets, modelTargets } =
    selection ?? selectResourceTargets(snapshot, viewportVisible, projectRoot);
  const nativeImageTargets = useMemo(
    () => selection?.images ?? selectViewportImages(snapshot.payload.drawables, viewportVisible, projectRoot),
    [selection, projectRoot, viewportVisible, snapshot.payload.drawables],
  );
  const nativeImages = useNativeViewportImages(projectRoot, nativeImageTargets);
  const assetSources = useMemo(() => {
    const sources = { ...providedAssetSources };
    for (const resource of nativeImageTargets.filter(
      NativeImageResourceLoader.selects,
    ))
      delete sources[resource.projectPath];
    return { ...sources, ...nativeImages.sources };
  }, [providedAssetSources, nativeImageTargets, nativeImages.sources]);
  const webGlCanvasRef = useRef<HTMLCanvasElement>(null);
  const hitRegions = useRef<HitRegion[]>([]);
  const images = useRef(new Map<string, HTMLImageElement>());
  const modelLoader = useRef<ModelResourceLoader | null>(null);
  const animationLoader = useRef<AnimationResourceLoader | null>(null);
  const [animationResources, setAnimationResources] = useState<
    AnimationResourceState[]
  >([]);
  const [modelResources, setModelResources] = useState<ResourceLoadState[]>([]);
  const [originalTextures, setOriginalTextures] = useState(false);
  const previewTextures = sceneTexturePreview && mode === 'scene' && !originalTextures;
  const editorModelTargets = useMemo(() => {
    if (!previewTextures) return modelTargets;
    const selectedIds = new Set(selectedObjectIds);
    const originals = new Set<string>(snapshot.payload.drawables
      .filter(d => selectedIds.has(d.objectId))
      .flatMap(d => nativeMeshLodResources(d).map(a => a.id)));
    return JSON.stringify((JSON.parse(modelTargets) as ResourceTarget[]).map(target =>
      originals.has(target.resourceId) ? target : { ...target, textureMaxSide: 1024 }));
  }, [modelTargets, previewTextures, selectedObjectIds, snapshot.payload.drawables]);
  const [renderFailure, setRenderFailure] = useState<string | null>(null);
  const objLoader = useRef<ObjResourceLoader | null>(null);
  const [objRevision, setObjRevision] = useState(0);
  useEffect(() => {
    const loader = new ObjResourceLoader(
      async (path) => {
        const result = await window.aiGameStudio.workspace.assetPreview(
          path,
          projectRoot,
        );
        if (!result.ok) throw Error(result.error.message);
        return result.value.dataUrl;
      },
      () => setObjRevision((revision) => revision + 1),
    );
    objLoader.current = loader;
    return () => {
      loader.dispose();
      objLoader.current = null;
    };
  }, [projectRoot]);
  useEffect(() => {
    const canvas = webGlCanvasRef.current;
    if (canvas) disposeWebGl3D(canvas);
    if (canvas) disposeWebGl2d(canvas);
    disposeViewportImages(images.current);
  }, [projectRoot]);
  useEffect(() => {
    objLoader.current?.setTargets(JSON.parse(objTargets));
  }, [objTargets, projectRoot]);
  const [imageRevision, setImageRevision] = useState(0);
  const [textureLoading, setTextureLoading] = useState<string | null>(null);
  const retryImages = () => {
    nativeImages.retry();
    retryFailedViewportImages(images.current);
    setImageRevision((value) => value + 1);
  };
  useEffect(() => {
    const loader = new AnimationResourceLoader(
      {
        readSource: async (path) => {
          const result = await window.aiGameStudio.workspace.readText(path);
          if (!result.ok) throw Error(result.error.message);
          return result.value;
        },
        load: async (input) => {
          const result =
            await window.aiGameStudio.workspace.animationResourcePreview(input);
          if (!result.ok) throw Error(result.error.message);
          return result.value;
        },
        cancel: (requestId) => {
          void window.aiGameStudio.workspace
            .modelResourcePreviewCancel(requestId)
            .catch(() => {});
        },
      },
      setAnimationResources,
      2,
      'resource-state',
    );
    animationLoader.current = loader;
    // The watcher coalesces multiple changed paths; any authoring notification invalidates the dependency closure.
    const unsubscribe = window.aiGameStudio.workspace.onExternalChange(() =>
      loader.refresh(),
    );
    return () => {
      unsubscribe();
      loader.dispose();
      animationLoader.current = null;
    };
  }, []);
  useEffect(() => {
    animationLoader.current?.setTargets(
      JSON.parse(animationTargets) as AnimationResourceTarget[],
    );
  }, [animationTargets]);
  useEffect(() => {
    animationLoader.current?.refresh();
  }, [snapshot.sessionId, snapshot.generation]);
  useEffect(() => {
    const canvas = webGlCanvasRef.current;
    const overlay = canvasRef.current;
    const imageCache = images.current;
    const loader = new ModelResourceLoader(
      {
        load: async (input) => {
          const result =
            await window.aiGameStudio.workspace.modelResourcePreview(input);
          if (!result.ok) throw new Error(result.error.message);
          return result.value;
        },
        cancel: (requestId) => {
          void window.aiGameStudio.workspace
            .modelResourcePreviewCancel(requestId)
            .catch(() => {});
        },
      },
      setModelResources,
      undefined,
      2,
    );
    modelLoader.current = loader;
    return () => {
      loader.dispose();
      modelLoader.current = null;
      if (canvas) disposeWebGl3D(canvas);
      if (canvas) disposeWebGl2d(canvas);
      disposeViewportImages(imageCache);
      if (canvas) retireDetachedWebGlContext(canvas);
      // DOM removal ends the overlay owner too. Release its pixel storage now,
      // while preserving a connected StrictMode rehearsal's live canvas.
      if (overlay?.isConnected === false) {
        overlay.width = 0;
        overlay.height = 0;
      }
    };
  }, []);
  useEffect(() => {
    modelLoader.current?.setTargets(
      JSON.parse(editorModelTargets) as ResourceTarget[],
    );
  }, [editorModelTargets]);
  const drag = useRef<{
    objectId: string;
    pointerId: number;
    x: number;
    y: number;
  } | null>(null);
  const pendingTransformPreview = useRef<{
    objectId: string;
    delta: { x: number; y: number };
  } | null>(null);
  const transformPreviewFrame = useRef<number | null>(null);
  const navigationFrame = useRef<number | null>(null);
  const suppressSceneClickPick = useRef(false);
  const spaceNavigationHeld = useRef(false);
  const navigationDrag = useRef<{
    pointerId: number;
    mode: 'orbit' | 'pan';
    x: number;
    y: number;
  } | null>(null);
  const navigation = useRef<EditorNavigation>({
    yaw: 0,
    pitch: 0,
    distance: 1,
    panX: 0,
    panY: 0,
  });
  const [editorNavigation, setEditorNavigation] = useState<EditorNavigation>({
    yaw: 0,
    pitch: 0,
    distance: 1,
    panX: 0,
    panY: 0,
  });
  const selected = useMemo(
    () => new Set(selectedObjectIds),
    [selectedObjectIds],
  );
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !sceneTexturePreview || mode !== 'scene') {
      modelLoader.current?.setDemand(undefined);
      return;
    }
    const update = () => {
      const rect = canvas.getBoundingClientRect();
      try {
        modelLoader.current?.setDemand(sceneModelDemand(snapshot, editorNavigation,
          Math.max(1, Math.round(rect.width)), Math.max(1, Math.round(rect.height)), selected));
      } catch (error) {
        modelLoader.current?.setDemand(undefined);
        setRenderFailure(error instanceof Error ? error.message : String(error));
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [sceneTexturePreview, mode, snapshot, editorNavigation, selected]);
  const has3d = selection?.has3d ?? snapshot.payload.drawables.some(
    (drawable) => drawable.visible && drawable.space === '3d',
  );
  const selectedWorld2d = selection?.selectedWorld2d ?? snapshot.payload.drawables.some(
    (d) =>
      d.space === '2d' &&
      (d.atlasRegionUnits === 'pixels' || d.primitive === 'shape2d'),
  );

  const resetNavigation = useCallback(() => {
    const next = {
      yaw: 0,
      pitch: 0,
      distance: 1,
      panX: 0,
      panY: 0,
    };
    navigation.current = next;
    setEditorNavigation(next);
  }, []);

  const scheduleNavigationRender = () => {
    if (navigationFrame.current !== null) return;
    navigationFrame.current = requestAnimationFrame(() => {
      navigationFrame.current = null;
      setEditorNavigation({ ...navigation.current });
    });
  };

  const flushNavigationRender = () => {
    if (navigationFrame.current !== null) {
      cancelAnimationFrame(navigationFrame.current);
      navigationFrame.current = null;
    }
    setEditorNavigation({ ...navigation.current });
  };

  const pointerTransformDelta = (
    event: Pick<PointerEvent, 'clientX' | 'clientY'>,
    active: { x: number; y: number },
  ) => ({
    x:
      ((event.clientX - active.x) / 32) *
      (mode === 'scene' ? navigation.current.distance : 1),
    y:
      ((active.y - event.clientY) / 32) *
      (mode === 'scene' ? navigation.current.distance : 1),
  });

  const cancelTransformPreviewFrame = () => {
    if (transformPreviewFrame.current === null) return;
    cancelAnimationFrame(transformPreviewFrame.current);
    transformPreviewFrame.current = null;
  };

  const scheduleTransformPreview = (
    objectId: string,
    delta: { x: number; y: number },
  ) => {
    pendingTransformPreview.current = { objectId, delta };
    if (transformPreviewFrame.current !== null) return;
    transformPreviewFrame.current = requestAnimationFrame(() => {
      transformPreviewFrame.current = null;
      const pending = pendingTransformPreview.current;
      pendingTransformPreview.current = null;
      if (pending) onTransformPreview?.(pending.objectId, pending.delta);
    });
  };

  const flushTransformPreview = (
    objectId: string,
    delta: { x: number; y: number },
  ) => {
    cancelTransformPreviewFrame();
    pendingTransformPreview.current = null;
    onTransformPreview?.(objectId, delta);
  };

  const clearTransformPreview = (objectId: string) => {
    cancelTransformPreviewFrame();
    pendingTransformPreview.current = null;
    onTransformPreview?.(objectId, null);
  };

  useEffect(
    () => () => {
      cancelTransformPreviewFrame();
      if (navigationFrame.current !== null) {
        cancelAnimationFrame(navigationFrame.current);
      }
    },
    [],
  );

  useEffect(() => {
    if (mode !== 'scene') return;
    const isEditableTarget = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      (target.matches('input, textarea, select, [contenteditable="true"]') ||
        Boolean(target.closest('.monaco-editor')));
    const keyDown = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) return;
      if (event.code === 'Space') {
        spaceNavigationHeld.current = true;
        event.preventDefault();
      } else if (event.code === 'Home') {
        resetNavigation();
        event.preventDefault();
      }
    };
    const keyUp = (event: KeyboardEvent) => {
      if (event.code !== 'Space') return;
      spaceNavigationHeld.current = false;
      if (!isEditableTarget(event.target)) event.preventDefault();
    };
    const clearHeldKeys = () => {
      spaceNavigationHeld.current = false;
    };
    window.addEventListener('keydown', keyDown);
    window.addEventListener('keyup', keyUp);
    window.addEventListener('blur', clearHeldKeys);
    return () => {
      window.removeEventListener('keydown', keyDown);
      window.removeEventListener('keyup', keyUp);
      window.removeEventListener('blur', clearHeldKeys);
    };
  }, [mode, resetNavigation]);

  // Canvas subscriptions live with the DOM owner. A committed draw effect
  // installs the latest scheduler without allocating native listeners each Tick.
  const scheduleViewportDraw = useRef<(() => void) | undefined>(undefined);
  // Tick identity does not change a resource-free Canvas raster. Keep only the
  // successful frame's content identity/geometry; pixels remain on its canvas.
  // Images can animate independently, and WebGL owns its own presentation clock.
  const canvasFrameVersion = useMemo(() => ({
    projectRoot, assetSources, imageError: nativeImages.error, objRevision,
    viewportVisible, imageRevision, modelResources, animationResources, has3d,
    selectedWorld2d, mode, editorNavigation, selected, showGrid, showBounds,
    weightBoneId, payload: snapshot.payload, sessionId: snapshot.sessionId,
    generation: snapshot.generation,
    hasImageReferences: selection?.hasImageReferences ?? snapshot.payload.drawables.some(d => d.visible && !!d.asset),
  }), [
    projectRoot, assetSources, nativeImages.error, objRevision, viewportVisible,
    imageRevision, modelResources, animationResources, has3d, selectedWorld2d,
    mode, editorNavigation, selected, showGrid, showBounds, weightBoneId,
    snapshot.payload, snapshot.sessionId, snapshot.generation, selection,
  ]);
  const canvasFrame = useRef<{
    version: typeof canvasFrameVersion; width: number; height: number; ratio: number;
  } | undefined>(undefined);
  const solidFrame = useRef<{
    width: number; height: number; ratio: number; color: string;
  } | undefined>(undefined);
  // Image subscriptions follow resource ownership, while notifications use the
  // latest committed snapshot's scheduler. Explicit retry recreates failures.
  useEffect(() => {
    if (!viewportVisible) return;
    return bindViewportImages(images.current, assetSources, () =>
      scheduleViewportDraw.current?.(),
    );
  }, [assetSources, projectRoot, viewportVisible, imageRevision]);
  const presentationScheduler = useRef<ReturnType<typeof createViewportPresentationOwner> | undefined>(undefined);
  const preparationFailure = useRef<{ error: unknown } | undefined>(undefined);
  useEffect(() => {
    const owner = createViewportPresentationOwner();
    presentationScheduler.current = owner;
    return () => {
      owner.dispose();
      preparationFailure.current = undefined;
      if (presentationScheduler.current === owner) presentationScheduler.current = undefined;
    };
  }, []);
  useEffect(() => {
    const canvas = canvasRef.current;
    const webGlCanvas = webGlCanvasRef.current;
    if (!canvas || !webGlCanvas) return;
    const invalidate = () => scheduleViewportDraw.current?.();
    const contextLost = (event: Event) => {
      event.preventDefault();
      disposeWebGl3D(webGlCanvas);
      disposeWebGl2d(webGlCanvas);
      invalidate();
    };
    const contextRestored = () => {
      disposeWebGl3D(webGlCanvas);
      disposeWebGl2d(webGlCanvas);
      invalidate();
    };
    webGlCanvas.addEventListener('webglcontextlost', contextLost);
    webGlCanvas.addEventListener('webglcontextrestored', contextRestored);
    canvas.addEventListener('contextlost', invalidate);
    canvas.addEventListener('contextrestored', invalidate);
    document.fonts.addEventListener('loadingdone', invalidate);
    document.fonts.addEventListener('loadingerror', invalidate);
    const observer = new ResizeObserver(invalidate);
    observer.observe(canvas);
    return () => {
      canvasFrame.current = undefined;
      solidFrame.current = undefined;
      webGlCanvas.removeEventListener('webglcontextlost', contextLost);
      webGlCanvas.removeEventListener('webglcontextrestored', contextRestored);
      canvas.removeEventListener('contextlost', invalidate);
      canvas.removeEventListener('contextrestored', invalidate);
      document.fonts.removeEventListener('loadingdone', invalidate);
      document.fonts.removeEventListener('loadingerror', invalidate);
      observer.disconnect();
      retireViewportDrawObservation(webGlCanvas);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const webGlCanvas = webGlCanvasRef.current;
    if (!canvas || !webGlCanvas) return;
    if (!viewportVisible) {
      preparationFailure.current = undefined;
      canvasFrame.current = undefined;
      solidFrame.current = undefined;
      hitRegions.current = [];
      disposeWebGl3D(webGlCanvas);
      disposeWebGl2d(webGlCanvas);
      disposeViewportImages(images.current);
      canvas.width = canvas.height = 1;
      webGlCanvas.width = webGlCanvas.height = 1;
      return;
    }
    const scheduler = presentationScheduler.current;
    if (!scheduler) return;
    const contentSnapshot = snapshot;
    const deferred = new Set(modelResources.filter(item => item.status === 'deferred').map(item => item.key));
    // Authoring objects remain intact. Known deferred models have no unit-box
    // fallback in GPU drawing; their validated demand will reload them as needed.
    const sceneSnapshot = mode === 'scene' && sceneTexturePreview && deferred.size
      ? { ...snapshot, payload: { ...snapshot.payload, drawables: snapshot.payload.drawables.filter(drawable =>
          !drawable.asset || !deferred.has(resourcePreviewKey({ resourceId: drawable.asset.id,
            expectedArtifactHash: drawable.asset.derivedHash ?? drawable.asset.sourceHash }))) } }
      : snapshot;
    let presentationEpoch: object = {};
    const presentationInput = (snapshot: RuntimeRenderSnapshot, width: number, height: number, ratio: number) => ({
      inputPresentationRevision: frameSource.getInputRevision(),
      presentationEpoch,
      presentationOwner: scheduler.token,
      canvas: webGlCanvas,
      snapshot: snapshot === contentSnapshot ? sceneSnapshot : snapshot, width, height, pixelRatio: ratio,
      showBounds, weightBoneId,
      collectHitRegions: mode === 'scene',
      assetSources: { ...assetSources, ...objLoader.current?.sources },
      modelResources, animationResources, images: images.current,
      drawSelected2dOverlay: selectedWorld2d ? () => drawWebGl2d({
        canvas: webGlCanvas, snapshot, width, height, pixelRatio: ratio,
        view: world2d(snapshot, width / Math.max(1, height)),
        images: images.current, overlayIntoCurrentFrame: true,
      }) : undefined,
      editorNavigation: mode === 'scene' ? editorNavigation : undefined,
    });
    const draw = () => {
      // Never use old resource closures to present a newly committed payload.
      if (contentSource.getSnapshot().snapshot !== contentSnapshot) return;
      const snapshot = frameSource.getFrame();
      const drawObservation = beginViewportDrawObservation(webGlCanvas, snapshot);
      const pending = snapshot.payload.drawables
        .filter((item) => item.visible && item.primitive === 'mesh3d')
        .flatMap((item) =>
          [
            item.texture,
            item.materialBinding?.normalTexture,
            item.materialBinding?.metallicRoughnessTexture,
          ].filter((r) => r !== undefined),
        )
        .filter((reference) => {
          const image = images.current.get(reference.projectPath);
          return !image || !image.complete;
        })
        .map((reference) => reference.id);
      setTextureLoading(
        pending.length
          ? `${[...new Set(pending)].join('、')}：加载覆盖贴图…`
          : null,
      );
      try {
        if (preparationFailure.current) { const { error } = preparationFailure.current; preparationFailure.current = undefined; throw error; }
        if (nativeImages.error) throw Error(nativeImages.error);
        const rectangle = canvas.getBoundingClientRect();
        const ratio = window.devicePixelRatio || 1;
        const width = Math.max(1, Math.round(rectangle.width));
        const height = Math.max(1, Math.round(rectangle.height));
        // A uniform clear-color frame needs one painted pixel, stretched by
        // the unchanged CSS-sized input surface. Real content keeps full detail.
        const uniformBackground = mode === 'game' && !showGrid && !has3d &&
          !selectedWorld2d && !snapshot.payload.drawables.some(item => item.visible);
        const pixelWidth = uniformBackground ? 1 : Math.round(width * ratio);
        const pixelHeight = uniformBackground ? 1 : Math.round(height * ratio);
        if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
          canvasFrame.current = undefined;
          canvas.width = pixelWidth;
          canvas.height = pixelHeight;
        }
        const context = canvas.getContext('2d');
        if (!context) { drawObservation?.failed(); return; }
        const reusable = mode === 'game' && !has3d && !selectedWorld2d &&
          !canvasFrameVersion.hasImageReferences && frozenData(snapshot.payload) &&
          !context.isContextLost();
        const previous = canvasFrame.current;
        if (reusable && previous?.version === canvasFrameVersion &&
            previous.width === width && previous.height === height && previous.ratio === ratio) {
          // Content is unchanged and was successfully painted. Publish current
          // presentation identity without resetting/rasterizing those pixels.
          webGlCanvas.dataset.renderTick = String(snapshot.tick);
          drawObservation?.success(snapshot, true);
          return;
        }
        canvasFrame.current = undefined;
        const previousSolid = solidFrame.current;
        solidFrame.current = undefined;
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        const invalidResource = snapshot.payload.drawables.find(
          (item) => item.visible && item.resourceIssue,
        )?.resourceIssue;
        if (invalidResource) {
          // Expanding a one-pixel canvas clears its storage. Preserve the last
          // background under the existing error overlay, as full-size frames do.
          // A geometry change intentionally keeps the normal cleared result.
          if (previousSolid?.width === width && previousSolid.height === height &&
              previousSolid.ratio === ratio) {
            context.fillStyle = previousSolid.color;
            context.fillRect(0, 0, width, height);
          }
          // Clear the old GPU frame as well; a stale model must not look valid.
          webGlCanvas.width = 1;
          webGlCanvas.height = 1;
          throw new Error(
            `模型资源不可用：${invalidResource.componentId}.${invalidResource.field} → ${invalidResource.reference} (${invalidResource.reason})`,
          );
        }
        const regions: HitRegion[] = [];
        let drawnSnapshot=snapshot,reusedPixels=false;
        const selected2d = selectedWorld2d;
        if(!has3d)context.clearRect(0,0,width,height);
        if (has3d) {
          if (!selected2d) disposeWebGl2d(webGlCanvas);
          if (objLoader.current?.error) throw Error(objLoader.current.error);
          if(webGlCanvas.dataset.measureControllerCallbacks==='true')webGlCanvas.dataset.controllerCallback=String(Number(webGlCanvas.dataset.controllerCallback??0)+1);
          const presentation=drawWebGl3DPresentation(presentationInput(snapshot, width, height, ratio));
          if(presentation.status==='pending'){
            drawObservation?.pending();
            webGlCanvas.dataset.renderPending='true';setRenderFailure(null);return;
          }
          delete webGlCanvas.dataset.renderPending;
          drawnSnapshot=presentation.snapshot;reusedPixels=presentation.reusedPixels===true;regions.push(...presentation.regions);
        } else if (selected2d) {
          disposeWebGl3D(webGlCanvas);
          drawWebGl2d({
            canvas: webGlCanvas,
            snapshot,
            width,
            height,
            pixelRatio: ratio,
            view: world2d(
              snapshot,
              width / Math.max(1, height),
              mode === 'scene' ? editorNavigation : undefined,
            ),
            images: images.current,
          });
        } else {
          disposeWebGl2d(webGlCanvas);
          disposeWebGl3D(webGlCanvas);
          webGlCanvas.width = 1;
          webGlCanvas.height = 1;
          const camera = snapshot.payload.cameras.find(
            (candidate) => candidate.primary,
          );
          context.fillStyle = cssColor(camera?.clearColor, 1);
          context.fillRect(0, 0, width, height);
          if (uniformBackground) solidFrame.current = {
            width, height, ratio, color: String(context.fillStyle),
          };
        }
        if(has3d)context.clearRect(0,0,width,height);
        if (showGrid) {
          if (has3d) drawGrid(context, width, height);
          else
            drawWorldGrid2d(context, width, height, drawnSnapshot, editorNavigation);
        }
        const drawables = drawnSnapshot.payload.drawables
          .filter((drawable) => drawable.visible && drawable.space !== '3d')
          .sort(
            (left, right) =>
              left.layer - right.layer || left.id.localeCompare(right.id),
          );
        const view2d = world2d(
          drawnSnapshot,
          width / Math.max(1, height),
          mode === 'scene' && !has3d ? editorNavigation : undefined,
        );
        for (const drawable of drawables) {
          if (drawable.space === '3d') continue;
          const region = draw2d(
            context,
            drawable,
            width,
            height,
            view2d,
            images.current,
            selected2d && drawable.space === '2d',
          );
          if (region) regions.push(region);
        }
        if (showBounds && mode === 'scene') {
          context.save();
          context.strokeStyle =
            getComputedStyle(canvas).getPropertyValue('--warning').trim() ||
            '#e7b85d';
          context.lineWidth = 1;
          context.setLineDash([]);
          for (const region of regions)
            for (const [a, b] of region.boundsEdges ?? []) {
              context.beginPath();
              context.moveTo(a[0], a[1]);
              context.lineTo(b[0], b[1]);
              context.stroke();
            }
          canvas.dataset.boundsEdgeCount = String(
            regions.reduce((sum, r) => sum + (r.boundsEdges?.length ?? 0), 0),
          );
          context.restore();
        } else canvas.dataset.boundsEdgeCount = '0';
        if (mode === 'scene') {
          context.save();
          context.strokeStyle = '#55d6e3';
          context.lineWidth = 1.5;
          context.setLineDash([5, 3]);
          for (const region of regions.filter((candidate) =>
            selected.has(candidate.objectId),
          )) {
            context.strokeRect(
              region.left - 4,
              region.top - 4,
              region.right - region.left + 8,
              region.bottom - region.top + 8,
            );
          }
          context.restore();
        }
        hitRegions.current = regions;
        webGlCanvas.dataset.renderTick = String(drawnSnapshot.tick);
        drawObservation?.success(drawnSnapshot,reusedPixels);
        setRenderFailure(null);
        if (reusable) canvasFrame.current = {
          version: canvasFrameVersion, width, height, ratio,
        };
      } catch (error) {
        drawObservation?.failed();
        canvasFrame.current = undefined;
        delete webGlCanvas.dataset.renderPending;
        delete webGlCanvas.dataset.renderTick;
        hitRegions.current = [];
        webGlCanvas.width = 1;
        setRenderFailure(
          error instanceof Error ? error.message : String(error),
        );
      }
    };
    const uninstall = scheduler.install({
      draw,
      needsFrame: () => (webGlCanvas.dataset.renderPending==='true'||webGlCanvas.dataset.renderTick!==undefined)
        && webGlNeedsAnimationPresentation(webGlCanvas),
      // Cold resource/admission recovery retains its original RAF-only path.
      canPrepare: () => has3d && webGlCanvas.dataset.renderTick!==undefined && !preparationFailure.current,
      prepare: () => {
        if (preparationFailure.current) return 'idle';
        if (webGlCanvas.dataset.renderPending==='true' &&
            !webGlNeedsInputPresentation(webGlCanvas, frameSource.getInputRevision())) {
          const pending = preparePendingWebGl3DPresentation(webGlCanvas, scheduler.token);
          if (pending !== 'idle') return pending;
        }
        // New candidates need the latest committed resources. Existing ones
        // above own their original closure and can continue across content changes.
        if (contentSource.getSnapshot().snapshot !== contentSnapshot || nativeImages.error || objLoader.current?.error) return 'idle';
        const frame = frameSource.getFrame();
        if (!frame.payload.controller || frame.payload.drawables.some(item => item.visible && item.resourceIssue)) return 'idle';
        const rectangle = canvas.getBoundingClientRect();
        if(webGlCanvas.dataset.measureControllerCallbacks==='true')webGlCanvas.dataset.controllerCallback=String(Number(webGlCanvas.dataset.controllerCallback??0)+1);
        const result = prepareWebGl3DPresentation(presentationInput(frame,
          Math.max(1, Math.round(rectangle.width)), Math.max(1, Math.round(rectangle.height)), window.devicePixelRatio || 1));
        if (result !== 'idle') webGlCanvas.dataset.renderPending='true';
        return result;
      },
      failed: error => { preparationFailure.current = { error }; },
    });
    const scheduleDraw = scheduler.requestPreparation;
    const invalidateDraw = () => {
      presentationEpoch = {};
      canvasFrame.current = undefined;
      scheduleDraw();
    };
    let scheduledTick = snapshot.tick;
    let scheduledPayload = snapshot.payload;
    const unsubscribeFrames = frameSource.subscribeFrames(() => {
      const { tick, payload } = frameSource.getFrame();
      // Audit/sequence-only publications do not change an immutable picture.
      // Resource replacements independently reinstall this effect; pose changes
      // at the same Tick still need the latest committed picture.
      if (tick !== scheduledTick || payload !== scheduledPayload) {
        scheduledTick = tick;
        scheduledPayload = payload;
        scheduleDraw();
      }
    });
    scheduleViewportDraw.current = invalidateDraw;
    scheduleDraw();
    return () => {
      unsubscribeFrames();
      if (scheduleViewportDraw.current === invalidateDraw)
        scheduleViewportDraw.current = undefined;
      uninstall();
    };
  }, [
    canvasFrameVersion,
    frameSource,
    contentSource,
    assetSources,
    nativeImages.error,
    objRevision,
    viewportVisible,
    imageRevision,
    modelResources,
    animationResources,
    has3d,
    selectedWorld2d,
    mode,
    sceneTexturePreview,
    editorNavigation,
    selected,
    showGrid,
    showBounds,
    weightBoneId,
    snapshot,
    snapshot.payload,
    snapshot.tick,
    snapshot.sessionId,
    snapshot.generation,
  ]);

  // A Tick changes the parent receiver, not the canvas's native click binding.
  // Publish props after commit so an interrupted render cannot route input.
  const clickReceiver = useRef({ mode, uiOwnsInput, onPick, onInput });
  useLayoutEffect(() => {
    clickReceiver.current = { mode, uiOwnsInput, onPick, onInput };
  }, [mode, uiOwnsInput, onPick, onInput]);
  const handleCanvasClick = useCallback((event: ReactMouseEvent<HTMLCanvasElement>) => {
    const { mode, uiOwnsInput, onPick, onInput } = clickReceiver.current;
  if (uiOwnsInput) return;
  const rectangle = event.currentTarget.getBoundingClientRect();
  const x = event.clientX - rectangle.left;
  const y = event.clientY - rectangle.top;
  const hit = [...hitRegions.current]
    .reverse()
    .find(
      (region) =>
        x >= region.left &&
        x <= region.right &&
        y >= region.top &&
        y <= region.bottom &&
        (!region.affineCorners ||
          insideAffineShape(region.affineCorners, x, y)),
    );
  if (mode === 'scene') {
    if (!suppressSceneClickPick.current) {
      onPick?.(
        hit?.objectId ?? null,
        event.ctrlKey || event.metaKey || event.shiftKey,
      );
    }
    suppressSceneClickPick.current = false;
  } else {
    onInput?.({
      action: hit?.inputAction ?? 'pointer:Mouse0',
      value: 1,
      source: 'pointer',
    });
  }
  event.currentTarget.focus();
  }, []);

  return (
    <div
      className="engine-viewport"
      data-viewport-visible={viewportVisible ? 'true' : 'false'}
      data-engine-viewport={mode}
      data-texture-preview={previewTextures ? '1024-selected-original' : 'original'}
      data-renderer={
        has3d
          ? 'webgl2-depth'
          : selectedWorld2d
            ? 'webgl2-sprite-linear'
            : 'canvas2d'
      }
      data-animation-resources-ready={
        animationResources.filter((item) => item.status === 'ready').length
      }
      data-animation-resource-revisions={animationResources
        .filter((item) => item.status === 'ready')
        .map((item) => item.data!.revision)
        .join(' ')}
      data-model-resources-ready={
        modelResources.filter((item) => item.status === 'ready').length
      }
      data-model-resources-deferred={modelResources.filter(item => item.status === 'deferred').length}
      data-model-resource-keys={modelResources
        .filter((item) => item.status === 'ready')
        .map((item) => item.key)
        .join(' ')}
      data-view-distance={editorNavigation.distance.toFixed(4)}
      data-view-pan-x={editorNavigation.panX.toFixed(4)}
      data-view-pan-y={editorNavigation.panY.toFixed(4)}
    >
      <canvas
        ref={webGlCanvasRef}
        className="engine-viewport-surface engine-viewport-webgl"
        aria-hidden="true"
      />
      <canvas
        ref={canvasRef}
        className="engine-viewport-surface engine-viewport-overlay"
        data-engine-viewport={mode}
        data-renderer={
          has3d
            ? 'webgl2-depth-overlay'
            : selectedWorld2d
              ? 'webgl2-sprite-linear-overlay'
              : 'canvas2d'
        }
        aria-label={mode === 'scene' ? '引擎 Scene 视口' : '实时 Game 视口'}
        tabIndex={uiOwnsInput ? -1 : 0}
        onBlur={mode === 'game' ? gameKeyboard.releaseAll : undefined}
        onPointerDown={(event) => {
          const navigationRequested =
            mode === 'scene' &&
            (event.button === 1 ||
              event.button === 2 ||
              (event.button === 0 && spaceNavigationHeld.current) ||
              (has3d && event.button === 0 && event.altKey));
          if (navigationRequested) {
            navigationDrag.current = {
              pointerId: event.pointerId,
              mode:
                has3d &&
                (event.button === 2 ||
                  (event.button === 0 && event.altKey && !event.shiftKey))
                  ? 'orbit'
                  : 'pan',
              x: event.clientX,
              y: event.clientY,
            };
            suppressSceneClickPick.current = event.button === 0;
            event.currentTarget.setPointerCapture(event.pointerId);
            event.preventDefault();
            return;
          }
          if (mode !== 'scene' || event.button !== 0 || !onTransformDelta)
            return;
          const rectangle = event.currentTarget.getBoundingClientRect();
          const x = event.clientX - rectangle.left;
          const y = event.clientY - rectangle.top;
          const hit = [...hitRegions.current]
            .reverse()
            .find(
              (region) =>
                x >= region.left &&
                x <= region.right &&
                y >= region.top &&
                y <= region.bottom &&
                (!region.affineCorners ||
                  insideAffineShape(region.affineCorners, x, y)),
            );
          if (!hit) return;
          drag.current = {
            objectId: hit.objectId,
            pointerId: event.pointerId,
            x: event.clientX,
            y: event.clientY,
          };
          event.currentTarget.setPointerCapture(event.pointerId);
          suppressSceneClickPick.current = true;
          onPick?.(
            hit.objectId,
            event.ctrlKey || event.metaKey || event.shiftKey,
          );
        }}
        onPointerMove={(event) => {
          const activeNavigation = navigationDrag.current;
          if (
            activeNavigation &&
            activeNavigation.pointerId === event.pointerId
          ) {
            const deltaX = event.clientX - activeNavigation.x;
            const deltaY = event.clientY - activeNavigation.y;
            activeNavigation.x = event.clientX;
            activeNavigation.y = event.clientY;
            moveViewportNavigation(navigation.current, activeNavigation.mode, deltaX, deltaY, has3d);
            scheduleNavigationRender();
            return;
          }
          const activeTransform = drag.current;
          if (!activeTransform || activeTransform.pointerId !== event.pointerId)
            return;
          scheduleTransformPreview(
            activeTransform.objectId,
            pointerTransformDelta(event.nativeEvent, activeTransform),
          );
        }}
        onPointerUp={(event) => {
          const activeNavigation = navigationDrag.current;
          if (
            activeNavigation &&
            activeNavigation.pointerId === event.pointerId
          ) {
            navigationDrag.current = null;
            event.currentTarget.releasePointerCapture(event.pointerId);
            flushNavigationRender();
            return;
          }
          const active = drag.current;
          if (!active || active.pointerId !== event.pointerId) return;
          drag.current = null;
          event.currentTarget.releasePointerCapture(event.pointerId);
          const { x, y } = pointerTransformDelta(event.nativeEvent, active);
          if (Math.abs(x) + Math.abs(y) >= 0.08) {
            const delta = { x, y };
            flushTransformPreview(active.objectId, delta);
            try {
              const committed = onTransformDelta?.(active.objectId, delta);
              clearTransformPreview(active.objectId);
              void Promise.resolve(committed).catch(() => undefined);
            } catch {
              clearTransformPreview(active.objectId);
            }
          } else {
            clearTransformPreview(active.objectId);
          }
        }}
        onPointerCancel={() => {
          const activeTransform = drag.current;
          drag.current = null;
          navigationDrag.current = null;
          if (activeTransform) clearTransformPreview(activeTransform.objectId);
        }}
        onContextMenu={(event) => event.preventDefault()}
        onWheel={(event) => {
          if (mode !== 'scene') return;
          zoomViewportNavigation(navigation.current, event.deltaY);
          scheduleNavigationRender();
          event.preventDefault();
        }}
        onClick={handleCanvasClick}
        onKeyDown={(event) => {
          if (event.repeat) return;
          if (mode === 'game') {
            gameKeyboard.press(event.code);
            return;
          }
          if (mode === 'scene' && event.code === 'Space') {
            spaceNavigationHeld.current = true;
            event.preventDefault();
            return;
          }
          if (mode === 'scene' && event.code === 'Home') {
            resetNavigation();
            event.preventDefault();
            return;
          }
          onInput?.({
            action: `keyboard:${event.code}`,
            value: 1,
            source: 'keyboard',
          });
        }}
        onKeyUp={(event) => {
          if (mode === 'game') {
            gameKeyboard.release(event.code);
            return;
          }
          if (mode === 'scene' && event.code === 'Space') {
            spaceNavigationHeld.current = false;
            event.preventDefault();
            return;
          }
          onInput?.({
            action: `keyboard:${event.code}`,
            value: 0,
            source: 'keyboard',
          });
        }}
      />
      {mode === 'game' && nativeUi && (
        <NativeGameUi
          key={nativeUi.identity}
          projectRoot={nativeUi.projectRoot}
          onOwnership={setUiOwnsInput}
          onError={nativeUi.onError}
          onKey={(code, pressed) =>
            onInput?.({
              action: `keyboard:${code}`,
              value: pressed ? 1 : 0,
              source: 'keyboard',
            })
          }
          onClick={([x, y]) => {
            const hit = [...hitRegions.current]
              .reverse()
              .find(
                (region) =>
                  x >= region.left &&
                  x <= region.right &&
                  y >= region.top &&
                  y <= region.bottom &&
                  (!region.affineCorners ||
                    insideAffineShape(region.affineCorners, x, y)),
              );
            onInput?.({
              action: hit?.inputAction ?? 'pointer:Mouse0',
              value: 1,
              source: 'pointer',
            });
          }}
        />
      )}
      {(mode === 'scene' || onRefreshResources) && (
        <div className="engine-viewport-navigation" aria-label="Scene 视图控制">
          {mode === 'scene' && (
            <>
              <output>{Math.round(100 / editorNavigation.distance)}%</output>
              {modelResources.some(item => item.status === 'deferred') && <output title="已校验边界；屏幕外模型将在需要时重新加载">
                {modelResources.filter(item => item.status === 'deferred').length} 待用
              </output>}
              {sceneTexturePreview && <button type="button" className="engine-resource-refresh"
                aria-label="切换编辑贴图精度" aria-pressed={originalTextures}
                title="仅影响编辑视图；1K模式下选中模型恢复原图。游戏与引擎画面保持原画质。"
                onClick={() => { setRenderFailure(null); setOriginalTextures(value => !value); }}>
                {originalTextures ? '贴图：原图' : '贴图：1K · 选中原图'}
              </button>}
              <button
                type="button"
                title="重置 Scene 视图 (Home)"
                onClick={resetNavigation}
              >
                重置视图
              </button>
            </>
          )}
          {onRefreshResources && (
            <button
              className="engine-resource-refresh"
              type="button"
              title="刷新模型资源"
              onClick={() => {
                retryImages();
                modelLoader.current?.refresh();
                animationLoader.current?.refresh();
                onRefreshResources();
              }}
            >
              刷新资源
            </button>
          )}
        </div>
      )}
      {(renderFailure ||
        textureLoading ||
        [...modelResources, ...animationResources].some(
          (item) => item.status !== 'ready' && item.status !== 'deferred',
        )) && (
        <output
          className="engine-model-resource-status"
          aria-live="polite"
          aria-label="模型资源加载状态"
        >
          <span>
            {renderFailure ??
              textureLoading ??
              modelResources
                .filter((item) => item.status !== 'ready' && item.status !== 'deferred')
                .map((item) =>
                  item.status === 'error'
                    ? `${item.resourceId}：${item.message}`
                    : `${item.resourceId}：${item.status === 'queued' ? '等待加载' : '加载模型与贴图…'}`,
                )
                .join('；')}
          </span>
          {(renderFailure ||
            [...modelResources, ...animationResources].some(
              (item) => item.status === 'error',
            )) && (
            <button
              type="button"
              onClick={() => {
                setRenderFailure(null);
                retryImages();
                modelLoader.current?.retry();
                objLoader.current?.retry();
              }}
            >
              重试模型
            </button>
          )}
        </output>
      )}
    </div>
  );
});
