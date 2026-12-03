import type {
  SharedAssetOperation,
  SharedAssetOperationResults,
  SharedAssetWorkerInput,
} from '../contracts/library-operations.ts';
import type { AssetCandidateModelPreviewInput, buildAssetCandidateModelPreview } from './asset-candidate-preview.ts';
import type { AuthoringDocumentReadInput, readAuthoringDocument } from './authoring-document-read.ts';
import { authoringDocumentReadProfile } from './authoring-document-read.ts';
import { admitAnimationInspection, selectChangeSetPreviewProfile, selectInstalledAuthoringProfile } from '../workspace/changesets/preview-capacity.ts';
import {
  startPreviewProcess,
  type PreviewProcessOptions,
} from '../runtime-host/adapters/preview-process.ts';

export function startSharedAssetOperation<K extends SharedAssetOperation>(
  input: SharedAssetWorkerInput & { operation: K },
  options: PreviewProcessOptions = {},
) {
  return startImportWorker<{
    kind: 'shared-assets';
    requestId: string;
    value: SharedAssetOperationResults[K];
  }>(
    input,
    { ...options, timeoutMs: 60000, cooperativeCancel: true },
    /^[a-zA-Z0-9_-]{1,128}$/.test(input.requestId) &&
      isAbsolute(input.libraryRoot) &&
      (input.projectRoot === undefined || isAbsolute(input.projectRoot)) &&
      isAbsolute(input.inspectorExecutable),
    (reply) =>
      reply?.kind === 'shared-assets' && reply.requestId === input.requestId,
  );
}

