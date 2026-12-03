import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { createHash } from 'node:crypto';

assert.equal(
  typeof global.gc,
  'function',
  'Use --expose-gc for this liveness test only.',
);
const base = resolve('artifacts/r10-native-host-retention-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const hostPath = resolve('studio/runtime-host/native-session-host.ts');
const source = readFileSync(hostPath, 'utf8').replaceAll('\r\n', '\n');
const imports = source
  .replace(/from '([^']+)'/g, (match, specifier: string) =>
    specifier.startsWith('.')
      ? `from ${JSON.stringify(pathToFileURL(resolve('studio/runtime-host', 'studio/presentation', 'studio/contracts', 'studio/compiler', specifier)).href)}`
      : match,
  )
  .replace(
    "new URL('./native-session-worker.ts', import.meta.url)",
    `new URL(${JSON.stringify(pathToFileURL(resolve('studio/workspace/runtime-session-worker.ts')).href)})`,
  )
  .replace(
    '  get tick()',
    '  workerWitness() { return new WeakRef(this.#worker!); }\n  get tick()',
  );
const held = [],
  witnesses = [];
for (const mode of ['before', 'fixed']) {
  const text =
    mode === 'before'
      ? imports.replaceAll('this.#worker = undefined;', '')
      : imports;
  assert(
    mode !== 'before' || text !== imports,
    'Old behavior injection must change source',
  );
  const path = join(output, `${mode}.ts`);
  writeFileSync(path, text);
  const { NativeSessionHost } = await import(pathToFileURL(path).href);
  const host = await NativeSessionHost.open(
    resolve('fixtures/r10/native-render-2d'),
    resolve('target/debug/game-runtime.exe'),
  );
  witnesses.push(host.workerWitness());
  await host.advance([[]]);
  await host.close();
  assert.deepEqual(NativeSessionHost.poolResidency, { idle: 1, retiring: 0 });
  const reopened = await NativeSessionHost.open(
    resolve('fixtures/r10/native-render-2d'),
    resolve('target/debug/game-runtime.exe'),
  );
  assert.equal(reopened.workerWitness().deref(), witnesses.at(-1)!.deref());
  assert.equal(reopened.tick, 0, 'Reused compiler must open a fresh world');
  assert.notEqual(reopened.pid, host.pid, 'Native child must be newly owned');
  await reopened.advance([[]]);
  await reopened.close();
  await NativeSessionHost.shutdownIdleWorkers();
  assert.deepEqual(NativeSessionHost.poolResidency, { idle: 0, retiring: 0 });
  held.push(host);
}
for (let i = 0; i < 8; i++) {
  await delay(20);
  global.gc!();
}
await delay(20);
assert(
  witnesses[0]!.deref(),
  'Old closed wrapper should reproduce the retained worker',
);
assert.equal(
  witnesses[1]!.deref(),
  undefined,
  'Fixed closed wrapper must release the terminated worker',
);
assert.equal(held.length, 2);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      correctness: 'PASS',
      qualification: 'NOT_RUN',
      scope:
        'Terminated Worker liveness with closed wrappers retained; diagnostic GC only, not lifecycle memory qualification',
      compilerWorkerReused: true,
      freshWorld: true,
      poolDrained: true,
      originalRetains: true,
      fixedReleased: true,
      hostSha256: createHash('sha256')
        .update(readFileSync(hostPath))
        .digest('hex'),
    },
    null,
    2,
  ),
);
console.log(
  'PASS closed host Worker reference: before retained, fixed released',
  output,
);
