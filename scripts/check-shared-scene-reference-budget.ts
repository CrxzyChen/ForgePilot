import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { guardRemovedAssetReferences } from '../studio/asset-library/references.ts';
import { hash } from '../studio/asset-library/files.ts';

const out = resolve(
  process.argv[2] ?? 'artifacts/shared-scene-reference-' + Date.now(),
);
assert(!existsSync(out), 'Use a fresh evidence directory.');
mkdirSync(out, { recursive: true });
const MiB = 1024 * 1024;
const limit = 64 * MiB;
const removed = ['effect:removed'];
const paths = [
  'studio/asset-library/references.ts',
  'scripts/check-shared-scene-reference-budget.ts',
];
const sourceHashes = Object.fromEntries(
  paths.map((path) => [path, hash(readFileSync(path))]),
);
const cases: Array<{ id: string; status: 'PASS' | 'FAIL'; error?: string }> =
  [];
function check(id: string, run: (root: string) => void) {
  const root = join(out, 'temporary-' + cases.length);
  mkdirSync(root);
  try {
    run(root);
    cases.push({ id, status: 'PASS' });
    console.log('PASS', id);
  } catch (error) {
    cases.push({ id, status: 'FAIL', error: String(error) });
    console.log('FAIL', id, String(error));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
function put(root: string, path: string, bytes: Buffer) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), bytes);
}
const read = (root: string, path: string) =>
  existsSync(join(root, path)) ? readFileSync(join(root, path)) : null;
function padded(bytes: number, value = 'effect:current') {
  const prefix = Buffer.from(
    JSON.stringify({ value }).slice(0, -1) + ',"padding":"',
  );
  const suffix = Buffer.from('"}');
  assert(bytes >= prefix.length + suffix.length);
  const result = Buffer.alloc(bytes, 32);
  prefix.copy(result);
  suffix.copy(result, bytes - suffix.length);
  return result;
}
function scan(root: string, candidate = new Map<string, Buffer | null>()) {
  const guards = new Map<string, Buffer | null>();
  guardRemovedAssetReferences(
    root,
    removed,
    new Set(),
    (path) => {
      const bytes = read(root, path);
      guards.set(path, bytes);
      return bytes;
    },
    candidate,
  );
  return guards;
}
const budgetError = (error: unknown) =>
  error instanceof Error && /预算/.test(error.message);
const referenceError = (error: unknown) =>
  error instanceof Error &&
  'code' in error &&
  error.code === 'ASSET_LIBRARY_REFERENCE_CONFLICT';

