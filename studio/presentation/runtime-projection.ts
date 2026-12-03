import {
  selectedReflectionProbes,
  validateReflectionProbeSelection,
} from '../resource-validation/native-reflection-probes.ts';
import {
  selectedCameraExposure,
  validateCameraExposureSelection,
} from '../resource-validation/native-camera-exposure.ts';
import { sceneExposureZones } from '../resource-validation/scene-exposure-zones.ts';
import {
  sceneWorldTransforms,
  rotateVector3,
  normalizeProjection,
} from '../engine-math/scene-transforms.ts';
import { selectedNativeMaterial } from '../resource-validation/native-material-policy.ts';
import {
  selectedLightProbes,
  validateLightProbeSelection,
} from '../resource-validation/native-light-probes.ts';
import { parseNativeRenderSelection } from '../resource-validation/native-render-policy.ts';
import type { NativeRenderSelection } from '../contracts/native-render-project.ts';
import { parseAnimationBoneLodBinding } from '../resource-validation/animation-bone-lod-binding.ts';
import { parseAnimationNodeMachineBinding } from '../resource-validation/animation-node-machine-binding-parser.js';
import { parseAnimationRootMotionBinding } from '../resource-validation/animation-root-motion-binding.ts';
import { parseSceneAnimationMorphBinding } from '../resource-validation/animation-morph-retarget-binding.ts';
import { parseAnimationLodBinding } from '../resource-validation/animation-lod-binding.ts';
import { directionalShadowSettings } from '../resource-validation/model-shadow-settings.ts';
import { parseAnimationSceneBinding } from '../resource-validation/animation-scene-binding-parser.js';
import { parseAnimationNodeBinding } from '../resource-validation/animation-node-binding-parser.js';
import { parseAnimationNodeLayerBinding } from '../resource-validation/animation-node-layer-binding-parser.js';
import { parseAnimationLayerBinding } from '../resource-validation/animation-layer-binding-parser.js';
import { ambientIntensity } from '../resource-validation/ambient-light.ts';
import type {
  SceneComponentDocument,
  SceneDocument,
  SceneObjectDocument,
} from '../contracts/scene-documents.ts';
import { parseAnimationConstraintBinding } from '../resource-validation/animation-constraint-binding.ts';
import {
  RUNTIME_PROTOCOL_VERSION,
  type LinearColor,
  type RuntimeDrawableProjection,
  type RuntimeAssetReference,
  type RuntimeRenderSnapshot,
  type RuntimeSemanticId,
  type RuntimeSessionId,
  type RuntimeTransform2D,
} from '../contracts/runtime-session-protocol.ts';

function component(
  object: SceneObjectDocument,
  type: string,
): SceneComponentDocument | undefined {
  return object.components.find(
    (candidate) => candidate.type === type && candidate.enabled !== false,
  );
}

function numeric(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}


export function linearColor(
  value: unknown,
  fallback: LinearColor = [0.55, 0.65, 0.72, 1],
): LinearColor {
  if (
    typeof value !== 'string' ||
    !/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/iu.test(value)
  ) {
    return fallback;
  }
  const alpha =
    value.length === 9 ? Number.parseInt(value.slice(7, 9), 16) / 255 : 1;
  return [
    Number.parseInt(value.slice(1, 3), 16) / 255,
    Number.parseInt(value.slice(3, 5), 16) / 255,
    Number.parseInt(value.slice(5, 7), 16) / 255,
    alpha,
  ];
}

function transform2d(object: SceneObjectDocument): RuntimeTransform2D {
  const data =
    component(object, 'core:transform2d')?.data ??
    component(object, 'core:transform')?.data ??
    {};
  const position = record(data.position);
  const scale = record(data.scale);
  return normalizeProjection({
    position: [numeric(position.x, 0), numeric(position.y, 0)],
    rotation: numeric(data.rotation, 0),
    scale: [numeric(scale.x, 1), numeric(scale.y, 1)],
  });
}

function uiTransform2d(object: SceneObjectDocument): RuntimeTransform2D {
  const data = component(object, 'core:ui-transform')?.data ?? {};
  const anchor = record(data.anchor);
  return {
    position: [
      numeric(anchor.x, 0.5) * 1280,
      (1 - numeric(anchor.y, 0.5)) * 720,
    ],
    rotation: numeric(data.rotation, 0),
    scale: [1, 1],
  };
}

function semantic(value: string): RuntimeSemanticId {
  return value as RuntimeSemanticId;
}

