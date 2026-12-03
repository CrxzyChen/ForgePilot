import { CompletionRunService } from './completion-run-service.ts';
import type { CompletionExternalLinkKind } from './completion-run-service.ts';
import { readMcpBoundThread } from './mcp-thread-binding.ts';
import { ProjectError } from '../contracts/project.ts';

export function mcpCompletionRun(
  root: string,
  runs: CompletionRunService,
  binding?: string,
) {
  if (binding) return runs.latestForThread(readMcpBoundThread(root, binding));
  // Standalone CLI compatibility is unambiguous only with at most one live Run.
  const active = runs
    .list()
    .filter((run) => !['stopped', 'succeeded', 'failed'].includes(run.status));
  if (active.length > 1)
    throw new ProjectError(
      'MCP_THREAD_BINDING_REQUIRED',
      'Multiple Goals require an explicit host thread binding.',
    );
  return active[0] ?? null;
}
export function mcpCompletionContext(
  root: string,
  runs: CompletionRunService,
  binding?: string,
) {
  const run = mcpCompletionRun(root, runs, binding);
  if (run?.status === 'stopping')
    throw new ProjectError(
      'COMPLETION_RUN_STOPPING',
      'Goal 正在停止，不能开始新的任务。',
    );
  return run && !['stopped', 'succeeded', 'failed'].includes(run.status)
    ? { completionRunId: run.runId, planStepId: run.activePlanStepId }
    : null;
}

/** Capture before starting work, never resolve a replacement Goal on completion. */
export function captureMcpCompletionLink(
  root: string,
  runs: CompletionRunService,
  binding?: string,
) {
  const context = mcpCompletionContext(root, runs, binding);
  return (kind: CompletionExternalLinkKind, id: string): void => {
    if (context)
      runs.link(context.completionRunId, kind, id, context.planStepId);
  };
}
