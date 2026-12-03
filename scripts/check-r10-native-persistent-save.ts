import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { PlayerSaveStore } from '../studio/runtime-host/player-save-store.ts';
import { encodeNativeCheckpoint } from '../studio/runtime-host/native-persistent-save.ts';

const base = resolve('artifacts/r10-native-persistent-save-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-')),
  root = join(output, 'project');
cpSync(resolve('fixtures/r10/native-project'), root, { recursive: true });
const script = `
export const movement={onFixedUpdate(ctx){
 const state=ctx.getState()??{count:0};
 ctx.setState({count:state.count+1,random:ctx.randomU32(),zero:-0});
 ctx.emit('fixture:ping',{tick:ctx.tick,zero:-0});
 ctx.writeField('fixture:actor','instance:position','/x',ctx.readField('fixture:actor','instance:position','/x')+(ctx.readInput('input:move')??0));
}};
export const receiver={onEvent(event,ctx){
 const state=ctx.getState()??{received:0};
 ctx.setState({received:state.received+1,last:event.payload,random:ctx.randomU32()});
}};
`;
writeFileSync(join(root, 'scripts/movement.ts'), script);
const manifest = JSON.parse(
  readFileSync(join(root, 'scripts/runtime.json'), 'utf8'),
);
manifest.systems.push({
  id: 'fixture:receiver',
  module: 'fixture:movement',
  export: 'receiver',
  writable: [],
  object_namespace: null,
});
writeFileSync(
  join(root, 'scripts/runtime.json'),
  JSON.stringify(manifest),
);
const saves = join(output, 'saves');
const store = new PlayerSaveStore(saves, 'fixture:native-save');
const binary = resolve('target/debug/game-runtime.exe');
const source = await NativeProjectSession.open(root, binary, { observe: true });
const restored = await NativeProjectSession.open(root, binary, {
  observe: true,
});
const rejected: string[] = [];
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
try {
  assert.notEqual(source.pid, restored.pid);
  const signed = (await source.checkpoint()) as {
    components: Array<[unknown, { value: { x: number } }]>;
  };
  signed.components[0]![1].value.x = -0;
  await source.restore(signed);
  assert.deepEqual(
    await source.checkpoint(),
    signed,
    'Checkpoint restore preserves signed zero',
  );
  await source.savePersistent(store, 'signed-zero');
  await restored.loadPersistent(store, 'signed-zero');
  assert.deepEqual(
    await restored.checkpoint(),
    signed,
    'Persistent restore preserves signed zero',
  );
  // Actual queue ordering: save is between the first and second advance requests.
  const first = source.advance([
    [{ action: 'input:move', phase: 'value', value: 2 }],
    [],
    [],
  ]);
  const save = source.savePersistent(store, 'slot');
  const continuation = source.advance([[], []]);
  const [initial, saved, continued] = await Promise.all([
    first,
    save,
    continuation,
  ]);
  assert.equal(initial.failure, null);
  assert.equal(saved.tick, 3);
  assert.equal(saved.status, 'saved');
  assert.equal(continued.failure, null);
  const loaded = await restored.loadPersistent(
    new PlayerSaveStore(saves, 'fixture:native-save'),
    'slot',
  );
  assert.equal(loaded.status, 'loaded');
  assert.equal(loaded.tick, 3);
  const captured = (await restored.checkpoint()) as {
    state: {
      systems: Record<string, unknown>;
      inputs: Record<string, unknown>;
      pending_events: unknown[];
      random: number;
    };
  };
  assert.deepEqual(Object.keys(captured.state.systems).sort(), [
    'fixture:movement',
    'fixture:receiver',
  ]);
  assert.equal(captured.state.inputs['input:move'], 2);
  assert.equal(captured.state.pending_events.length, 1);
  assert(
    Number.isSafeInteger(captured.state.random) && captured.state.random > 0,
  );
  const encoded = encodeNativeCheckpoint(captured);
  const replayed = await restored.advance([[], []]);
  assert.equal(replayed.failure, null);
  assert.deepEqual(replayed.ticks, continued.ticks);
  assert.deepEqual(await restored.checkpoint(), await source.checkpoint());
  const slotPath = join(saves, 'slot.json');
  const goodBytes = readFileSync(slotPath);
  const before = await restored.checkpoint();
  assert.equal(
    (await restored.loadPersistent(store, 'absent')).status,
    'missing',
  );
  assert.deepEqual(await restored.checkpoint(), before);
  async function reject(
    code: string,
    action: () => Promise<unknown> = () =>
      restored.loadPersistent(store, 'slot'),
  ) {
    const bytes = readFileSync(slotPath);
    await assert.rejects(action, { code });
    assert.deepEqual(await restored.checkpoint(), before);
    assert.deepEqual(readFileSync(slotPath), bytes);
    rejected.push(code);
  }
  writeFileSync(slotPath, goodBytes.subarray(0, 35));
  await reject('SAVE_CORRUPT');
  writeFileSync(slotPath, goodBytes);
  const corrupt = JSON.parse(goodBytes.toString());
  corrupt.sha256 = '0'.repeat(64);
  writeFileSync(slotPath, JSON.stringify(corrupt));
  await reject('SAVE_CORRUPT');
  writeFileSync(slotPath, goodBytes);
  const good = store.read('slot');
  assert.equal(good.status, 'loaded');
  if (good.status !== 'loaded') throw Error('Missing fixture save');
  const envelope = good.data as {
    version: string;
    projectRevision: string;
    scene: string;
    checkpointJson: string;
  };
  store.write('slot', 2, envelope);
  await reject('NATIVE_SAVE_FORMAT');
  store.write('slot', 1, { ...envelope, projectRevision: '0'.repeat(64) });
  await reject('NATIVE_SAVE_REVISION_CONFLICT');
  store.write('slot', 1, { ...envelope, scene: 'scenes/other.game.json' });
  await reject('NATIVE_SAVE_REVISION_CONFLICT');
  store.write('slot', 1, { ...envelope, checkpointJson: '{' });
  await reject('NATIVE_SAVE_DATA_INVALID');
  const incompatible = JSON.parse(envelope.checkpointJson);
  incompatible.execution_revision = '0'.repeat(64);
  store.write('slot', 1, {
    ...envelope,
    checkpointJson: encodeNativeCheckpoint(incompatible),
  });
  await reject('SDK_REVISION_CONFLICT');
  writeFileSync(slotPath, goodBytes);
  writeFileSync(
    join(root, 'scripts/movement.ts'),
    script + '\n// changed revision\n',
  );
  await reject('NATIVE_SAVE_REVISION_CONFLICT');
  await reject('NATIVE_SAVE_REVISION_CONFLICT', () =>
    restored.savePersistent(store, 'slot'),
  );
  writeFileSync(join(root, 'scripts/movement.ts'), script);
  assert.deepEqual(JSON.parse(encodeNativeCheckpoint({ value: -0 })), {
    value: -0,
  });
  const files = [
    'studio/runtime-host/native-persistent-save.ts',
    'studio/runtime-host/native-json-number.ts',
    'studio/runtime-host/adapters/native-runtime-client.ts',
    'studio/runtime-host/native-project-session.ts',
    'studio/runtime-host/player-save-store.ts',
    'studio/compiler/native-project-loader.ts',
    'scripts/check-r10-native-persistent-save.ts',
    'docs/testing/R10-NATIVE-PERSISTENT-SAVE-v1.json',
    'target/debug/game-runtime.exe',
  ];
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        qualification: 'NOT_RUN',
        saved,
        loaded,
        nativePids: [source.pid, restored.pid],
        rejected,
        slotSha256: sha(goodBytes),
        checkpointJson: encoded,
        fixtureHashes: Object.fromEntries(
          [
            'scripts/runtime.json',
            'scripts/movement.ts',
            'scenes/main.game.json',
            'capabilities/components.json',
          ].map((p) => [p, sha(readFileSync(join(root, p)))]),
        ),
        hashes: Object.fromEntries(files.map((p) => [p, sha(readFileSync(p))])),
      },
      null,
      2,
    ),
  );
  console.log('PASS native persistent save', output);
} catch (error) {
  writeFileSync(
    join(output, 'failure.json'),
    JSON.stringify({ status: 'FAIL', error: String(error), rejected }, null, 2),
  );
  console.error(output);
  throw error;
} finally {
  await source.close();
  await restored.close();
}
