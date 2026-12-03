import { StudioChangeSetService } from './index.ts';
import { StudioCommandRegistry } from '../studio-command-registry.ts';
import { ProjectError } from '../../contracts/project.ts';
import { ModelDocumentError } from '../../contracts/model-error.ts';
import { AnimationSourceError } from '../../contracts/animation-source.ts';
import type {
  ChangeSetPreviewInput,
  ChangeSetApprovalInput,
  ChangeSetFileReviewWorkerInput,
  ChangeSetResourceBytesInput,
  ChangeSetResourceModelImagesInput,
  ChangeSetResourceModelGeometryInput,
} from './preview-protocol.ts';
import { extractChangeSetModelImages, buildChangeSetModelGeometry } from './resource-model-review.ts';
import { parseChangeSetFileReviewInput } from './file-review-input.ts';
import { changeSetResourceMime } from '../../contracts/changeset-resource-review.ts';
import { markPreviewWorkerModulesReady, beginPreviewWorkerHandler, finishPreviewWorkerHandler } from '../../runtime-host/adapters/preview-worker-cost.ts';
export function buildChangeSetPreview(input: ChangeSetPreviewInput & { uiFontPath?: string }) {
  const registry = new StudioCommandRegistry({
    projectRoot: input.projectRoot,
    kernelCliPath: input.kernelCliPath,
    playerExecutablePath: input.inspectorExecutable,
    uiFontPath: input.uiFontPath,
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
      kind: 'changeset-preview' as const,
      requestId: input.requestId,
      proposal: service.prepareProposal(input.proposal, input.inverse === true),
    };
  } finally {
    registry.dispose();
  }
}

export function buildChangeSetFileReview(
  input: ChangeSetFileReviewWorkerInput,
) {
  process.send?.({ type: 'progress', phase: 'reading' });
  const args = parseChangeSetFileReviewInput(input.review);
  const registry = new StudioCommandRegistry({
    projectRoot: input.projectRoot,
    kernelCliPath: input.kernelCliPath,
    playerExecutablePath: input.inspectorExecutable,
  });
  try {
    const service = new StudioChangeSetService({
      projectRoot: input.projectRoot,
      kernelCliPath: input.kernelCliPath,
      previewDirectory: input.previewDirectory,
      registry,
    });
    const before = service.readCompleteReviewFile({ ...args, side: 'before' });
    const after = service.readCompleteReviewFile({ ...args, side: 'after' });
    if (before.nextOffset !== null || after.nextOffset !== null)
      throw new ProjectError(
        'CHANGESET_REVIEW_INCOMPLETE',
        'Complete file evidence is unavailable.',
      );
    return {
      kind: 'changeset-file-review' as const,
      requestId: input.requestId,
      review: { ...args, before, after },
    };
  } finally {
    registry.dispose();
  }
}

export function buildChangeSetApproval(input: ChangeSetApprovalInput & { uiFontPath?: string }) {
  const registry = new StudioCommandRegistry({
    projectRoot: input.projectRoot,
    kernelCliPath: input.kernelCliPath,
    playerExecutablePath: input.inspectorExecutable,
    uiFontPath: input.uiFontPath,
  });
  try {
    process.send?.({ type: 'progress', phase: 'building' });
    const service = new StudioChangeSetService({
      projectRoot: input.projectRoot, kernelCliPath: input.kernelCliPath,
      previewDirectory: input.previewDirectory, registry,
    });
    return { kind: 'changeset-approval' as const, requestId: input.requestId,
      prepared: service.prepareOrdinaryApproval(input.changeId, input.expectedProposalHash, input.selectedOperationIds) };
  } finally { registry.dispose(); }
}

