import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { SharedAssetController } from '../studio/electron/shared-asset-controller.ts';
import { SharedAssetStore } from '../studio/asset-library/store.ts';
import { LibraryConnectionRegistry } from '../studio/asset-library/connections.ts';

// These are host ownership checks with a controlled worker boundary. Actual
// child-process retirement and native previews are measured separately.
const base = resolve('artifacts/c11-animation-library-20261106');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'preview-owner-'));
const cases: Array<{ name: string; passed: boolean; error?: string }> = [];
const flush = () => new Promise<void>((r) => setImmediate(r));
function deferred() {
  let release!: () => void;
  const promise = new Promise<void>((r) => {
    release = r;
  });
  return { promise, release };
}
function fixture() {
  const root = mkdtempSync(join(output, 'fixture-'));
  const store = SharedAssetStore.initialize(join(root, 'library'));
  const registry = new LibraryConnectionRegistry(join(root, 'preferences'));
  registry.connect(
    { libraryId: store.libraryId, root: store.root, name: 'Test' },
    null,
  );
  const controller = new SharedAssetController({
    storageRoot: registry.root,
    inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
    project: () => null,
    trash: async () => {
      throw new Error('not exercised');
    },
  });
  const calls: Array<{
    signal: AbortSignal;
    retirement: ReturnType<typeof deferred>;
  }> = [];
  const controlled = controller as unknown as {
    execute: (...args: unknown[]) => Promise<unknown>;
  };
  controlled.execute = async (...args) => {
    const signal = args[5] as AbortSignal;
    assert.ok(signal instanceof AbortSignal);
    const retirement = deferred();
    calls.push({ signal, retirement });
    await retirement.promise;
    if (signal.aborted) throw new Error('CONTROLLED_WORKER_ABORTED');
    return { kind: 'controlled-preview' };
  };
  const start = () =>
    controller.request(store.libraryId, 'draftPreview', {
      draftHash: 'a'.repeat(64),
    });
  const outcome = (p: Promise<unknown>) =>
    p.then(
      () => 'resolved',
      () => 'rejected',
    );
  return { controller, registry, store, calls, start, outcome };
}
async function check(name: string, body: () => Promise<void>) {
  try {
    await body();
    cases.push({ name, passed: true });
  } catch (error) {
    cases.push({ name, passed: false, error: String(error) });
  }
}

await check(
  'replacement waits for retired predecessor; latest preview remains usable',
  async () => {
    const f = fixture();
    const a = f.outcome(f.start());
    await flush();
    const b = f.outcome(f.start());
    await flush();
    assert.equal(f.calls.length, 1);
    assert.equal(f.calls[0].signal.aborted, true);
    f.calls[0].retirement.release();
    assert.equal(await a, 'rejected');
    await flush();
    assert.equal(f.calls.length, 2);
    assert.equal(f.calls[1].signal.aborted, false);
    f.calls[1].retirement.release();
    assert.equal(await b, 'resolved');
    f.controller.dispose();
  },
);
await check(
  'superseded queued preview never consumes a worker slot',
  async () => {
    const f = fixture();
    const a = f.outcome(f.start());
    await flush();
    const b = f.outcome(f.start());
    const c = f.outcome(f.start());
    await flush();
    assert.equal(f.calls.length, 1);
    f.calls[0].retirement.release();
    assert.equal(await a, 'rejected');
    assert.equal(await b, 'rejected');
    await flush();
    assert.equal(f.calls.length, 2);
    f.calls[1].retirement.release();
    assert.equal(await c, 'resolved');
    f.controller.dispose();
  },
);
await check(
  'explicit cancellation waits for retirement then permits a fresh preview',
  async () => {
    const f = fixture();
    const a = f.outcome(f.start());
    await flush();
    let completed = false;
    const cancel = f.controller
      .request(f.store.libraryId, 'previewCancel', {})
      .then(() => {
        completed = true;
      });
    await flush();
    assert.equal(completed, false);
    assert.equal(f.calls[0].signal.aborted, true);
    f.calls[0].retirement.release();
    assert.equal(await a, 'rejected');
    await cancel;
    const b = f.outcome(f.start());
    await flush();
    assert.equal(f.calls.length, 2);
    f.calls[1].retirement.release();
    assert.equal(await b, 'resolved');
    f.controller.dispose();
  },
);
await check(
  'disconnect aborts current preview and rejects queued work',
  async () => {
    const f = fixture();
    const a = f.outcome(f.start());
    await flush();
    const b = f.outcome(f.start());
    f.controller.disconnect(f.store.libraryId, f.registry.snapshot().hash);
    f.calls[0].retirement.release();
    assert.equal(await a, 'rejected');
    assert.equal(await b, 'rejected');
    assert.equal(f.calls.length, 1);
    f.controller.dispose();
  },
);
await check(
  'manager disposal aborts work and disallows new requests',
  async () => {
    const f = fixture();
    const a = f.outcome(f.start());
    await flush();
    f.controller.dispose();
    assert.equal(f.calls[0].signal.aborted, true);
    assert.throws(f.start);
    f.calls[0].retirement.release();
    assert.equal(await a, 'rejected');
  },
);
await check(
  'invalid cancellation payload is rejected without cancelling valid work',
  async () => {
    const f = fixture();
    const a = f.outcome(f.start());
    await flush();
    assert.throws(() =>
      f.controller.request(f.store.libraryId, 'previewCancel', {
        forged: true,
      } as never),
    );
    assert.equal(f.calls[0].signal.aborted, false);
    f.calls[0].retirement.release();
    assert.equal(await a, 'resolved');
    f.controller.dispose();
  },
);
const result = {
  status: cases.every((c) => c.passed) ? 'PASS_HOST_PREVIEW_OWNERSHIP' : 'FAIL',
  cases,
  passed: cases.filter((c) => c.passed).length,
  failed: cases.filter((c) => !c.passed).length,
  ignored: 0,
  scope:
    'Controlled executor boundary only; no native/GPU/process-retirement or performance qualification.',
};
writeFileSync(join(output, 'result.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify({ output, ...result }));
if (result.failed) process.exitCode = 1;
