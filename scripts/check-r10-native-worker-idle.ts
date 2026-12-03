import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { NATIVE_WORKER_IDLE_TIMEOUT_MS } from '../studio/runtime-host/native-worker-pool.ts';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';
import { equalParsedJson } from './r10/equal-parsed-json.ts';

const base = resolve('artifacts/r10-native-worker-idle-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const project = join(output, 'project');
const generated = createNativeAccessFixture(project);
const binary = resolve('target/release/game-runtime.exe');
const files = [
  'scripts/check-r10-native-worker-idle.ts',
  'scripts/check-r10-native-worker-pool.ts',
  'studio/runtime-host/native-worker-pool.ts',
  'studio/runtime-host/native-session-host.ts',
  'studio/workspace/runtime-session-worker.ts',
  'docs/testing/R10-NATIVE-WORKER-IDLE-v1.json',
  binary,
  ...generated.map((p) => join(project, p)),
];
const hashes = () =>
  Object.fromEntries(
    files.map((p) => [
      p,
      createHash('sha256').update(readFileSync(p)).digest('hex'),
    ]),
  );
const before = hashes();
const options = {
  observe: true,
  componentObservation: 'presentation-components/1' as const,
};
let session: NativeSessionHost | undefined;
console.log(`Idle policy integration: ${output}`);
try {
  session = await NativeSessionHost.open(project, binary, options);
  await session.close();
  assert.deepEqual(NativeSessionHost.poolResidency, { idle: 1, retiring: 0 });
  session = await NativeSessionHost.open(project, binary, options);
  await session.advance([[]]);
  const saved = await session.checkpoint();
  const activePid = session.pid;
  await delay(NATIVE_WORKER_IDLE_TIMEOUT_MS + 1000);
  assert.equal(session.pid, activePid);
  assert.ok(equalParsedJson(await session.checkpoint(), saved));
  console.log('Active session survived previous idle deadline');
  await session.close();
  const closedAt = performance.now();
  while (
    NativeSessionHost.poolResidency.idle ||
    NativeSessionHost.poolResidency.retiring
  ) {
    assert.ok(
      performance.now() - closedAt < NATIVE_WORKER_IDLE_TIMEOUT_MS + 10000,
      'Idle worker did not retire',
    );
    await delay(100);
  }
  const retiredAfterMs = performance.now() - closedAt;
  assert.ok(retiredAfterMs >= NATIVE_WORKER_IDLE_TIMEOUT_MS);
  session = await NativeSessionHost.open(project, binary, options);
  await session.restore(saved);
  assert.ok(equalParsedJson(await session.checkpoint(), saved));
  const observed = await session.observeNative([
    { object: 'fixture:object-0', component: 'instance:state-0' },
  ]);
  assert.equal(
    (observed.components[0]!.component!.value as { updates: number }).updates,
    1,
  );
  await session.close();
  await NativeSessionHost.shutdownIdleWorkers();
  assert.deepEqual(NativeSessionHost.poolResidency, { idle: 0, retiring: 0 });
  assert.deepEqual(hashes(), before);
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        qualification: 'NOT_RUN',
        scope:
          'Idle resource ownership, active lease protection and reopen state; not memory qualification',
        retiredAfterMs,
        sourceHashesVerified: true,
        hashes: before,
      },
      null,
      2,
    ) + '\n',
  );
  console.log(
    'PASS actual host idle expiration, active ownership and restored state',
  );
} finally {
  await session?.close();
  await NativeSessionHost.shutdownIdleWorkers();
}
