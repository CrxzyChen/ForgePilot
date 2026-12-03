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
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { NativeRuntimeClient } from '../studio/runtime-host/adapters/native-runtime-client.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const base = resolve('artifacts/r10-native-restore-close-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const root = join(output, 'project');
cpSync('fixtures/r10/native-render-2d', root, { recursive: true });
writeFileSync(
  join(root, 'scripts/movement.ts'),
  'export const movement={onFixedUpdate(ctx){ctx.setState({tick:ctx.tick});}};',
);
const binary = resolve('target/debug/game-runtime.exe');
const files = [
  binary,
  ...nativeRuntimeEvidenceSources(),
  ...readdirSync(root, { recursive: true, encoding: 'utf8' })
    .map((path) => join(root, path))
    .filter((path) => statSync(path).isFile()),
  'scripts/check-r10-native-restore-close.ts',
  'docs/testing/R10-NATIVE-RESTORE-CLOSE-v1.json',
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
for (const observe of [false, true])
  for (let repetition = 0; repetition < 3; repetition++) {
    const session = await NativeProjectSession.open(root, binary, {
      observe,
    });
    const checkpoint = await session.checkpoint();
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
      if ((args[0] as { op?: string }).op === 'restore') {
        reached();
        await gate;
      }
      return result as T;
    };
    let closing: Promise<void> | undefined;
    try {
      const pending = session.restore(checkpoint).then(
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
      runs.push({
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
assert.deepEqual(fingerprint(), hashes);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    { status: 'PASS', qualification: 'NOT_RUN', runs, hashes },
    null,
    2,
  ),
);
console.log('PASS restore close receipt ownership', output);
