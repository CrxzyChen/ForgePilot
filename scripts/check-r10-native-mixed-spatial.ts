import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeRuntimeClient } from '../studio/runtime-host/adapters/native-runtime-client.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const base = resolve('artifacts/r10-native-mixed-spatial-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const binary = resolve('target/debug/game-runtime.exe');
const files = [
  ...new Set([
    ...nativeRuntimeEvidenceSources(),
    'scripts/check-r10-native-mixed-spatial.ts',
    'docs/testing/R10-NATIVE-MIXED-SPATIAL-v1.json',
  ]),
].sort();
const sha = (file: string) =>
  createHash('sha256').update(readFileSync(file)).digest('hex');
const fingerprint = () =>
  Object.fromEntries(files.map((file) => [file, sha(file)]));
const hashes = fingerprint();
const record = (name: string, value: unknown) =>
  writeFileSync(join(output, name), JSON.stringify(value, null, 2));
const clients: NativeRuntimeClient[] = [];
type Identity = {
  session: string;
  revision: string;
  tick: number;
  transforms2d: unknown;
  transforms3d: unknown;
};
type Saved = { version: number; tick: number; state: { systems: unknown } };
type Advanced = {
  next_tick: number;
  failure: unknown;
  ticks: unknown[];
  work: { module_compilations: number };
};
const vector = (n: number) => ({ x: n, y: n, z: n });
const schema = {
  schemaVersion: '2.0.0-alpha.1',
  components: [
    {
      type: 'render:shape2d',
      label: 'Shape',
      fields: [{ name: 'size', type: 'vec2', default: { x: 2, y: 2 } }],
    },
    {
      type: 'spatial:bounds3d',
      label: 'Bounds',
      fields: [
        { name: 'min', type: 'vec3', default: vector(-1) },
        { name: 'max', type: 'vec3', default: vector(1) },
        { name: 'layers', type: 'number', default: 1 },
      ],
    },
  ],
};
const source = {
  op: 'open',
  spatial: 'mixed-spatial-snapshots/1',
  input_actions: {},
  project_revision: 'd'.repeat(64),
  registry: schema,
  objects: ['mixed:actor'],
  object_states: {
    'mixed:actor': {
      name: 'Actor',
      parent: null,
      enabled: true,
      visible: true,
      order: 0,
    },
  },
  components: [
    [
      { object: 'mixed:actor', component: 'instance:shape' },
      {
        enabled: true,
        component_type: 'render:shape2d',
        value: { size: { x: 2, y: 2 } },
      },
    ],
    [
      { object: 'mixed:actor', component: 'instance:bounds' },
      {
        enabled: true,
        component_type: 'spatial:bounds3d',
        value: { min: vector(-1), max: vector(1), layers: 1 },
      },
    ],
  ],
  modules: [
    {
      id: 'sys:module',
      source: 'scripts/mixed.ts',
      code: `exports.run={onFixedUpdate(ctx){
    const request={kind:'nearest',point:[0,0,2],radius:0,limit:1};
    const two=ctx.querySpatialSnapshot({...request,space:'2d'});
    const three=ctx.querySpatialSnapshot({...request,space:'3d'});
    if(two.space!=='2d'||three.space!=='3d'||two.hits.length!==0||three.hits.length!==(ctx.tick===0?0:1))throw Error('wrong dimension');
    if(two.snapshotTick!==ctx.tick||three.snapshotTick!==ctx.tick)throw Error('wrong snapshot');
    ctx.writeField('mixed:actor','instance:bounds','/max/z',ctx.tick+3);
    ctx.setState({random:ctx.randomU32(),count:(ctx.getState()?.count??0)+1,two,three});
  }};`,
    },
  ],
  systems: [
    {
      id: 'sys:run',
      module: 'sys:module',
      export: 'run',
      writable: [],
      object_namespace: 'mixed',
    },
  ],
  seed: 7,
};
const restoreCommand = (saved: Saved) => ({
  op: 'restore',
  spatial: source.spatial,
  object_state_model: true,
  input_actions: source.input_actions,
  project_revision: source.project_revision,
  registry: source.registry,
  modules: source.modules,
  systems: source.systems,
  checkpoint: saved,
});
function client() {
  const c = new NativeRuntimeClient({
    executable: binary,
    projectRoot: output,
  });
  clients.push(c);
  return c;
}
const checkpoint = (c: NativeRuntimeClient, id: Identity) =>
  c.request<Saved>({
    op: 'checkpoint',
    session: id.session,
    revision: id.revision,
  });
