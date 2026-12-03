import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { mock } from 'node:test';
import {
  MODEL_INPUT_ORIGIN_LIMITS as LIMIT,
  parseModelInputOrigins,
  planModelInputOriginArchive,
  readModelInputOrigin,
} from '../studio/model/model-input-origins.ts';

// Only native publication inspection is controlled. Capture below executes its
// real file/hash/closure path; this does not qualify imported mesh admission.
mock.module('../studio/model/model-resource-service.ts', {
  namedExports: {
    ModelResourceService: class {
      query() {
        return { status: 'ready' };
      }
    },
  },
});
const { captureSharedAsset } =
  await import('../studio/asset-library/capture.ts');
const output = resolve(
  process.argv[2] ?? 'artifacts/model-input-origins-' + Date.now(),
);
assert(!existsSync(output), 'Evidence destination must be new.');
mkdirSync(output, { recursive: true });
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const json = (value) => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const cases = [];
function check(id, run) {
  try {
    run();
    cases.push({ id, status: 'PASS' });
    console.log('PASS', id);
  } catch (error) {
    cases.push({
      id,
      status: 'FAIL',
      error: String(error),
      stack: error.stack,
    });
    console.error('FAIL', id, error);
  }
}
function fixture(id = 'first') {
  const content = Buffer.from(
    'neutral owned GLB bytes; decoder not under test',
  );
  const source = {
    schemaVersion: '1.0.0',
    type: 'generated',
    providerId: 'fixture',
    modelId: 'neutral',
    jobId: 'job:neutral',
    candidateId: 'candidate:neutral',
    reviewDecisionId: 'review:neutral',
    reviewedBy: 'human',
    reviewedAt: '2026-11-06T00:00:00.000Z',
    candidateSha256: hash(content),
    license: 'CC0 neutral fixture',
    restrictions: ['retain original approval'],
    sourceHashes: [hash(content)],
  };
  const asset = {
    id: 'asset:' + id,
    path: `assets/imported/${id}.glb`,
    kind: 'binary',
    mime: 'model/gltf-binary',
    status: 'ready',
    bytes: content.length,
    sha256: hash(content),
    source,
    provenance: `assets/provenance/${id}-a.json`,
    provenancePath: `assets/provenance/${id}-b.json`,
    importSettings: { taskAuthorization: 'artifact:neutral-review' },
  };
  const settings = `assets/import-settings/${id}.json`;
  const files = new Map([
    [asset.provenance, json(source)],
    [asset.provenancePath, json(source)],
    [
      settings,
      json({
        schemaVersion: '1.0.0',
        assetId: asset.id,
        ...asset.importSettings,
      }),
    ],
  ]);
  asset.provenanceSha256 = hash(files.get(asset.provenance));
  const reads = [];
  const read = (path, maximum) => {
    reads.push({ path, maximum });
    return files.get(path) ?? null;
  };
  const extra = new Map([[asset.id, [settings]]]);
  return { content, asset, source, files, read, reads, extra, settings };
}
function archive(f) {
  const plan = planModelInputOriginArchive(
    undefined,
    [f.asset],
    f.read,
    f.extra,
  );
  for (const write of plan.writes) f.files.set(write.path, write.after);
  return plan;
}
function replaceReceipt(f, plan, edit) {
  const pin = structuredClone(plan.inputOrigins.entries[0]);
  const receipt = JSON.parse(f.files.get(pin.path));
  edit(receipt);
  const bytes = json(receipt);
  f.files.set(pin.path, bytes);
  pin.bytes = bytes.length;
  pin.sha256 = hash(bytes);
  return { version: 'model-input-origins/1', entries: [pin] };
}
function readOrigin(f, index) {
  return readModelInputOrigin(index, f.asset.sha256, f.asset.bytes, f.read);
}

