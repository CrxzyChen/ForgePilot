import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { PlayerSaveStore } from '../studio/runtime-host/player-save-store.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { NativeRuntimeClient } from '../studio/runtime-host/adapters/native-runtime-client.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const base = resolve('artifacts/r10-physics-restore-close-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
assert(process.argv.length === 3, 'Expected physical save fixture directory');
const source = resolve(process.argv[2]!);
for (const dimension of ['2d', '3d']) {
  const root = join(output, dimension);
  cpSync(join(source, dimension), root, { recursive: true });
  writeFileSync(
    join(root, 'scripts/physical.ts'),
    'export const run={onFixedUpdate(ctx){ctx.setState({tick:ctx.tick});}};',
  );
}
const binary = resolve('target/debug/game-runtime.exe');
const files = [
  binary,
  ...nativeRuntimeEvidenceSources(),
  ...readdirSync(output, { recursive: true, encoding: 'utf8' })
    .map((path) => join(output, path))
    .filter((path) => statSync(path).isFile()),
  'scripts/check-r10-physics-restore-close.ts',
  'docs/testing/R10-PHYSICS-RESTORE-CLOSE-v1.json',
];
const fingerprint = () =>
  Object.fromEntries(
    files.map((p) => [
      p,
      createHash('sha256').update(readFileSync(p)).digest('hex'),
    ]),
  );
const hashes = fingerprint();
const runs = [];
for (const dimension of ['2d', '3d'])
  for (const observe of [false, true])
    for (let repetition = 0; repetition < 3; repetition++) {
      const root = join(output, dimension);
      const store = new PlayerSaveStore(
        join(output, 'saves', dimension, String(observe), String(repetition)),
        'fixture:physical-close',
      );
      const session = await NativeProjectSession.open(root, binary, {
        observe,
      });
      const saved = await session.savePersistent(store, 'snapshot');
      const originalSlot = store.read('snapshot');
      await session.advance([[]]);
      const initialTick = session.tick;
      assert.equal(initialTick, 1);
      const pid = session.pid!;
      let release!: () => void, reached!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const entered = new Promise<void>((resolve) => {
        reached = resolve;
      });
      // Keep the original method for apply(this, args) and exact prototype restoration.
      // eslint-disable-next-line @typescript-eslint/unbound-method
      const original = NativeRuntimeClient.prototype.request;
      NativeRuntimeClient.prototype.request = async function <T>(
        ...args: Parameters<typeof original>
      ): Promise<T> {
        const result = await original.apply(this, args);
        if ((args[0] as { op?: string }).op === 'restore_physics') {
          reached();
          await gate;
        }
        return result as T;
      };
      let closing: Promise<void> | undefined;
      try {
        const pending = session.loadPersistent(store, 'snapshot').then(
          (value) => ({ status: 'resolved', value }),
          (error) => ({ status: 'rejected', code: error.code }),
        );
        let timeout: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            entered,
            pending.then(() => {
              throw Error('Restore ended before receipt');
            }),
            new Promise<never>((_, reject) => {
              timeout = setTimeout(
                () => reject(Error('Restore receipt timeout')),
                10000,
              );
            }),
          ]);
        } finally {
          clearTimeout(timeout);
        }
        closing = session.close();
        release();
        const result = await pending;
        await closing;
        let exited = false;
        try {
          process.kill(pid, 0);
        } catch {
          exited = true;
        }
        assert.deepEqual(store.read('snapshot'), originalSlot);
        runs.push({
          dimension,
          slotHash: saved.sha256,
          repetition,
          pid,
          result,
          observe,
          initialTick,
          finalTick: session.tick,
          observation: session.observationWork,
          exited,
        });
      } finally {
        release();
        NativeRuntimeClient.prototype.request = original;
        await (closing ?? session.close());
      }
    }
writeFileSync(
  join(output, 'probe.json'),
  JSON.stringify({ runs, hashes }, null, 2),
);
for (const run of runs) {
  assert.equal(run.result.status, 'rejected');
  assert.equal(
    (run.result as { code?: string }).code,
    'NATIVE_LIFECYCLE_CLOSED',
  );
  assert.equal(run.finalTick, run.initialTick);
  assert.equal(run.observation, null);
  assert.equal(run.exited, true);
}
const controls = [];
for (const dimension of ['2d', '3d']) {
  const store = new PlayerSaveStore(
    join(output, 'controls', dimension),
    'fixture:control',
  );
  const session = await NativeProjectSession.open(
    join(output, dimension),
    binary,
    { observe: true },
  );
  try {
    await session.savePersistent(store, 'snapshot');
    await session.advance([[]]);
    await session.savePersistent(store, 'expected');
    assert.equal(
      (await session.loadPersistent(store, 'snapshot')).status,
      'loaded',
    );
    assert.equal(session.tick, 0);
    await session.advance([[]]);
    await session.savePersistent(store, 'actual');
    assert.deepEqual(store.read('actual'), store.read('expected'));
    controls.push({ dimension, status: 'PASS', tick: session.tick });
  } finally {
    await session.close();
  }
}
assert.deepEqual(fingerprint(), hashes);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    { status: 'PASS', qualification: 'NOT_RUN', runs, controls, hashes },
    null,
    2,
  ),
);
console.log('PASS physics restore close receipt ownership', output);
