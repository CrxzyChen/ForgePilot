import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { SharedAssetStore } from '../studio/asset-library/store.ts';
import { LibraryConnectionRegistry } from '../studio/asset-library/connections.ts';

const boundary = new URL('../studio/model/model-import-preview-executor.ts', import.meta.url);
const real = await import(boundary.href);
const calls = [];
function gate() {
  let finish;
  const promise = new Promise(resolve => { finish = resolve; });
  return { promise, finish };
}
mock.module(boundary.href, { namedExports: { ...real, startSharedAssetOperation: (input, options) => {
  const closed = gate();
  calls.push({ signal: options.signal, closed });
  // Model the worker's success already received, with retirement still pending.
  return { result: Promise.resolve({ kind: 'shared-assets', requestId: input.requestId, value: { retired: true } }),
    closed: closed.promise, cancel() {} };
} } });
const { SharedAssetController } = await import('../studio/electron/shared-asset-controller.ts');
const base = resolve('artifacts/c11-animation-library-20261106'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'retirement-boundary-'));
const store = SharedAssetStore.initialize(join(out, 'library'));
const registry = new LibraryConnectionRegistry(join(out, 'preferences'));
registry.connect({ libraryId: store.libraryId, root: store.root, name: 'Retirement' }, null);
const controller = new SharedAssetController({ storageRoot: registry.root,
  inspectorExecutable: resolve('target/debug/ai-game-player.exe'), project: () => null, trash: async () => {} });
const start = () => controller.request(store.libraryId, 'draftPreview', { draftHash: 'a'.repeat(64) });
const flush = () => new Promise(r => setImmediate(r));
const cases = [];
try {
  const first = start().then(() => 'resolved', e => e.code); await flush();
  assert.equal(calls.length, 1);
  const cancel = controller.request(store.libraryId, 'previewCancel', {});
  assert.equal(calls[0].signal.aborted, true); calls[0].closed.finish();
  assert.equal(await first, 'ASSET_LIBRARY_CANCELLED'); await cancel;
  cases.push({ id: 'successful-worker-result-cancelled-during-retirement-is-not-delivered', status: 'PASS' });
  const second = start(); await flush(); assert.equal(calls.length, 2);
  calls[1].closed.finish(); assert.deepEqual(await second, { retired: true });
  cases.push({ id: 'new-request-after-retirement-still-delivers', status: 'PASS' });
} catch (error) { cases.push({ id: 'retirement-boundary', status: 'FAIL', error: String(error) }); process.exitCode = 1; }
finally { controller.dispose(); mock.restoreAll(); }
const result = { cases, passed: cases.filter(c => c.status === 'PASS').length, failed: cases.filter(c => c.status === 'FAIL').length,
  ignored: 0, scope: 'Real controller execute; mocked executor result/closed timing. No OS process or GPU qualification.' };
writeFileSync(join(out, 'result.json'), JSON.stringify(result, null, 2)); console.log(JSON.stringify({ out, ...result }));
