import { parentPort } from 'node:worker_threads';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { CompletionRunService } from '../workspace/completion-run-service.ts';
import { StudioCommandRegistry } from '../workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../workspace/changesets/index.ts';
import { StudioAssetJobBroker } from '../workspace/asset-jobs/index.ts';
import { ModelBuildJobs } from '../model/model-build-jobs.ts';
import { listModelObservations } from '../model/model-observation-jobs.ts';
import { commandError } from '../commands/command-result.ts';
import type { CompletionRun } from '../workspace/completion-run-service.ts';

// Host-owned reconciliation only. No tool invocation, credentials or approvals.
if (!parentPort) throw new Error('Completion refresh requires an owning host.');
const port = parentPort;
port.on(
  'message',
  (input: { projectRoot: string; kernelCliPath: string; runId: string }) => {
    let registry: StudioCommandRegistry | undefined;
    let response:
      | { result: CompletionRun }
      | { error: ReturnType<typeof commandError> };
    try {
      const runs = new CompletionRunService(input);
      const run = runs.read(input.runId);
      registry = new StudioCommandRegistry(input);
      const changes = new StudioChangeSetService({ ...input, registry });
      const assets = new StudioAssetJobBroker({ ...input, registry, changes });
      const result = runs.reconcile(input.runId, {
        observationJobs: listModelObservations(input.projectRoot),
        modelJobs: existsSync(join(input.projectRoot, '.aigame/model-jobs'))
          ? new ModelBuildJobs(input.projectRoot).list()
          : [],
        assetJobs: assets.list(),
        changeSets: changes.listStatuses(run.links.changeSets),
      });
      response = { result };
    } catch (error) {
      response = { error: commandError(error) };
    } finally {
      registry?.dispose();
    }
    port.postMessage(response);
  },
);
