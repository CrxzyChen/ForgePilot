import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { safeRead } from '../studio/asset-library/files.ts';
import { ModelDocumentError } from '../studio/contracts/model-error.ts';
import { guardModelCopyIdentity } from '../studio/model/model-copy-identity.ts';
import {
  MODEL_LIMITS,
  parseModelRecipe,
} from '../studio/model/model-recipe.ts';

const output = resolve(process.argv.at(-1)!);
assert(
  output.endsWith('.json') && !existsSync(output),
  'Use a fresh JSON output.',
);
mkdirSync(dirname(output), { recursive: true });
const fixtures = output.slice(0, -5) + '-fixtures';
assert(!existsSync(fixtures), 'Use fresh fixtures.');
mkdirSync(fixtures);
const metadata = 2 * 1024 * 1024;
const aggregate = 64 * 1024 * 1024;
const identity = {
  modelId: 'model:selected',
  importId: 'import:selected',
  resourceId: 'game:mesh/selected',
};
const model = {
  schemaVersion: '1.1.0',
  generatorVersion: 'forgepilot-static-2',
  modelId: 'model:unrelated',
  name: 'Identity budget',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  parts: [],
  materials: [
    { id: 'material:clay', name: 'Clay', baseColor: [0.6, 0.6, 0.6, 1] },
  ],
};
function padded(value: unknown, bytes: number) {
  const json = JSON.stringify(value);
  assert(Buffer.byteLength(json) <= bytes);
  return Buffer.from(json + ' '.repeat(bytes - Buffer.byteLength(json)));
}
function put(root: string, path: string, bytes: Buffer) {
  const target = join(root, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, bytes);
}
function fixture(id: string) {
  const root = join(fixtures, id);
  mkdirSync(root);
  const reads: Array<{ path: string; maximum: number }> = [];
  const read = (path: string, maximum: number) => {
    reads.push({ path, maximum });
    return safeRead(root, path, maximum);
  };
  return { root, read, reads };
}
function rejected(action: () => unknown, code: string, message?: RegExp) {
  assert.throws(action, (error: unknown) => {
    assert(error instanceof Error);
    assert.equal(
      error instanceof ModelDocumentError
        ? error.diagnostic.code
        : (error as Error & { code: string }).code,
      code,
    );
    if (message) assert.match(error.message, message);
    return true;
  });
}
const cases: Array<{ id: string; status: string; error?: string }> = [];
function check(id: string, body: () => void) {
  try {
    body();
    cases.push({ id, status: 'PASS' });
  } catch (error) {
    cases.push({ id, status: 'FAIL', error: String(error) });
  }
}
check('legal-model-through-exact-existing-source-bound', () => {
  const f = fixture('legal');
  const bytes = padded(model, MODEL_LIMITS.sourceBytes);
  assert.equal(parseModelRecipe(bytes.toString('utf8')).modelId, model.modelId);
  put(f.root, 'models/large.model.json', bytes);
  const guards = guardModelCopyIdentity(f.root, identity, f.read);
  assert.equal(guards.length, 1);
  assert.deepEqual(Buffer.from(guards[0]!.content, 'base64'), bytes);
  assert.deepEqual(f.reads, [
    { path: 'models/large.model.json', maximum: MODEL_LIMITS.sourceBytes },
  ]);
});
if (!process.argv.includes('--baseline')) {
  check('large-model-identity-conflict-still-rejected', () => {
    const f = fixture('conflict');
    put(
      f.root,
      'models/conflict.model.json',
      padded({ ...model, modelId: identity.modelId }, metadata + 1),
    );
    rejected(
      () => guardModelCopyIdentity(f.root, identity, f.read),
      'MODEL_COPY_IDENTITY_CONFLICT',
      /already owned/,
    );
  });
  check('model-one-byte-over-source-bound-rejected', () => {
    const f = fixture('oversized');
    put(
      f.root,
      'models/oversized.model.json',
      padded(model, MODEL_LIMITS.sourceBytes + 1),
    );
    rejected(
      () => guardModelCopyIdentity(f.root, identity, f.read),
      'ASSET_LIBRARY_INVALID',
    );
    assert.equal(f.reads[0]!.maximum, MODEL_LIMITS.sourceBytes);
  });
  check('descriptor-and-manifest-retain-two-mib-bound', () => {
    for (const [path, value] of [
      [
        'models/imports/neutral/model.import.json',
        { importId: 'import:unrelated' },
      ],
      [
        'assets/asset-manifest.json',
        { assets: [{ id: 'game:mesh/unrelated' }] },
      ],
    ] as const) {
      const f = fixture(path.startsWith('models') ? 'descriptor' : 'manifest');
      put(f.root, path, padded(value, metadata));
      assert.equal(guardModelCopyIdentity(f.root, identity, f.read).length, 1);
      put(f.root, path, padded(value, metadata + 1));
      rejected(
        () => guardModelCopyIdentity(f.root, identity, f.read),
        'ASSET_LIBRARY_INVALID',
      );
      assert(f.reads.every((row) => row.maximum === metadata));
    }
  });
  check('aggregate-exact-sixty-four-mib-then-one-byte-over', () => {
    const f = fixture('aggregate');
    for (let i = 0; i < 4; i++)
      put(
        f.root,
        `models/${i}.model.json`,
        padded(model, MODEL_LIMITS.sourceBytes),
      );
    const remaining = aggregate - 4 * MODEL_LIMITS.sourceBytes;
    put(f.root, 'models/4.model.json', padded(model, remaining));
    assert.equal(guardModelCopyIdentity(f.root, identity, f.read).length, 5);
    put(f.root, 'models/4.model.json', padded(model, remaining + 1));
    rejected(
      () => guardModelCopyIdentity(f.root, identity, f.read),
      'MODEL_COPY_IDENTITY_CONFLICT',
      /metadata budget/,
    );
    const owned = {
      paths: new Set(
        Array.from({ length: 5 }, (_, i) => `models/${i}.model.json`),
      ),
      resourceIds: new Set<string>(),
    };
    rejected(
      () => guardModelCopyIdentity(f.root, identity, f.read, owned),
      'MODEL_COPY_IDENTITY_CONFLICT',
      /metadata budget/,
    );
  });
  check('owned-exceptions-cannot-bypass-individual-read-budgets', () => {
    const f = fixture('owned');
    const path = 'models/owned.model.json';
    const owned = {
      paths: new Set([path]),
      resourceIds: new Set([identity.resourceId]),
    };
    put(
      f.root,
      path,
      padded({ ...model, modelId: identity.modelId }, metadata + 1),
    );
    assert.equal(
      guardModelCopyIdentity(f.root, identity, f.read, owned).length,
      1,
    );
    put(f.root, path, padded(model, MODEL_LIMITS.sourceBytes + 1));
    rejected(
      () => guardModelCopyIdentity(f.root, identity, f.read, owned),
      'ASSET_LIBRARY_INVALID',
    );
    put(f.root, path, padded(model, metadata));
    put(
      f.root,
      'assets/asset-manifest.json',
      padded({ assets: [{ id: identity.resourceId }] }, metadata + 1),
    );
    rejected(
      () => guardModelCopyIdentity(f.root, identity, f.read, owned),
      'ASSET_LIBRARY_INVALID',
    );
  });
}
const failures = cases.filter((row) => row.status === 'FAIL').length;
const result = {
  status: failures ? 'FAIL' : 'PASS',
  cases,
  passed: cases.length - failures,
  failed: failures,
  scope:
    'Real filesystem and safeRead; no native/compiler/GPU or project installation execution.',
};
writeFileSync(output, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(result));
if (failures) process.exitCode = 1;
