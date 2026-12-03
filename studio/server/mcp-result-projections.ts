import type { StudioChangeSet, ChangeSetSummary } from '../contracts/commands/changesets.ts';
import type { AssetCandidateInspection } from '../contracts/commands/asset-jobs.ts';
import { ProjectError } from '../contracts/project.ts';
import { assertJsonReturnBudget } from '../contracts/json-return-budget.ts';

/** Pixel transport is MCP image content, never base64 embedded in model text. */
export function candidateInspectionResult(value: unknown) {
  const { image, ...metadata } = value as Partial<
    Pick<AssetCandidateInspection, 'image'>
  > &
    Record<string, unknown>;
  return {
    content: [
      { type: 'text', text: JSON.stringify(metadata) },
      ...(image
        ? [{ type: 'image', mimeType: image.mimeType, data: image.data }]
        : []),
    ],
    structuredContent: metadata,
    isError: false,
  };
}

/** Discovery returns identities, state and scope; explicit read returns full review evidence. */
export function summarizeChange(change: StudioChangeSet): ChangeSetSummary {
  return {
    ...change,
    operations: change.operations.map(({ id, command, description }) => ({
      id,
      command,
      description,
    })),
    files: change.files.map(({ path, beforeHash, afterHash }) => ({
      path,
      beforeHash,
      afterHash,
    })),
    testResult: change.testResult
      ? {
          ok: change.testResult.ok,
          testedAt: change.testResult.testedAt,
          detailsAvailable: true,
        }
      : null,
    detailTool: { name: 'change.read', arguments: { id: change.id } },
  };
}

export function summarizeTest(result: unknown, identity: {
  testRunId: string;
  path: string;
  message: string;
  reportSha256: string;
  detailTool: { name: string; arguments: { id: string } };
}) {
  const data =
    result && typeof result === 'object'
      ? (result as Record<string, unknown>)
      : {};
  const diagnostics = Array.isArray(data.diagnostics) ? data.diagnostics : [];
  const summary = {
    passed:
      data.status === 'completed' &&
      !diagnostics.some(
        (item) =>
          item &&
          typeof item === 'object' &&
          (item as { severity?: string }).severity === 'error',
      ),
    status: data.status ?? 'unknown',
    tick: data.tick,
    seed: data.seed,
    activeScene: data.activeScene,
    stateHash: data.stateHash,
    diagnostics,
    budgets: data.budgets,
    ...(data.testDebugRetention
      ? { testDebugRetention: data.testDebugRetention }
      : {}),
    counts: Object.fromEntries(
      [
        'snapshots',
        'timeline',
        'systemTrace',
        'audioEvents',
        'physicsEvents',
      ].map((key) => [key, Array.isArray(data[key]) ? data[key].length : 0]),
    ),
    ...identity,
  };
  const maxReturnedBytes = 2 * 1024 * 1024;
  const admit = <T>(value: T): T => {
    assertJsonReturnBudget(value, maxReturnedBytes, {
      exceeded: () => new ProjectError(
        'TEST_RESULT_RESPONSE_LIMIT',
        'Test summary exceeds 2 MiB; inspect the durable local report.',
        { maxReturnedBytes },
      ),
      invalid: () => new ProjectError(
        'TEST_RESULT_RESPONSE_INVALID',
        'Test summary must contain plain JSON data.',
      ),
    });
    return value;
  };
  try {
    return admit(summary);
  } catch (error) {
    if (!(error instanceof ProjectError) || error.code !== 'TEST_RESULT_RESPONSE_LIMIT') throw error;
    // Full evidence has already been persisted by test.run. Preserve the verdict
    // and its address; never imply that an empty diagnostic list is complete.
    return admit({
      ...summary,
      diagnostics: [],
      diagnosticsStatus: 'OMITTED_OVER_BUDGET',
      diagnosticsCount: diagnostics.length,
    });
  }
}
