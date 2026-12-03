import { WorkspaceCommandCostObserver } from '../workspace/workspace-command-cost.ts';
import { ProjectError } from '../contracts/project.ts';
import { assertJsonReturnBudget } from '../contracts/json-return-budget.ts';

export type McpBuildCostObserver = WorkspaceCommandCostObserver;
export const MCP_BUILD_COST_SCHEMA = { enum: ['workspace-command-cost/2'] };

/** Validate explicit diagnostic selection before any build or completion write. */
export function selectMcpBuildCost(name: string, input: unknown): McpBuildCostObserver | undefined {
  if (!['build.windows', 'build.native', 'build.read_report'].includes(name)) return undefined;
  if (!input || typeof input !== 'object' || Array.isArray(input) || !Object.hasOwn(input, 'costObservation')) return undefined;
  const args = input as Record<string, unknown>;
  if (args.costObservation !== 'workspace-command-cost/2' ||
      typeof args.profile !== 'string' || !['development', 'release'].includes(args.profile) ||
      Object.keys(args).some(key => !['profile', 'costObservation'].includes(key)))
    throw new ProjectError('BUILD_COST_SELECTION_INVALID',
      '构建观察仅支持 workspace-command-cost/2，且必须指定 development 或 release profile。',
      { operationStatus: 'NOT_DISPATCHED' });
  return new WorkspaceCommandCostObserver('workspace-command-cost/2');
}

/** Transport metadata only; business data and on-disk build receipts stay exact. */
export function withMcpBuildCost(result: unknown, observer?: McpBuildCostObserver): unknown {
  if (!observer) return result;
  const snapshot = observer.snapshot();
  assertJsonReturnBudget(snapshot, 65536, {
    exceeded: () => new ProjectError('BUILD_COST_SNAPSHOT_LIMIT', '构建阶段记录超过返回上限。'),
    invalid: () => new ProjectError('BUILD_COST_SNAPSHOT_INVALID', '构建阶段记录必须为 JSON 数据。'),
  });
  return { ...(result as Record<string, unknown>), _meta: { 'ai-game/build-cost': snapshot } };
}
