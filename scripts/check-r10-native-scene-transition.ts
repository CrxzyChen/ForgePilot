import assert from 'node:assert/strict';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { NativeSceneSession } from '../studio/workspace/scene-session-service.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { PlayerSaveStore } from '../studio/runtime-host/player-save-store.ts';

const base = resolve('artifacts/r10-native-scene-transition-v2');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const root = join(output, 'project');
cpSync(resolve('fixtures/r10/native-render-2d'), root, { recursive: true });
const manifest = JSON.parse(
  readFileSync(join(root, 'scripts/runtime.json'), 'utf8'),
);
const target = { ...manifest, scene: 'scenes/second.game.json', seed: 123 };
const scene = JSON.parse(readFileSync(join(root, manifest.scene), 'utf8'));
scene.id = 'fixture:second';
scene.name = 'Second Scene';
scene.objects[1].components[0].data.position.x = 100;
writeFileSync(join(root, target.scene), JSON.stringify(scene));
writeFileSync(join(root, 'scripts/second.json'), JSON.stringify(target));
writeFileSync(
  join(root, 'scripts/invalid.json'),
  JSON.stringify({ ...target, scene: 'scenes/missing.game.json' }),
);
const paths = [
  'studio/workspace/scene-session-service.ts',
  'studio/runtime-host/native-project-session.ts',
  'studio/compiler/native-project-loader.ts',
  'studio/runtime-host/native-session-host.ts',
  'studio/workspace/runtime-session-worker.ts',
  'scripts/check-r10-native-scene-transition.ts',
  'docs/testing/R10-NATIVE-SCENE-TRANSITION-v2.json',
  'target/debug/game-runtime.exe',
  ...[
    'scripts/runtime.json',
    'scripts/second.json',
    'scripts/invalid.json',
    'scripts/movement.ts',
    'scenes/main.game.json',
    'scenes/second.game.json',
    'capabilities/native-components.json',
  ].map((path) => join(root, path)),
];
const hash = (path: string) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const hashes = Object.fromEntries(paths.map((path) => [path, hash(path)]));
const session = new NativeSceneSession(
  root,
  resolve('target/debug/game-runtime.exe'),
  {
    version: 'native-scene-catalog/1',
    scenes: {
      'fixture:first': { manifest: 'scripts/runtime.json' },
      'fixture:second': { manifest: 'scripts/second.json' },
      'fixture:invalid': { manifest: 'scripts/invalid.json' },
    },
  },
  {
    render: true,
    persistence: { root: join(output, 'saves'), gameId: 'fixture:scenes' },
  },
);
const receipts = [];
const rejects: string[] = [];
const store = new PlayerSaveStore(join(output, 'saves'), 'fixture:scenes');
const frame = [[{ action: 'input:move', phase: 'value' as const, value: 3 }]];
try {
  receipts.push(await session.switchScene('fixture:first'));
  assert.equal(receipts[0]!.status, 'switched');
  const firstInitial = await session.checkpoint();
  const firstRender = session.renderSnapshot(1);
  assert(firstRender);
  await session.advance(frame);
  const old = session.state;
  const checkpoint = await session.checkpoint();
  const beforeRender = session.renderSnapshot(2);
  for (const id of ['fixture:unknown', 'fixture:invalid']) {
    const receipt = await session.switchScene(id);
    receipts.push(receipt);
    assert.equal(receipt.status, 'failed');
    assert.deepEqual(session.state, old);
    assert.deepEqual(await session.checkpoint(), checkpoint);
    assert.deepEqual(session.renderSnapshot(2), beforeRender);
  }
  const switching = session.switchScene('fixture:second');
  const staleSave = session.save('stale').catch((error) => {
    assert.equal(error.code, 'NATIVE_SCENE_CANCELLED');
  });
  const stale = session.advance(frame).catch((error) => {
    rejects.push(error.code);
  });
  const duplicate = session.switchScene('fixture:first');
  const receipt = await switching;
  receipts.push(receipt, await duplicate);
  await stale;
  await staleSave;
  assert.equal(store.read('stale').status, 'missing');
  assert.equal(receipt.status, 'switched');
  assert.equal(receipts.at(-1)!.status, 'cancelled');
  assert.deepEqual(rejects, ['NATIVE_SCENE_CANCELLED']);
  assert.equal(session.state.tick, 0);
  assert.equal(session.state.scene, 'fixture:second');
  assert.equal(session.state.generation, old.generation + 1);
  assert.notEqual(session.state.pid, old.pid);
  assert.throws(
    () => process.kill(old.pid!, 0),
    'Old native process must have exited',
  );
  const second = await session.checkpoint();
  const secondRender = session.renderSnapshot(3);
  assert(secondRender);
  assert.equal(secondRender.generation, session.state.generation);
  assert.notEqual(secondRender.sessionId, firstRender.sessionId);
  assert.notDeepEqual(secondRender.payload, firstRender.payload);
  assert.equal(secondRender.payload.activeSceneId, 'fixture:second');
  assert.deepEqual(
    secondRender.payload.drawables.find(
      (item) => item.objectId === 'fixture:actor',
    )?.transform2d?.position,
    [100, 0],
  );
  assert.notDeepEqual(second, checkpoint);
  await session.advance(frame);
  await session.save('second');
  const saved = await session.checkpoint();
  const savedRender = session.renderSnapshot(4)!.payload;
  await session.advance(frame);
  const loading = session.load('second');
  const staleLoad = session.advance(frame).catch((error) => {
    rejects.push(error.code);
  });
  assert.equal((await loading).status, 'loaded');
  await staleLoad;
  assert.equal(rejects.at(-1), 'NATIVE_SCENE_CANCELLED');
  assert.deepEqual(await session.checkpoint(), saved);
  assert.deepEqual(session.renderSnapshot(5)!.payload, savedRender);
  const pooledBefore = NativeSessionHost.poolResidency;
  receipts.push(await session.switchScene('fixture:first'));
  assert.equal(receipts.at(-1)!.status, 'switched');
  assert.deepEqual(await session.checkpoint(), firstInitial);
  assert.deepEqual(session.renderSnapshot(6)!.payload, firstRender.payload);
  receipts.push(await session.switchScene('fixture:second'));
  assert.equal(receipts.at(-1)!.status, 'switched');
  assert.deepEqual(await session.checkpoint(), second);
  assert.deepEqual(session.renderSnapshot(7)!.payload, secondRender.payload);
  const pooledAfter = NativeSessionHost.poolResidency;
  const livePid = session.state.pid;
  const pending = session.switchScene('fixture:first');
  const closing = session.close();
  receipts.push(await pending);
  await closing;
  assert.equal(receipts.at(-1)!.status, 'cancelled');
  assert.equal(session.state.closed, true);
  assert.equal(session.state.pid, undefined);
  assert.throws(() => process.kill(livePid!, 0));
  const openingSession = new NativeSceneSession(
    root,
    resolve('target/debug/game-runtime.exe'),
    {
      version: 'native-scene-catalog/1',
      scenes: { 'fixture:first': { manifest: 'scripts/runtime.json' } },
    },
  );
  const opening = openingSession.switchScene('fixture:first');
  // Enter the asynchronous native-open operation before requesting disposal.
  await Promise.resolve();
  const queued = Array.from({ length: 65 }, () =>
    openingSession.switchScene('fixture:first'),
  );
  await openingSession.close();
  const cancelledOpen = await opening;
  const queuedReceipts = await Promise.all(queued);
  assert.equal(cancelledOpen.status, 'cancelled');
  assert(
    queuedReceipts.some((item) => item.code === 'NATIVE_SCENE_QUEUE_FULL'),
  );
  assert(
    queuedReceipts.every(
      (item) =>
        item.status === 'cancelled' || item.code === 'NATIVE_SCENE_QUEUE_FULL',
    ),
  );
  assert.equal(openingSession.state.pid, undefined);
  assert.throws(
    () =>
      new NativeSceneSession(root, '', {
        version: 'native-scene-catalog/1',
        scenes: { 'fixture:escape': { manifest: '../outside.json' } },
      }),
    { code: 'WORKSPACE_PATH_INVALID' },
  );
  await NativeSessionHost.shutdownIdleWorkers();
  const poolAfterShutdown = NativeSessionHost.poolResidency;
  assert.deepEqual(poolAfterShutdown, { idle: 0, retiring: 0 });
  const hashesVerified = paths.every((path) => hash(path) === hashes[path]);
  assert(hashesVerified);
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        qualification: 'NOT_RUN',
        receipts,
        cancelledOpen,
        queuedReceipts,
        rejects,
        hashes,
        hashesVerified,
        old,
        pooledBefore,
        pooledAfter,
        poolAfterShutdown,
        firstRender,
        secondRender,
        savedRender,
        firstCheckpoint: checkpoint,
        secondCheckpoint: second,
        restoredCheckpoint: saved,
      },
      null,
      2,
    ),
  );
  console.log('PASS native scene transitions', output);
} catch (error) {
  writeFileSync(
    join(output, 'failure.json'),
    JSON.stringify(
      { status: 'FAIL', error: String(error), receipts, rejects, hashes },
      null,
      2,
    ),
  );
  throw error;
} finally {
  await session.close();
  await NativeSessionHost.shutdownIdleWorkers();
}
