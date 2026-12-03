import { createHash } from 'node:crypto';
import {
  closeSync,
  fstatSync,
  openSync,
  readSync,
  realpathSync,
} from 'node:fs';
import { join } from 'node:path';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { planGltfImport } from './model-gltf-import-plan.ts';
import { buildImportedGeometry } from './model-import-geometry.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { assertGameSdkProject } from '../compiler/game-sdk-contract.ts';
import { NATIVE_RESOURCE_LIMITS } from '../compiler/native-resource-catalog.ts';
import { resolveNativePreviewResource } from '../compiler/native-preview-resource.ts';

export type ModelResourcePreviewInput = {
  kind: 'resource-preview';
  projectRoot: string;
  resourceId: string;
  expectedArtifactHash: string;
  requestId: string;
  inspectorExecutable: string;
};

/** Private, read-only worker data. GPU buffers remain derived, never authoring handles. */
export function buildModelResourcePreview(input: ModelResourcePreviewInput) {
  const fail = (message: string): never => {
    throw new ModelDocumentError(
      'MODEL_RESOURCE_PREVIEW_INVALID',
      '/resource',
      message,
    );
  };
  if (
    !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(input.resourceId) ||
    input.resourceId.length > 4096 ||
    !/^[a-f0-9]{64}$/u.test(input.expectedArtifactHash) ||
    !/^[a-zA-Z0-9_-]{1,128}$/u.test(input.requestId)
  )
    fail('Invalid resource identity, hash or request.');
  const root = realpathSync(input.projectRoot);
  const sourceReads = { files: 0, bytes: 0, artifactBytes: 0 };
  const read = (path: string, maximum: number) => {
    assertModelTransactionPaths(root, [path]);
    const fd = openSync(join(root, path), 'r');
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile() || stat.size <= 0 || stat.size > maximum)
        fail('Resource file size budget.');
      const buffer = Buffer.alloc(stat.size + 1);
      let offset = 0;
      while (offset < buffer.length) {
        const count = readSync(
          fd,
          buffer,
          offset,
          buffer.length - offset,
          null,
        );
        if (!count) break;
        offset += count;
      }
      if (offset !== stat.size || fstatSync(fd).size !== stat.size)
        fail('Resource changed while reading.');
      sourceReads.files++;
      sourceReads.bytes += offset;
      return buffer.subarray(0, offset);
    } finally {
      closeSync(fd);
    }
  };
  assertGameSdkProject(root);
  const selected = resolveNativePreviewResource(
    root,
    input.resourceId,
    input.expectedArtifactHash,
    read,
  ).resource;
  if (
    !selected ||
    (selected.derivedHash ?? selected.sourceHash) !== input.expectedArtifactHash ||
    !selected.projectPath.toLowerCase().endsWith('.glb')
  )
    return fail('Expected a declared, hash-matched native GLB resource.');
  const path = selected.projectPath;
  const bytes = read(path, NATIVE_RESOURCE_LIMITS.fileBytes);
  sourceReads.artifactBytes = bytes.length;
  if (
    createHash('sha256').update(bytes).digest('hex') !==
    input.expectedArtifactHash
  )
    fail('Artifact hash changed; refresh the resource.');
  process.send?.({ type: 'progress', phase: 'building' });
  const prepared = planGltfImport({
    importId: 'import:resource-preview',
    sourcePath: path,
    files: new Map([[path, bytes]]),
    inspectorExecutable: input.inspectorExecutable,
    normalMaps: true,
    includeSourceVertexIds: true,
  });
  if (!prepared.document)
    return fail('GLB cannot produce a supported static preview.');
  const draw = buildImportedGeometry(input.resourceId, prepared.document!);
  for (const mesh of draw.geometry.meshes) {
    const mapping = prepared.vertexMappings?.find(
      (entry) => entry.partId === mesh.partId,
    )?.mapping;
    if (!mapping) continue;
    if (mapping.vertexIds.length * 3 !== mesh.positions.length)
      fail('Animation vertex mapping changed during geometry preparation.');
    mesh.sourcePartId = mapping.sourcePartId;
    mesh.sourceInstancePartId = mapping.partId;
    mesh.sourceVertexIds = [...mapping.vertexIds];
  }
  const hashes = new Set(draw.textures.map((texture) => texture.imageHash));
  const images = [...hashes].sort().map((sha256) => {
    const image = prepared.imageSources.find(
      (image) => image.sha256 === sha256,
    );
    if (!image) return fail('Verified embedded texture missing.');
    return {
      sha256,
      mimeType: image.mimeType,
      width: image.width,
      height: image.height,
      decodedBytes: image.decodedBytes,
      hasTransparency: image.hasTransparency,
      bytes: new Uint8Array(image.bytes),
    };
  });
  return {
    kind: 'resource-preview' as const,
    requestId: input.requestId,
    resourceId: input.resourceId,
    artifactHash: input.expectedArtifactHash,
    sourceReads,
    path,
    preview: { draw, images },
  };
}
