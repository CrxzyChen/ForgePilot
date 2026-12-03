import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';
import { prepareNativeProject } from '../studio/compiler/native-project-loader.ts';
import { NativeRuntimeClient } from '../studio/runtime-host/adapters/native-runtime-client.ts';

type Key = { object: string; component: string };
type Data = {
  component_type: string | null;
  enabled?: boolean;
  value: unknown;
};
type Identity = { session: string; revision: string; tick: number };
type Observation = Identity & {
  version: string;
  components: Array<{
    key: Key;
    objectExists: boolean;
    component: Data | null;
  }>;
};
type Checkpoint = {
  tick: number;
  components: Array<[Key, Data]>;
  objects: string[];
};
const base = resolve('artifacts/r10-native-component-observation-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-')),
  root = join(output, 'project');
const generated = createNativeAccessFixture(root);
const paths = [
  'crates/engine-world/src/native_components.rs',
  'crates/engine-world/src/native_components/observation.rs',
  'crates/engine-runtime/src/native_execution.rs',
  'crates/engine-runtime/src/native_session/observation.rs',
  'crates/engine-runtime/src/native_session.rs',
  'crates/engine-runtime/src/native_session/observation_tests.rs',
  'crates/engine-runtime/src/bin/game-runtime.rs',
  'scripts/check-r10-native-component-observation.ts',
  'docs/testing/R10-NATIVE-COMPONENT-OBSERVATION-v1.json',
  'target/debug/game-runtime.exe',
  ...generated.map((p) => join(root, p)),
];
const hash = (p: string) =>
  createHash('sha256').update(readFileSync(p)).digest('hex');
const hashes = Object.fromEntries(paths.map((p) => [p, hash(p)]));
const records = [];
for (let repetition = 0; repetition < 3; repetition++) {
  const client = new NativeRuntimeClient({
    executable: resolve('target/debug/game-runtime.exe'),
    projectRoot: root,
  });
  try {
    const source = prepareNativeProject(root);
    const identity = await client.request<Identity>(source);
    const key = { object: 'fixture:object-0', component: 'instance:state-0' };
    const selected = [
      key,
      { object: 'fixture:object-511', component: 'instance:state-511' },
      { object: 'fixture:object-0', component: 'instance:missing' },
      { object: 'fixture:missing', component: 'instance:missing' },
      key,
    ];
    const query = (id: Identity) => ({
      op: 'observe_components',
      request: {
        version: 'native-component-observation/1',
        session: id.session,
        revision: id.revision,
        expected_tick: id.tick,
        components: selected,
      },
    });
    const checkpoint = (id: Identity) =>
      client.request<Checkpoint>({
        op: 'checkpoint',
        session: id.session,
        revision: id.revision,
      });
    const verify = async (id: Identity) => {
      const saved = await checkpoint(id);
      const before = client.work.receivedBytes;
      const result = await client.request<Observation>(query(id));
      const bytes = client.work.receivedBytes - before;
      assert.equal(result.version, 'native-component-observation/1');
      assert.equal(result.tick, id.tick);
      assert.equal(result.session, id.session);
      assert.equal(result.revision, id.revision);
      assert.deepEqual(
        result.components,
        selected.map((key) => ({
          key,
          objectExists: saved.objects.includes(key.object),
          component:
            saved.components.find(
              ([k]) => k.object === key.object && k.component === key.component,
            )?.[1] ?? null,
        })),
      );
      assert(
        bytes < 8192,
        'Five selected entries unexpectedly serialized the full world',
      );
      result.components[0]!.component!.value = { modified: true };
      assert.deepEqual(await checkpoint(id), saved);
      return { tick: id.tick, bytes };
    };
    const samples = [await verify(identity)];
    const advance = {
      op: 'advance',
      request: {
        protocol: 'native-session/6',
        session: identity.session,
        revision: identity.revision,
        sequence: 0,
        expected_tick: 0,
        ticks: 8,
        inputs: Array.from({ length: 8 }, () => []),
      },
    };
    const advanced = await client.request<{
      failure: unknown;
      next_tick: number;
    }>(advance);
    assert.equal(advanced.failure, null);
    assert.equal(advanced.next_tick, 8);
    const at8 = { ...identity, tick: 8 };
    samples.push(await verify(at8));
    assert.deepEqual(await client.request(advance), advanced);
    const saved = await checkpoint(at8);
    const invalid: [unknown, string][] = [
      [query(identity), 'SDK_OBSERVATION_TICK'],
      [
        {
          ...query(at8),
          request: { ...query(at8).request, session: 'session:stale' },
        },
        'SDK_SESSION_IDENTITY_CONFLICT',
      ],
      [
        {
          ...query(at8),
          request: { ...query(at8).request, revision: 'stale' },
        },
        'SDK_SESSION_IDENTITY_CONFLICT',
      ],
      [
        {
          ...query(at8),
          request: { ...query(at8).request, version: 'unknown' },
        },
        'SDK_OBSERVATION_VERSION',
      ],
      [
        { ...query(at8), request: { ...query(at8).request, unexpected: true } },
        'SDK_REQUEST_INVALID',
      ],
      [
        {
          ...query(at8),
          request: {
            ...query(at8).request,
            components: Array.from({ length: 257 }, () => key),
          },
        },
        'SDK_OBSERVATION_LIMIT',
      ],
      [
        {
          ...query(at8),
          request: {
            ...query(at8).request,
            components: [{ object: 'invalid', component: 'instance:x' }],
          },
        },
        'SDK_OBSERVATION_KEY',
      ],
    ];
    for (const [command, code] of invalid) {
      await assert.rejects(client.request(command), { code });
      assert.deepEqual(await checkpoint(at8), saved);
    }
    const restored = await client.request<Identity>({
      op: 'restore',
      expected_session: at8.session,
      expected_revision: at8.revision,
      object_state_model: source.object_states !== undefined,
      spatial: source.spatial,
      input_actions: source.input_actions,
      project_revision: source.project_revision,
      registry: source.registry,
      checkpoint: saved,
      modules: source.modules,
      systems: source.systems,
    });
    assert.notEqual(restored.session, at8.session);
    await assert.rejects(client.request(query(at8)), {
      code: 'SDK_SESSION_IDENTITY_CONFLICT',
    });
    samples.push(await verify(restored));
    records.push({ pid: client.pid, samples, rejections: invalid.length + 1 });
  } finally {
    await client.dispose();
  }
}
assert.equal(new Set(records.map((r) => r.pid)).size, 3);
assert(paths.every((p) => hash(p) === hashes[p]));
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      scope:
        'Versioned native process component observation; no default Studio mirror removal or memory qualification',
      records,
      hashes,
    },
    null,
    2,
  ),
);
console.log('PASS native component observation:', output);