check('large-existing-scene-keeps-exact-original-guard', (root) => {
  const path = 'scenes/main.game.json',
    bytes = padded(2 * MiB + 300_000);
  put(root, path, bytes);
  const guards = scan(root);
  assert.deepEqual([...guards.keys()], [path]);
  assert(guards.get(path)!.equals(bytes));
  assert(
    read(root, path)!.equals(bytes),
    'Planning must not change the scene.',
  );
});
check('large-replaced-and-new-scene-candidates-guard-originals', (root) => {
  const path = 'scenes/main.game.json',
    original = padded(100, removed[0]);
  put(root, path, original);
  const guards = scan(
    root,
    new Map([
      [path, padded(3 * MiB)],
      ['scenes/new.game.json', padded(3 * MiB)],
    ]),
  );
  assert(guards.get(path)!.equals(original));
  assert.strictEqual(guards.get('scenes/new.game.json'), null);
  assert(read(root, path)!.equals(original));
});
check(
  'large-scene-remaining-original-or-candidate-reference-rejects',
  (root) => {
    const path = 'scenes/main.game.json',
      referenced = padded(3 * MiB, removed[0]);
    put(root, path, referenced);
    assert.throws(() => scan(root), referenceError);
    put(root, path, padded(3 * MiB));
    assert.throws(
      () => scan(root, new Map([[path, referenced]])),
      referenceError,
    );
  },
);
check('deleted-large-scene-still-pins-original', (root) => {
  const path = 'scenes/main.game.json',
    original = padded(3 * MiB, removed[0]);
  put(root, path, original);
  const guards = scan(root, new Map([[path, null]]));
  assert(guards.get(path)!.equals(original));
  assert(read(root, path)!.equals(original));
});
check('large-scene-original-change-rejects', (root) => {
  const path = 'scenes/main.game.json';
  put(root, path, padded(3 * MiB));
  let guardCalled = false;
  assert.throws(
    () =>
      guardRemovedAssetReferences(root, removed, new Set(), () => {
        guardCalled = true;
        return Buffer.from('{}');
      }),
    referenceError,
  );
  assert(guardCalled, 'The admitted scene must reach the original-byte guard.');
});
check('scene-original-and-candidate-over-64MiB-reject-before-guard', (root) => {
  const path = 'scenes/main.game.json';
  put(root, path, Buffer.from('{}'));
  truncateSync(join(root, path), limit + 1);
  const neverGuard = () =>
    assert.fail('Over-budget data must not enter read guards.');
  assert.throws(
    () => guardRemovedAssetReferences(root, removed, new Set(), neverGuard),
    budgetError,
  );
  rmSync(join(root, path));
  assert.throws(
    () =>
      guardRemovedAssetReferences(
        root,
        removed,
        new Set(),
        neverGuard,
        new Map([[path, Buffer.alloc(limit + 1, 32)]]),
      ),
    budgetError,
  );
});
check('scene-candidate-aggregate-exact-64MiB-and-overflow', (root) => {
  const candidates = new Map<string, Buffer | null>([
    ['scenes/a.json', padded(32 * MiB)],
    ['scenes/b.json', padded(32 * MiB)],
  ]);
  const guards = scan(root, candidates);
  assert.deepEqual(
    [...guards],
    [
      ['scenes/a.json', null],
      ['scenes/b.json', null],
    ],
  );
  candidates.set('scenes/b.json', padded(32 * MiB + 1));
  assert.throws(() => scan(root, candidates), budgetError);
});
check('non-scene-default-2MiB-is-not-expanded', (root) => {
  for (const path of [
    'scripts/config.json',
    'prefabs/shape.json',
    'scenes/helper.ts',
  ]) {
    put(root, path, padded(2 * MiB + 1));
    assert.throws(() => scan(root), budgetError);
    rmSync(join(root, path));
    assert.throws(
      () => scan(root, new Map([[path, padded(2 * MiB + 1)]])),
      budgetError,
    );
  }
  put(root, 'scripts/config.json', padded(2 * MiB));
  assert(
    scan(root)
      .get('scripts/config.json')!
      .equals(read(root, 'scripts/config.json')!),
  );
});
check('large-malformed-scene-and-unsafe-path-still-reject', (root) => {
  assert.throws(
    () => scan(root, new Map([['scenes/new.json', Buffer.alloc(3 * MiB, 32)]])),
    /文件损坏/,
  );
  assert.throws(() =>
    scan(root, new Map([['scenes/../../escape.json', Buffer.from('{}')]])),
  );
});

const sourcesUnchanged = paths.every(
  (path) => hash(readFileSync(path)) === sourceHashes[path],
);
const passed = cases.filter((c) => c.status === 'PASS').length;
writeFileSync(
  join(out, 'result.json'),
  JSON.stringify(
    {
      status:
        passed === cases.length && sourcesUnchanged
          ? 'PASS_SCENE_REFERENCE_BUDGET'
          : 'FAIL',
      passed,
      failed: cases.length - passed,
      ignored: 0,
      cases,
      sourceHashes,
      sourcesUnchanged,
      scope:
        'Actual TypeScript reference scanner only. No native/model publication, full compiler, ChangeSet commit, GPU or runtime execution.',
      budgets: {
        sceneBytes: limit,
        aggregateBytes: limit,
        defaultMetadataBytes: 2 * MiB,
      },
    },
    null,
    2,
  ) + '\n',
);
if (passed !== cases.length || !sourcesUnchanged) process.exitCode = 1;
