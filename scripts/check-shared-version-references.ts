import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { guardRemovedAssetReferences } from '../studio/asset-library/references.ts';
import { hash, json } from '../studio/asset-library/files.ts';
import { validateVersionChange } from '../studio/asset-library/project-version-change.ts';

const out = resolve(process.argv[2] ?? 'artifacts/shared-version-references-' + Date.now());
assert(!existsSync(out)); mkdirSync(out, { recursive: true });
const cases: string[] = [];
const old = 'a'.repeat(64), next = 'b'.repeat(64);
function check(name: string, run: (root: string) => void) {
  const root = join(out, String(cases.length)); mkdirSync(root);
  run(root); cases.push(name); console.log('PASS', name);
}
function put(root: string, path: string, bytes: Buffer) {
  mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), bytes);
}
const read = (root: string, path: string) => existsSync(join(root, path)) ? readFileSync(join(root, path)) : null;
try {
  check('final-module-scanned-while-original-bytes-guarded', root => {
    const path = 'scripts/instance.ts', bytes = Buffer.from(`export const sourceHash='${old}';`);
    put(root, path, bytes); const guarded = new Map<string, Buffer | null>();
    guardRemovedAssetReferences(root, [old], new Set(), p => { const b = read(root, p); guarded.set(p, b); return b; },
      new Map([[path, Buffer.from(`export const sourceHash='${next}';`)]]));
    assert.deepEqual([...guarded.keys()], [path]); assert(guarded.get(path)!.equals(bytes));
    assert(read(root, path)!.equals(bytes), 'planning does not write');
  });
  check('unselected-reference-in-selected-file-still-rejects', root => {
    const path = 'scenes/main.game.json'; put(root, path, json({ first: old, second: old }));
    assert.throws(() => guardRemovedAssetReferences(root, [old], new Set(), p => read(root, p),
      new Map([[path, json({ first: next, second: old })]])), /仍被项目引用/);
  });
  check('new-authored-candidate-is-not-missed', root => {
    assert.throws(() => guardRemovedAssetReferences(root, [old], new Set(), p => read(root, p),
      new Map([['scripts/new.ts', Buffer.from(old)]])), /仍被项目引用/);
  });
  check('removed-file-still-pins-original-read', root => {
    const path = 'scripts/removed.ts'; put(root, path, Buffer.from(old)); let guarded = false;
    guardRemovedAssetReferences(root, [old], new Set(), p => { guarded = true; return read(root, p); }, new Map([[path, null]]));
    assert(guarded); assert.equal(read(root, path)!.toString(), old);
    assert.throws(() => guardRemovedAssetReferences(root, [old], new Set(), () => Buffer.from(next), new Map([[path, null]])), /检查期间发生变化/);
  });
  check('candidate-json-byte-budget-and-path-fail-closed', root => {
    for (const bytes of [Buffer.from('{broken'), Buffer.alloc(2 * 1024 * 1024 + 1, 32)]) {
      assert.throws(() => guardRemovedAssetReferences(root, [old], new Set(), p => read(root, p), new Map([['scenes/new.json', bytes]])));
    }
    assert.throws(() => guardRemovedAssetReferences(root, [old], new Set(), p => read(root, p), new Map([['scripts/../../escape.ts', Buffer.from(next)]])));
  });
  check('version-selection-rejects-shape-budget-and-semantic-duplicates', () => {
    const instance = { kind: 'animation', scenePath: 'scenes/main.game.json', expectedSceneHash: old,
      instanceId: 'animation:one', expectedSourceHash: old, clockKey: { object: 'object:clock', component: 'component:clock' },
      skinKeys: [{ object: 'object:mesh', component: 'component:mesh' }], expectedClockCatalogHash: old, expectedSkinCatalogHash: old };
    const valid = { version: 'shared-asset-version-change/1', instances: [instance] };
    validateVersionChange(valid);
    for (const value of [{ ...valid, version: 'unknown' }, { ...valid, extra: true }, { ...valid, instances: [] },
      { ...valid, instances: [instance, instance] }, { ...valid, instances: [{ ...instance, skinKeys: [instance.skinKeys[0], { component: 'component:mesh', object: 'object:mesh' }] }] }])
      assert.throws(() => validateVersionChange(value));
  });
  writeFileSync(join(out, 'result.json'), json({ status: 'PASS_TARGETED_REFERENCE_SCOPE', passed: cases.length, failed: 0, ignored: 0, cases,
    sourceHashes: Object.fromEntries(['studio/asset-library/references.ts', 'studio/asset-library/project-version-change.ts', 'scripts/check-shared-version-references.ts']
      .map(path => [path, hash(readFileSync(path))])), scope: 'Pure final-candidate reference and selection validation; no publication, ChangeSet or ordinary runtime execution.' }));
} catch (error) {
  writeFileSync(join(out, 'failure.json'), json({ cases, error: String(error), stack: error instanceof Error ? error.stack : null })); throw error;
}