check('legacy_absence_and_selected_closure', () => {
  assert.equal(parseModelInputOrigins(undefined), undefined);
  const f = fixture();
  assert.equal(readOrigin(f, undefined), undefined);
  assert.deepEqual(f.reads, []);
  const plan = archive(f);
  const missingUnrelated = {
    contentHash: 'a'.repeat(64),
    path: `assets/import-origins/${'a'.repeat(64)}.json`,
    sha256: 'b'.repeat(64),
    bytes: 123,
  };
  const index = {
    ...plan.inputOrigins,
    entries: [...plan.inputOrigins.entries, missingUnrelated],
  };
  assert.deepEqual(readOrigin(f, index).assets[0].asset, f.asset);
  assert(!f.reads.some((row) => row.path === missingUnrelated.path));
});
check(
  'complete_provenance_both_paths_inline_metadata_and_missing_guard',
  () => {
    const f = fixture(),
      original = structuredClone(f.asset),
      plan = archive(f);
    assert.deepEqual(f.asset, original);
    assert.equal(plan.writes[0].before, null);
    assert(f.reads.some((row) => row.path === plan.writes[0].path));
    const receipt = readOrigin(f, plan.inputOrigins);
    assert.deepEqual(receipt.assets[0].asset, original);
    assert.deepEqual(
      receipt.assets[0].metadata.map((row) => row.path),
      [...f.files.keys()]
        .filter((path) => !path.startsWith('assets/import-origins/'))
        .sort(),
    );
    for (const pin of receipt.assets[0].metadata) {
      assert.equal(hash(f.files.get(pin.path)), pin.sha256);
      assert.equal(f.files.get(pin.path).length, pin.bytes);
    }
  },
);
check('append_preserves_previous_origin_and_idempotence', () => {
  const a = fixture(),
    first = archive(a),
    b = fixture('second');
  for (const [path, bytes] of b.files) a.files.set(path, bytes);
  b.asset.source.restrictions = ['independent approval for the same content'];
  for (const path of [b.asset.provenance, b.asset.provenancePath])
    a.files.set(path, json(b.asset.source));
  b.asset.provenanceSha256 = hash(a.files.get(b.asset.provenance));
  const plan = planModelInputOriginArchive(
    first.inputOrigins,
    [b.asset],
    a.read,
    b.extra,
  );
  assert.equal(plan.writes.length, 1);
  assert(plan.writes[0].before.equals(first.writes[0].after));
  assert.deepEqual(plan.receipts[0].assets[0], first.receipts[0].assets[0]);
  a.files.set(plan.writes[0].path, plan.writes[0].after);
  assert.equal(readOrigin(a, plan.inputOrigins).assets.length, 2);
  assert.equal(
    planModelInputOriginArchive(plan.inputOrigins, [b.asset], a.read, b.extra)
      .writes.length,
    0,
  );
});
check('missing_corrupt_receipt_and_metadata_rejected', () => {
  for (const mutate of [
    (f, p) => f.files.delete(p.writes[0].path),
    (f, p) => f.files.set(p.writes[0].path, Buffer.from('{}')),
    (f) => f.files.delete(f.asset.provenancePath),
    (f) =>
      f.files.set(
        f.asset.provenancePath,
        json({ ...f.source, license: 'different' }),
      ),
  ]) {
    const f = fixture(),
      p = archive(f);
    mutate(f, p);
    assert.throws(() => readOrigin(f, p.inputOrigins));
  }
  const f = fixture(),
    p = archive(f);
  const index = replaceReceipt(f, p, (receipt) => {
    receipt.assets[0].metadata[0].sha256 = 'a'.repeat(64);
  });
  assert.throws(() => readOrigin(f, index));
});
check('strict_versions_fields_paths_duplicates_and_limits', () => {
  const f = fixture(),
    p = archive(f),
    pin = p.inputOrigins.entries[0];
  for (const invalid of [
    null,
    {},
    { version: 'model-input-origins/2', entries: [] },
    { ...p.inputOrigins, extra: true },
    { ...p.inputOrigins, entries: [pin, pin] },
    { ...p.inputOrigins, entries: [{ ...pin, path: 'assets/../escape.json' }] },
    { ...p.inputOrigins, entries: [{ ...pin, bytes: LIMIT.fileBytes + 1 }] },
    { ...p.inputOrigins, entries: Array(LIMIT.entries + 1).fill(pin) },
  ])
    assert.throws(() => parseModelInputOrigins(invalid));
  for (const edit of [
    (r) => (r.version = 'model-input-origin/2'),
    (r) => (r.extra = true),
    (r) => (r.assets[0].extra = true),
    (r) => r.assets.push(r.assets[0]),
    (r) => r.assets[0].metadata.push(r.assets[0].metadata[0]),
    (r) => (r.assets[0].metadata[0].path = p.writes[0].path),
    (r) => (r.assets[0].metadata = []),
    (r) => r.contentBytes++,
  ]) {
    const g = fixture(),
      q = archive(g);
    assert.throws(() => readOrigin(g, replaceReceipt(g, q, edit)));
  }
  assert.throws(() =>
    planModelInputOriginArchive(undefined, Array(65).fill(f.asset), f.read),
  );
  assert.throws(() =>
    planModelInputOriginArchive(
      undefined,
      [f.asset],
      f.read,
      new Map([
        [f.asset.id, Array.from({ length: 17 }, (_, i) => `assets/m${i}.json`)],
      ]),
    ),
  );
  assert.throws(() =>
    planModelInputOriginArchive(undefined, [f.asset], () =>
      Buffer.alloc(LIMIT.fileBytes + 1),
    ),
  );
});
check('identity_conflicts_and_unindexed_receipt_rejected', () => {
  const f = fixture(),
    p = archive(f);
  assert.throws(() =>
    planModelInputOriginArchive(undefined, [f.asset], f.read, f.extra),
  );
  assert.throws(() =>
    planModelInputOriginArchive(
      p.inputOrigins,
      [{ ...f.asset, path: 'assets/imported/changed.glb' }],
      f.read,
      f.extra,
    ),
  );
  assert.throws(() =>
    planModelInputOriginArchive(
      p.inputOrigins,
      [{ ...f.asset, id: 'asset:other' }],
      f.read,
    ),
  );
  assert.throws(() =>
    planModelInputOriginArchive(p.inputOrigins, [f.asset, f.asset], f.read),
  );
});
check(
  'provenance_equivalence_extra_metadata_and_no_recursive_discovery',
  () => {
    for (const mutate of [
      (f) =>
        f.files.set(
          f.asset.provenancePath,
          json({ ...f.source, restrictions: [] }),
        ),
      (f) =>
        f.files.set(
          f.settings,
          json({
            schemaVersion: '1.0.0',
            assetId: 'asset:other',
            ...f.asset.importSettings,
          }),
        ),
      (f) =>
        f.files.set(
          f.settings,
          json({
            schemaVersion: '1.0.0',
            assetId: f.asset.id,
            ...f.asset.importSettings,
            child: 'assets/secret.json',
          }),
        ),
    ]) {
      const f = fixture();
      mutate(f);
      assert.throws(() => archive(f));
    }
    const f = fixture();
    assert.throws(() =>
      planModelInputOriginArchive(
        undefined,
        [f.asset],
        f.read,
        new Map([['asset:unselected', []]]),
      ),
    );
    f.asset.source.historicalPath = 'assets/missing-history.json';
    for (const path of [f.asset.provenance, f.asset.provenancePath])
      f.files.set(path, json(f.asset.source));
    f.asset.provenanceSha256 = hash(f.files.get(f.asset.provenance));
    archive(f);
    assert(!f.reads.some((row) => row.path === f.asset.source.historicalPath));
  },
);
function captureFixture(label) {
  const f = fixture(),
    root = join(output, label),
    importId = 'import:neutral';
  const base = 'models/imports/' + hash(importId) + '/';
  const sourcePath = base + 'source/' + f.asset.path;
  const mapping = json({ version: 'neutral-mapping-fixture' }),
    overrides = json({ images: [] });
  const descriptor = json({
    importId,
    modelId: 'model:neutral',
    mappingPath: base + 'mapping.json',
    mappingHash: hash(mapping),
    overridesPath: base + 'overrides.json',
    overridesHash: hash(overrides),
    sources: [
      {
        projectPath: sourcePath,
        bytes: f.content.length,
        sha256: hash(f.content),
      },
    ],
  });
  const mesh = {
    id: 'mesh:neutral',
    kind: 'mesh',
    status: 'ready',
    mime: 'model/gltf-binary',
    path: 'assets/models/neutral.glb',
    bytes: f.content.length,
    sha256: hash(f.content),
    source: { type: 'imported-mesh', path: base + 'model.import.json' },
  };
  const manifest = { schemaVersion: '1.0.0', assets: [mesh, f.asset] };
  const put = (path, bytes) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), bytes);
  };
  const sync = () => {
    for (const [path, bytes] of f.files) put(path, bytes);
    put('assets/asset-manifest.json', json(manifest));
  };
  f.files.set(sourcePath, f.content);
  f.files.set(mesh.path, f.content);
  f.files.set(base + 'model.import.json', descriptor);
  f.files.set(base + 'mapping.json', mapping);
  f.files.set(base + 'overrides.json', overrides);
  sync();
  const capture = () =>
    captureSharedAsset(root, mesh.id, 'CONTROLLED_INSPECTOR_NOT_EXECUTED', {
      id: 'project:neutral',
      name: 'Neutral owned input',
    });
  return { ...f, root, mesh, manifest, sync, capture };
}
check('real_capture_retired_source_retained_and_precisely_deduplicated', () => {
  const f = captureFixture('capture'),
    before = f.capture(),
    p = archive(f);
  f.manifest.inputOrigins = p.inputOrigins;
  f.manifest.assets = [f.mesh];
  f.sync();
  const after = f.capture();
  assert.deepEqual(after.content.provenance, before.content.provenance);
  assert(
    !after.files.has(f.asset.path),
    'Original input is not required or copied.',
  );
  for (const path of [
    p.writes[0].path,
    f.asset.provenance,
    f.asset.provenancePath,
    f.settings,
  ]) {
    assert(after.files.get(path).equals(f.files.get(path)));
    assert(
      after.content.sourceGuards.some(
        (row) => row.path === path && row.sha256 === hash(f.files.get(path)),
      ),
    );
  }
  f.manifest.assets.push(f.asset);
  f.sync();
  assert.deepEqual(f.capture().content.provenance, before.content.provenance);
  assert.equal(
    readFileSync(join(f.root, 'assets/asset-manifest.json')).equals(
      json(f.manifest),
    ),
    true,
  );
});
check(
  'real_capture_index_does_not_silently_drop_missing_or_conflicting_source',
  () => {
    const f = captureFixture('capture-fail'),
      p = archive(f);
    f.manifest.inputOrigins = p.inputOrigins;
    f.manifest.assets = [f.mesh];
    f.sync();
    writeFileSync(join(f.root, p.writes[0].path), '{}');
    assert.throws(f.capture);
    f.sync();
    f.manifest.assets.push({
      ...f.asset,
      source: { ...f.source, license: 'conflict' },
    });
    f.sync();
    assert.throws(f.capture);
    f.manifest.inputOrigins.version = 'model-input-origins/2';
    f.sync();
    assert.throws(f.capture);
  },
);

const result = {
  status: cases.every((row) => row.status === 'PASS')
    ? 'PASS_CPU_SCOPED'
    : 'FAIL',
  cases,
  scope:
    'Pure receipt planning/read + actual shared capture with controlled ready ModelResourceService. No native, asset deletion, installation, publication or GPU.',
  sources: [
    'studio/model/model-input-origins.ts',
    'studio/asset-library/capture.ts',
    'scripts/check-model-input-origins.mjs',
  ].map((path) => ({ path, sha256: hash(readFileSync(path)) })),
};
writeFileSync(join(output, 'result.json'), json(result));
if (result.status === 'FAIL') process.exitCode = 1;
