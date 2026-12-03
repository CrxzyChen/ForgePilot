import { assetCommands } from '../studio/commands/domains/asset-jobs.ts';
import { changeCommands } from '../studio/commands/domains/changesets.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { commandError, commandResult } from '../studio/commands/command-result.ts';
import { AnimationSourceError } from '../studio/contracts/animation-source.ts';
import { ModelDocumentError } from '../studio/contracts/model-error.ts';
import { ProjectError } from '../studio/contracts/project.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';

const output = mkdtempSync(resolve('artifacts/r9-command-errors-'));
const json = (value) => JSON.parse(JSON.stringify(value));
const diagnostics = [
  { code: 'ANIMATION_ARGUMENT', path: '/clipId', message: 'Required' },
  { code: 'ANIMATION_ARGUMENT', path: '/path', message: 'Invalid' },
];
const failures = [
  new AnimationSourceError(diagnostics),
  new AnimationSourceError([]),
  new ModelDocumentError('MODEL_ARGUMENT', '/id', 'Invalid'),
  new ProjectError('CHANGESET_BASE_CHANGED', 'Changed', {
    expected: 'before',
    actual: 'after',
  }),
  new Error('Unknown'),
  'Thrown string',
];
for (const error of failures) {
  const sync = await commandResult(() => {
    throw error;
  });
  const asyncResult = await commandResult(async () => {
    throw error;
  });
  assert.deepEqual(sync, asyncResult);
  assert.deepEqual(sync, { ok: false, error: commandError(error) });
}
assert.deepEqual(commandError(failures[0]).details, diagnostics);
assert.equal(commandError(failures[1]).code, 'COMMAND_EXECUTION_FAILED');
assert.deepEqual(await commandResult(() => ({ done: true })), {
  ok: true,
  value: { done: true },
});
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: output,
  directoryName: 'project',
  name: 'R9 error transport',
  preset: 'empty-3d',
  initializeGit: false,
});
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
let ran = false;
const deferred = commandResult(() => {
  ran = true;
  return 'deferred';
});
assert.equal(
  ran,
  false,
  'Keep the existing desktop adapter microtask boundary',
);
assert.deepEqual(await deferred, { ok: true, value: 'deferred' });
const checks = [];
for (const [command, input] of [
  [
    'animation.query',
    {
      path: 'animations/missing.animation.json',
      expectedSourceHash: 'a'.repeat(64),
    },
  ],
  ['model.build.status', { id: 'model-job:' + 'a'.repeat(64) }],
]) {
  const desktop = await commandResult(() => registry.execute(command, input));
  assert.equal(desktop.ok, false, command);
  const mcp = callImportMcp(project.root, command, input, {
    expectError: true,
  });
  assert.deepEqual(mcp, json({ ok: false, ...desktop.error }), command);
  checks.push({ command, code: desktop.error.code, detailsMatch: true });
}
const historyError = callImportMcp(
  project.root,
  'history.undo',
  {},
  { expectError: true },
);
assert.equal(historyError.code, 'ENGINE_MCP_TOOL_NOT_FOUND');
checks.push({ command: 'history.undo', hostOnlyPreserved: true });
for (const [command, run] of [
  [
    'asset.job_list',
    (input) => assetCommands.execute('asset.job_list', input, {}),
  ],
  ['change.list', (input) => changeCommands.execute('change.list', input, {})],
  [
    'animation.describe',
    (input) => registry.execute('animation.describe', input),
  ],
  [
    'model.build.status',
    (input) => registry.execute('model.build.status', input),
  ],
]) {
  for (const input of [null, [], 'invalid']) {
    const direct = await commandResult(() => run(input));
    assert.equal(direct.ok, false);
    const mcp = callImportMcp(project.root, command, input, {
      expectError: true,
    });
    assert.deepEqual(mcp, json({ ok: false, ...direct.error }), command);
    checks.push({
      command,
      input,
      invalidShapeRejected: true,
      code: direct.error.code,
    });
  }
}
const asyncInvalid = await commandResult(() =>
  registry.executeAsync('animation.preview', null),
);
assert.equal(asyncInvalid.ok, false);
assert.equal(asyncInvalid.error.code, 'ANIMATION_ARGUMENT');
const bridgeError = commandError(
  new ProjectError('CHANGESET_BASE_CHANGED', 'Bridge conflict', {
    expected: 'before',
    actual: 'after',
    paths: ['scene.json'],
  }),
);
let bridgeRequests = 0;
const server = createServer((request, response) => {
  assert.equal(request.headers.authorization, 'Bearer fixture-token');
  bridgeRequests++;
  request.resume();
  response.writeHead(400, { 'content-type': 'application/json' });
  response.end(JSON.stringify({ ok: false, error: bridgeError }));
});
await new Promise((resolveListen) =>
  server.listen(0, '127.0.0.1', resolveListen),
);
try {
  const address = server.address();
  const child = spawn(
    process.execPath,
    ['studio/server/engine-mcp-server.ts', '--project', project.root],
    {
      windowsHide: true,
      env: {
        ...process.env,
        AIGAME_STUDIO_THREAD_BINDING: '',
        AIGAME_STUDIO_ASSET_BROKER_URL: `http://127.0.0.1:${address.port}`,
        AIGAME_STUDIO_ASSET_BROKER_TOKEN: 'fixture-token',
        AIGAME_STUDIO_KERNEL_CLI: resolve('target/debug/kernelctl.exe'),
      },
    },
  );
  let stdout = '',
    stderr = '';
  child.stdout.on('data', (data) => (stdout += data));
  child.stderr.on('data', (data) => (stderr += data));
  const timeout = setTimeout(() => child.kill(), 30000);
  child.stdin.end(
    JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'asset.job_list', arguments: {} },
    }) + '\n',
  );
  const code = await new Promise((resolveExit, reject) => {
    child.on('error', reject);
    child.on('exit', resolveExit);
  });
  clearTimeout(timeout);
  assert.equal(code, 0, stderr);
  const reply = stdout
    .trim()
    .split('\n')
    .map(JSON.parse)
    .find((item) => item.id === 1);
  assert.equal(reply.result.isError, true);
  assert.deepEqual(reply.result.structuredContent, {
    ok: false,
    ...bridgeError,
  });
  assert.equal(bridgeRequests, 1);
} finally {
  await new Promise((resolveClose) => server.close(resolveClose));
  registry.dispose();
  manager.closeProject();
}
const files = [
  'studio/commands/command-result.ts',
  'studio/electron/main.ts',
  'studio/server/engine-mcp-server.ts',
  'scripts/check-r9-command-errors.mjs',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      partial: true,
      node: process.version,
      platform: process.platform,
      checks,
      bridgeDetailsPreserved: true,
      unknownAndEmptyDiagnosticsSafe: true,
      limitation:
        'Uses the exact desktop result adapter and real MCP transport; no real renderer sender/permission acceptance claimed.',
      sources: Object.fromEntries(
        files.map((p) => [
          p,
          createHash('sha256').update(readFileSync(p)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ passed: true, partial: true, output }, null, 2));
