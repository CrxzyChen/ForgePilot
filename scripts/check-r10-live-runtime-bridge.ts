import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { handleRuntimeBrokerRequest } from '../studio/electron/runtime-broker-http.ts';
import { callNativeRuntimeBridge } from '../studio/server/native-runtime-bridge-client.ts';
import { nativeMcpClient } from './r10/native-mcp-client.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';
import { NATIVE_LIVE_TOOLS } from '../studio/commands/native-live-tools.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { type NativeSdkAccessDiagnostic, validNativeSdkAccessDiagnostic } from '../studio/runtime-host/native-sdk-access-work.ts';
import { runtimeReportView } from '../studio/workspace/runtime-report-view.ts';
import { type NativeSdkSpatialDiagnostic, validNativeSdkSpatialDiagnostic } from '../studio/runtime-host/native-sdk-spatial-work.ts';

const base = resolve('artifacts/r10-live-runtime-bridge-v1');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const files = [
  ...nativeRuntimeEvidenceSources(),
  'scripts/check-r10-live-runtime-bridge.ts',
  'scripts/r10/native-mcp-client.ts',
  'studio/electron/runtime-broker-http.ts',
  'studio/electron/asset-broker-http.ts',
  'studio/server/native-runtime-bridge-client.ts',
  'studio/server/engine-mcp-server.ts',
  'studio/workspace/studio-command-registry.ts',
  'studio/commands/native-live-tools.ts',
  'studio/server/native-runtime-tool-view.ts',
  'docs/testing/R10-LIVE-RUNTIME-DISCOVERY-v1.json',
  'docs/testing/R10-NATIVE-SDK-ACCESS-DIAGNOSTICS-v1.json',
  'docs/testing/R10-NATIVE-SDK-SPATIAL-DIAGNOSTICS-v1.json',
  'docs/testing/R10-NATIVE-PARTIAL-CAPABILITY-CONTRACTS-v3.json',
  'studio/workspace/runtime-report-view.ts',
  'target/debug/game-runtime.exe',
  'target/debug/ui-runtime.exe',
];
const hashes = () =>
  Object.fromEntries(
    files.map((p) => [
      p,
      createHash('sha256').update(readFileSync(p)).digest('hex'),
    ]),
  );
