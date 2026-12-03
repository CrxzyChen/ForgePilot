import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { digest } from './architecture-inventory.ts';
import { evidenceFamily } from '../test-support/run-storage.mjs';

export function runArchitectureGate(
  item: string,
  scenarios: Array<{ id: string; run: () => unknown }>,
  inputs: string[],
  observations: unknown,
) {
  const hashes = Object.fromEntries(
    inputs.map((path) => [path, digest(readFileSync(path))]),
  );
  const cases = scenarios.map((scenario) => {
    try {
      const details = scenario.run();
      if (details instanceof Promise)
        throw Error('Use the async gate for asynchronous cases.');
      return { id: scenario.id, status: 'PASS', details };
    } catch (error) {
      return {
        id: scenario.id,
        status: 'FAIL',
        error: error instanceof Error ? error.stack : String(error),
      };
    }
  });
  return writeGateResult(item, cases, hashes, observations);
}

export async function runAsyncArchitectureGate(
  item: string,
  scenarios: Array<{ id: string; run: () => unknown }>,
  inputs: string[],
  observations: unknown,
) {
  const hashes = Object.fromEntries(
    inputs.map((path) => [path, digest(readFileSync(path))]),
  );
  const cases: Array<CaseResult> = [];
  for (const scenario of scenarios) {
    try {
      cases.push({
        id: scenario.id,
        status: 'PASS',
        details: await scenario.run(),
      });
    } catch (error) {
      cases.push({
        id: scenario.id,
        status: 'FAIL',
        error: error instanceof Error ? error.stack : String(error),
      });
    }
  }
  return writeGateResult(item, cases, hashes, observations);
}

type CaseResult = {
  id: string;
  status: string;
  details?: unknown;
  error?: string;
};
function writeGateResult(
  item: string,
  cases: CaseResult[],
  hashes: Record<string, string>,
  observations: unknown,
) {
  const base = join(evidenceFamily('r10-architecture'), item);
  mkdirSync(base, { recursive: true });
  const output = mkdtempSync(join(base, 'run-'));
  const failures = cases.filter((scenario) => scenario.status === 'FAIL');
  const changedInputs = Object.entries(hashes).filter(
    ([path, hash]) => digest(readFileSync(path)) !== hash,
  );
  const status =
    failures.length === 0 && changedInputs.length === 0 ? 'PASS' : 'FAIL';
  const result = {
    version: 'r10-architecture-gate-result/1',
    identity: 'r10-architecture/1',
    item,
    scope: 'STRUCTURE_AND_EXISTING_BEHAVIOR',
    status,
    cases,
    failures,
    skips: [],
    changedInputs,
    hashes,
    versions: { node: process.version },
    command: `node ${relative(process.cwd(), process.argv[1]!).replaceAll('\\', '/')}`,
    observations,
    qualification: 'NOT_EVALUATED',
  };
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(result, null, 2) + '\n',
  );
  console.log(
    `${status} ${item}: ${cases.length - failures.length}/${cases.length} actual cases; ${output}`,
  );
  if (status === 'FAIL') process.exitCode = 1;
  return { output, result };
}