export function projectSceneToRenderSnapshot(input: {
  scene: SceneDocument;
  assets?: ReadonlyArray<Record<string, unknown>>;
  nativeResources?: readonly RuntimeAssetReference[];
  nativeSelectedRender?: boolean;
  nativeRenderSelection?: NativeRenderSelection;
  sessionId?: RuntimeSessionId;
  generation?: number;
  sequence?: number;
  tick?: number;
}): RuntimeRenderSnapshot {
  const { scene } = input;
  const cameras: RuntimeRenderSnapshot['payload']['cameras'][number][] = [];
  const drawables: RuntimeDrawableProjection[] = [];
  const lights: RuntimeRenderSnapshot['payload']['lights'][number][] = [];
  const resources: RuntimeAssetReference[] = [];
  const nativeById = new Map<string, RuntimeAssetReference>();
  const nativeDuplicates = new Set<string>();
  const emittedNativeIds = new Set<string>();
  for (const resource of input.nativeResources ?? []) {
    if (nativeById.has(resource.id)) nativeDuplicates.add(resource.id);
    else nativeById.set(resource.id, resource);
  }
  const renderSelection = parseNativeRenderSelection(input.nativeRenderSelection, 'game-project/10');
  validateLightProbeSelection(scene,input.nativeResources??[],renderSelection);
  validateReflectionProbeSelection(scene,input.nativeResources??[],renderSelection);
  validateCameraExposureSelection(scene,renderSelection);
  const exposureZones=sceneExposureZones(scene);
  const reflectionBindings=new Map(scene.objects.map(object=>[object.id,selectedReflectionProbes(object,nativeById)]));
  const probeBindings=renderSelection?.lightProbes ? new Map(scene.objects.map(object=>[object.id,selectedLightProbes(object,nativeById)])) : new Map<string,ReturnType<typeof selectedLightProbes>>();
  const resourceIssue = (
    value: unknown,
    kind: string,
    componentId: string,
    field: 'mesh' | 'texture',
  ): RuntimeDrawableProjection['resourceIssue'] => {
    if (typeof value !== 'string' || value === '') return undefined;
    if(input.nativeResources!==undefined){
      const resource=nativeById.get(value);
      const reason=!resource?'missing':nativeDuplicates.has(value)?'ambiguous':resource.kind!==kind?'kind-mismatch':undefined;
      return reason?{code:'RUNTIME_RESOURCE_REFERENCE_INVALID',componentId,field,reference:value,reason}:undefined;
    }
    const matches =
      input.assets?.filter(
        (asset) => asset.id === value || asset.path === value,
      ) ?? [];
    const asset = matches[0];
    const reason =
      matches.length === 0
        ? 'missing'
        : matches.length > 1
          ? 'ambiguous'
          : typeof asset.id !== 'string' ||
              !asset.id ||
              typeof asset.path !== 'string' ||
              !asset.path ||
              typeof asset.sha256 !== 'string' ||
              !/^[a-f0-9]{64}$/u.test(asset.sha256)
            ? 'invalid'
            : asset.kind !== undefined && asset.kind !== kind
              ? 'kind-mismatch'
              : asset.status !== undefined && asset.status !== 'ready'
                ? 'unavailable'
                : undefined;
    return reason
      ? {
          code: 'RUNTIME_RESOURCE_REFERENCE_INVALID',
          componentId,
          field,
          reference: value,
          reason,
        }
      : undefined;
  };
  const assetReference = (
    value: unknown,
    kind: RuntimeAssetReference['kind'],
  ): RuntimeAssetReference | undefined => {
    if (typeof value !== 'string') return undefined;
    if(input.nativeResources!==undefined){
      const found=nativeById.get(value),r=found?.kind===kind?found:undefined;
      if(r&&!emittedNativeIds.has(r.id)){resources.push(r);emittedNativeIds.add(r.id);}
      return r;
    }
    const asset = input.assets?.find(
      (candidate) => candidate.id === value || candidate.path === value,
    );
    if (
      !asset ||
      typeof asset.id !== 'string' ||
      typeof asset.path !== 'string' ||
      typeof asset.sha256 !== 'string'
    )
      return undefined;
    const reference: RuntimeAssetReference = {
      id: semantic(asset.id),
      kind,
      sourceHash: asset.sha256,
      derivedHash:
        typeof asset.derivedHash === 'string'
          ? asset.derivedHash
          : asset.sha256,
      projectPath: asset.path,
      variant: typeof asset.variant === 'string' ? asset.variant : 'default',
    };
    if (!resources.some((candidate) => candidate.id === reference.id))
      resources.push(reference);
    return reference;
  };
  const objects = [...scene.objects].sort(
    (left, right) =>
      left.order - right.order || left.id.localeCompare(right.id),
  );
  const worldTransform3d = sceneWorldTransforms(scene);

  for (const object of objects) {
    if (object.enabled === false) continue;
    const camera2d = component(object, 'render:camera2d');
    const camera3d = component(object, 'render:camera3d');
    if (camera2d) {
      cameras.push({
        id: semantic(camera2d.id),
        space: '2d',
        primary: camera2d.data.primary !== false,
        transform2d: transform2d(object),
        orthographicHeight: 18 / numeric(camera2d.data.zoom, 1),
        clearColor: linearColor(
          camera2d.data.clearColor,
          [0.03, 0.05, 0.075, 1],
        ),
      });
    }
    if (camera3d) {
      const exposure=selectedCameraExposure(object);
      cameras.push({
        ...(exposure?{imaging:{...exposure,zones:exposureZones}}:{}),
        id: semantic(camera3d.id),
        space: '3d',
        primary: camera3d.data.primary !== false,
        transform3d: worldTransform3d(object),
        verticalFovRadians:
          (numeric(camera3d.data.fieldOfView, 60) * Math.PI) / 180,
        near: numeric(camera3d.data.near, 0.1),
        far: numeric(camera3d.data.far, 1000),
        clearColor: linearColor(
          camera3d.data.clearColor,
          [0.03, 0.05, 0.075, 1],
        ),
      });
    }

    const shape = component(object, 'render:shape2d');
    const sprite = component(object, 'render:sprite2d');
    const text = component(object, 'render:text2d');
    const mesh = component(object, 'render:mesh3d');
    const material = component(object, 'render:material');
    const uiTransform = component(object, 'core:ui-transform');
    const uiText = component(object, 'ui:text');
    const uiImage = component(object, 'ui:image');
    const uiButton = component(object, 'ui:button');
    if (shape) {
      const size = record(shape.data.size);
      drawables.push({
        id: semantic(shape.id),
        objectId: semantic(object.id),
        space: scene.space === 'ui' ? 'ui' : '2d',
        primitive: 'shape2d',
        visible: object.visible !== false,
        layer: numeric(shape.data.layer, object.order),
        transform2d: transform2d(object),
        tint: linearColor(shape.data.color),
        size: [numeric(size.x, 1), numeric(size.y, 1)],
      });
    }
    if (sprite) {
      const size = record(sprite.data.size);
      const pivot = record(sprite.data.pivot);
      const region =
        typeof sprite.data.atlasRegion === 'string' &&
        sprite.data.atlasRegion.trim()
          ? sprite.data.atlasRegion
              .split(',')
              .map((entry) => Number(entry.trim()))
          : [];
      drawables.push({
        id: semantic(sprite.id),
        objectId: semantic(object.id),
        space: scene.space === 'ui' ? 'ui' : '2d',
        primitive: 'sprite2d',
        visible: object.visible !== false,
        layer: numeric(sprite.data.layer, object.order),
        transform2d: transform2d(object),
        asset: assetReference(sprite.data.texture, 'image'),
        tint: linearColor(sprite.data.tint, [1, 1, 1, 1]),
        size: [numeric(size.x, 1), numeric(size.y, 1)],
        pivot: [numeric(pivot.x, 0.5), numeric(pivot.y, 0.5)],
        filter: sprite.data.filter === 'nearest' ? 'nearest' : 'linear',
        atlasRegion:
          region.length === 4 && region.every(Number.isFinite)
            ? (region as [number, number, number, number])
            : undefined,
      });
    }
    if (text) {
      const fontSize = numeric(text.data.fontSize, 1);
      drawables.push({
        id: semantic(text.id),
        objectId: semantic(object.id),
        space: scene.space === 'ui' ? 'ui' : '2d',
        primitive: scene.space === 'ui' ? 'ui-text' : 'text2d',
        visible: object.visible !== false,
        layer: numeric(text.data.layer, object.order),
        transform2d: transform2d(object),
        tint: linearColor(text.data.color, [1, 1, 1, 1]),
        text: typeof text.data.text === 'string' ? text.data.text : '',
        size: [fontSize, fontSize],
      });
    }
    if (uiTransform && uiText) {
      const fontSize = numeric(uiText.data.fontSize, 24);
      drawables.push({
        id: semantic(uiText.id),
        objectId: semantic(object.id),
        space: 'ui',
        primitive: 'ui-text',
        visible: object.visible !== false,
        layer: 10_000 + object.order,
        transform2d: uiTransform2d(object),
        tint: linearColor(uiText.data.color, [1, 1, 1, 1]),
        text: typeof uiText.data.text === 'string' ? uiText.data.text : '',
        size: [fontSize, fontSize],
        pivot: [0.5, 0.5],
      });
    }
    if (uiTransform && uiImage) {
      const size = record(uiTransform.data.size);
      const region =
        typeof uiImage.data.atlasRegion === 'string' &&
        uiImage.data.atlasRegion.trim()
          ? uiImage.data.atlasRegion
              .split(',')
              .map((entry) => Number(entry.trim()))
          : [];
      drawables.push({
        id: semantic(uiImage.id),
        objectId: semantic(object.id),
        space: 'ui',
        primitive: 'ui-image',
        visible: object.visible !== false,
        layer: 10_000 + object.order,
        transform2d: uiTransform2d(object),
        asset: assetReference(uiImage.data.texture, 'image'),
        tint: linearColor(uiImage.data.tint, [1, 1, 1, 1]),
        size: [numeric(size.x, 100), numeric(size.y, 40)],
        pivot: [0.5, 0.5],
        filter: uiImage.data.filter === 'nearest' ? 'nearest' : 'linear',
        atlasRegion:
          region.length === 4 && region.every(Number.isFinite)
            ? (region as [number, number, number, number])
            : undefined,
      });
    }
    if (uiTransform && uiButton && uiButton.data.disabled !== true) {
      const size = record(uiTransform.data.size);
      const action =
        typeof uiButton.data.action === 'string' && uiButton.data.action
          ? uiButton.data.action
          : 'ui-action';
      const transform = uiTransform2d(object);
      drawables.push({
        id: semantic(`${uiButton.id}/background`),
        objectId: semantic(object.id),
        space: 'ui',
        primitive: 'shape2d',
        visible: object.visible !== false,
        layer: 10_000 + object.order,
        transform2d: transform,
        tint: linearColor(uiButton.data.backgroundColor, [0.08, 0.2, 0.3, 1]),
        size: [numeric(size.x, 180), numeric(size.y, 48)],
        pivot: [0.5, 0.5],
        inputAction: action,
      });
      const fontSize = numeric(uiButton.data.fontSize, 24);
      drawables.push({
        id: semantic(`${uiButton.id}/label`),
        objectId: semantic(object.id),
        space: 'ui',
        primitive: 'ui-text',
        visible: object.visible !== false,
        layer: 10_000 + object.order + 0.001,
        transform2d: transform,
        tint: linearColor(uiButton.data.textColor, [1, 1, 1, 1]),
        text:
          typeof uiButton.data.label === 'string'
            ? uiButton.data.label
            : 'Button',
        size: [fontSize, fontSize],
        pivot: [0.5, 0.5],
        inputAction: action,
      });
    }
    if (mesh) {
      const animation =
        (mesh.data.animation as { schemaVersion?: unknown } | undefined)
          ?.schemaVersion === '1.2.0'
          ? parseAnimationLayerBinding(mesh.data.animation)
          : (mesh.data.animation as { schemaVersion?: string })
                ?.schemaVersion === '1.7.0'
            ? parseAnimationNodeMachineBinding(mesh.data.animation)
            : (mesh.data.animation as { schemaVersion?: string })
                  ?.schemaVersion === '1.6.0'
              ? parseAnimationNodeLayerBinding(mesh.data.animation)
              : (mesh.data.animation as { schemaVersion?: string })
                    ?.schemaVersion === '1.5.0'
                ? parseAnimationNodeBinding(mesh.data.animation)
                : parseAnimationSceneBinding(mesh.data.animation);
      const meshIssue = resourceIssue(mesh.data.mesh, 'mesh', mesh.id, 'mesh');
      const textureIssue = material
        ? resourceIssue(material.data.texture, 'image', material.id, 'texture')
        : undefined;
      const meshAsset = meshIssue
        ? undefined
        : assetReference(mesh.data.mesh, 'mesh');
      const selectedMaterial=input.nativeSelectedRender&&material?selectedNativeMaterial(material,nativeById):undefined;
      if(selectedMaterial&&(selectedMaterial.binding.alpha==='mask'||selectedMaterial.binding.normalTexture||selectedMaterial.binding.metallicRoughnessTexture)&&!meshAsset?.projectPath.toLowerCase().endsWith('.glb'))throw Error('NATIVE_RENDER_MATERIAL_MASK_UNAVAILABLE: 数据贴图与裁切材质需要 UV GLB 几何。');
      for(const reference of [selectedMaterial?.binding.normalTexture,selectedMaterial?.binding.metallicRoughnessTexture])if(reference&&!emittedNativeIds.has(reference.id)){resources.push(reference);emittedNativeIds.add(reference.id);}
      drawables.push({
        id: semantic(mesh.id),
        objectId: semantic(object.id),
        space: '3d',
        primitive: 'mesh3d',
        visible: object.visible !== false,
        layer: numeric(mesh.data.layer, object.order),
        transform3d: worldTransform3d(object),
        asset: meshAsset,
        ...(animation ? { animation } : {}),
        ...(mesh.data.rootMotion !== undefined
          ? {
              rootMotion: parseAnimationRootMotionBinding(mesh.data.rootMotion),
            }
          : {}),
        ...(mesh.data.constraints !== undefined
          ? {
              constraints: parseAnimationConstraintBinding(
                mesh.data.constraints,
              ),
            }
          : {}),
        ...(mesh.data.morph !== undefined
          ? { morph: parseSceneAnimationMorphBinding(mesh.data.morph) }
          : {}),
        ...(mesh.data.boneLod !== undefined
          ? { boneLod: parseAnimationBoneLodBinding(mesh.data.boneLod) }
          : {}),
        ...(mesh.data.animationLod !== undefined
          ? { animationLod: parseAnimationLodBinding(mesh.data.animationLod) }
          : {}),
        resourceIssue: meshIssue ?? textureIssue,
        texture: textureIssue
          ? undefined
          : assetReference(material?.data.texture, 'image'),
        ...(selectedMaterial?{materialBinding:selectedMaterial.binding,roughness:selectedMaterial.binding.roughness}:{}),
        tint: selectedMaterial?.color??linearColor(
          material?.data.color,
          meshAsset?.projectPath?.toLowerCase().endsWith('.glb')
            ? [1, 1, 1, 1]
            : undefined,
        ),
      });
    }
    const light = component(object, 'render:directional-light');
    if (light) {
      const world = worldTransform3d(object);
      const direction = rotateVector3([0, -1, -0.35], world.rotation);
      const shadow = directionalShadowSettings(light.data.shadow);
      const ambient = ambientIntensity(light.data.ambientIntensity);
      const lightProbes=probeBindings.get(object.id);
      const reflectionProbes=reflectionBindings.get(object.id);
      if(reflectionProbes){if(nativeDuplicates.has(reflectionProbes.resource.id))throw new Error('Ambiguous reflection resource.');assetReference(reflectionProbes.resource.id,'reflection-probes');}
      if(lightProbes){if(nativeDuplicates.has(lightProbes.resource.id))throw new Error('Ambiguous light probe resource.');assetReference(lightProbes.resource.id,'light-probes');}
      if (ambient !== undefined && lights.length)
        throw new Error(
          'Only the first directional light may configure ambient fill.',
        );
      if (shadow && lights.length)
        throw new Error('Only the first directional light may cast shadows.');
      lights.push({
        id: semantic(light.id),
        objectId: semantic(object.id),
        kind: 'directional',
        ...(lightProbes?{lightProbes}:{}),
        ...(reflectionProbes?{reflectionProbes}:{}),
        color: linearColor(light.data.color, [1, 1, 1, 1]),
        intensity: numeric(light.data.intensity, 1),
        direction,
        ...(shadow ? { shadow } : {}),
        ...(ambient !== undefined ? { ambientIntensity: ambient } : {}),
      });
    }
  }

  return normalizeProjection({
    protocolVersion: RUNTIME_PROTOCOL_VERSION,
    kind: 'render.snapshot',
    sessionId: input.sessionId ?? 'session:editor',
    generation: input.generation ?? 1,
    sequence: input.sequence ?? 0,
    tick: input.tick ?? 0,
    payload: {
      activeSceneId: semantic(scene.id),
      cameras,
      drawables,
      lights,
      resources,
    },
  });
}
