import { readFileSync } from 'node:fs';
import { startSharedComputation } from '../../studio/workspace/compute-client.ts';

const task = startSharedComputation(
  {
    projectId: 'starter-lifetime',
    generation: 1,
    attempt: 1,
    requestId: 'starter',
    chain: 'model',
    priority: 'batch',
    timeoutMs: 15000,
  },
  {
    source: readFileSync(
      'artifacts/r9-scheduling-baseline-RwsB74/model.json',
      'utf8',
    ),
  },
);
await task.result;
await task.closed;
process.send?.({ type: 'ready' });
process.once('message', () => process.disconnect());
