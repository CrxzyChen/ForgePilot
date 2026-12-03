import assert from 'node:assert/strict';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  existsSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { PlayerSaveStore } from '../studio/runtime-host/player-save-store.ts';

const base = resolve('artifacts/r10-native-studio-sdk-save-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-')),
  root = join(output, 'project'),
  storage = join(output, 'saves');
cpSync(resolve('fixtures/r10/native-render-2d'), root, { recursive: true });
const path = join(root, 'scripts/runtime.json');
writeFileSync(
  path,
  JSON.stringify({
    ...JSON.parse(readFileSync(path, 'utf8')),
    persistence: 'native-persistence-mailbox/1',
  }),
);
const script = join(root, 'scripts/movement.ts');
writeFileSync(
  script,
  readFileSync(
    'fixtures/r10/native-player-persistence/game.js',
    'utf8',
  ).replace('exports.movement =', 'export const movement ='),
);
const paths = [
  'fixtures/r10/native-player-persistence/game.js',
  'studio/runtime-host/native-persistence-checkpoint.ts',
  'studio/runtime-host/native-persistent-save.ts',
  'studio/runtime-host/native-persistence-input.ts',
  'studio/runtime-host/native-project-session.ts',
  'studio/runtime-host/native-session-host.ts',
  'studio/workspace/runtime-session-worker.ts',
  'studio/runtime-host/player-save-store.ts',
  'scripts/check-r10-native-studio-sdk-save.ts',
  'docs/testing/R10-NATIVE-STUDIO-SDK-SAVE-v1.json',
  'target/debug/game-runtime.exe',
];
const hash = (p: string) =>
  createHash('sha256').update(readFileSync(p)).digest('hex');
