import { randomUUID } from 'node:crypto';
import type { StudioAssetJob } from '../../contracts/commands/asset-jobs.ts';
import type { ExternalArtLocalModel } from '../../contracts/external-art.ts';
import { ProjectError } from '../../contracts/project.ts';

export function externalModelOutputJob(
  input: ExternalArtLocalModel,
): StudioAssetJob {
  if (
    !input ||
    !/^external-art:[a-f0-9-]{36}$/u.test(input.taskId) ||
    !/^[a-z][a-z0-9_-]{0,63}\.glb$/u.test(input.outputName) ||
    !/^[a-f0-9]{64}$/u.test(input.sha256) ||
    !/^[a-f0-9]{64}$/u.test(input.recipeSha256) ||
    !/^[a-f0-9]{64}$/u.test(input.sourceSha256) ||
    !/^[a-f0-9]{64}$/u.test(input.adapterSha256) ||
    !Array.isArray(input.assetLicenses) ||
    !input.assetLicenses.length ||
    input.assetLicenses.length > 32 ||
    input.assetLicenses.some(
      (value) =>
        typeof value !== 'string' || !value.length || value.length > 128,
    ) ||
    !input.toolVersions ||
    [input.toolVersions.blender, input.toolVersions.mpfb].some(
      (value) =>
        typeof value !== 'string' || !value.length || value.length > 128,
    )
  )
    throw new ProjectError(
      'EXTERNAL_ART_OUTPUT_INVALID',
      '本地人物输出身份、版本或摘要无效。',
    );
  const now = new Date().toISOString();
  return {
    id: `asset-job:${randomUUID()}`,
    idempotencyKey: input.taskId,
    completionRunId: null,
    planStepId: null,
    toolCallId: input.taskId,
    executionSource: 'external-art-tool',
    kind: 'threeD',
    requestedKind: 'threeD',
    providerId: 'blender-mpfb',
    credentialRef: null,
    modelId: 'mpfb-character/1',
    endpointClass: 'local',
    parameterSchemaId: 'mpfb-character/1',
    routeSource: 'request-override',
    parameters: {
      recipeSha256: input.recipeSha256,
      blenderVersion: input.toolVersions.blender,
      mpfbVersion: input.toolVersions.mpfb,
    },
    prompt:
      'Blender + MPFB 本地制作人物；源工程和参数保留，等待模型、材质及动作人工审阅。',
    outputName: input.outputName,
    variants: 1,
    attempts: 1,
    attemptHistory: [
      {
        id: `asset-attempt:${randomUUID()}`,
        number: 1,
        status: 'succeeded',
        startedAt: now,
        finishedAt: now,
        reconciliation: 'not-required',
      },
    ],
    retryPolicy: {
      maxAttempts: 1,
      backoffBaseMs: 1000,
      backoffCapMs: 1000,
      nextRetryAt: null,
    },
    status: 'awaitingReview',
    candidates: [],
    selectedCandidateId: null,
    importedAssetId: null,
    importChangeSetId: null,
    reviewDecisionId: null,
    rejectedCandidateIds: [],
    regeneration: null,
    error: null,
    failure: null,
    progress: {
      stage: 'finalizing',
      fraction: 1,
      message: '本地人物已校验，等待审阅；尚未加入项目资源。',
    },
    providerOperationId: null,
    providerSubmissionPending: false,
    remoteCancellationGuaranteed: true,
    estimatedCostCny: 0,
    costEstimateConfigured: true,
    actualCostCny: 0,
    approval: null,
    createdAt: now,
    updatedAt: now,
  };
}
