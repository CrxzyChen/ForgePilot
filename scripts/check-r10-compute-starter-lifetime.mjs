import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { discoverTaskService } from '../studio/tasks/index.ts';
import { buildModelArtifact } from '../studio/model/model-build.ts';
import { createHash } from 'node:crypto';

const output = mkdtempSync(resolve('artifacts/r10-compute-starter-lifetime-'));
const directory = join(output, 'service');
const inputs = [
  'scripts/check-r10-compute-starter-lifetime.mjs',
  'scripts/fixtures/r10-compute-starter.ts',
  'docs/testing/R10-COMPUTE-STARTER-LIFETIME-v1.json',
  'studio/workspace/compute-client.ts',
  'studio/workspace/compute-service-host.ts',
  'studio/workspace/compute-service.ts',
  'studio/runtime-host/compute-process-guard.ts',
  'studio/tasks/discovery.ts',
  'studio/tasks/client.ts',
  'studio/tasks/transport.ts',
  'studio/tasks/coordinator.ts',
  'studio/model/model-build.ts',
  'artifacts/r9-scheduling-baseline-RwsB74/model.json',
  ...(process.platform === 'win32'
    ? ['target/debug/studio-compute-guard.exe']
    : []),
];
const fingerprint = () =>
  Object.fromEntries(
    inputs.map((path) => [
      path,
      createHash('sha256').update(readFileSync(path)).digest('hex'),
    ]),
  );
const hashes = fingerprint();
writeFileSync(
  join(output, 'source-hashes.json'),
  JSON.stringify(hashes, null, 2),
);
const child = fork('scripts/fixtures/r10-compute-starter.ts', [], {
  windowsHide: true,
  stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  env: { ...process.env, AIGAME_COMPUTE_SERVICE_DIRECTORY: directory },
});
let stderr = '',
  client;
child.stderr.on('data', (chunk) => {
  stderr += chunk;
});
const exited = new Promise((accept) =>
  child.once('exit', (code) => accept(code)),
);
const timer = setTimeout(() => {
  child.kill();
  client?.close();
}, 25000);
let result;
try {
  await new Promise((accept, reject) => {
    child.once('message', (message) =>
      message.type === 'ready'
        ? accept()
        : reject(Error('Invalid starter message')),
    );
    child.once('error', reject);
    child.once('exit', () =>
      reject(Error(`Starter exited before readiness: ${stderr}`)),
    );
  });
  client = await discoverTaskService({
    directory,
    endpoint: (id) =>
      process.platform === 'win32'
        ? `\\\\.\\pipe\\forgepilot-tasks-${id}`
        : join(tmpdir(), `forgepilot-tasks-${id.slice(0, 40)}.sock`),
    start: async () => {
      throw Error('Existing starter service must remain discoverable');
    },
  });
  await client.ping();
  child.send({ type: 'exit' });
  assert.equal(await exited, 0, stderr);
  await client.ping();
  const source = readFileSync(
    'artifacts/r9-scheduling-baseline-RwsB74/model.json',
    'utf8',
  );
  const task = await client.submit(
    {
      projectId: 'peer-lifetime',
      generation: 1,
      attempt: 1,
      requestId: 'peer',
      chain: 'model',
      priority: 'batch',
      timeoutMs: 15000,
    },
    { source },
  );
  assert.deepEqual(await task.result, buildModelArtifact(source));
  await task.closed;
  assert.deepEqual(fingerprint(), hashes);
  result = {
    status: 'PASS',
    starterExit: 0,
    peerComputationAfterExit: true,
    hashes,
    hashesVerified: true,
    coverage: 'Explicit inventory; not transitive closure',
  };
} catch (error) {
  result = { status: 'FAIL', error: String(error), stderr };
  process.exitCode = 1;
} finally {
  clearTimeout(timer);
  client?.close();
  if (child.exitCode === null) {
    child.kill();
    await exited;
  }
  writeFileSync(join(output, 'result.json'), JSON.stringify(result, null, 2));
  console.log(output);
}
