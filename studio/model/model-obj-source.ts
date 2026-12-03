import { createHash } from 'node:crypto';
import { modelDependencyPath } from './model-gltf-image.ts';
import { readObjGeometry } from './model-obj-geometry.ts';
import { readObjMaterials, type ObjMaterial } from './model-obj-material.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

/** Resolves only supplied bytes; paths in an OBJ/MTL never grant filesystem access. */
export function resolveObjSource(
  sourcePath: string,
  files: ReadonlyMap<string, Uint8Array>,
  options: { missingNormals: 'reject' | 'generate-flat' },
) {
  const fail = (path: string, message: string): never => {
    throw new ModelDocumentError('MODEL_IMPORT_SOURCE_INVALID', path, message);
  };
  const canonical = (path: string) => {
    if (typeof path !== 'string' || !path.isWellFormed())
      fail('/source', 'Invalid snapshot path.');
    return modelDependencyPath(
      path.split('/').map(encodeURIComponent).join('/'),
    );
  };
  if (!files.size || files.size > 256)
    fail('/source', 'Snapshot exceeds file budget.');
  const names = new Set<string>();
  let total = 0;
  for (const [path, bytes] of files) {
    canonical(path);
    const folded = path.normalize('NFC').toLowerCase();
    if (names.has(folded))
      fail('/source', 'Case or Unicode collision in snapshot.');
    names.add(folded);
    if (!(bytes instanceof Uint8Array))
      fail('/source', 'Expected snapshot bytes.');
    total += bytes.byteLength;
    if (total > 128 * 1024 * 1024)
      fail('/source', 'Source plus dependencies exceed 128 MiB.');
  }
  canonical(sourcePath);
  if (!sourcePath.toLowerCase().endsWith('.obj'))
    fail('/source', 'Expected an OBJ source.');
  const source = files.get(sourcePath);
  if (!source) return fail('/source', 'Missing source snapshot.');
  const geometry = readObjGeometry(source, options);
  const used = new Set([sourcePath]);
  const resolve = (owner: string, relative: string) => {
    const path =
      owner.slice(0, owner.lastIndexOf('/') + 1) + canonical(relative);
    if (path === owner || path === sourcePath)
      fail('/dependencies', 'Circular source dependency.');
    const bytes = files.get(path);
    if (!bytes)
      return fail('/dependencies', `Missing authorized dependency: ${path}`);
    used.add(path);
    return { path, bytes };
  };
  const materials: (ObjMaterial & {
    library: string;
    texturePath: string | null;
  })[] = [];
  const materialNames = new Set<string>();
  const limitations: (ReturnType<
    typeof readObjMaterials
  >['limitations'][number] & { sourcePath: string })[] = [];
  const images = new Map<string, Uint8Array>();
  for (const library of geometry.libraries) {
    const dependency = resolve(sourcePath, library);
    if (!dependency.path.toLowerCase().endsWith('.mtl'))
      fail('/dependencies', 'Expected an MTL library.');
    const parsed = readObjMaterials(dependency.bytes);
    limitations.push(
      ...parsed.limitations.map((item) => ({
        ...item,
        sourcePath: dependency.path,
      })),
    );
    if (limitations.length > 4096)
      fail('/materials', 'Material report exceeds budget.');
    for (const material of parsed.materials) {
      const name = material.name.normalize('NFC');
      if (materialNames.has(name))
        fail('/materials', 'Ambiguous material name across libraries.');
      if (materials.length >= 16)
        fail('/materials', 'Combined material count exceeds budget.');
      materialNames.add(name);
      const texture =
        material.baseColorTexture === null
          ? null
          : resolve(dependency.path, material.baseColorTexture);
      if (texture) {
        if (!/\.(?:png|jpe?g)$/iu.test(texture.path))
          fail(
            '/dependencies',
            'Only PNG/JPEG base color textures are supported.',
          );
        images.set(texture.path, texture.bytes);
      }
      materials.push({
        ...material,
        library: dependency.path,
        texturePath: texture?.path ?? null,
      });
    }
  }
  for (const part of geometry.parts) {
    if (part.material === null) continue;
    const material = materials.find((item) => item.name === part.material);
    if (!material)
      fail('/materials', `Missing declared material: ${part.material}`);
    if (material!.texturePath && part.uvs.length === 0)
      fail('/materials', `Textured part requires UV coordinates: ${part.name}`);
  }
  const snapshot = [...used].sort().map((path) => ({
    path,
    bytes: files.get(path)!.byteLength,
    sha256: createHash('sha256').update(files.get(path)!).digest('hex'),
  }));
  return {
    format: 'obj' as const,
    geometry,
    materials,
    images,
    limitations,
    requiresConversion: limitations.length > 0,
    snapshot,
    sourceHash: snapshot.find((file) => file.path === sourcePath)!.sha256,
    snapshotHash: createHash('sha256')
      .update(JSON.stringify(snapshot))
      .digest('hex'),
  };
}
