import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { handleRuntimeBrokerRequest } from '../studio/electron/runtime-broker-http.ts';
import { nativeMcpClient } from './r10/native-mcp-client.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';

const base = resolve('artifacts/r10-native-test-admission-baseline-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'settings'),
  engineVersion: 'test',
});
const project = manager.createProject({
  parentDirectory: output,
  directoryName: 'project',
  name: 'Native test admission',
  preset: 'empty-2d',
  initializeGit: false,
});
cpSync(resolve('fixtures/r10/native-project'), project.root, {
  recursive: true,
});
mkdirSync(join(project.root, 'tests'), { recursive: true });
const test = 'tests/native-state.test.json';
writeFileSync(
  join(project.root, test),
  JSON.stringify({
    scene: 'scenes/main.game.json',
    ticks: 2,
    seed: 7,
    assertions: [
      {
        id: 'test:position',
        tick: 1,
        target: {
          objectId: 'fixture:actor',
          componentId: 'instance:position',
          field: 'x',
        },
        operator: 'equals',
        expected: 0,
      },
    ],
  }),
);
const files = [
  ...new Set([
    ...nativeRuntimeEvidenceSources(),
    'studio/workspace/studio-command-registry.ts',
    'studio/server/engine-mcp-server.ts',
    'studio/electron/runtime-broker-http.ts',
    'scripts/r10/native-mcp-client.ts',
    'scripts/check-r10-native-test-admission-baseline.mjs',
    'docs/testing/R10-NATIVE-TEST-ADMISSION-BASELINE-v1.json',
    'target/debug/game-runtime.exe',
    ...[
      'project.aigame.json',
      'scripts/runtime.json',
      'scripts/movement.ts',
      'scenes/main.game.json',
      'capabilities/components.json',
      test,
    ].map((p) => join(project.root, p)),
  ]),
];
const hash = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const hashes = Object.fromEntries(files.map((p) => [p, hash(p)]));
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  worldRuntimePath: resolve('target/debug/game-runtime.exe'),
});
const token = randomUUID();
const server = createServer((req, res) => {
  void handleRuntimeBrokerRequest(
    { token, activeRoot: () => project.root, owner: () => registry },
    req,
    res,
  );
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const mcp = nativeMcpClient(project.root, {
  url: `http://127.0.0.1:${server.address().port}/v1/asset-tools`,
  token,
});
const record = {};
let error;
try {
  const tools = await mcp.listTools();
  assert(tools.tools.some((t) => t.name === 'test.run'));
  record.discovery = await mcp.call('test.list', {});
  assert(JSON.stringify(record.discovery).includes(test));
  await registry.executeNativeLive('runtime.run', {
    ticks: 2,
    continuous: false,
  });
  const before = await registry.executeNativeLive('runtime.read_state');
  const query = {
    components: [{ object: 'fixture:actor', component: 'instance:position' }],
  };
  const observed = await registry.executeNativeLive(
    'runtime.read_trace',
    query,
  );
  assert.equal(observed.observation.components[0].component.value.x, 0);
  const beforeWork = observed.sdkAccess;
  let humanError;
  try {
    await registry.executeAsync('test.run', { test });
  } catch (e) {
    humanError = { code: e.code, message: e.message };
  }
  assert.equal(humanError?.code, 'NATIVE_STUDIO_COMMAND_UNSUPPORTED');
  const ai = await mcp.call('test.run', { path: test }, true);
  assert.equal(ai.code, humanError.code);
  assert.deepEqual(
    await registry.executeNativeLive('runtime.read_state'),
    before,
  );
  const after = await registry.executeNativeLive('runtime.read_trace', query);
  assert.deepEqual(after.observation, observed.observation);
  assert.deepEqual(after.sdkAccess, beforeWork);
  assert.equal(after.tick, 2);
  Object.assign(record, {
    humanError,
    aiError: { code: ai.code, message: ai.message },
    session: before,
    componentValue: after.observation.components[0].component.value,
    diagnostic: after.sdkAccess,
    liveWorldPreserved: true,
  });
  for (const [p, h] of Object.entries(hashes)) assert.equal(hash(p), h, p);
} catch (e) {
  error = e.stack ?? String(e);
} finally {
  await mcp.close();
  await registry.executeNativeLive('runtime.stop').catch(() => {});
  registry.dispose();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await NativeSessionHost.shutdownIdleWorkers();
}
const status = error ? 'ERROR' : 'BASELINE_CONFIRMED';
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status,
      error,
      capabilityStatus: 'NOT_IMPLEMENTED',
      qualification: 'NOT_RUN',
      record,
      hashes,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ status, output, error }));
if (error) process.exitCode = 1;
