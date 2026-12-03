import { assetCommands, bridgedAssetCommands, type AssetJobContext } from './domains/asset-jobs.ts';
import { changeCommands, type ChangeSetContext } from './domains/changesets.ts';
import type { StudioAssetJobBroker } from '../workspace/asset-jobs/index.ts';
import type { StudioChangeSetService } from '../workspace/changesets/index.ts';
import { ProjectError } from '../contracts/project.ts';
export type BrokerCommandServices = {
  changes: () => StudioChangeSetService;
  jobs: () => StudioAssetJobBroker;
  assets: AssetJobContext['assets'];
};
export function createChangeCommandContext(
  service: StudioChangeSetService,
  signal?: AbortSignal,
): ChangeSetContext {
  return {
    changes: {
      list: () => service.list(),
      read: (id) => service.read(id),
      readFile: (input) => service.readFile(input),
      propose: (input) => service.propose(input, { signal }),
      proposeRollback: (input) => service.proposeRollback(input, { signal }),
    },
  };
}
export function createAssetCommandContext(
  jobs: StudioAssetJobBroker,
  assets: AssetJobContext['assets'],
  approval?: 'human' | 'codex',
): AssetJobContext {
  return {
    jobs,
    assets,
    ...(approval
      ? {
          authorizedRun: (id: string) => jobs.approveAndRun(id, approval),
          authorizedRetry: (id: string) => jobs.approveAndRetry(id, approval),
        }
      : {}),
  };
}
export async function dispatchBrokerCommand(
  name: string,
  input: unknown,
  services: BrokerCommandServices,
): Promise<unknown> {
  if (name === 'change.apply') {
    const service = services.changes();
    return changeCommands.execute(name, input, {
      ...createChangeCommandContext(service),
      applyAuthorizedTool: (id, hash) =>
        service.applyFromCodexToolCall(id, hash),
    });
  }
  if (assetCommands.has(name) && bridgedAssetCommands.has(name)) {
    const jobs = services.jobs();
    return assetCommands.execute(
      name,
      input,
      createAssetCommandContext(jobs, services.assets, 'codex'),
    );
  }
  throw new ProjectError(
    'ASSET_BROKER_TOOL_NOT_FOUND',
    '安全资源 Broker 不支持工具：' + name,
  );
}
