import { createHash } from 'node:crypto';
import { ProjectError } from '../../contracts/project.ts';
import { reviewedSourcePath } from '../../contracts/project-trash.ts';
import type { ChangeSetResourceInspection } from '../../contracts/changeset-resource-review.ts';
import type { ChangeSetResourceBytesOutput } from './preview-protocol.ts';
import { resolveGltfSource } from '../../model/model-gltf-source.ts';
import { readStaticGltfImageSources } from '../../model/model-gltf-image.ts';
import { parseInspection } from '../../model/model-image-inspection.ts';
import { planGltfImport } from '../../model/model-gltf-import-plan.ts';
import { buildImportedGeometry } from '../../model/model-import-geometry.ts';
import { isImportedAnimationSourceReviewPath } from '../../contracts/changeset-resource-review.ts';
import { prepareAssetCandidateAnimation } from '../../model/asset-candidate-animation-preview.ts';
import { readGlbContainer } from '../../model/model-glb-container.ts';
import { assertAssetCandidateAnimationBudget } from '../../model/asset-candidate-preview-budget.ts';

type Bytes = ChangeSetResourceBytesOutput['review'];
export type ModelReviewImageEvidence = Extract<ChangeSetResourceInspection, {kind: 'model-image'}>;
export type ModelReviewImageEvidencePair = { before: ModelReviewImageEvidence[]; after: ModelReviewImageEvidence[] };
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
function validate(review: Bytes) {
  if (!reviewedSourcePath(review.path).toLowerCase().endsWith('.glb')) throw new ProjectError('CHANGESET_REVIEW_BINARY', 'Static model review requires GLB.');
  for (const key of ['before', 'after'] as const) {
    const side = review[key];
    if (side.side !== key || (side.bytes === null ? side.fileHash !== null : side.bytes.length > 32 * 1024 * 1024 || sha(side.bytes) !== side.fileHash))
      throw new ProjectError('CHANGESET_REVIEW_STALE', 'Model bytes do not match the selected proposal side.');
  }
}

/** Pure worker phase. Never starts a native decoder or reads an external dependency. */
export function extractChangeSetModelImages(review: Bytes) {
  validate(review);
  const side = (value: Bytes['before'] | Bytes['after']) => {
    if (!value.bytes) return { ...value, images: [], logicalImageCount: 0 };
    const sourcePath = reviewedSourcePath(review.path);
    const source = resolveGltfSource(sourcePath, new Map([[sourcePath, value.bytes]]));
    const images = readStaticGltfImageSources(source.document, source.buffers, source.dependencies);
    const unique = [...new Map(images.map(image => { const sha256 = sha(image.bytes); return [sha256, { bytes: image.bytes, mimeType: image.mimeType, sha256 }] as const; })).values()];
    // Match the existing imported-texture loader's encoded payload bound.
    if (unique.reduce((total, image) => total + image.bytes.byteLength, 0) > 128 * 1024 * 1024)
      throw new ProjectError('CHANGESET_REVIEW_BINARY_SIZE', 'Embedded texture payload exceeds the existing preview budget.');
    return { ...value, images: unique, logicalImageCount: images.length };
  };
  return { ...review, before: side(review.before), after: side(review.after) };
}

/** Pure worker phase over exact snapshots and independently host-decoded images. */
export function buildChangeSetModelGeometry(review: Bytes, evidence: ModelReviewImageEvidencePair) {
  validate(review);
  const side = (value: Bytes['before'] | Bytes['after'], reports: ModelReviewImageEvidence[]) => {
    if (!value.bytes) {
      if (reports.length) throw new ProjectError('CHANGESET_REVIEW_STALE', 'Absent model has image evidence.');
      return { side: value.side, fileHash: null, model: null };
    }
    const inspected = new Map(reports.map(report => [report.sha256, report]));
    const used = new Set<string>();
    const inspectImage: NonNullable<Parameters<typeof planGltfImport>[0]['inspectImage']> = (bytes, mime) => {
        const hash = sha(bytes), report = inspected.get(hash);
        if (!report || report.mimeType !== mime) throw new ProjectError('CHANGESET_REVIEW_STALE', 'Native image evidence is missing or does not match these bytes.');
        used.add(hash);
        return parseInspection(JSON.stringify(report), bytes, mime);
    };
    // The original animation snapshot retains its own authoring admission.
    // Reuse the validated animation preview, never strip skin/clip data to
    // pass the runtime static-GLB decoder or mutate the reviewed bytes.
    const animated = isImportedAnimationSourceReviewPath(review.path)
      ? prepareAssetCandidateAnimation({ bytes: value.bytes, document: readGlbContainer(value.bytes).document, inspectorExecutable: '', inspectImage }) : null;
    const sourcePath = reviewedSourcePath(review.path);
    const prepared = animated ? null : planGltfImport({
      importId: 'import:changeset-review', sourcePath,
      files: new Map([[sourcePath, value.bytes]]), inspectorExecutable: '', normalMaps: true, inspectImage,
    });
    if ((!animated && !prepared?.document) || used.size !== inspected.size)
      throw new ProjectError('CHANGESET_REVIEW_BINARY', 'GLB cannot produce an exact supported static preview.');
    const draw = animated?.draw ?? buildImportedGeometry('model:changeset-review', prepared!.document!);
    const hashes = [...new Set(draw.textures.map(texture => texture.imageHash))].sort();
    const images = hashes.map(hash => {
      const image = (animated?.imageSources ?? prepared!.imageSources).find(image => image.sha256 === hash);
      if (!image) throw new ProjectError('CHANGESET_REVIEW_BINARY', 'Verified embedded image missing.');
      return { sha256: hash, mimeType: image.mimeType, width: image.width, height: image.height, decodedBytes: image.decodedBytes, hasTransparency: image.hasTransparency, bytes: new Uint8Array(image.bytes) };
    });
    const model = { draw, images, ...(animated ? { animation: animated.animation } : {}) };
    assertAssetCandidateAnimationBudget(model);
    return { side: value.side, fileHash: value.fileHash, model };
  };
  return { id: review.id, proposalHash: review.proposalHash, path: review.path, before: side(review.before, evidence.before), after: side(review.after, evidence.after) };
}