const hashes = Object.fromEntries(paths.map((p) => [p, hash(p)]));
const hosts: NativeSessionHost[] = [];
async function open(configured = true) {
  const h = await NativeSessionHost.open(
    root,
    resolve('target/debug/game-runtime.exe'),
    {
      render: true,
      ...(configured
        ? { persistence: { root: storage, gameId: 'fixture:studio-sdk' } }
        : {}),
    },
  );
  hosts.push(h);
  return h;
}
const frames = () => Array.from({ length: 6 }, () => []);
try {
  const first = await open();
  const writer = await first.advancePersistent(frames());
  assert.equal(writer.status, 'advanced');
  assert.equal(writer.committedFrames, 6);
  assert.equal(writer.final.tick, 6);
  assert.deepEqual(
    writer.persistence.map((r) => r.status),
    ['missing', 'saved'],
  );
  assert.deepEqual(
    writer.segments.map((s) => s.committedTicks),
    [1, 1, 4],
  );
  assert.equal(
    writer.segments[2]!.persistenceInputs[0]!.outcome.status,
    'saved',
  );
  const checkpoint = await first.checkpoint(),
    render = first.renderSnapshot(0, 0)!.payload,
    pid = first.pid;
  const slot = join(storage, 'campaign.json'),
    slotHash = hash(slot);
  writeFileSync(join(output, 'saved-envelope.json'), readFileSync(slot));
  writeFileSync(
    join(output, 'expected-checkpoint.json'),
    JSON.stringify(checkpoint, null, 2),
  );
  await first.close();
  const second = await open();
  assert.notEqual(second.pid, pid);
  const loading = second.advancePersistent(frames());
  const queued = second.advancePersistent([
    [{ action: 'input:move', phase: 'value', value: 99 }],
  ]);
  const reader = await loading,
    discarded = await queued;
  assert.equal(reader.status, 'replaced');
  assert.equal(reader.committedFrames, 1);
  assert.equal(reader.cancelledFrames.length, 5);
  assert.equal(reader.final.tick, 2);
  assert.equal(discarded.status, 'replaced');
  assert.equal(discarded.committedFrames, 0);
  assert.equal(discarded.cancelledFrames[0]![0]!.value, 99);
  assert.notEqual(reader.initial.session, reader.final.session);
  const continued = await second.advancePersistent([[], [], [], []]);
  assert.equal(continued.status, 'advanced');
  assert.deepEqual(await second.checkpoint(), checkpoint);
  writeFileSync(
    join(output, 'restored-checkpoint.json'),
    JSON.stringify(await second.checkpoint(), null, 2),
  );
  assert.deepEqual(second.renderSnapshot(0, 0)!.payload, render);
  assert.equal(hash(slot), slotHash);
  await second.close();
  // A file with other pending intents must fail those intents instead of dispatching.
  const store = new PlayerSaveStore(storage, 'fixture:studio-sdk');
  const loaded = store.read('campaign');
  assert.equal(loaded.status, 'loaded');
  if (loaded.status !== 'loaded') throw Error('missing fixture save');
  const data = loaded.data as { checkpointJson: string };
  const saved = JSON.parse(data.checkpointJson);
  saved.state.persistence.requests.push({
    id: 'save:2',
    system: 'fixture:movement',
    slot: 'forbidden',
    operation: 'save',
    outcome: null,
  });
  saved.state.persistence.next_sequence = 3;
  store.write('campaign', 2, {
    ...data,
    checkpointJson: JSON.stringify(saved),
  });
  const pending = await open();
  const restored = await pending.advancePersistent([[]]);
  assert.equal(restored.status, 'replaced');
  const snapshot = (await pending.checkpoint()) as {
    state: {
      persistence: {
        requests: Array<{ id: string; outcome: { code?: string } }>;
      };
    };
  };
  assert.equal(
    snapshot.state.persistence.requests.find((r) => r.id === 'save:2')!.outcome
      .code,
    'NATIVE_SAVE_RESTORE_CANCELLED',
  );
  assert(!existsSync(join(storage, 'forbidden.json')));
  await pending.close();
  writeFileSync(
    script,
    `export const movement={onFixedUpdate(ctx){if(ctx.tick===0)ctx.setState({id:ctx.requestLoad('campaign')});else if(ctx.tick===1)ctx.setState(ctx.takePersistenceResult(ctx.getState().id));}};`,
  );
  writeFileSync(slot, '{corrupt');
  const corrupt = await open();
  const bad = await corrupt.advancePersistent([[], []]);
  assert.equal(bad.status, 'advanced');
  assert.equal(bad.persistence[0]!.code, 'SAVE_CORRUPT');
  assert.equal(readFileSync(slot, 'utf8'), '{corrupt');
  await corrupt.close();
  const unconfigured = await open(false);
  const missing = await unconfigured.advancePersistent([[]]);
  assert.equal(missing.status, 'advanced');
  assert.equal(missing.persistence[0]!.code, 'NATIVE_SAVE_NOT_CONFIGURED');
  await assert.rejects(unconfigured.advance([[]]), {
    code: 'NATIVE_PERSISTENCE_DELIVERY_PENDING',
  });
  const delivered = await unconfigured.advancePersistent([[]]);
  assert.equal(delivered.status, 'advanced');
  assert.equal(
    delivered.segments[0]!.persistenceInputs[0]!.outcome.status,
    'failed',
  );
  await unconfigured.close();
  writeFileSync(
    script,
    `export const movement={onFixedUpdate(ctx){ctx.requestSave('never');throw Error('rollback');}};`,
  );
  const failed = await open();
  const rolled = await failed.advancePersistent([[], []]);
  assert.equal(rolled.status, 'failed');
  assert.equal(rolled.committedFrames, 0);
  assert.equal(rolled.remainingFrames.length, 2);
  assert.deepEqual(rolled.persistence, []);
  assert(!existsSync(join(storage, 'never.json')));
  assert(paths.every((p) => hash(p) === hashes[p]));
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        qualification: 'NOT_RUN',
        scope:
          'Actual Worker/native process and disk through explicit auto-dispatch API; no default Studio controller',
        hashes,
        writer,
        reader,
        discarded,
        continued,
        restored,
        bad,
        missing,
        rolled,
      },
      null,
      2,
    ),
  );
  console.log('PASS', output);
} catch (error) {
  writeFileSync(
    join(output, 'failure.json'),
    JSON.stringify({ status: 'FAIL', error: String(error) }, null, 2),
  );
  throw error;
} finally {
  await Promise.allSettled(hosts.map((h) => h.close()));
  await NativeSessionHost.shutdownIdleWorkers();
}
