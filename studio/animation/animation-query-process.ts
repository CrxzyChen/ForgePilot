import { buildAnimationQuery } from './animation-query-worker.ts';
import { parseAnimationTaskInput } from './animation-task-input.ts';
import { commandError } from '../commands/command-result.ts';
import { inspectChangeSetAssetSourceAsync } from '../workspace/changesets/asset-source-snapshot.ts';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

// Fixed private process entry. The algorithm owns no process lifecycle.
process.once('message', async (input: unknown) => {
  let response;
  try {
    const parsed = parseAnimationTaskInput(input);
    const inventory = existsSync(join(parsed.projectRoot, 'models/imports')) || existsSync(join(parsed.projectRoot, 'assets/asset-manifest.json'))
      ? await inspectChangeSetAssetSourceAsync(parsed.projectRoot) : { authoringHashes: new Map<string, string>() };
    response = {
      type: 'result',
      result: buildAnimationQuery(parsed, (phase) =>
        process.send?.({ type: 'progress', phase }),
        inventory.authoringHashes),
    };
  } catch (error) {
    response = {
      type: 'error',
      error: commandError(error, 'ANIMATION_QUERY_FAILED'),
    };
  }
  process.send?.(response, () => process.disconnect());
});