import type {
  buildAnimationResourcePreview,
  AnimationResourcePreviewInput,
} from '../animation/animation-resource-preview.ts';
import { mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { ProjectError } from '../contracts/project.ts';
import {
  AnimationSourceError,
  type AnimationDiagnostic,
} from '../contracts/animation-source.ts';
import type {
  ModelResourcePreviewInput,
  buildModelResourcePreview,
} from './model-resource-preview.ts';
import type {
  AnimationApprovalInput,
  buildAnimationApproval,
  AnimationImportInspectionInput,
  buildAnimationImportInspection,
  ModelResourceQueryInput,
  buildModelResourceQuery,
  ImportPreviewInput,
  ImportInspectionInput,
  buildImportPreview,
  buildImportInspection,
  SelectedImportInspectionInput,
  buildSelectedImportInspection,
  StagedImportInspectionInput,
  buildStagedImportInspection,
  ImportReimportInput,
  buildImportReimport,
} from './model-import-preview-worker.ts';

import type {
  ModelObservationPrepareInput,
  prepareModelObservation,
} from './model-observation-prepare.ts';

type Result = ReturnType<typeof buildImportPreview>;

export function startAuthoringDocumentRead(input: AuthoringDocumentReadInput, options: WorkerOptions = {}) {
  return startImportWorker<ReturnType<typeof readAuthoringDocument>>(input, options,
    /^[a-zA-Z0-9_-]{1,128}$/u.test(input.requestId) && isAbsolute(input.projectRoot) && typeof input.path === 'string',
    reply => reply?.kind === input.kind && reply.requestId === input.requestId && reply.path === input.path);
}

export function startAnimationResourcePreview(
  input: AnimationResourcePreviewInput,
  options: WorkerOptions = {},
) {
  return startImportWorker<ReturnType<typeof buildAnimationResourcePreview>>(
    input,
    options,
    typeof input.requestId === 'string' &&
      /^[a-zA-Z0-9_-]{1,128}$/.test(input.requestId) &&
      /^[a-f0-9]{64}$/.test(input.expectedArtifactHash) &&
      /^[a-f0-9]{64}$/.test(input.expectedSourceHash),
    (reply) =>
      reply?.kind === 'animation-resource-preview' &&
      reply.requestId === input.requestId &&
      reply.resourceId === input.resourceId &&
      reply.artifactHash === input.expectedArtifactHash &&
      reply.sourceHash === input.expectedSourceHash,
  );
}

export function startAnimationApproval(
  input: AnimationApprovalInput,
  options: WorkerOptions = {},
) {
  const previewDirectory = mkdtempSync(
    join(tmpdir(), 'aigame-animation-approval-'),
  );
  const task = startImportWorker<ReturnType<typeof buildAnimationApproval>>(
    { ...input, previewDirectory },
    options,
    /^[a-zA-Z0-9_-]{1,128}$/.test(input.requestId),
    (reply) =>
      reply?.kind === 'animation-approval' &&
      reply.requestId === input.requestId &&
      reply.prepared?.changeId === input.changeId &&
      reply.prepared.proposalHash === input.expectedProposalHash,
  );
  const result = task.result.finally(() =>
      rm(previewDirectory, {
        recursive: true,
        force: true,
        maxRetries: 3,
        retryDelay: 50,
      }),
    );
  return { cancel: task.cancel, result, closed: result.then(() => {}, () => {}) };
}
export function startAnimationImportInspection(
  input: AnimationImportInspectionInput,
  options: WorkerOptions = {},
) {
  return startImportWorker<ReturnType<typeof buildAnimationImportInspection>>(
    input,
    options,
    typeof input.requestId === 'string' &&
      /^[a-zA-Z0-9_-]{1,128}$/.test(input.requestId),
    (reply) =>
      reply?.kind === 'animation-inspect' &&
      reply.mode === (input.mode ?? 'inspect') &&
      reply.requestId === input.requestId,
  );
}

export function startModelObservationPrepare(
  input: ModelObservationPrepareInput,
  options: WorkerOptions = {},
) {
  return startImportWorker<ReturnType<typeof prepareModelObservation>>(
    input,
    options,
    /^[a-zA-Z0-9_-]{1,128}$/.test(input.requestId) &&
      /^[a-f0-9]{64}$/.test(input.expectedSourceHash),
    (reply) =>
      reply?.kind === 'observation-prepare' &&
      reply.requestId === input.requestId &&
      reply.sourceHash === input.expectedSourceHash &&
      reply.path === input.path,
  );
}
type InspectionResult = ReturnType<typeof buildImportInspection>;
type WorkerOptions = PreviewProcessOptions & { workerUrl?: URL };
let active = 0;
export const importedPreviewProcessCount = () => active;

/** Candidate reads share imported-model admission, worker lifetime and cancellation. */
export function startAssetCandidateModelPreview(input: AssetCandidateModelPreviewInput, options: WorkerOptions = {}) {
  return startImportWorker<ReturnType<typeof buildAssetCandidateModelPreview>>(
    input, options,
    /^[a-zA-Z0-9_-]{1,128}$/u.test(input.requestId) && /^[a-f0-9]{64}$/u.test(input.expectedSha256),
    reply => reply?.kind === 'asset-candidate-model-preview' && reply.requestId === input.requestId && reply.jobId === input.jobId && reply.candidateId === input.candidateId && reply.sha256 === input.expectedSha256,
  );
}

export function startImportedReimport(
  input: ImportReimportInput,
  options: WorkerOptions = {},
) {
  return startImportWorker<ReturnType<typeof buildImportReimport>>(
    input,
    options,
    /^[a-zA-Z0-9_-]{1,128}$/u.test(input.requestId) &&
      typeof input.source?.importId === 'string' &&
      input.source.importId.length <= 4096 &&
      /^[a-f0-9]{64}$/u.test(input.source.expectedDescriptorHash),
    (reply) =>
      reply?.kind === 'reimport' &&
      reply.requestId === input.requestId &&
      reply.importId === input.source.importId &&
      reply.expectedDescriptorHash === input.source.expectedDescriptorHash,
  );
}

export function startModelResourceQuery(
  input: ModelResourceQueryInput,
  options: WorkerOptions = {},
) {
  return startImportWorker<ReturnType<typeof buildModelResourceQuery>>(
    input,
    options,
    /^[a-zA-Z0-9_-]{1,128}$/u.test(input.requestId) &&
      typeof input.path === 'string' &&
      input.path.length <= 4096 &&
      typeof input.resourceId === 'string' &&
      input.resourceId.length <= 4096,
    (reply) =>
      reply?.kind === 'resource-query' &&
      reply.requestId === input.requestId &&
      reply.path === input.path &&
      reply.resourceId === input.resourceId,
  );
}

export function startModelResourcePreview(
  input: ModelResourcePreviewInput,
  options: WorkerOptions = {},
) {
  return startImportWorker<ReturnType<typeof buildModelResourcePreview>>(
    input,
    options,
    /^[a-f0-9]{64}$/u.test(input.expectedArtifactHash) &&
      /^[a-zA-Z0-9_-]{1,128}$/u.test(input.requestId),
    (reply) =>
      reply?.kind === 'resource-preview' &&
      reply.requestId === input.requestId &&
      reply.resourceId === input.resourceId &&
      reply.artifactHash === input.expectedArtifactHash,
  );
}

/** Trusted private worker entry; no credentials inherited and no source writes. */
export function startImportedPreview(
  input: ImportPreviewInput,
  options: WorkerOptions = {},
): { result: Promise<Result>; cancel: () => void } {
  return startImportWorker<Result>(
    input,
    options,
    /^[a-f0-9]{64}$/u.test(input.expectedDescriptorHash),
    (reply) =>
      reply?.descriptorHash === input.expectedDescriptorHash &&
      reply.importId === input.importId,
  );
}

/** Inspect only explicitly selected project files, sharing the same worker budget. */
export function startImportedInspection(
  input: ImportInspectionInput,
  options: WorkerOptions = {},
) {
  return startImportWorker<InspectionResult>(
    input,
    options,
    typeof input.requestId === 'string' &&
      /^[a-zA-Z0-9_-]{1,128}$/u.test(input.requestId),
    (reply) =>
      reply?.kind === 'inspection' && reply.requestId === input.requestId,
  );
}

/** Host-only: selectedFile comes from an explicit file selection, not renderer tool arguments. */
export function startSelectedImportInspection(
  input: SelectedImportInspectionInput,
  options: WorkerOptions = {},
) {
  return startImportWorker<ReturnType<typeof buildSelectedImportInspection>>(
    input,
    options,
    typeof input.requestId === 'string' &&
      /^[a-zA-Z0-9_-]{1,128}$/u.test(input.requestId) &&
      [input.importId, input.modelId, input.resourceId].every(
        (id) =>
          typeof id === 'string' &&
          id.length <= 4096 &&
          /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(id),
      ),
    (reply) =>
      reply?.kind === 'selected-inspection' &&
      reply.requestId === input.requestId &&
      reply.importId === input.importId,
  );
}

/** Trusted host supplies both paths; never accept these as renderer arguments. */
export function startStagedImportInspection(
  input: StagedImportInspectionInput,
  options: WorkerOptions = {},
) {
  return startImportWorker<ReturnType<typeof buildStagedImportInspection>>(
    input,
    options,
    typeof input.projectRoot === 'string' &&
      isAbsolute(input.projectRoot) &&
      typeof input.selectedFile === 'string' &&
      isAbsolute(input.selectedFile) &&
      typeof input.requestId === 'string' &&
      /^[a-zA-Z0-9_-]{1,128}$/u.test(input.requestId) &&
      [input.importId, input.modelId, input.resourceId].every(
        (id) =>
          typeof id === 'string' &&
          id.length <= 4096 &&
          /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(id),
      ),
    (reply) =>
      reply?.kind === 'staged-inspection' &&
      reply.requestId === input.requestId &&
      reply.importId === input.importId,
  );
}
function startImportWorker<T>(
  input:
    | AuthoringDocumentReadInput
    | SharedAssetWorkerInput
    | AssetCandidateModelPreviewInput
    | AnimationApprovalInput
    | AnimationResourcePreviewInput
    | AnimationImportInspectionInput
    | ModelResourceQueryInput
    | ModelObservationPrepareInput
    | ImportReimportInput
    | ImportPreviewInput
    | ModelResourcePreviewInput
    | ImportInspectionInput
    | StagedImportInspectionInput
    | SelectedImportInspectionInput,
  options: WorkerOptions,
  validInput: boolean,
  matches: (reply: T) => boolean,
): { result: Promise<T>; closed: Promise<void>; cancel: () => void } {
  const error = (suffix: string, message: string) =>
    new ModelDocumentError(
      'MODEL_IMPORT_PREVIEW_' + suffix,
      '/preview',
      message,
    );
  if (options.signal?.aborted)
    return {
      result: Promise.reject<T>(
        error('CANCELLED', 'Preview cancelled before start.'),
      ),
      closed: Promise.resolve(),
      cancel() {},
    };
  if (active >= 2)
    return {
      result: Promise.reject<T>(
        error('BUSY', 'Two preview processes are already active.'),
      ),
      closed: Promise.resolve(),
      cancel() {},
    };
  // Reserve the existing two-worker bound before asynchronous source admission.
  active++;
  const cancellation = new AbortController();
  let task: ReturnType<typeof startPreviewProcess<T>> | undefined;
  const cancel = () => { cancellation.abort(); task?.cancel(); };
  options.signal?.addEventListener('abort', cancel, { once: true });
  const result = Promise.resolve().then(async () => {
    cancellation.signal.throwIfAborted();
    let profile = options.processProfile ?? 'ordinary/1';
    if (validInput && 'kind' in input && input.kind === 'animation-inspect') {
      const admitted = await admitAnimationInspection(input.projectRoot, input.source, cancellation.signal);
      profile = admitted.profile; input = { ...input, source: admitted.source };
    } else if (validInput && 'kind' in input && input.kind === 'animation-approval') {
      profile = await selectChangeSetPreviewProfile(input, cancellation.signal);
    } else if (validInput && 'kind' in input && input.kind === 'authoring-document-read' && input.path.endsWith('.model.json')) {
      // Saving an editable recipe legitimately makes its published mesh stale.
      // Opening it must depend on the requested source, not published resource hashes.
      profile = await authoringDocumentReadProfile(input);
    } else if (validInput && 'projectRoot' in input && typeof input.projectRoot === 'string' &&
      'kind' in input && ['authoring-document-read', 'animation-resource-preview', 'resource-query', 'resource-preview', 'observation-prepare'].includes(input.kind)) {
      profile = await selectInstalledAuthoringProfile(input.projectRoot, cancellation.signal);
    }
    cancellation.signal.throwIfAborted();
    task = startPreviewProcess<T>(input, {
    ...options,
    signal: cancellation.signal,
    processProfile: profile,
    workerUrl:
      options.workerUrl ??
      (import.meta.url.endsWith('.ts')
        ? new URL('./model-import-preview-worker.ts', import.meta.url)
        : new URL('../import-preview-worker/worker.js', import.meta.url)),
    validInput,
    matches,
    error,
    decodeError(message) {
      const reply = message as {
        projectError?: { code: string; message: string; details?: unknown };
        animationDiagnostics?: AnimationDiagnostic[];
        diagnostic?: { code: string; path: string; message: string };
      };
      if (
        typeof reply.projectError?.code === 'string' &&
        typeof reply.projectError.message === 'string'
      )
        return new ProjectError(
          reply.projectError.code,
          reply.projectError.message,
          reply.projectError.details,
        );
      if (
        Array.isArray(reply.animationDiagnostics) &&
        reply.animationDiagnostics.length &&
        reply.animationDiagnostics.every(
          (d) =>
            d &&
            typeof d.code === 'string' &&
            typeof d.path === 'string' &&
            typeof d.message === 'string',
        )
      )
        return new AnimationSourceError(reply.animationDiagnostics);
      if (
        typeof reply.diagnostic?.code === 'string' &&
        typeof reply.diagnostic.message === 'string'
      )
        return new ModelDocumentError(
          reply.diagnostic.code,
          reply.diagnostic.path,
          reply.diagnostic.message,
        );
      return undefined;
    },
  });
    return task.result;
  }).catch(reason => { throw cancellation.signal.aborted ? error('CANCELLED', 'Preview cancelled.') : reason; })
    .finally(async () => {
      try { await task?.closed; }
      finally { active--; options.signal?.removeEventListener('abort', cancel); }
    });
  return { cancel, result, closed: result.then(() => {}, () => {}) };
}