async function advance(
  c: NativeRuntimeClient,
  id: Identity,
  tick: number,
  sequence: number,
  ticks: number,
) {
  const result = await c.request<Advanced>({
    op: 'advance',
    request: {
      protocol: 'native-session/6',
      session: id.session,
      revision: id.revision,
      expected_tick: tick,
      sequence,
      ticks,
      inputs: Array.from({ length: ticks }, () => []),
    },
  });
  assert.equal(result.failure, null);
  assert.equal(result.next_tick, tick + ticks);
  assert.equal(result.work.module_compilations, 1);
  return result;
}
let status = 'FAIL';
let failure: string | null = null;
let binaryHash: string | null = null;
const processes: unknown[] = [];
try {
  for (const [name, args] of [
    [
      'unit',
      [
        'test',
        '--locked',
        '-p',
        'ai-game-runtime',
        '--lib',
        'spatial_mixed',
        '--',
        '--nocapture',
      ],
    ],
    [
      'build',
      [
        'build',
        '--locked',
        '-p',
        'ai-game-runtime',
        '--bin',
        'game-runtime',
      ],
    ],
  ] as const) {
    const run = spawnSync('cargo', [...args], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 180_000,
      maxBuffer: 8 * 1024 * 1024,
    });
    const log = `${run.stdout ?? ''}${run.stderr ?? ''}`;
    writeFileSync(join(output, `${name}.log`), log);
    assert.equal(run.status, 0, String(run.error ?? log));
    if (name === 'unit') assert.match(log, /5 passed; 0 failed; 0 ignored/u);
  }
  binaryHash = sha(binary);
  record('source.json', source);
  const live = client();
  const opened = await live.request<Identity>(source);
  assert(opened.transforms2d);
  assert(opened.transforms3d);
  await advance(live, opened, 0, 0, 2);
  const saved = await checkpoint(live, opened);
  assert.equal(saved.version, 8);
  record('checkpoint.json', saved);
  const expected = await advance(live, opened, 2, 1, 3);
  const final = await checkpoint(live, opened);
  record('expected-final.json', final);
  for (let i = 0; i < 3; i++) {
    const fresh = client();
    const restored = await fresh.request<Identity>(restoreCommand(saved));
    assert.notEqual(restored.session, opened.session);
    assert.equal(restored.revision, opened.revision);
    assert.deepEqual(restored.transforms2d, opened.transforms2d);
    assert.deepEqual(restored.transforms3d, opened.transforms3d);
    assert.deepEqual(await checkpoint(fresh, restored), saved);
    for (const spatial of [
      'shape2d-snapshot/2',
      'bounds3d-snapshot/1',
      undefined,
    ]) {
      await assert.rejects(
        fresh.request({
          ...restoreCommand(saved),
          spatial,
          expected_session: restored.session,
          expected_revision: restored.revision,
        }),
        { code: 'SDK_SPATIAL_MODEL_CONFLICT' },
      );
      assert.deepEqual(await checkpoint(fresh, restored), saved);
    }
    const receipt = await advance(fresh, restored, 2, 0, 3);
    assert.deepEqual(receipt.ticks, expected.ticks);
    assert.deepEqual(await checkpoint(fresh, restored), final);
    processes.push({
      pid: fresh.pid,
      session: restored.session,
      continuedTicks: 3,
      rejectedRestorePreservesSession: true,
    });
    record(`process-${i}.json`, { restored, receipt, final });
    await fresh.dispose();
  }
  assert.equal(sha(binary), binaryHash);
  assert.deepEqual(fingerprint(), hashes);
  status = 'PASS';
} catch (error) {
  failure = String(error);
  process.exitCode = 1;
} finally {
  await Promise.all(clients.map((c) => c.dispose()));
  record('result.json', {
    status,
    qualification: 'NOT_RUN',
    scope:
      'Compiled dual-space correctness, incremental work and three fresh-process continuations; project admission and rendering remain separate',
    hashes,
    hashesVerified: status === 'PASS',
    binary,
    binaryHash,
    processes,
    error: failure,
  });
  console.log(status, 'native mixed spatial', output, failure ?? '');
}
