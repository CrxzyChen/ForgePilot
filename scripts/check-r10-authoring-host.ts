import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runInstalledAuthoringTest } from '../studio/capabilities/installed-authoring-test-host.ts';
import { verifyAuthoringHost } from './r10/authoring-host-checks.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const base = resolve('artifacts/r10-authoring-host-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const paths = [
  ...new Set([
    ...nativeRuntimeEvidenceSources(),
    'studio/capabilities/installed-authoring-test-host.ts',
    'studio/capabilities/authoring-test-scratch.ts',
    'studio/capabilities/installed-authoring-test-worker.ts',
    'studio/capabilities/installed-authoring-test-protocol.ts',
    'studio/capabilities/authoring-parity-mcp-client.ts',
    'studio/capabilities/authoring-parity-scenario.ts',
    'scripts/check-r10-authoring-host.ts',
    'scripts/r10/authoring-host-checks.ts',
    'scripts/r10/authoring-result-checks.ts',
    'target/debug/kernelctl.exe',
    'target/debug/game-runtime.exe',
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
    'target/debug/studio-compute-guard.exe',
  ]),
];
const fingerprint = () =>
  Object.fromEntries(
    paths.map((p) => [
      p,
      createHash('sha256').update(readFileSync(p)).digest('hex'),
    ]),
  );
const hashes = fingerprint();
let cases: Array<Record<string, unknown>> = [];
try {
  cases = await verifyAuthoringHost(runInstalledAuthoringTest, (progress) => {
    cases = progress;
    writeFileSync(
      join(output, 'progress.json'),
      JSON.stringify(progress, null, 2),
    );
  });
  assert.deepEqual(fingerprint(), hashes);
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        cases,
        unknownRecipeRejected: true,
        hashes,
        qualification: 'NOT_RUN',
        scope:
          'Source host with actual fixed workers, Windows guard, MCP and native scenarios. Known process identities and scratch verified; installed bundle and capability.test.run integration pending.',
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({ status: 'PASS', output, cases: cases.map((c) => c.mode) }),
  );
} catch (error) {
  writeFileSync(
    join(output, 'failure.json'),
    JSON.stringify(
      {
        status: 'FAIL',
        cases,
        error:
          error instanceof Error
            ? { message: error.message, stack: error.stack }
            : String(error),
      },
      null,
      2,
    ),
  );
  throw error;
}
