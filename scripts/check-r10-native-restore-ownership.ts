import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { NativeWorldProjection } from '../studio/presentation/native-world-projection.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';

const base = resolve('artifacts/r10-native-restore-ownership-v2');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-')),
  project = join(output, 'project');
createNativeAccessFixture(project);
const binary = resolve('target/debug/game-runtime.exe');
const worker = join(output, 'worker.mjs');
writeFileSync(
  worker,
  `import assert from 'node:assert/strict';
const original=globalThis.structuredClone;
globalThis.structuredClone=(value,options)=>{
 if(value && typeof value.tick==='number' && Array.isArray(value.components) && Array.isArray(value.objects)) throw Error('Unexpected second whole-checkpoint copy');
 return original(value,options);
};
assert.throws(()=>structuredClone({tick:0,components:[],objects:[]}));
await import(${JSON.stringify(pathToFileURL(resolve('studio/workspace/runtime-session-worker.ts')).href)});
`,
);
const hostPath = resolve('studio/runtime-host/native-session-host.ts');
const hostSource = readFileSync(hostPath, 'utf8')
  .replace(/from '([^']+)'/g, (match, specifier: string) =>
    specifier.startsWith('.')
      ? `from ${JSON.stringify(pathToFileURL(resolve(dirname(hostPath), specifier)).href)}`
      : match,
  )
  .replace(
    "new URL('./native-session-worker.ts', import.meta.url)",
    `new URL(${JSON.stringify(pathToFileURL(worker).href)})`,
  );
const isolatedHost = join(output, 'host.ts');
writeFileSync(isolatedHost, hostSource);
const { NativeSessionHost: GuardedHost } = (await import(
  pathToFileURL(isolatedHost).href
)) as { NativeSessionHost: typeof NativeSessionHost };
type Checkpoint = {
  tick: number;
  components: Array<[unknown, { value: { updates: number } }]>;
};
const runs = [];
try {
  for (const observe of [true, false])
    for (const [kind, Factory] of [
      ['direct', NativeProjectSession],
      ['host', NativeSessionHost],
      ['guarded-worker', GuardedHost],
    ] as const) {
      const session = await Factory.open(project, binary, { observe });
      try {
        assert.equal(
          (await session.advance(Array.from({ length: 8 }, () => []))).failure,
          null,
        );
        const saved = (await session.checkpoint()) as Checkpoint,
          expected = structuredClone(saved);
        if (kind === 'direct' && observe) {
          const owned = structuredClone(expected);
          const clone = globalThis.structuredClone;
          let projection: NativeWorldProjection;
          try {
            globalThis.structuredClone = () => {
              throw Error('Unexpected component copy');
            };
            projection = NativeWorldProjection.fromTransferredCheckpoint(owned);
            const badOwned = {
              ...owned,
              components: [...owned.components, owned.components[0]],
            };
            assert.throws(() =>
              NativeWorldProjection.fromTransferredCheckpoint(badOwned),
            );
          } finally {
            globalThis.structuredClone = clone;
          }
          assert.equal(projection.copiedComponents, 0);
          assert.equal(projection.transferredComponents, 512);
          const key = expected.components[0]![0] as {
            object: string;
            component: string;
          };
          const observed = projection.observe([key]);
          (
            observed.components[0]!.component!.value as { updates: number }
          ).updates = 999;
          assert.equal(
            (
              projection.observe([key]).components[0]!.component!.value as {
                updates: number;
              }
            ).updates,
            8,
          );
          const ordinaryInput = structuredClone(expected);
          const ordinary = NativeWorldProjection.fromCheckpoint(ordinaryInput);
          ordinaryInput.components[0]![1].value.updates = 999;
          assert.equal(ordinary.copiedComponents, 512);
          assert.equal(
            (
              ordinary.observe([key]).components[0]!.component!.value as {
                updates: number;
              }
            ).updates,
            8,
          );
        }
        const oldIdentity = observe
          ? (await session.observe([])).session
          : undefined;
        const advanced = session.advance([[], []]);
        const restored = session.restore(saved);
        saved.tick = 999;
        saved.components[0]![1].value.updates = 999;
        assert.equal((await advanced).failure, null);
        await restored;
        if (observe && session instanceof NativeProjectSession)
          assert.equal(session.observationWork?.components, 0);
        assert.deepEqual(await session.checkpoint(), expected);
        assert.equal(session.tick, 8);
        const restoredIdentity = observe
          ? (await session.observe([])).session
          : undefined;
        if (observe) assert.notEqual(restoredIdentity, oldIdentity);
        const bad = structuredClone(expected);
        bad.tick = -1;
        await assert.rejects(session.restore(bad));
        assert.deepEqual(await session.checkpoint(), expected);
        if (observe)
          assert.equal((await session.observe([])).session, restoredIdentity);
        assert.equal((await session.advance([[]])).failure, null);
        const next = (await session.checkpoint()) as Checkpoint;
        assert.equal(next.tick, 9);
        assert.equal(next.components[0]![1].value.updates, 9);
        runs.push({ kind, observe, tick: next.tick });
      } finally {
        await session.close();
      }
    }
} finally {
  await NativeSessionHost.shutdownIdleWorkers();
  await GuardedHost.shutdownIdleWorkers();
}
const files = [
  'scripts/check-r10-native-restore-ownership.ts',
  'docs/testing/R10-NATIVE-RESTORE-OWNERSHIP-v2.json',
  'studio/runtime-host/native-project-session.ts',
  'studio/workspace/runtime-session-worker.ts',
  'studio/presentation/native-world-projection.ts',
  hostPath,
  worker,
  isolatedHost,
  binary,
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      runs,
      hashes: Object.fromEntries(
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
console.log(
  'PASS direct/worker checkpoint ownership, queued mutation isolation and rejection',
  output,
);
