import type { ChangeSetPreviewInput } from '../workspace/changesets/preview-protocol.ts';
import { readAuthoringDocument, type AuthoringDocumentReadInput } from './authoring-document-read.ts';
import { buildAnimationResourcePreview, type AnimationResourcePreviewInput } from '../animation/animation-resource-preview.ts';
import { StudioChangeSetService } from '../workspace/changesets/index.ts';
import { StudioCommandRegistry } from '../workspace/studio-command-registry.ts';
import { createHash } from 'node:crypto';
import { AnimationImportService } from '../animation/animation-import-service.ts';
import { ModelImportService } from './model-import-service.ts';
import { ModelImportResourceService } from './model-import-resource-service.ts';
import { buildImportedGeometry } from './model-import-geometry.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { collectSelectedModelSource } from './model-source-selection.ts';
import { planGltfImport } from './model-gltf-import-plan.ts';
import { ModelInputStore } from './model-input-store.ts';
import { prepareModelObservation, type ModelObservationPrepareInput } from './model-observation-prepare.ts';
import { buildModelResourcePreview, type ModelResourcePreviewInput } from './model-resource-preview.ts';
import { buildAssetCandidateModelPreview, type AssetCandidateModelPreviewInput } from './asset-candidate-preview.ts';

export type AnimationApprovalInput = Omit<
  ChangeSetPreviewInput,
  'kind' | 'proposal'
> & {
  kind: 'animation-approval';
  changeId: string;
  expectedProposalHash: string;
  selectedOperationIds?: string[];
};
export function buildAnimationApproval(input: AnimationApprovalInput) {
  const registry = new StudioCommandRegistry({
    projectRoot: input.projectRoot,
    kernelCliPath: input.kernelCliPath,
    playerExecutablePath: input.inspectorExecutable,
  });
  try {
    process.send?.({ type: 'progress', phase: 'building' });
    const service = new StudioChangeSetService({
      projectRoot: input.projectRoot,
      kernelCliPath: input.kernelCliPath,
      previewDirectory: input.previewDirectory,
      registry,
    });
    return {
      kind: 'animation-approval' as const,
      requestId: input.requestId,
      prepared: service.prepareAnimationApproval(
        input.changeId,
        input.expectedProposalHash,
        input.selectedOperationIds,
      ),
    };
  } finally {
    registry.dispose();
  }
}
export type AnimationImportInspectionInput = {
  kind: 'animation-inspect';
  mode?: 'inspect' | 'reimport';
  projectRoot: string;
  inspectorExecutable: string;
  requestId: string;
  source: Record<string, unknown>;
};
export function buildAnimationImportInspection(
  input: AnimationImportInspectionInput,
) {
  process.send?.({ type: 'progress', phase: 'reading' });
  const guards = new Map<
    string,
    { path: string; bytes: number | null; sha256: string | null }
  >();
  let total = 0;
  const onRead = (path: string, bytes: Buffer | null) => {
    const guard = {
      path,
      bytes: bytes?.length ?? null,
      sha256: bytes ? createHash('sha256').update(bytes).digest('hex') : null,
    };
    const previous = guards.get(path);
    if (previous && previous.sha256 !== guard.sha256)
      throw new ModelDocumentError(
        'ANIMATION_IMPORT_STALE',
        path,
        'Dependency changed during preview.',
      );
    if (!previous) {
      total += bytes?.length ?? 0;
      if (guards.size >= 263 || total > 264 * 1024 * 1024)
        throw new ModelDocumentError(
          'ANIMATION_IMPORT_BUDGET',
          path,
          'Preview dependency budget exceeded.',
        );
      guards.set(path, guard);
    }
  };
  const service = new AnimationImportService(
    input.projectRoot,
    input.inspectorExecutable,
    input.mode === 'reimport' ? onRead : undefined,
  );
  process.send?.({ type: 'progress', phase: 'building' });
  if (input.mode === 'reimport') {
    const data = service.previewReimport(input.source);
    return {
      kind: 'animation-inspect' as const,
      mode: 'reimport' as const,
      requestId: input.requestId,
      data,
      guards: [...guards.values()],
    };
  }
  const mutation = service.inspect(input.source);
  // Only metadata crosses IPC; candidate GLB/image bytes remain worker-local.
  return {
    kind: 'animation-inspect' as const,
    mode: 'inspect' as const,
    requestId: input.requestId,
    data: mutation.data,
    guards: mutation.before.map((file) => {
      const bytes =
        file.content === null
          ? null
          : Buffer.from(file.content, file.encoding ?? 'utf8');
      return {
        path: file.path,
        bytes: bytes?.length ?? null,
        sha256: bytes ? createHash('sha256').update(bytes).digest('hex') : null,
      };
    }),
  };
}

