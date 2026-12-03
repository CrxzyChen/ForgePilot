import { selectedCameraExposure } from '../resource-validation/native-camera-exposure.ts';
import {selectedEnvironmentVisibility} from '../resource-validation/native-environment-visibility.ts';
import {selectedSpatialLighting} from '../resource-validation/native-spatial-lighting.ts';
import {selectedMeshVariants,selectedWaterInteraction} from '../resource-validation/native-scene-interaction.ts';
import {selectedParticleMedium} from '../resource-validation/native-particle-medium.ts';
import { selectedBurst3D, BURST3D_TYPE } from '../resource-validation/native-burst3d.ts';
import {selectedCameraImaging} from '../resource-validation/native-camera-imaging.ts';
import { ProjectError } from '../contracts/project.ts';
import type { SceneObjectDocument } from '../contracts/scene-documents.ts';
import type { AnimationMatrix } from '../contracts/animation-bindings.ts';
import type { NativeAffine3D } from '../contracts/session-data.ts';
import type {
  RuntimeRenderSnapshot,
  RuntimeTransform3D,
  RuntimeAssetReference,
} from '../contracts/runtime-session-protocol.ts';
import { affineCamera3d } from './affine-camera3d.ts';
import { native3dComponents } from '../resource-validation/native-render3d.ts';
import { selectedNativeCamera } from '../resource-validation/native-camera3d-policy.ts';
import { selectedNativeMaterial } from '../resource-validation/native-material-policy.ts';
const round = (n: number) => Math.round(n * 1e12) / 1e12;
/** Shared dynamic world conversion; cached geometry never bypasses these gates. */
export function native3dTransform(matrix: NativeAffine3D | undefined | null) {
  if (!matrix)
    throw new ProjectError('NATIVE_RENDER_UNSUPPORTED', 'Native 3D world transform is missing');
  const world: AnimationMatrix = [
    ...matrix.slice(0, 3), 0,
    ...matrix.slice(3, 6), 0,
    ...matrix.slice(6, 9), 0,
    ...matrix.slice(9, 12), 1,
  ] as AnimationMatrix;
  affineCamera3d(world);
  const transform: RuntimeTransform3D = {
    position: [matrix[9], matrix[10], matrix[11]],
    rotation: [0, 0, 0, 1],
    scale: [1, 1, 1],
  };
  return {world, transform};
}
export function native3dPart(
  object: SceneObjectDocument,
  matrix: NativeAffine3D | undefined | null,
  semantic: (object: string, component: string) => `render:${string}`,
  resources: ReadonlyMap<string, RuntimeAssetReference> = new Map(),
  selectedRender = false,
): RuntimeRenderSnapshot['payload'] | null {
  const variants=selectedRender?selectedMeshVariants(object,resources):undefined;
  const waterInteraction=selectedRender?selectedWaterInteraction(object):undefined;
  const burst=selectedRender ? selectedBurst3D(object) : undefined;
  const particleMedium=selectedRender ? selectedParticleMedium(object) : undefined;
  const environmentVisibility=selectedRender ? selectedEnvironmentVisibility(object) : undefined;
  const spatialLighting=selectedRender ? selectedSpatialLighting(object) : undefined;
  const imaging=selectedRender ? selectedCameraExposure(object) ?? selectedCameraImaging(object) : undefined;
  const {
    camera,
    mesh,
    asset,
    texture,
    roughness,
    fov,
    near,
    far,
    tint,
    clear,
  } = native3dComponents(selectedRender ? {...object,components:object.components.filter(c=>c.type!=='render:reflection-probes'&&c.type!=='render:camera-exposure'&&c.type!=='render:exposure-zone'&&c.type!=='render:weather'&&c.type!=='render:day-night'&&c.type!=='render:night-light'&&c.type!=='render:mesh-variants'&&c.type!=='render:water-interaction'&&c.type!=='render:particle-medium'&&c.type!==BURST3D_TYPE&&c.type!=='render:environment-visibility'&&c.type!=='render:spatial-lighting'&&c.type!=='render:camera-imaging')} : object, resources);
  if (!camera && !mesh) return null;
  const selectedCamera =
    camera && selectedRender ? selectedNativeCamera(camera) : undefined;
  const materials = selectedRender
    ? object.components.filter((c) => c.type === 'render:material')
    : [];
  if (materials.length > 1)
    throw new ProjectError(
      'NATIVE_RENDER_MATERIAL_INVALID',
      'Duplicate selected material.',
    );
  const selectedMaterial = materials[0]?.enabled
    ? selectedNativeMaterial(materials[0], resources)
    : undefined;
  if (
    (selectedMaterial?.binding.alpha === 'mask' ||
      selectedMaterial?.binding.normalTexture ||
      selectedMaterial?.binding.metallicRoughnessTexture) &&
    !asset?.projectPath.toLowerCase().endsWith('.glb')
  )
    throw new ProjectError(
      'NATIVE_RENDER_MATERIAL_MASK_UNAVAILABLE',
      'Mask delivery and data textures require UV GLB geometry.',
    );
  const {world, transform} = native3dTransform(matrix);
  return {
    activeSceneId: 'native:unused',
    resources: [],
    lights: [],
    cameras: camera
      ? [
          {
            id: semantic(object.id, camera.id),
            space: '3d',
            ...(imaging ? {imaging}:{}),
            ...(spatialLighting ? {spatialLighting}:{}),
            ...(environmentVisibility ? {environmentVisibility}:{}),
            primary: camera.data.primary !== false,
            transform3d: transform,
            worldMatrix: world,
            ...(selectedCamera?.projection === 'orthographic'
              ? { orthographicHeight: selectedCamera.height }
              : { verticalFovRadians: round((fov * Math.PI) / 180) }),
            near,
            far,
            clearColor: clear,
          },
        ]
      : [],
    drawables: mesh
      ? [
          {
            id: semantic(object.id, mesh.id),
            objectId: object.id as `${string}:${string}`,
            space: '3d',
            primitive: 'mesh3d',
            visible: object.visible !== false,
            layer: object.order,
            transform3d: transform,
            worldMatrix: world,
            tint: selectedMaterial?.color ?? tint,
            roughness,
            ...(burst ? {burst} : {}),
            ...(particleMedium ? {particleMedium} : {}),
            ...(asset ? { asset } : {}),
            ...(variants?{meshVariants:variants.binding,asset:variants.asset}:{}),
            ...(waterInteraction?{waterInteraction}:{}),
            ...(texture ? { texture } : {}),
            ...(selectedMaterial
              ? { materialBinding: selectedMaterial.binding }
              : {}),
          },
        ]
      : [],
  };
}
