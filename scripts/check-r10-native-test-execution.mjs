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
import Ajv from 'ajv';

const base = resolve('artifacts/r10-native-test-execution-v1');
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
  name: 'Native test execution',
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
    version: 'native-project-test/1',
    scene: 'scenes/main.game.json',
    inputs: [{ tick: 0, action: 'input:move', phase: 'value', value: 3 }],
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
        expected: 3,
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
    'scripts/check-r10-native-test-execution.mjs',
    'docs/testing/R10-NATIVE-TEST-EXECUTION-v1.json',
    'schemas/native-project-test.schema.json',
    'templates/sdk/files/.agents/skills/build-and-test-game/SKILL.md',
    'templates/sdk/files/.agents/skills/build-and-test-game/references/project-tests.md',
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
  const human = (await registry.executeAsync('test.run', { test })).data;
  assert.equal(human.status, 'completed');
  assert.equal(human.tick, 2);
  assert.equal(human.assertions[0].status, 'passed');
  assert.equal(human.observations[0].sample.value, 3);
  assert.notEqual(human.sessionId, before.sessionId);
  const ai = await mcp.call('test.run', { path: test });
  assert.equal(ai.passed, true);
  const aiReport = await mcp.call('test.result', { id: ai.testRunId });
  assert.equal(aiReport.result.executionRevision, human.executionRevision);
  assert.deepEqual(aiReport.result.assertions, human.assertions);
  assert.deepEqual(
    aiReport.result.observations.map(({ session: _session, ...row }) => row),
    human.observations.map(({ session: _session, ...row }) => row),
  );
  const source = JSON.parse(readFileSync(join(project.root, test), 'utf8'));
  const validate = new Ajv({ strict: false }).compile(
    JSON.parse(readFileSync('schemas/native-project-test.schema.json', 'utf8')),
  );
  assert(validate(source), JSON.stringify(validate.errors));
  const writeTest = (name, body) => {
    const path = `tests/${name}.test.json`;
    writeFileSync(join(project.root, path), JSON.stringify(body));
    hashes[join(project.root, path)] = hash(join(project.root, path));
    return path;
  };
  const run = async (name, body) =>
    (await registry.executeAsync('test.run', { test: writeTest(name, body) }))
      .data;
  const assertion = source.assertions[0];
  const cases = [];
  const compare = await run('compare', {
    ...source,
    assertions: [
      { ...assertion, id: 'test:initial', tick: 0, expected: 0 },
      { ...assertion, id: 'test:final', tick: 2, expected: 6 },
      {
        ...assertion,
        id: 'test:compare',
        tick: 2,
        operator: 'greaterThan',
        expected: undefined,
        compareTick: 0,
      },
      {
        ...assertion,
        id: 'test:exists',
        target: { objectId: 'fixture:actor' },
        operator: 'exists',
        expected: undefined,
      },
      {
        ...assertion,
        id: 'test:absent',
        target: { objectId: 'fixture:missing' },
        operator: 'absent',
        expected: undefined,
      },
    ],
  });
  assert.equal(compare.status, 'completed');
  assert.equal(compare.assertions.length, 5);
  cases.push({ name: 'initial/final/compare/existence', result: compare });
  const released = await run('released', {
    ...source,
    inputs: [
      ...source.inputs,
      { tick: 1, action: 'input:move', phase: 'value', value: 0 },
    ],
    assertions: [{ ...assertion, tick: 2, expected: 3 }],
  });
  assert.equal(released.status, 'completed');
  cases.push({ name: 'reset-numeric-input', result: released });
  const badPath = writeTest('mismatch', {
    ...source,
    assertions: [{ ...assertion, expected: 999 }],
  });
  const bad = await mcp.call('test.run', { path: badPath }, true);
  assert.equal(bad.passed, false);
  assert.equal(bad.status, 'failed');
  const badReport = await mcp.call('test.result', { id: bad.testRunId });
  assert.equal(badReport.result.diagnostics[0].code, 'TEST_ASSERTION_FAILED');
  cases.push({ name: 'mismatch-MCP-durable-report', result: badReport });
  for (const [name, definition] of [
    ['empty', { ...source, assertions: [] }],
    ['legacy', { ...source, version: undefined }],
    ['ignored-field', { ...source, commands: [] }],
    ['out-of-range', { ...source, assertions: [{ ...assertion, tick: 3 }] }],
    ['too-many-ticks', { ...source, ticks: 3601 }],
    [
      'invalid-input',
      {
        ...source,
        inputs: [
          { tick: 0, action: 'input:move', phase: 'value', value: null },
        ],
      },
    ],
  ]) {
    await assert.rejects(() => run(name, definition), {
      code: 'NATIVE_TEST_DEFINITION_INVALID',
    });
    cases.push({ name, code: 'NATIVE_TEST_DEFINITION_INVALID' });
  }
  const cancel = new AbortController();
  cancel.abort();
  await assert.rejects(() =>
    registry.executeAsync('test.run', { test }, { signal: cancel.signal }),
  );
  cases.push({ name: 'pre-cancel', rejected: true });
  const pending = registry.executeAsync('test.run', { test });
  await assert.rejects(() => registry.executeAsync('test.run', { test }), {
    code: 'NATIVE_TEST_BUSY',
  });
  assert.equal((await pending).data.status, 'completed');
  cases.push({ name: 'concurrent-admission', code: 'NATIVE_TEST_BUSY' });
  const lateCancel = new AbortController();
  const running = registry.executeAsync(
    'test.run',
    { test: writeTest('cancel-running', { ...source, ticks: 3600 }) },
    { signal: lateCancel.signal },
  );
  setTimeout(() => lateCancel.abort(), 100);
  await assert.rejects(() => running);
  assert.equal(
    (await registry.executeAsync('test.run', { test })).data.status,
    'completed',
  );
  cases.push({ name: 'cancel-and-retry', rejected: true, retry: 'completed' });
  const paged = await mcp.call('test.result', {
    id: ai.testRunId,
    section: 'observations',
    tick: 1,
    objectId: 'fixture:actor',
    limit: 1,
  });
  assert.equal(paged.total, 1);
  assert.equal(paged.items[0].sample.value, 3);
  const summary = await mcp.call('test.result', {
    id: ai.testRunId,
    section: 'summary',
  });
  assert.equal(summary.result.executionRevision, human.executionRevision);
  assert.equal(summary.result.counts.assertions, 1);
  cases.push({ name: 'paged-evidence', observations: paged, summary });
  for (const preset of ['empty-2d', 'empty-3d', 'empty']) {
    manager.closeProject();
    const ordinary = manager.createProject({
      parentDirectory: output,
      directoryName: `ordinary-${preset}`,
      name: 'Native test default',
      preset,
      initializeGit: false,
    });
    const scenePath = join(ordinary.root, 'scenes/main.game.json');
    const scene = JSON.parse(readFileSync(scenePath, 'utf8'));
    scene.objects.push({
      id: 'test:actor',
      name: 'Actor',
      enabled: true,
      parentId: null,
      order: 0,
      components: [],
    });
    writeFileSync(scenePath, JSON.stringify(scene));
    mkdirSync(join(ordinary.root, 'tests'), { recursive: true });
    const definition = {
      version: 'native-project-test/1',
      seed: 7,
      ticks: 2,
      assertions: [
        {
          id: 'test:alive',
          tick: 2,
          target: { objectId: 'test:actor' },
          operator: 'exists',
        },
      ],
    };
    writeFileSync(join(ordinary.root, test), JSON.stringify(definition));
    const ordinaryRegistry = new StudioCommandRegistry({
      projectRoot: ordinary.root,
      kernelCliPath: resolve('target/debug/kernelctl.exe'),
      worldRuntimePath: resolve('target/debug/game-runtime.exe'),
    });
    try {
      const result = (await ordinaryRegistry.executeAsync('test.run', { test }))
        .data;
      assert.equal(result.status, 'completed');
      cases.push({ name: `default-${preset}`, result });
      for (const path of [
        'project.aigame.json',
        'scripts/runtime.json',
        'scenes/main.game.json',
        'capabilities/components.json',
        test,
      ]) {
        const full = join(ordinary.root, path);
        hashes[full] = hash(full);
      }
    } finally {
      ordinaryRegistry.dispose();
    }
  }
  manager.closeProject();
  const failure = manager.createProject({
    parentDirectory: output,
    directoryName: 'script-failure',
    name: 'Native script failure',
    preset: 'empty-2d',
    initializeGit: false,
  });
  cpSync(resolve('fixtures/r10/native-project'), failure.root, {
    recursive: true,
  });
  writeFileSync(
    join(failure.root, 'scripts/movement.ts'),
    `export const movement = {onFixedUpdate(){throw new Error('intentional-native-test-failure');}};`,
  );
  mkdirSync(join(failure.root, 'tests'), { recursive: true });
  writeFileSync(join(failure.root, test), JSON.stringify(source));
  const failureRegistry = new StudioCommandRegistry({
    projectRoot: failure.root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
    worldRuntimePath: resolve('target/debug/game-runtime.exe'),
  });
  try {
    const result = (await failureRegistry.executeAsync('test.run', { test }))
      .data;
    assert.equal(result.status, 'failed');
    assert.equal(result.tick, 0);
    assert.equal(result.assertions[0].status, 'unavailable');
    assert.equal(result.diagnostics[0].file, 'scripts/movement.ts');
    assert.equal(result.diagnostics[0].systemId, 'fixture:movement');
    assert(
      result.diagnostics.some((d) =>
        d.message.includes('intentional-native-test-failure'),
      ),
    );
    cases.push({ name: 'native-script-failure', result });
    for (const path of [
      'project.aigame.json',
      'scripts/runtime.json',
      'scripts/movement.ts',
      'scenes/main.game.json',
      'capabilities/components.json',
      test,
    ]) {
      const full = join(failure.root, path);
      hashes[full] = hash(full);
    }
  } finally {
    failureRegistry.dispose();
  }
  record.human = human;
  record.ai = aiReport;
  record.cases = cases;
  assert.deepEqual(
    await registry.executeNativeLive('runtime.read_state'),
    before,
  );
  const after = await registry.executeNativeLive('runtime.read_trace', query);
  assert.deepEqual(after.observation, observed.observation);
  assert.deepEqual(after.sdkAccess, beforeWork);
  assert.equal(after.tick, 2);
  Object.assign(record, {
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
const status = error ? 'ERROR' : 'PASS';
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status,
      error,
      capabilityStatus: 'IMPLEMENTED_SELECTED_PROTOCOL',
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
