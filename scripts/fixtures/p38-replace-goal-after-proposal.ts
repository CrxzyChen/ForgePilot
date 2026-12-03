import { readFileSync } from 'node:fs';
import { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
import { CompletionRunService } from '../../studio/workspace/completion-run-service.ts';

// Test-only preload: replace the Goal after real proposal work, before MCP links it.
// No production environment switch or RPC hook is introduced.
const config = JSON.parse(
  readFileSync(process.env.P38_GOAL_RACE_CONFIG!, 'utf8'),
);
const original = Object.getOwnPropertyDescriptor(
  StudioChangeSetService.prototype,
  'propose',
)!.value as StudioChangeSetService['propose'];
StudioChangeSetService.prototype.propose = async function (input, options) {
  const proposal = await original.call(this, input, options);
  const runs = new CompletionRunService({ projectRoot: config.root });
  runs.stop(config.originalRunId);
  runs.syncGoal({
    ...config.replacement,
    updatedAt: Math.ceil(Date.now() / 1000) + 1,
  });
  return proposal;
};
