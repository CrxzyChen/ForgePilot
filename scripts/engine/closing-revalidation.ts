import assert from 'node:assert/strict';
import type { FunctionalPlan } from '../../lib/engine-development.ts';
import { hashFile, readJson } from './evidence.ts';
import type { EngineReceipt } from './engine-receipt.ts';

/** Prevent mutual blocking between stale closing receipts, without accepting them. */
export function closingRevalidationArguments(
  plan: FunctionalPlan,
  current: string,
) {
  const tasks = plan.rounds.flatMap((round) => round.tasks);
  const own = tasks.find((task) => task.id === current);
  assert(own?.kind === 'acceptance');
  const pending = tasks
    .filter((task) => task.status === 'PASSED' && task.kind === 'acceptance')
    .filter(
      (task) =>
        task.id === current ||
        task.evidence.some((path) => {
          const report = readJson<EngineReceipt>(path);
          return Object.entries(report.hashes).some(
            ([file, hash]) => hashFile(file) !== hash,
          );
        }),
    )
    .map((task) => task.id);
  return pending.length ? ['--pending-revalidation=' + pending.join(',')] : [];
}
