import type { RuntimeDrawableProjection, RuntimeAssetReference } from '../contracts/runtime-session-protocol.ts';
/** Detached bounded references; file readers still enforce catalog/path/hash authority. */
export function nativeMeshLodResources(draw: RuntimeDrawableProjection): readonly RuntimeAssetReference[] {
  if (draw.resourceLod === undefined) return draw.asset ? [draw.asset] : [];
  const binding = draw.resourceLod;
  if (!binding || Object.keys(binding).sort().join(',') !== 'resources,version' || binding.version !== 'native-static-mesh-lod/1' || !Array.isArray(binding.resources) || binding.resources.length !== 2 || draw.animation || draw.primitive !== 'mesh3d' || draw.space !== '3d') throw Error('NATIVE_MESH_LOD_INVALID: detached references');
  const references = binding.resources as readonly RuntimeAssetReference[];
  for (const r of references) if (!r || Object.keys(r).some(k => !['id', 'kind', 'projectPath', 'sourceHash', 'derivedHash'].includes(k)) || typeof r.id !== 'string' || r.id.length > 256 || typeof r.projectPath !== 'string' || r.projectPath.length > 1024 || typeof r.sourceHash !== 'string' || !/^[a-f0-9]{64}$/u.test(r.sourceHash) || (r.derivedHash !== undefined && (typeof r.derivedHash !== 'string' || !/^[a-f0-9]{64}$/u.test(r.derivedHash)))) throw Error('NATIVE_MESH_LOD_INVALID: exact resource fields');
  for (const r of references) if (!r || r.kind !== 'mesh' || typeof r.id !== 'string' || !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(r.id) || !/^[a-f0-9]{64}$/u.test(r.derivedHash ?? r.sourceHash) || typeof r.projectPath !== 'string' || !/\.(obj|glb)$/iu.test(r.projectPath) || /[\\:]/u.test(r.projectPath) || r.projectPath.split('').some(c => c.charCodeAt(0) < 32) || r.projectPath.startsWith('/') || r.projectPath.split('/').some(s => !s || s === '.' || s === '..')) throw Error('NATIVE_MESH_LOD_INVALID: mesh reference');
  if (binding.resources[0].id === binding.resources[1].id || !binding.resources.some(r => r.id === draw.asset?.id && r.projectPath === draw.asset.projectPath && (r.derivedHash ?? r.sourceHash) === (draw.asset.derivedHash ?? draw.asset.sourceHash))) throw Error('NATIVE_MESH_LOD_INVALID: active resource not declared');
  return binding.resources;
}
