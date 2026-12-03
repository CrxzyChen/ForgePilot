import { NATIVE_MESH_LOD_DESCRIPTOR } from '../contracts/native-mesh-lod-descriptor.ts';
import { ProjectError } from '../contracts/project.ts';
import type { SceneObjectDocument } from '../contracts/scene-documents.ts';
import type { RuntimeAssetReference } from '../contracts/runtime-session-protocol.ts';

export const NATIVE_MESH_LOD_TYPE = NATIVE_MESH_LOD_DESCRIPTOR.type;
export type NativeMeshLod = { near: RuntimeAssetReference; far: RuntimeAssetReference; distance: number; enabled: boolean };
function reject(message: string): never { throw new ProjectError('NATIVE_MESH_LOD_INVALID', message); }
export function nativeMeshLodDescriptor(resources: readonly RuntimeAssetReference[]) {
  return { ...NATIVE_MESH_LOD_DESCRIPTOR, fields: NATIVE_MESH_LOD_DESCRIPTOR.fields.map(f => f.name === 'farMesh' ? { ...f, constraints: { resourceCatalog: resources.filter(r => r.kind === 'mesh').map(r => r.id).sort() } } : f) };
}
/** Validate source even when disabled; activation never grants a new resource. */
export function selectedNativeMeshLod(object: SceneObjectDocument, resources: ReadonlyMap<string, RuntimeAssetReference>): NativeMeshLod | undefined {
  const components = object.components.filter(c => c.type === NATIVE_MESH_LOD_TYPE);
  if (!components.length) return;
  if (components.length !== 1) reject('One LOD component per object.');
  const component = components[0]!, data = component.data;
  if (Object.keys(data).length !== 3 || data.version !== 'native-static-mesh-lod/1' || typeof data.farMesh !== 'string' || typeof data.distance !== 'number' || !Number.isFinite(data.distance) || data.distance < 0.1 || data.distance > 100000) reject('Expected exact version, farMesh and finite distance.');
  const meshes = object.components.filter(c => c.type === 'render:mesh3d' && c.enabled);
  if (meshes.length !== 1 || object.components.some(c => c.type === 'render:animation' || c.type.startsWith('animation:'))) reject('LOD requires one static mesh without animation components.');
  const mesh = meshes[0]!;
  if (['animation', 'morph', 'boneLod', 'animationLod', 'constraints', 'rootMotion'].some(key => mesh.data[key] !== undefined)) reject('Animated resources need a separate explicit contract.');
  const near = resources.get(String(mesh.data.mesh)), far = resources.get(data.farMesh);
  if (!near || !far || near.id === far.id || [near, far].some(r => r.kind !== 'mesh' || !/\.(obj|glb)$/iu.test(r.projectPath))) reject('Two distinct declared OBJ/GLB resources required.');
  const material = object.components.find(c => c.type === 'render:material' && c.enabled)?.data;
  if (material && (material.alpha === 'mask' || material.normalTexture || material.metallicRoughnessTexture) && [near, far].some(r => !/\.glb$/iu.test(r.projectPath))) reject('Both levels require UV GLB for mask or data textures.');
  return { near, far, distance: data.distance, enabled: component.enabled };
}
