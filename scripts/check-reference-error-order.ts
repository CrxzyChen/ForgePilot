import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { guardRemovedAssetReferences } from '../studio/asset-library/references.ts';
import { hash } from '../studio/asset-library/files.ts';

const out = resolve(
  process.argv[2] ?? 'artifacts/reference-error-order-' + Date.now(),
);
assert(!existsSync(out), 'Use a fresh evidence directory.');
mkdirSync(out, { recursive: true });
const paths = [
  'studio/asset-library/references.ts',
  'scripts/check-reference-error-order.ts',
  'scripts/check-shared-animation-install.ts',
];
const sourceHashes = Object.fromEntries(
  paths.map((path) => [path, hash(readFileSync(path))]),
);
const cases: Array<{ id: string; status: 'PASS' | 'FAIL'; error?: string }> =
  [];
function check(id: string, run: (root: string) => void) {
  const root = join(out, String(cases.length));
  mkdirSync(root);
  try {
    run(root);
    cases.push({ id, status: 'PASS' });
    console.log('PASS', id);
  } catch (error) {
    cases.push({ id, status: 'FAIL', error: String(error) });
    throw error;
  }
}
const encode = (value: unknown) => Buffer.from(JSON.stringify(value));
function put(root: string, path: string, bytes: Buffer) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), bytes);
}
const removed = ['clip:removed'];
const neverGuard = () =>
  assert.fail(
    'Rejected candidate must retain the original diagnostic before the transaction guard.',
  );
try {
  check(
    'malformed-original-json-is-reported-before-unavailable-guard',
    (root) => {
      put(root, 'animations/bad.animation.json', Buffer.from('{bad'));
      assert.throws(
        () => guardRemovedAssetReferences(root, removed, new Set(), neverGuard),
        /文件损坏/,
      );
      assert.throws(
        () => guardRemovedAssetReferences(root, removed, new Set(), () => null),
        /文件损坏/,
      );
    },
  );
  check('original-budget-is-not-bypassed-by-candidate-deletion', (root) => {
    const path = 'animations/large.animation.json';
    put(root, path, Buffer.alloc(4 * 1024 * 1024 + 1, 32));
    assert.throws(
      () =>
        guardRemovedAssetReferences(
          root,
          removed,
          new Set(),
          neverGuard,
          new Map([[path, null]]),
        ),
      /超过素材预算/,
    );
  });
  check('invalid-candidate-shape-and-budget-keep-first-error', (root) => {
    const path = 'scenes/main.json';
    put(root, path, encode({ valid: true }));
    assert.throws(
      () =>
        guardRemovedAssetReferences(
          root,
          removed,
          new Set(),
          neverGuard,
          new Map([[path, Buffer.from('{bad')]]),
        ),
      /文件损坏/,
    );
    assert.throws(
      () =>
        guardRemovedAssetReferences(
          root,
          removed,
          new Set(),
          neverGuard,
          new Map([[path, Buffer.alloc(64 * 1024 * 1024 + 1, 32)]]),
        ),
      /候选依赖引用文件超过预算/,
    );
  });
  check(
    'escaped-reference-is-rejected-before-guard-for-existing-and-new-files',
    (root) => {
      const path = 'scenes/main.json',
        bytes = Buffer.from('{"clip":"clip:\\u0072emoved"}');
      put(root, path, encode({ valid: true }));
      assert.throws(
        () =>
          guardRemovedAssetReferences(
            root,
            removed,
            new Set(),
            neverGuard,
            new Map([[path, bytes]]),
          ),
        /仍被项目引用/,
      );
      assert.throws(
        () =>
          guardRemovedAssetReferences(
            root,
            removed,
            new Set(),
            (p) => (p === path ? readFileSync(join(root, p)) : neverGuard()),
            new Map([['scripts/new.json', bytes]]),
          ),
        /仍被项目引用/,
      );
    },
  );
  check(
    'valid-final-candidate-pins-exact-original-not-replacement-bytes',
    (root) => {
      const path = 'animations/source.animation.json',
        original = Buffer.from('{bad'),
        candidate = encode({ valid: true });
      put(root, path, original);
      const captured: Buffer[] = [];
      guardRemovedAssetReferences(
        root,
        removed,
        new Set(),
        (p) => {
          assert.equal(p, path);
          const bytes = readFileSync(join(root, p));
          captured.push(bytes);
          return bytes;
        },
        new Map([[path, candidate]]),
      );
      assert.equal(captured.length, 1);
      assert(captured[0]!.equals(original));
      assert.throws(
        () =>
          guardRemovedAssetReferences(
            root,
            removed,
            new Set(),
            () => candidate,
            new Map([[path, candidate]]),
          ),
        /检查期间发生变化/,
      );
      assert(
        readFileSync(join(root, path)).equals(original),
        'A scan never writes the candidate.',
      );
    },
  );
  check(
    'deletions-and-new-absent-paths-retain-original-presence-guards',
    (root) => {
      const path = 'scripts/old.ts',
        original = Buffer.from('"clip:removed"');
      put(root, path, original);
      const candidate = new Map<string, Buffer | null>([
        [path, null],
        ['scripts/new.ts', Buffer.from('export const next = true;')],
      ]);
      const captured = new Map<string, Buffer | null>();
      guardRemovedAssetReferences(
        root,
        removed,
        new Set(),
        (p) => {
          const bytes = existsSync(join(root, p))
            ? readFileSync(join(root, p))
            : null;
          captured.set(p, bytes);
          return bytes;
        },
        candidate,
      );
      assert(captured.get(path)!.equals(original));
      assert.equal(captured.get('scripts/new.ts'), null);
      assert.equal(captured.size, 2);
      assert.throws(
        () =>
          guardRemovedAssetReferences(
            root,
            removed,
            new Set(),
            () => null,
            candidate,
          ),
        /检查期间发生变化/,
      );
      assert.throws(
        () =>
          guardRemovedAssetReferences(
            root,
            removed,
            new Set(),
            (p) => (p === path ? original : Buffer.from('changed')),
            candidate,
          ),
        /检查期间发生变化/,
      );
    },
  );
  check(
    'candidate-selection-never-exempts-unselected-reference-in-same-file',
    (root) => {
      const path = 'scenes/main.json';
      put(
        root,
        path,
        encode({ first: 'clip:removed', second: 'clip:removed' }),
      );
      assert.throws(
        () =>
          guardRemovedAssetReferences(
            root,
            removed,
            new Set(),
            neverGuard,
            new Map([
              [path, encode({ first: 'clip:new', second: 'clip:removed' })],
            ]),
          ),
        /仍被项目引用/,
      );
    },
  );
} finally {
  const sourceChanges = paths.filter(
    (path) => hash(readFileSync(path)) !== sourceHashes[path],
  );
  writeFileSync(
    join(out, 'result.json'),
    JSON.stringify(
      {
        status:
          cases.length === 7 &&
          cases.every((c) => c.status === 'PASS') &&
          !sourceChanges.length
            ? 'PASS_REFERENCE_ERROR_ORDER'
            : 'FAIL',
        passed: cases.filter((c) => c.status === 'PASS').length,
        failed: cases.filter((c) => c.status === 'FAIL').length,
        ignored: 0,
        cases,
        sourceHashes,
        sourceChanges,
        scope:
          'Pure candidate reference validation and original-byte guards. No source writes by scan, native publication, transaction execution or runtime qualification.',
      },
      null,
      2,
    ) + '\n',
  );
  assert.deepEqual(sourceChanges, []);
}
