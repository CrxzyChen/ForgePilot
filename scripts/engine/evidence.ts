import { createHash, randomUUID } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { evidenceFamily } from '../test-support/run-storage.mjs';

export const hashFile = (path: string) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
export function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}
export type EngineCase = { id: string; run: () => unknown };

function retainInput(path: string, hash: string, snapshot: string) {
  const bucket = resolve('artifacts/evidence/objects/sha256', hash.slice(0, 2));
  mkdirSync(bucket, { recursive: true });
  const object = join(bucket, hash);
  if (!existsSync(object)) {
    const pending = join(bucket, randomUUID() + '.pending');
    try {
      copyFileSync(path, pending);
      if (hashFile(pending) !== hash) throw Error('Baseline input changed: ' + path);
      try {
        linkSync(pending, object);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
    } finally {
      if (existsSync(pending)) unlinkSync(pending);
    }
  }
  if (hashFile(object) !== hash) throw Error('Baseline object changed: ' + object);
  try {
    linkSync(object, snapshot);
  } catch (error) {
    if (!['EMLINK', 'EXDEV', 'ENOTSUP'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
    copyFileSync(object, snapshot);
  }
}
export async function runEngineGate(
  round: string,
  identity: string,
  task: string,
  scope: string,
  cases: EngineCase[],
  inputs: string[],
  outputFiles: () => string[] = () => [],
) {
  const base = join(evidenceFamily('engine-functional'), round, task);
  mkdirSync(base, { recursive: true });
  const output = mkdtempSync(join(base, 'run-'));
  const hashes = Object.fromEntries(
    [...new Set(inputs)].map((path) => [path, hashFile(path)]),
  );
  // Failure baselines bind their immutable source/binary, rather than becoming
  // stale when the implementation they are meant to measure changes later.
  const sourceSnapshots: Record<string, string> = {};
  if (scope === 'BASELINE') {
    mkdirSync(join(output, 'inputs'));
    let index = 0;
    for (const path of Object.keys(hashes)) {
      const snapshot = `inputs/${index++}`;
      retainInput(path, hashes[path]!, join(output, snapshot));
      sourceSnapshots[path] = snapshot;
    }
  }
  const results = [];
  for (const item of cases) {
    try {
      results.push({ id: item.id, status: 'PASS', details: await item.run() });
    } catch (error) {
      results.push({
        id: item.id,
        status: 'FAIL',
        error: error instanceof Error ? error.stack : String(error),
      });
    }
  }
  const failures = results.filter((item) => item.status === 'FAIL');
  const changedInputs = Object.entries(hashes).filter(
    ([path, hash]) => hashFile(path) !== hash,
  );
  const report = {
    version: 'engine-functional-evidence/1',
    plan: 'engine-functional-r11-r18/1',
    round,
    identity,
    task,
    scope,
    status: !failures.length && !changedInputs.length ? 'PASS' : 'FAIL',
    cases: results,
    failures,
    skips: [],
    changedInputs,
    hashes,
    sourceSnapshots,
    artifactHashes: Object.fromEntries(
      outputFiles().map((path) => [path, hashFile(path)]),
    ),
    command: `node ${relative(process.cwd(), process.argv[1]!).replaceAll('\\', '/')}`,
    versions: { node: process.version },
    qualification: scope === 'ACCEPTANCE' ? 'PER_CASE_SCOPE_ONLY' : 'NOT_RUN',
  };
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
  console.log(
    `${report.status} ${task}: ${results.length - failures.length}/${results.length} ${scope} cases; ${output}`,
  );
  if (report.status !== 'PASS') process.exitCode = 1;
  return { output, report };
}