export function buildChangeSetResourceBytes(
  input: ChangeSetResourceBytesInput,
) {
  process.send?.({ type: 'progress', phase: 'reading' });
  const args = parseChangeSetFileReviewInput(input.review);
  if (!changeSetResourceMime(args.path))
    throw new ProjectError(
      'CHANGESET_REVIEW_BINARY',
      'No supported resource decoder for this path.',
    );
  const registry = new StudioCommandRegistry({
    projectRoot: input.projectRoot,
    kernelCliPath: input.kernelCliPath,
    playerExecutablePath: input.inspectorExecutable,
  });
  try {
    const changes = new StudioChangeSetService({
      projectRoot: input.projectRoot,
      kernelCliPath: input.kernelCliPath,
      previewDirectory: input.previewDirectory,
      registry,
    });
    const side = <S extends 'before' | 'after'>(side: S) => {
      const page = changes.readCompleteReviewBytes({ ...args, side });
      if (page.bytes && page.bytes.length > 32 * 1024 * 1024)
        throw new ProjectError(
          'CHANGESET_REVIEW_BINARY_SIZE',
          'Resource exceeds selected-file review budget.',
        );
      return { side, fileHash: page.fileHash, bytes: page.bytes };
    };
    return {
      kind: 'changeset-resource-bytes' as const,
      requestId: input.requestId,
      review: { ...args, before: side('before'), after: side('after') },
    };
  } finally {
    registry.dispose();
  }
}

export function buildChangeSetResourceModel(input: ChangeSetResourceModelImagesInput | ChangeSetResourceModelGeometryInput) {
  const { review } = buildChangeSetResourceBytes({ ...input, kind: 'changeset-resource-bytes' });
  process.send?.({ type: 'progress', phase: 'building' });
  if (input.kind === 'changeset-resource-model-images')
    return { kind: input.kind, requestId: input.requestId, review: extractChangeSetModelImages(review) };
  return { kind: input.kind, requestId: input.requestId, review: buildChangeSetModelGeometry(review, input.evidence) };
}

process.once(
  'message',
  (
    input: (
      | ChangeSetPreviewInput
      | ChangeSetApprovalInput
      | ChangeSetFileReviewWorkerInput
      | ChangeSetResourceBytesInput
      | ChangeSetResourceModelImagesInput
      | ChangeSetResourceModelGeometryInput
    ) & { uiFontPath?: string },
  ) => {
    beginPreviewWorkerHandler();
    let response;
    try {
      if (
        input.kind !== 'changeset-preview' &&
        input.kind !== 'changeset-approval' &&
        input.kind !== 'changeset-file-review' &&
        input.kind !== 'changeset-resource-bytes' &&
        input.kind !== 'changeset-resource-model-images' &&
        input.kind !== 'changeset-resource-model-geometry'
      )
        throw new ProjectError(
          'CHANGESET_PREVIEW_INPUT',
          'Invalid proposal worker operation.',
        );
      response = {
        type: 'result',
        result:
          input.kind === 'changeset-approval'
            ? buildChangeSetApproval(input)
            : input.kind === 'changeset-resource-model-images' || input.kind === 'changeset-resource-model-geometry'
            ? buildChangeSetResourceModel(input)
            : input.kind === 'changeset-resource-bytes'
            ? buildChangeSetResourceBytes(input)
            : input.kind === 'changeset-file-review'
              ? buildChangeSetFileReview(input)
              : buildChangeSetPreview(input),
      };
    } catch (error) {
      const diagnostic =
        error instanceof ModelDocumentError ? error.diagnostic : undefined;
      const diagnostics =
        error instanceof AnimationSourceError ? error.diagnostics : undefined;
      response = {
        type: 'error',
        projectError: {
          code:
            error instanceof ProjectError
              ? error.code
              : (diagnostic?.code ??
                diagnostics?.[0]?.code ??
                'CHANGESET_PREVIEW_FAILED'),
          message: error instanceof Error ? error.message : String(error),
          details:
            error instanceof ProjectError
              ? error.details
              : (diagnostic ?? diagnostics),
        },
      };
    }
    const workerCost = finishPreviewWorkerHandler(input?.requestId, response.type === 'result');
    process.send?.(workerCost ? { ...response, workerCost } : response, () => process.disconnect());
  },
);
markPreviewWorkerModulesReady();
