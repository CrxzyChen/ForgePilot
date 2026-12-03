import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { SharedAssetStore } from '../studio/asset-library/store.ts';
import { LibraryConnectionRegistry } from '../studio/asset-library/connections.ts';

let worker;
mock.module(
  new URL('../studio/model/model-import-preview-executor.ts', import.meta.url)
    .href,
  {
    namedExports: {
      startSharedAssetOperation: (input, options) => worker(input, options),
    },
  },
);
const { SharedAssetController } =
  await import('../studio/electron/shared-asset-controller.ts');
const base = resolve('artifacts/c11-version-transition-20261106');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'candidate-retirement-checks-'));
const store = SharedAssetStore.initialize(join(output, 'library'));
const preferences = join(output, 'preferences');
new LibraryConnectionRegistry(preferences).connect(
  { libraryId: store.libraryId, root: store.root, name: 'Retirement' },
  null,
);
const root = join(output, 'project');
mkdirSync(root);
const cases = [];
const flush = () => new Promise((resolve) => setImmediate(resolve));
const selection = {
  assetId: 'asset:neutral',
  revision: 2,
  releaseHash: 'a'.repeat(64),
  expectedInstalledHash: 'b'.repeat(64),
  versionChange: { version: 'shared-asset-version-change/1', instances: [] },
};
for (const cancelled of [false, true]) {
  const lifetime = new AbortController();
  const controller = new SharedAssetController({
    storageRoot: preferences,
    inspectorExecutable: resolve('controlled-player.exe'),
    uiFontPath: resolve('controlled-font.ttf'),
    project: () => ({
      root,
      registry: {},
      signal: lifetime.signal,
      isCurrent: () => true,
    }),
    trash: async () => {},
  });
  const name = cancelled
    ? 'late-cancel-cleans-parent-owned-candidate-after-retirement'
    : 'failed-worker-cleans-leftover-candidate-after-retirement';
  try {
    let release,
      owned,
      settled = false;
    const closed = new Promise((resolve) => {
      release = resolve;
    });
    worker = (input) => {
      owned = input.cacheRoot;
      assert.equal(input.uiFontPath, resolve('controlled-font.ttf'));
      assert(owned.startsWith(join(preferences, 'shared-asset-version-')));
      mkdirSync(join(owned, 'worker-leftover'));
      writeFileSync(join(owned, 'worker-leftover', 'partial'), 'owned');
      return {
        result: cancelled
          ? Promise.resolve({ value: {} })
          : Promise.reject(Error('CONTROLLED_WORKER_TERMINATED')),
        closed,
        cancel() {},
      };
    };
    const pending = controller.prepareImport(store.libraryId, selection).then(
      () => {
        settled = true;
        return null;
      },
      (e) => {
        settled = true;
        return e;
      },
    );
    await flush();
    assert.equal(settled, false);
    assert(existsSync(owned));
    if (cancelled) lifetime.abort();
    release();
    const error = await pending;
    if (cancelled) assert.equal(error.code, 'ASSET_LIBRARY_CANCELLED');
    else assert.match(String(error), /CONTROLLED_WORKER_TERMINATED/);
    assert.equal(existsSync(owned), false);
    cases.push({ name, status: 'PASS' });
  } catch (error) {
    cases.push({
      name,
      status: 'FAIL',
      error: String(error),
      stack: error.stack,
    });
    process.exitCode = 1;
  } finally {
    controller.dispose();
  }
}
mock.restoreAll();
const result = {
  scope: 'CONTROLLED_WORKER_RETIREMENT_BOUNDARY',
  native: 'NOT_RUN',
  cases,
  passed: cases.filter((c) => c.status === 'PASS').length,
  failed: cases.filter((c) => c.status === 'FAIL').length,
};
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(result, null, 2) + '\n',
);
console.log(JSON.stringify({ output, ...result }));