const before = hashes();
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(out, 'settings'),
  engineVersion: 'test',
});
const project = manager.createProject({
  parentDirectory: out,
  directoryName: 'project',
  name: 'Live bridge',
  preset: 'empty-2d',
  initializeGit: false,
});
cpSync(resolve('fixtures/r10/native-project'), project.root, {
  recursive: true,
});
cpSync(
  resolve('tests/fixtures/r10-ui-source/menu.ui.json'),
  join(project.root, 'menu.ui.json'),
);
const spatialManifest = join(project.root, 'scripts/runtime.json');
const spatialConfig = JSON.parse(readFileSync(spatialManifest, 'utf8'));
spatialConfig.version = 'game-project/6';
spatialConfig.builtin_components = [];
spatialConfig.prefabs = [];
writeFileSync(spatialManifest, JSON.stringify(spatialConfig));
const spatialScript = join(project.root, 'scripts/movement.ts');
writeFileSync(
  spatialScript,
  readFileSync(spatialScript, 'utf8')
    .replace(
      'interface GameContext {',
      'interface GameContext { querySpatialSnapshot(query: unknown): unknown;',
    )
    .replace(
      '    const field = {',
      `    const query = { kind: 'nearest', point: [0,0,0], radius: 10, limit: 2 };
    ctx.querySpatialSnapshot(query);
    try { ctx.querySpatialSnapshot({...query, limit: 0}); throw Error('accepted bad query'); }
    catch(e) { if ((e as {code?:string}).code !== 'SDK_SPATIAL_QUERY_LIMIT') throw e; }
    const field = {`,
    ),
);
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  worldRuntimePath: resolve('target/debug/game-runtime.exe'),
  worldRuntimePath: resolve('target/debug/game-runtime.exe'),
});
let root: string | null = project.root;
let currentOwner = registry;
const token = randomUUID();
const server = createServer((req, res) => {
  void handleRuntimeBrokerRequest(
    { token, activeRoot: () => root, owner: () => currentOwner },
    req,
    res,
  );
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const address = server.address();
assert(address && typeof address !== 'string');
const connection = {
  url: `http://127.0.0.1:${address.port}/v1/asset-tools`,
  token,
};
const call = (name: string, args: Record<string, unknown> = {}) =>
  callNativeRuntimeBridge(project.root, name, args, connection);
const cases: string[] = [];
const spatialSamples: NativeSdkSpatialDiagnostic[] = [];
let activeHost: NativeSessionHost | undefined;
// oxlint-disable-next-line typescript/unbound-method -- Preserve the exact static method for restoration; invoke with its class receiver below.
const openHost = NativeSessionHost.open;
NativeSessionHost.open = async (...args: Parameters<typeof openHost>) => {
  const host = await openHost.call(NativeSessionHost, ...args);
  activeHost = host;
  return host;
};
let failure: string | undefined;
const mcp = nativeMcpClient(project.root, connection);
try {
  const discovery = await mcp.listTools();
  assert.match(
    discovery.tools.find((tool) => tool.name === 'runtime.read_trace')!
      .description,
    /sdkAccess/u,
  );
  type SdkTrace = {
    sdkAccess: NativeSdkAccessDiagnostic;
    sdkSpatial: NativeSdkSpatialDiagnostic;
  };
  const stopped = await mcp.call<SdkTrace>('runtime.read_trace', {
    section: 'summary',
  });
  assert.equal(stopped.sdkAccess.status, 'NO_SESSION');
  assert.ok(validNativeSdkAccessDiagnostic(stopped.sdkAccess));
  assert.equal(stopped.sdkSpatial.status, 'NO_SESSION');
  assert.ok(validNativeSdkSpatialDiagnostic(stopped.sdkSpatial));
  spatialSamples.push(stopped.sdkSpatial);
  assert.deepEqual(
    discovery.tools
      .filter((t) => t.name.startsWith('runtime.'))
      .map((t) => t.name)
      .sort(),
    [...NATIVE_LIVE_TOOLS, 'runtime.sdk.describe'].sort(),
  );
  for (const name of [
    'runtime.run',
    'runtime.resume',
    'runtime.restart',
    'runtime.advance_ticks',
  ]) {
    const properties = discovery.tools.find((t) => t.name === name)!.inputSchema
      .properties as Record<string, { maximum?: number }>;
    assert.equal(properties.ticks.maximum, 8);
    if (name === 'runtime.run') {
      assert(!('commands' in properties));
      assert(!('inputs' in properties));
      assert('continuous' in properties);
    }
  }
  const caps = await mcp.call<{ tools: string[] }>('capabilities.list', {});
  assert.deepEqual(
    caps.tools,
    discovery.tools.map((t) => t.name),
  );
  const beforeDiagnosis = (await registry.executeNativeLive(
    'runtime.read_state',
  )) as { status: string; sessionId?: string; tick: number };
  const diagnosis = await mcp.call<{
    state: { status: string; sessionId: string | null; tick: number };
    connectedToStudio: boolean;
  }>('runtime.connection.describe', {});
  assert(diagnosis.connectedToStudio);
  assert.equal(diagnosis.state.status, beforeDiagnosis.status);
  assert.equal(diagnosis.state.sessionId, beforeDiagnosis.sessionId ?? null);
  assert.equal(diagnosis.state.tick, beforeDiagnosis.tick);
  assert.deepEqual(Object.keys(diagnosis.state).sort(), [
    'backend',
    'generation',
    'sequence',
    'sessionId',
    'status',
    'tick',
  ]);
  assert.deepEqual(
    await registry.executeNativeLive('runtime.read_state'),
    beforeDiagnosis,
  );
  assert(!JSON.stringify(diagnosis).includes(token));
  assert(!JSON.stringify(diagnosis).includes(connection.url));
  assert.equal(
    (
      await mcp.call<{ code: string }>(
        'runtime.connection.describe',
        { unknown: true },
        true,
      )
    ).code,
    'RUNTIME_CONNECTION_ARGUMENT',
  );
  cases.push(
    'live-discovery-matches-adapter-limits-and-diagnosis-does-not-start-world',
  );
  const standalone = nativeMcpClient(project.root);
  try {
    const independent = await standalone.call<{
      mode: string;
      connectedToStudio: boolean;
    }>('runtime.connection.describe', {});
    assert.equal(independent.mode, 'standalone');
    assert.equal(independent.connectedToStudio, false);
    assert(
      (await standalone.listTools()).tools.some(
        (t) => t.name === 'runtime.capture_frame',
      ),
    );
  } finally {
    await standalone.close();
  }
  cases.push('standalone-discovery-keeps-independent-ownership-explicit');
  const overBudget = await mcp.call<{ code: string }>(
    'runtime.run',
    { ticks: 9, continuous: false },
    true,
  );
  assert.equal(overBudget.code, 'NATIVE_STUDIO_TICK_LIMIT');
  assert.deepEqual(
    await registry.executeNativeLive('runtime.read_state'),
    beforeDiagnosis,
  );
  await mcp.call('runtime.run', {
    ticks: 1,
    continuous: false,
  });
  const state = (await registry.executeNativeLive('runtime.read_state')) as {
    sessionId: string;
    tick: number;
  };
  const remote = await mcp.call<typeof state>('runtime.read_state', {});
  assert.equal(remote.sessionId, state.sessionId);
  assert.equal(remote.tick, state.tick);
  cases.push('real-stdio-mcp-shares-owning-studio-session');
  const ui = (await registry.executeNativeLive('runtime.ui.open', {
    source: 'menu.ui.json',
    viewport: [1280, 720],
  })) as { token: string };
  const remoteUi = await mcp.call<{ token: string }>('runtime.ui.current', {});
  assert.equal(remoteUi.token, ui.token);
  const publications: unknown[] = [];
  registry.onNativeUiPublication((p) => publications.push(p));
  registry.watchNativeUi(ui.token);
  await mcp.call('runtime.ui.patch', {
    token: ui.token,
    node: 'menu:title',
    fields: { text: '跨进程更新' },
  });
  const snapshot = (await registry.executeNativeLive('runtime.ui.snapshot', {
    token: ui.token,
  })) as { nodes: Array<{ id: string; text: string }> };
  assert.equal(
    snapshot.nodes.find((n) => n.id === 'menu:title')?.text,
    '跨进程更新',
  );
  assert.equal(publications.length, 1);
  cases.push('mcp-patch-updates-owner-ui-and-publishes-once');
  const query = {
    components: [{ object: 'fixture:actor', component: 'instance:position' }],
  };
  type Trace = {
    observation: { components: Array<{ component: { value: { x: number } } }> };
  };
  const initialTrace = (await registry.executeNativeLive(
    'runtime.read_trace',
    query,
  )) as Trace;
  await mcp.call('runtime.input', { action: 'input:move', value: 1 });
  await mcp.call('runtime.step_tick', {});
  const stepped = (await registry.executeNativeLive(
    'runtime.read_state',
  )) as typeof state;
  assert.equal(stepped.sessionId, state.sessionId);
  assert.equal(stepped.tick, state.tick + 1);
  assert.deepEqual(await mcp.call('runtime.read_state', {}), stepped);
  const trace = await mcp.call<Trace>('runtime.read_trace', query);
  assert.equal(
    trace.observation.components[0].component.value.x,
    initialTrace.observation.components[0].component.value.x + 1,
  );
  assert.deepEqual(
    trace.observation,
    ((await registry.executeNativeLive('runtime.read_trace', query)) as Trace)
      .observation,
  );
  cases.push('remote-input-and-step-use-owner-world');
  const transportBefore = activeHost!.transportWork;
  const humanTrace = (await registry.executeNativeLive(
    'runtime.read_trace',
  )) as SdkTrace;
  const remoteTrace = await mcp.call<SdkTrace>('runtime.read_trace', {});
  const remoteSummary = await mcp.call<SdkTrace>('runtime.read_trace', {
    section: 'summary',
  });
  assert.deepEqual(remoteTrace.sdkAccess, humanTrace.sdkAccess);
  assert.deepEqual(remoteSummary.sdkAccess, humanTrace.sdkAccess);
  assert.deepEqual(remoteTrace.sdkSpatial, humanTrace.sdkSpatial);
  assert.deepEqual(remoteSummary.sdkSpatial, humanTrace.sdkSpatial);
  const spatialCapabilities = await mcp.call<{
    capabilities: Array<{
      contract?: {
        costs: Array<{
          operation: string;
          counterStatus: string;
          counters: string[];
        }>;
      };
    }>;
  }>('capabilities.list', {});
  const spatialCosts = spatialCapabilities.capabilities.flatMap(
    (c) =>
      c.contract?.costs.filter(
        (cost) => cost.operation === 'ctx.querySpatialSnapshot',
      ) ?? [],
  );
  assert(spatialCosts.length > 0);
  for (const cost of spatialCosts) {
    assert.equal(cost.counterStatus, 'AVAILABLE');
    assert.deepEqual(cost.counters, [
      'runtime.read_trace.sdkSpatial.sample.counters.query_spatial_snapshot',
    ]);
    const path = cost.counters[0]!.slice('runtime.read_trace.'.length).split(
      '.',
    );
    const count = path.reduce<unknown>(
      (value, key) => (value as Record<string, unknown>)[key],
      remoteSummary,
    );
    assert.equal(count, 4);
  }
  cases.push(
    'discovered-spatial-counter-address-resolves-to-real-owner-sample',
  );
  assert.ok(validNativeSdkSpatialDiagnostic(humanTrace.sdkSpatial));
  assert.equal(humanTrace.sdkSpatial.status, 'OBSERVED');
  if (humanTrace.sdkSpatial.status !== 'OBSERVED')
    throw Error('Missing spatial sample');
  assert.equal(humanTrace.sdkSpatial.sample.session, state.sessionId);
  assert.equal(humanTrace.sdkSpatial.sample.sampledTick, 2);
  assert.equal(humanTrace.sdkSpatial.sample.failedTick, false);
  assert.equal(humanTrace.sdkSpatial.sample.counters.query_spatial_snapshot, 4);
  spatialSamples.push(structuredClone(humanTrace.sdkSpatial));
  humanTrace.sdkSpatial.sample.counters.query_spatial_snapshot = 999;
  assert.deepEqual(
    (await mcp.call<SdkTrace>('runtime.read_trace', {})).sdkSpatial,
    remoteTrace.sdkSpatial,
  );
  for (const bad of [
    { version: 'unknown' },
    { ...remoteTrace.sdkSpatial, extra: true },
    {
      ...remoteTrace.sdkSpatial,
      sample: {
        ...humanTrace.sdkSpatial.sample,
        counters: {
          ...humanTrace.sdkSpatial.sample.counters,
          query_spatial_snapshot: -1,
        },
      },
    },
  ])
    assert.throws(
      () => runtimeReportView({ sdkSpatial: bad }, { section: 'summary' }),
      { code: 'RUNTIME_TRACE_DIAGNOSTIC_INVALID' },
    );
  cases.push('sdk-spatial-human-mcp-full-summary-isolated-no-native-polling');

  assert.deepEqual(activeHost!.transportWork, transportBefore);
  assert.ok(validNativeSdkAccessDiagnostic(humanTrace.sdkAccess));
  assert.equal(humanTrace.sdkAccess.qualification, 'NOT_EVALUATED');
  assert.equal(humanTrace.sdkAccess.status, 'OBSERVED');
  if (humanTrace.sdkAccess.status !== 'OBSERVED') throw Error('Missing sample');
  assert.equal(humanTrace.sdkAccess.sample.session, state.sessionId);
  assert.equal(humanTrace.sdkAccess.sample.sampledTick, 2);
  assert.equal(humanTrace.sdkAccess.sample.counters.read_batch, 2);
  assert.equal(humanTrace.sdkAccess.sample.counters.write_batch, 2);
  assert.equal(humanTrace.sdkAccess.sample.failedTick, false);
  humanTrace.sdkAccess.sample.counters.read_batch = 999;
  assert.deepEqual(
    (await mcp.call<SdkTrace>('runtime.read_trace', {})).sdkAccess,
    remoteTrace.sdkAccess,
  );
  assert.throws(
    () =>
      runtimeReportView(
        { sdkAccess: { version: 'unknown' } },
        { section: 'summary' },
      ),
    { code: 'RUNTIME_TRACE_DIAGNOSTIC_INVALID' },
  );
  cases.push('sdk-access-human-mcp-full-summary-isolated-no-native-polling');
  await assert.rejects(
    callNativeRuntimeBridge(
      project.root,
      'runtime.read_state',
      {},
      { ...connection, token: 'wrong' },
    ),
  );
  await assert.rejects(
    callNativeRuntimeBridge(
      join(project.root, 'other'),
      'runtime.read_state',
      {},
      connection,
    ),
    { code: 'ASSET_BROKER_PROJECT_REJECTED' },
  );
  const unsupported = await mcp.call<{ code: string }>(
    'runtime.capture_frame',
    {},
    true,
  );
  assert.equal(unsupported.code, 'RUNTIME_BRIDGE_TOOL_UNSUPPORTED');
  assert.equal(
    ((await registry.executeNativeLive('runtime.read_state')) as typeof state)
      .tick,
    stepped.tick,
  );
  cases.push('wrong-auth-project-and-unsupported-command-fail-closed');
  const movementPath = join(project.root, 'scripts/movement.ts');
  const movement = readFileSync(movementPath, 'utf8');
  writeFileSync(join(out, 'movement-before.ts'), movement);
  const failingMovement = movement.replace(
    '\n  },',
    "\n    throw Error('diagnostic failure fixture');\n  },",
  );
  assert.notEqual(failingMovement, movement);
  writeFileSync(movementPath, failingMovement);
  writeFileSync(join(out, 'movement-failed.ts'), failingMovement);
  try {
    await mcp.call('runtime.restart', { ticks: 1, continuous: false });
    const failed = await mcp.call<SdkTrace>('runtime.read_trace', {
      section: 'summary',
    });
    assert.equal(failed.sdkAccess.status, 'OBSERVED');
    if (failed.sdkAccess.status !== 'OBSERVED')
      throw Error('Missing failed sample');
    assert.notEqual(failed.sdkAccess.sample.session, state.sessionId);
    assert.equal(failed.sdkAccess.sample.sampledTick, 0);
    assert.equal(failed.sdkAccess.sample.failedTick, true);
    assert.equal(failed.sdkAccess.sample.counters.read_batch, 1);
    assert.equal(failed.sdkAccess.sample.counters.write_batch, 1);
    assert.ok(validNativeSdkSpatialDiagnostic(failed.sdkSpatial));
    assert.equal(failed.sdkSpatial.status, 'OBSERVED');
    if (failed.sdkSpatial.status !== 'OBSERVED')
      throw Error('Missing failed spatial sample');
    assert.notEqual(failed.sdkSpatial.sample.session, state.sessionId);
    assert.equal(failed.sdkSpatial.sample.sampledTick, 0);
    assert.equal(failed.sdkSpatial.sample.failedTick, true);
    assert.equal(failed.sdkSpatial.sample.counters.query_spatial_snapshot, 2);
    spatialSamples.push(failed.sdkSpatial);
  } finally {
    writeFileSync(movementPath, movement);
  }
  await mcp.call('runtime.stop', {});
  assert.equal(
    (await mcp.call<SdkTrace>('runtime.read_trace', {})).sdkAccess.status,
    'NO_SESSION',
  );
  cases.push('sdk-access-failure-work-restart-isolation-and-stop');
  const stoppedSpatial = (await mcp.call<SdkTrace>('runtime.read_trace', {}))
    .sdkSpatial;
  assert.equal(stoppedSpatial.status, 'NO_SESSION');
  spatialSamples.push(stoppedSpatial);
  cases.push('sdk-spatial-failure-work-restart-isolation-and-stop');

  writeFileSync(
    join(project.root, 'scripts/scenes.json'),
    JSON.stringify({
      version: 'native-scene-catalog/1',
      scenes: { 'fixture:again': { manifest: 'scripts/runtime.json' } },
    }),
  );
  await mcp.call('runtime.run', { ticks: 1, continuous: false });
  const beforeSwitch = await mcp.call<{
    sessionId: string;
    generation: number;
    tick: number;
  }>('runtime.read_state', {});
  await mcp.call('runtime.switch_scene', {
    sceneId: 'fixture:again',
    sessionId: beforeSwitch.sessionId,
    generation: beforeSwitch.generation,
    expectedTick: beforeSwitch.tick,
  });
  const unsampled = await mcp.call<SdkTrace>('runtime.read_trace', {
    section: 'summary',
  });
  assert.equal(unsampled.sdkAccess.status, 'NOT_SAMPLED');
  assert.ok(validNativeSdkAccessDiagnostic(unsampled.sdkAccess));
  assert.equal(unsampled.sdkSpatial.status, 'NOT_SAMPLED');
  assert.ok(validNativeSdkSpatialDiagnostic(unsampled.sdkSpatial));
  spatialSamples.push(unsampled.sdkSpatial);

  await mcp.call('runtime.step_tick', {});
  const switched = await mcp.call<SdkTrace>('runtime.read_trace', {});
  assert.equal(switched.sdkAccess.status, 'OBSERVED');
  if (switched.sdkAccess.status !== 'OBSERVED')
    throw Error('Missing new-world sample');
  assert.notEqual(switched.sdkAccess.sample.session, beforeSwitch.sessionId);
  assert.equal(switched.sdkAccess.sample.sampledTick, 1);
  assert.equal(switched.sdkAccess.sample.counters.read_batch, 1);
  assert.equal(switched.sdkAccess.sample.counters.write_batch, 1);
  assert.ok(validNativeSdkSpatialDiagnostic(switched.sdkSpatial));
  assert.equal(switched.sdkSpatial.status, 'OBSERVED');
  if (switched.sdkSpatial.status !== 'OBSERVED')
    throw Error('Missing switched spatial sample');
  assert.notEqual(switched.sdkSpatial.sample.session, beforeSwitch.sessionId);
  assert.equal(switched.sdkSpatial.sample.sampledTick, 1);
  assert.equal(switched.sdkSpatial.sample.failedTick, false);
  assert.equal(switched.sdkSpatial.sample.counters.query_spatial_snapshot, 2);
  spatialSamples.push(switched.sdkSpatial);
  cases.push(
    'sdk-spatial-scene-replacement-is-unsampled-until-new-world-executes',
  );

  cases.push(
    'sdk-access-scene-replacement-is-unsampled-until-new-world-executes',
  );
  for (const bad of [
    { url: connection.url },
    { url: 'not-a-url', token },
    { url: 'http://example.com', token },
  ])
    await assert.rejects(
      callNativeRuntimeBridge(project.root, 'runtime.read_state', {}, bad),
      { code: 'RUNTIME_BRIDGE_CONNECTION' },
    );
  cases.push('missing-malformed-and-nonloopback-connection-rejected');
  for (const incomplete of [
    { url: '', token },
    { url: connection.url, token: '' },
  ]) {
    const incompleteMcp = nativeMcpClient(project.root, incomplete);
    try {
      const result = await incompleteMcp.call<{ code: string }>(
        'runtime.read_state',
        {},
        true,
      );
      assert.equal(result.code, 'RUNTIME_BRIDGE_CONNECTION');
    } finally {
      await incompleteMcp.close();
    }
  }
  cases.push('partial-mcp-connection-configuration-never-creates-local-world');
  let release!: (value: unknown) => void;
  let entered!: () => void;
  const started = new Promise<void>((r) => {
    entered = r;
  });
  currentOwner = {
    lifetimeSignal: new AbortController().signal,
    executeNativeLive: () => {
      entered();
      return new Promise((r) => {
        release = r;
      });
    },
  } as unknown as StudioCommandRegistry;
  const late = call('runtime.read_state');
  const rejected = assert.rejects(late, { code: 'WORKSPACE_CHANGED' });
  await started;
  root = null;
  currentOwner = registry;
  release({ sessionId: 'old' });
  await rejected;
  root = project.root;
  cases.push('project-replacement-discards-in-flight-old-owner-reply');
  await new Promise<void>((r, j) => server.close((e) => (e ? j(e) : r())));
  await assert.rejects(call('runtime.read_state'), {
    code: 'RUNTIME_BRIDGE_UNAVAILABLE',
  });
  const disconnected = await mcp.call<{ code: string }>(
    'runtime.read_state',
    {},
    true,
  );
  assert.equal(disconnected.code, 'RUNTIME_BRIDGE_UNAVAILABLE');
  assert.equal(
    (await mcp.call<{ code: string }>('runtime.connection.describe', {}, true))
      .code,
    'RUNTIME_BRIDGE_UNAVAILABLE',
  );
  cases.push('disconnected-mcp-never-falls-back-to-local-world');
} catch (error) {
  failure = error instanceof Error ? error.stack : String(error);
} finally {
  NativeSessionHost.open = openHost;
  await mcp.close();
  await registry.executeNativeLive('runtime.stop').catch(() => {});
  registry.dispose();
  server.closeAllConnections();
  if (server.listening) await new Promise<void>((r) => server.close(() => r()));
}
const after = hashes();
if (JSON.stringify(before) !== JSON.stringify(after))
  failure = 'Source changed during test';
writeFileSync(
  join(out, 'result.json'),
  JSON.stringify(
    {
      result: failure ? 'FAIL' : 'PASS',
      cases,
      spatialSamples,
      failure,
      sources: before,
      limits: { mountedView: 'NOT_RUN', performance: 'NOT_RUN' },
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ out, cases, failure }));
if (failure) process.exitCode = 1;
