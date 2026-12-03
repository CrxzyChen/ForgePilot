import type { ModelJobCommandInputs, ModelBuildJobSummary, ModelBuildResult } from '../../studio/contracts/commands/index.ts';

const start: ModelJobCommandInputs['model.build.start'] = {
  path: 'models/test.model.json',
  expectedSourceHash: 'a'.repeat(64),
  idempotencyKey: 'test',
};
// @ts-expect-error A start request must carry its source revision and idempotency key.
const missing: ModelJobCommandInputs['model.build.start'] = {
  path: 'models/test.model.json',
};
// @ts-expect-error A build result does not publish a resource.
const published: ModelBuildResult['published'] = true;
export function assertSummaryBoundary(summary: ModelBuildJobSummary) {
  // @ts-expect-error Source bytes are private to the persistent task record.
  return summary.source;
}
void [start, missing, published];