export type ImportPreviewInput = {
  projectRoot: string;
  importId: string;
  expectedDescriptorHash: string;
  inspectorExecutable: string;
};
export type ModelResourceQueryInput = {
  kind: 'resource-query';
  projectRoot: string;
  inspectorExecutable: string;
  requestId: string;
  path: string;
  resourceId: string;
};
export function buildModelResourceQuery(input: ModelResourceQueryInput) {
  process.send?.({ type: 'progress', phase: 'reading' });
  const receipt = new ModelImportResourceService(
    input.projectRoot,
    input.inspectorExecutable,
  ).queryWithGuards({ path: input.path, resourceId: input.resourceId });
  return {
    kind: 'resource-query' as const,
    requestId: input.requestId,
    path: input.path,
    resourceId: input.resourceId,
    ...receipt,
  };
}
export type ImportInspectionInput = {
  kind: 'inspect';
  projectRoot: string;
  inspectorExecutable: string;
  requestId: string;
  source: Record<string, unknown>;
};
export type ImportReimportInput = {
  kind: 'reimport';
  projectRoot: string;
  inputProjectRoot?: string;
  inspectorExecutable: string;
  requestId: string;
  source: Record<string, unknown> & {
    importId: string;
    expectedDescriptorHash: string;
  };
};
export function buildImportReimport(input: ImportReimportInput) {
  process.send?.({ type: 'progress', phase: 'reading' });
  const service = new ModelImportService(
    input.projectRoot,
    input.inspectorExecutable,
    input.inputProjectRoot ?? input.projectRoot,
  );
  const { document, imageSources, ...result } = service.reimportPreviewData(
    input.source,
  );
  process.send?.({ type: 'progress', phase: 'building' });
  return {
    ...result,
    kind: 'reimport' as const,
    requestId: input.requestId,
    nodes: document?.nodes ?? [],
    materials: document?.materials ?? [],
    preview: document
      ? previewPayload(result.modelId, document, imageSources)
      : null,
  };
}
export type SelectedImportInspectionInput = {
  kind: 'selected-inspect';
  selectedFile: string;
  inspectorExecutable: string;
  requestId: string;
  importId: string;
  modelId: string;
  resourceId: string;
  missingNormals?: 'reject' | 'generate-flat';
  objSettings?: { metersPerUnit: number; upAxis: 'Y' | 'Z' };
  materialPolicy?: 'strict' | 'base-color-only';
};
export type StagedImportInspectionInput = Omit<
  SelectedImportInspectionInput,
  'kind'
