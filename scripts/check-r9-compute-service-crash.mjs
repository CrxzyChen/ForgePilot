import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID, createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { connectTaskClient } from '../studio/tasks/index.ts';
import { computeProjectId } from '../studio/runtime-host/compute-identity.ts';
import { copySchedulingFixture } from './r9/scheduling-fixture.mjs';
import { previewScratchNames } from './r9/scratch-inventory.mjs';

assert.equal(process.platform, 'win32');
const output = mkdtempSync(resolve('artifacts/r9-compute-service-crash-'));
const { projects } = copySchedulingFixture(output);
// Deliberate fault fixture, not a performance workload: keep native execution
// alive until the owning service is killed, within its existing 25-second cap.
const runtimeManifestPath = join(projects.runtime, 'scripts/runtime.json');
const manifest = JSON.parse(readFileSync(runtimeManifestPath, 'utf8'));
manifest.modules.push({
  id: 'r9:busy',
  kind: 'behavior',
  source: 'scripts/r9-busy.ts',
});
writeFileSync(runtimeManifestPath, JSON.stringify(manifest));
writeFileSync(
  join(projects.runtime, 'scripts/r9-busy.ts'),
  'while (true) {}\nexport const busy = true;\n',
);
const temporary = join(output, 'temporary');
mkdirSync(temporary);
writeFileSync(join(temporary, 'unrelated.txt'), 'keep');
const connection = {
  endpoint: `\\\\.\\pipe\\r9-crash-${randomUUID()}`,
  token: randomUUID(),
};
const service = spawn(
  process.execPath,
  ['studio/workspace/compute-service-host.ts'],
  {
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    env: { ...process.env, TMP: temporary, TEMP: temporary, TMPDIR: temporary },
  },
);
let diagnostic = '';
service.stderr.on('data', (bytes) => {
  diagnostic += bytes;
});
let client;
let replacement;
let replacementClient;
const tasks = [];
const outcomes = [];
const pending = (timeoutMs, label) => {
  let accept;
  const promise = new Promise((resolveReady, reject) => {
    const timer = setTimeout(
      () => reject(Error(`${label} timed out: ${diagnostic}`)),
      timeoutMs,
    );
    accept = (value) => {
      clearTimeout(timer);
      resolveReady(value);
    };
  });
  return { promise, accept };
};
try {
  const ready = pending(8000, 'Service readiness');
  service.on('message', ready.accept);
  service.send({ ...connection, storageDirectory: temporary });
  assert.equal((await ready.promise).type, 'ready');
  client = await connectTaskClient(connection.endpoint, connection.token);
  const native = pending(15000, 'Native execution');
  const runtimeOptions = {
    ticks: 1,
    seed: 42,
    persistTrace: false,
    sessionId: 'session:crash',
    generation: 1,
  };
  const runtime = await client.submit(
    {
      projectId: computeProjectId(projects.runtime),
      generation: 1,
      attempt: 1,
      requestId: 'runtime-crash',
      chain: 'runtime',
      priority: 'interactive',
      orderedStream: runtimeOptions.sessionId,
      timeoutMs: 30000,
    },
    {
      projectRoot: projects.runtime,
      worldRuntimePath: resolve('target/debug/game-runtime.exe'),
      options: runtimeOptions,
    },
    {
      onProgress: ({ phase }) => {
        if (phase === 'native') native.accept();
      },
    },
  );
  tasks.push(runtime);
  outcomes.push(
    runtime.result.then(
      () => 'unexpected-success',
      (error) => {
        writeFileSync(
          join(output, 'runtime-error.json'),
          JSON.stringify(
            {
              code: error.code,
              message: error.message,
              details: error.details,
            },
            null,
            2,
          ),
        );
        return error.code;
      },
    ),
  );
  runtime.closed.catch(() => {});
  await native.promise;
  const building = pending(15000, 'Preview execution');
  const requestId = 'preview-crash';
  const preview = await client.submit(
    {
      projectId: computeProjectId(projects.changeset),
      generation: 0,
      attempt: 1,
      requestId,
      chain: 'changeset',
      priority: 'batch',
      timeoutMs: 30000,
    },
    {
      kind: 'changeset-preview',
      requestId,
      projectRoot: projects.changeset,
      kernelCliPath: resolve('target/debug/kernelctl.exe'),
      inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
      proposal: {
        summary: 'Crash only, no authority writes',
        operations: [
          {
            command: 'project.file.write',
            input: {
              path: 'review.txt',
              content: 'candidate',
              baseHash: createHash('sha256').update('initial').digest('hex'),
            },
          },
        ],
      },
    },
    {
      onProgress: ({ phase }) => {
        if (phase === 'building') building.accept();
      },
    },
  );
  tasks.push(preview);
  outcomes.push(
    preview.result.then(
      () => 'unexpected-success',
      (error) => error.code,
    ),
  );
  preview.closed.catch(() => {});
  await building.promise;
  service.kill('SIGKILL');
  await client.closed;
  const results = await Promise.all(outcomes);
  console.log(JSON.stringify({ output, results }));
  assert(
    results.every((code) => code === 'TASK_TRANSPORT_CLOSED'),
    JSON.stringify(results),
  );
  const children = await promisify(execFile)(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `@(Get-CimInstance Win32_Process -Filter 'ParentProcessId = ${service.pid}' | Select-Object -ExpandProperty ProcessId) | ConvertTo-Json -Compress`,
    ],
    { windowsHide: true, timeout: 15000 },
  );
  const remaining = children.stdout.trim() ? JSON.parse(children.stdout) : [];
  assert.deepEqual(
    remaining,
    [],
    'A service child remains after hard service exit',
  );
  assert.equal(
    readFileSync(join(projects.changeset, 'review.txt'), 'utf8'),
    'initial',
  );
  const orphanedScratch = previewScratchNames(temporary);
  assert(
    orphanedScratch.length > 0,
    'The crash must leave a real preview directory to recover',
  );
  const recovered = pending(8000, 'Recovery readiness');
  replacement = spawn(
    process.execPath,
    ['studio/workspace/compute-service-host.ts'],
    {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      env: {
        ...process.env,
        TMP: temporary,
        TEMP: temporary,
        TMPDIR: temporary,
      },
    },
  );
  replacement.stderr.on('data', (bytes) => {
    diagnostic += bytes;
  });
  replacement.on('message', recovered.accept);
  replacement.send({ ...connection, storageDirectory: temporary });
  assert.equal((await recovered.promise).type, 'ready');
  replacementClient = await connectTaskClient(
    connection.endpoint,
    connection.token,
  );
  await replacementClient.ping();
  assert.deepEqual(previewScratchNames(temporary), []);
  assert.equal(readFileSync(join(temporary, 'unrelated.txt'), 'utf8'), 'keep');
  assert.equal(
    readFileSync(join(projects.changeset, 'review.txt'), 'utf8'),
    'initial',
  );
  const files = [
    'studio/workspace/compute-service-host.ts',
    'studio/runtime-host/compute-process-guard.ts',
    'studio/runtime-host/compute-native-path.ts',
    'studio/runtime-host/compute-scratch.ts',
    'studio/tasks/transport.ts',
    'crates/compute-guard/src/main.rs',
  ];
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        passed: true,
        nativeAndPreviewStarted: true,
        transportLostWithoutReplay: results,
        remainingChildProcesses: remaining,
        authoritativeFileUnchanged: true,
        recoveredScratchDirectories: orphanedScratch,
        remainingScratchDirectories: previewScratchNames(temporary),
        unrelatedTemporaryFilePreserved: true,
        recoveryBeforeReady: true,
        sources: Object.fromEntries(
          files.map((path) => [
            path,
            createHash('sha256').update(readFileSync(path)).digest('hex'),
          ]),
        ),
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ passed: true, output, results }));
} finally {
  client?.close();
  service.kill('SIGKILL');
  replacementClient?.close();
  replacement?.kill('SIGKILL');
  await Promise.allSettled(tasks.map((task) => task.closed));
}
