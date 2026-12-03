import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { NativeSessionHost as SourceNativeSessionHost } from '../studio/workspace/session-host-service.ts';

const moduleIndex = process.argv.indexOf('--host-module');
const hostModule =
  moduleIndex >= 0
    ? resolve(process.argv[moduleIndex + 1]!)
    : resolve('studio/workspace/session-host-service.ts');
const NativeSessionHost: typeof SourceNativeSessionHost =
  moduleIndex >= 0
    ? (await import(pathToFileURL(hostModule).href)).NativeSessionHost
    : SourceNativeSessionHost;

const base = resolve('artifacts/r10-native-worker-save-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const root = join(output, 'project'),
  storage = join(output, 'saves');
cpSync(resolve('fixtures/r10/native-render-2d'), root, { recursive: true });
const binary = resolve('target/debug/game-runtime.exe');
const persistence = { root: storage, gameId: 'fixture:worker-save' };
const hosts: SourceNativeSessionHost[] = [];
async function open(
  configuration: typeof persistence | undefined = persistence,
  project = root,
) {
  const host = await NativeSessionHost.open(project, binary, {
    render: true,
    persistence: configuration,
  });
  hosts.push(host);
  return host;
}
try {
  const first = await open();
  const advance = first.advance([
    [{ action: 'input:move', phase: 'value', value: 2 }],
    [],
    [],
  ]);
  const pendingSave = first.savePersistent('slot');
  const after = first.advance([[], []]);
  const [initial, saved, continued] = await Promise.all([
    advance,
    pendingSave,
    after,
  ]);
  assert.equal(initial.failure, null);
  assert.equal(saved.status, 'saved');
  assert.equal(saved.tick, 3);
  assert.equal(continued.failure, null);
  assert.equal(continued.next_tick, 5);
  const expected = await first.checkpoint();
  const expectedRender = first.renderSnapshot(0, 1)!.payload;
  const firstPid = first.pid;
  await first.close();
  assert.deepEqual(first.residency, { worker: 0, native: 0, requests: 0 });
  assert.throws(() => process.kill(firstPid!, 0));
  assert.equal(NativeSessionHost.poolResidency.idle, 1);

  const second = await open();
  assert.notEqual(second.pid, firstPid);
  assert.equal(second.tick, 0);
  const loaded = await second.loadPersistent('slot');
  assert.equal(loaded.status, 'loaded');
  assert.equal(loaded.tick, 3);
  assert.equal(second.tick, 3);
  assert.equal(loaded.sha256, saved.sha256);
  const replayed = await second.advance([[], []]);
  assert.deepEqual(replayed.ticks, continued.ticks);
  assert.deepEqual(await second.checkpoint(), expected);
  assert.deepEqual(second.renderSnapshot(0, 1)!.payload, expectedRender);
  const slotPath = join(storage, 'slot.json'),
    slotBytes = readFileSync(slotPath);
  await assert.rejects(second.savePersistent('../escape'), {
    code: 'SAVE_SLOT_INVALID',
  });
  assert.deepEqual(await second.checkpoint(), expected);
  assert.deepEqual(readFileSync(slotPath), slotBytes);
  await second.close();

  // Independent Node host: no saved checkpoint or worker is passed in memory.
  const readerPath = join(output, 'reader.mjs');
  writeFileSync(
    readerPath,
    `
import {NativeSessionHost} from ${JSON.stringify(pathToFileURL(hostModule).href)};
import {encodeNativeCheckpoint} from ${JSON.stringify(pathToFileURL(resolve('studio/runtime-host/native-persistent-save.ts')).href)};
const host=await NativeSessionHost.open(${JSON.stringify(root)},${JSON.stringify(binary)},{persistence:${JSON.stringify(persistence)}});
try {
 const receipt=await host.loadPersistent('slot');
 if(receipt.status!=='loaded'||receipt.tick!==3)throw Error('Wrong persisted tick');
 const advanced=await host.advance([[],[]]);
 if(advanced.failure)throw Error('Continuation failed');
 console.log(encodeNativeCheckpoint({pid:process.pid,nativePid:host.pid,tick:host.tick,checkpoint:await host.checkpoint()}));
} finally {await host.close();await NativeSessionHost.shutdownIdleWorkers();}
`,
  );
  const freshProcess = spawnSync(process.execPath, [readerPath], {
    windowsHide: true,
    encoding: 'utf8',
    timeout: 30000,
    maxBuffer: 4 * 1024 * 1024,
  });
  assert.equal(freshProcess.error, undefined);
  assert.equal(freshProcess.status, 0, freshProcess.stderr);
  const fresh = JSON.parse(freshProcess.stdout);
  assert.notEqual(fresh.pid, process.pid);
  assert.notEqual(fresh.nativePid, firstPid);
  assert.equal(fresh.tick, 5);
  assert.deepEqual(fresh.checkpoint, expected);

  const anotherRoot = await open({
    ...persistence,
    root: join(output, 'other-saves'),
  });
  assert.equal((await anotherRoot.loadPersistent('slot')).status, 'missing');
  await anotherRoot.close();
  const anotherGame = await open({
    ...persistence,
    gameId: 'fixture:other-game',
  });
  await assert.rejects(anotherGame.loadPersistent('slot'), {
    code: 'SAVE_GAME_MISMATCH',
  });
  assert.equal(anotherGame.tick, 0);
  await anotherGame.close();
  // Passing no configuration must remain unavailable even after a configured lease.
  const unconfigured = await NativeSessionHost.open(root, binary);
  hosts.push(unconfigured);
  await assert.rejects(unconfigured.savePersistent('slot'), {
    code: 'NATIVE_SAVE_NOT_CONFIGURED',
  });
  await assert.rejects(unconfigured.loadPersistent('slot'), {
    code: 'NATIVE_SAVE_NOT_CONFIGURED',
  });
  await unconfigured.close();

  const slowRoot = join(output, 'slow-project');
  cpSync(root, slowRoot, { recursive: true });
  writeFileSync(
    join(slowRoot, 'scripts/movement.ts'),
    'export const movement={onFixedUpdate(){for(;;){}}};',
  );
  const slow = await open(persistence, slowRoot);
  const slowPid = slow.pid!;
  const rejectedTick = assert.rejects(slow.advance([[]]), {
    code: 'NATIVE_LIFECYCLE_CLOSED',
  });
  const rejectedSave = assert.rejects(slow.savePersistent('slot'), {
    code: 'NATIVE_LIFECYCLE_CLOSED',
  });
  assert.equal(slow.residency.requests, 2);
  await delay(50);
  await slow.close();
  await Promise.all([rejectedTick, rejectedSave]);
  assert.deepEqual(slow.residency, { worker: 0, native: 0, requests: 0 });
  assert.throws(() => process.kill(slowPid, 0));
  assert.deepEqual(readFileSync(slotPath), slotBytes);
  await NativeSessionHost.shutdownIdleWorkers();
  assert.deepEqual(NativeSessionHost.poolResidency, { idle: 0, retiring: 0 });
  const files = [
    hostModule,
    'studio/runtime-host/native-session-host.ts',
    'studio/workspace/runtime-session-worker.ts',
    'studio/runtime-host/native-project-session.ts',
    'studio/runtime-host/native-persistent-save.ts',
    'studio/runtime-host/player-save-store.ts',
    'studio/runtime-host/native-worker-pool.ts',
    'scripts/check-r10-native-worker-save.ts',
    'docs/testing/R10-NATIVE-WORKER-SAVE-v1.json',
    'target/debug/game-runtime.exe',
  ];
  const hash = (bytes: Buffer) =>
    createHash('sha256').update(bytes).digest('hex');
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        qualification: 'NOT_RUN',
        saved,
        loaded,
        nativePids: [firstPid, second.pid, slowPid],
        queuedSaveCancelled: true,
        freshHostPid: fresh.pid,
        freshNativePid: fresh.nativePid,
        hostModule,
        bundleHashes:
          moduleIndex >= 0 && !hostModule.endsWith('.ts')
            ? Object.fromEntries(
                [
                  hostModule,
                  join(
                    dirname(dirname(hostModule)),
                    'native-session-worker/worker.js',
                  ),
                ].map((p) => [p, hash(readFileSync(p))]),
              )
            : null,
        slotSha256: hash(slotBytes),
        render: expectedRender,
        hashes: Object.fromEntries(
          files.map((p) => [p, hash(readFileSync(p))]),
        ),
      },
      null,
      2,
    ),
  );
  console.log('PASS native worker persistence and queued cancellation', output);
} catch (error) {
  writeFileSync(
    join(output, 'failure.json'),
    JSON.stringify({ status: 'FAIL', error: String(error) }, null, 2),
  );
  console.error(output);
  throw error;
} finally {
  await Promise.allSettled(hosts.map((host) => host.close()));
  await NativeSessionHost.shutdownIdleWorkers();
}