> & {
  kind: 'staged-inspect';
  projectRoot: string;
};
/** Host-selected input only. Source bytes stay inside the worker/local cache. */
export function buildStagedImportInspection(
  input: StagedImportInspectionInput,
) {
  const { sourceSnapshot, ...inspection } = buildSelectedImportInspection({
    ...input,
    kind: 'selected-inspect',
  });
  // Unsupported input can be inspected, but is not a usable staged import.
  const staged = inspection.preview
    ? new ModelInputStore(input.projectRoot).put(sourceSnapshot)
    : null;
  return {
    ...inspection,
    kind: 'staged-inspection' as const,
    sourceRef: staged?.sourceRef ?? null,
  };
}
function previewPayload(
  modelId: string,
  document: NonNullable<
    ReturnType<ModelImportService['inspectionData']>['document']
  >,
  imageSources: ReturnType<
    ModelImportService['inspectionData']
  >['imageSources'],
) {
  const draw = buildImportedGeometry(modelId, document);
  const hashes = new Set(draw.textures.map((texture) => texture.imageHash));
  const images = [...hashes].sort().map((sha256) => {
    const source = imageSources.find((image) => image.sha256 === sha256);
    if (!source)
      throw new ModelDocumentError(
        'MODEL_IMPORT_PREVIEW_IMAGE_MISSING',
        '/images',
        'A referenced texture is absent from the verified source snapshot.',
      );
    return {
      sha256,
      mimeType: source.mimeType,
      width: source.width,
      height: source.height,
      decodedBytes: source.decodedBytes,
      hasTransparency: source.hasTransparency,
      bytes: new Uint8Array(source.bytes),
    };
  });
  return { draw, images };
}
export function buildImportInspection(input: ImportInspectionInput) {
  const service = new ModelImportService(
    input.projectRoot,
    input.inspectorExecutable,
  );
  process.send?.({ type: 'progress', phase: 'reading' });
  const { imageSources, document, ...inspection } = service.inspectionData(
    input.source,
  );
  process.send?.({ type: 'progress', phase: 'building' });
  return {
    kind: 'inspection' as const,
    requestId: input.requestId,
    ...inspection,
    nodes: document?.nodes ?? [],
    materials: document?.materials ?? [],
    preview: document
      ? previewPayload(inspection.modelId, document, imageSources)
      : null,
  };
}
export function buildImportPreview(input: ImportPreviewInput) {
  const service = new ModelImportService(
    input.projectRoot,
    input.inspectorExecutable,
  );
  process.send?.({ type: 'progress', phase: 'reading' });
  const model = service.previewData({
    importId: input.importId,
    expectedDescriptorHash: input.expectedDescriptorHash,
  });
  process.send?.({ type: 'progress', phase: 'building' });
  return {
    importId: input.importId,
    descriptorHash: model.descriptorHash,
    modelId: model.modelId,
    nodes: model.document.nodes,
    materials: model.document.materials,
    ...previewPayload(model.modelId, model.document, model.imageSources),
  };
}
export function buildSelectedImportInspection(
  input: SelectedImportInspectionInput,
) {
  process.send?.({ type: 'progress', phase: 'reading' });
  const snapshot = collectSelectedModelSource(input.selectedFile);
  process.send?.({ type: 'progress', phase: 'building' });
  const prepared = planGltfImport({
    inspectSurface: true,
    importId: input.importId,
    sourcePath: snapshot.sourcePath,
    files: snapshot.files,
    inspectorExecutable: input.inspectorExecutable,
    missingNormals: input.missingNormals,
    objSettings: input.objSettings,
    materialPolicy: input.materialPolicy,
  });
  return {
    kind: 'selected-inspection' as const,
    requestId: input.requestId,
    importId: input.importId,
    modelId: input.modelId,
    resourceId: input.resourceId,
    report: prepared.report,
    surface: prepared.surface,
    identity: prepared.identity,
    status: prepared.document ? 'preview' : 'blocked',
    nodes: prepared.document?.nodes ?? [],
    materials: prepared.document?.materials ?? [],
    preview: prepared.document
      ? previewPayload(input.modelId, prepared.document, prepared.imageSources)
      : null,
    // Private host payload for immutable staging; never expose these bytes via ordinary queries.
    sourceSnapshot: {
      sourcePath: snapshot.sourcePath,
      files: snapshot.dependencies.map((file) => ({
        ...file,
        content: new Uint8Array(snapshot.files.get(file.path)!),
      })),
    },
  };
}

export type ImportWorkerInput = | AuthoringDocumentReadInput | AnimationApprovalInput
      | AssetCandidateModelPreviewInput
      | AnimationResourcePreviewInput
      | AnimationImportInspectionInput
      | ImportPreviewInput
      | ModelObservationPrepareInput
      | ImportReimportInput
      | ModelResourceQueryInput
      | ImportInspectionInput
      | ModelResourcePreviewInput
      | StagedImportInspectionInput
      | SelectedImportInspectionInput;
export function buildImportWorkerRequest(input:ImportWorkerInput){return 'kind' in input && input.kind === 'authoring-document-read'
            ? readAuthoringDocument(input)
            : 'kind' in input && input.kind === 'asset-candidate-model-preview'
            ? buildAssetCandidateModelPreview(input)
            : 'kind' in input && input.kind === 'animation-approval'
            ? buildAnimationApproval(input)
            : 'kind' in input && input.kind === 'animation-resource-preview'
              ? buildAnimationResourcePreview(input)
              : 'kind' in input && input.kind === 'animation-inspect'
                ? buildAnimationImportInspection(input)
                : 'kind' in input && input.kind === 'observation-prepare'
                  ? prepareModelObservation(input)
                  : 'kind' in input && input.kind === 'reimport'
                    ? buildImportReimport(input)
                    : 'kind' in input && input.kind === 'resource-query'
                      ? buildModelResourceQuery(input)
                      : 'kind' in input && input.kind === 'resource-preview'
                        ? buildModelResourcePreview(input)
                        : 'kind' in input && input.kind === 'staged-inspect'
                          ? buildStagedImportInspection(input)
                          : 'kind' in input && input.kind === 'selected-inspect'
                            ? buildSelectedImportInspection(input)
                            : 'kind' in input && input.kind === 'inspect'
                              ? buildImportInspection(input)
                              : buildImportPreview(input as ImportPreviewInput);}
