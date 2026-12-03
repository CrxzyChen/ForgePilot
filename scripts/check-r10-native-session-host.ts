import { NativeSessionHost as FaultHost } from '../studio/runtime-host/native-session-host.ts';
import { createHostPresentationDecoders } from '../studio/presentation/host-presentation-decoders.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';

const base = resolve('artifacts/r10-native-session-host-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const project = join(output, 'project');
createNativeAccessFixture(project);
const binary = resolve('target/debug/game-runtime.exe');
const direct = await NativeProjectSession.open(project, binary, {
  observe: true,
});
let expected: unknown;
const deltas: unknown[] = [];
try {
  for (let i = 0; i < 4; i++)
    deltas.push(
      ...(await direct.advance(Array.from({ length: 8 }, () => []))).ticks,
    );
  expected = await direct.checkpoint();
} finally {
  await direct.close();
}
const runs = [];
for (let repetition = 0; repetition < 3; repetition++) {
  const host = await NativeSessionHost.open(project, binary, { observe: true });
  const pid = host.pid!;
  try {
    const actual = [];
    for (let i = 0; i < 4; i++) {
      const receipt = await host.advance(Array.from({ length: 8 }, () => []));
      assert.equal(receipt.failure, null);
      actual.push(...receipt.ticks);
      if (i === 1) {
        const saved = await host.checkpoint();
        await host.restore(saved);
        assert.deepEqual(await host.checkpoint(), saved);
      }
    }
    assert.deepEqual(actual, deltas);
    assert.deepEqual(await host.checkpoint(), expected);
    assert.equal(host.tick, 32);
    const observed = (await host.observe([
      { object: 'fixture:object-0', component: 'instance:state-0' },
    ])) as { components: Array<{ component: { value: { updates: number } } }> };
    assert.equal(observed.components[0]!.component.value.updates, 32);
    runs.push({ repetition, pid, tick: host.tick });
  } finally {
    await host.close();
  }
  await host.close();
  assert.equal(host.tick, 32, 'Closing preserves the last committed tick');
  assert.deepEqual(NativeSessionHost.poolResidency, { idle: 1, retiring: 0 });
  assert.deepEqual(host.residency, { worker: 0, native: 0, requests: 0 });
  assert.throws(() => process.kill(pid, 0));
  await assert.rejects(host.advance([[]]), { code: 'NATIVE_LIFECYCLE_CLOSED' });
}
const source = join(project, 'scripts/work.ts');
const originalSource = readFileSync(source, 'utf8');
// Same cache key as the preceding sessions: reusing a compiler must still
// reload and validate changed project source, rather than replaying old code.
writeFileSync(source, 'export const invalid = ;');
await assert.rejects(
  NativeSessionHost.open(project, binary, { observe: true }),
  {
    code: 'NATIVE_COMPILE_FAILED',
  },
);
assert.deepEqual(NativeSessionHost.poolResidency, { idle: 0, retiring: 0 });
writeFileSync(source, originalSource);
writeFileSync(source, 'export const update={onFixedUpdate(){for(;;){}}};');
const slow = await NativeSessionHost.open(project, binary);
const pid = slow.pid!;
const pending = Array.from({ length: 16 }, () =>
  assert.rejects(slow.advance([[]]), { code: 'NATIVE_LIFECYCLE_CLOSED' }),
);
await assert.rejects(slow.advance([[]]), {
  code: 'NATIVE_LIFECYCLE_QUEUE_LIMIT',
});
await delay(50);
const started = performance.now();
await slow.close();
await Promise.all(pending);
const closeMs = performance.now() - started;
assert(closeMs < 1000);
assert.throws(() => process.kill(pid, 0));
assert.deepEqual(slow.residency, { worker: 0, native: 0, requests: 0 });
// Fault injection changes only the worker entry in an artifact-local host copy.
// Production still owns the real child handle and performs all cleanup.
const crashWorker = join(output, 'crash-worker.mjs');
writeFileSync(
  crashWorker,
  `import { parentPort } from 'node:worker_threads';
await import(${JSON.stringify(pathToFileURL(resolve('studio/workspace/runtime-session-worker.ts')).href)});
parentPort.on('message', message => {
  if (message.kind === 'request') throw new Error('Injected worker failure');
});
`,
);
const crashed = await FaultHost.open(
  project,
  binary,
  {},
  {
    workerUrl: pathToFileURL(crashWorker),
    decoders: createHostPresentationDecoders,
  },
);
const crashPid = crashed.pid;
await assert.rejects(crashed.advance([[]]), {
  code: 'NATIVE_HOST_WORKER_FAILED',
});
await crashed.close();
assert.throws(() => process.kill(crashPid, 0));
assert.deepEqual(crashed.residency, { worker: 0, native: 0, requests: 0 });
writeFileSync(source, 'export const invalid = ;');
await assert.rejects(NativeSessionHost.open(project, binary), {
  code: 'NATIVE_COMPILE_FAILED',
});
writeFileSync(source, originalSource);
await assert.rejects(
  NativeSessionHost.open(project, join(output, 'missing.exe')),
);
const files = [
  'studio/resource-validation/native-object-observation.ts',
  'studio/resource-validation/native-component-observation.ts',
  'studio/resource-validation/native-component-value.ts',
  'studio/runtime-host/native-host-reply.ts',
  'studio/runtime-host/native-worker-pool.ts',
  'studio/runtime-host/native-pipe-chunk.ts',
  'studio/runtime-host/native-session-host.ts',
  'studio/workspace/runtime-session-worker.ts',
  'studio/runtime-host/native-project-session.ts',
  'studio/runtime-host/adapters/native-runtime-client.ts',
  'scripts/check-r10-native-session-host.ts',
  'docs/testing/R10-NATIVE-SESSION-HOST-v1.json',
  binary,
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      correctness: 'PASS',
      qualification: 'NOT_RUN',
      runs,
      closeMs,
      workerCrash: {
        childExited: true,
        pendingRejected: true,
        residency: crashed.residency,
      },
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
  'PASS native bounded host: full RPC parity, restore, observation, queue limit and owner cleanup',
  output,
);
