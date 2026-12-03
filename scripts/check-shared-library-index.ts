import assert from 'node:assert/strict';
import { mock } from 'node:test';
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  unlinkSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { scratchDirectory } from '../studio/workspace/workspace-storage.mjs';
import { SharedAssetStore } from '../studio/asset-library/store.ts';
import { draftLibrarySource } from '../studio/asset-library/source-import.ts';
import {
  editLibraryCatalog,
  libraryCatalog,
  libraryStatus,
} from '../studio/asset-library/catalog.ts';
import { LibrarySearchIndex } from '../studio/asset-library/search-index.ts';
import { hash } from '../studio/asset-library/files.ts';

const work = mkdtempSync(join(scratchDirectory('library-search'), 'index-'));
const store = SharedAssetStore.initialize(join(work, 'library'));
const cache = join(work, 'index');
const signal = new AbortController().signal;
let index = new LibrarySearchIndex(cache);
const read = () => index.read(store.root, store.libraryId, signal);
function publish(name: string, assetId?: string) {
  const draft = draftLibrarySource(
    store,
    join(work, 'sources'),
    {
      metadata: { name, assetId, tags: [], note: 'Search fixture' },
      license: 'Test fixture',
      dependencies: [],
      source: {
        material: {
          schemaVersion: '1.0.0',
          materialId: 'material:test',
          name,
          baseColor: [1, 0, 0, 1],
        },
      },
    },
    resolve(
      'target/debug/ai-game-player' +
        (process.platform === 'win32' ? '.exe' : ''),
    ),
  );
  return store.publish(draft.draftHash);
}
const a = publish('A'),
  b = publish('B');
const parsed = mock.method(SharedAssetStore.prototype, 'releaseSummary');
async function checkRead(expectedParses: number) {
  parsed.mock.resetCalls();
  const observed = await read();
  assert.equal(parsed.mock.callCount(), expectedParses);
  assert.deepEqual(observed, libraryStatus(store));
  return observed;
}
const cold = await checkRead(2);
const disk = join(cache, readdirSync(cache)[0]);
const baseline = readFileSync(disk, 'utf8');
assert.equal(await checkRead(0), cold);
index = new LibrarySearchIndex(cache);
const restored = await checkRead(0);
editLibraryCatalog(store, {
  operation: 'asset.edit',
  expectedHash: libraryCatalog(store).hash,
  assetId: a.assetId,
  name: 'Renamed',
  tags: ['户外'],
});
const renamed = await checkRead(0);
assert.equal(
  renamed.assets.find((item) => item.assetId === b.assetId),
  restored.assets.find((item) => item.assetId === b.assetId),
);
assert.equal(readFileSync(disk, 'utf8'), baseline);
editLibraryCatalog(store, {
  operation: 'asset.archive',
  expectedHash: libraryCatalog(store).hash,
  assetId: b.assetId,
});
await checkRead(0);
publish('A2', a.assetId);
await checkRead(1);
const appended = readFileSync(disk, 'utf8');
assert(appended.startsWith(baseline));
assert.equal(JSON.parse(appended.slice(baseline.length + 65)).put.length, 1);
const c = publish('C');
await checkRead(1);
index = new LibrarySearchIndex(cache);
await checkRead(0);
const path = join(store.root, 'releases', hash(c.assetId), 'r000001.json');
const bytes = readFileSync(path);
writeFileSync(path, 'not a release');
await assert.rejects(read);
writeFileSync(path, bytes);
await checkRead(1);
unlinkSync(path);
await checkRead(0);
writeFileSync(disk, 'truncated cache');
index = new LibrarySearchIndex(cache);
await checkRead(3);
await assert.rejects(index.read(store.root, 'library:incorrect', signal));
await assert.rejects(
  index.read(store.root, store.libraryId, AbortSignal.abort()),
);
parsed.mock.restore();
console.log(
  'PASS: cold, memory/disk hits, catalog edits, archive, release delta, external changes, corrupt metadata/cache, identity and cancellation',
);
