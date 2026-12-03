import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { mock } from 'node:test';
import { readStaticModelOrigin } from '../studio/asset-library/metadata.ts';
import { planModelInputOriginArchive } from '../studio/model/model-input-origins.ts';

const hash = (value) => createHash('sha256').update(value).digest('hex');
const json = (value) => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const load = (root, path) => JSON.parse(readFileSync(join(root, path)));
const put = (root, path, bytes) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), Buffer.isBuffer(bytes) ? bytes : json(bytes));
};
const state = (path, bytes) => ({
  path,
  content: bytes.toString('base64'),
  encoding: 'base64',
});
let inspections = 0,
  publications = 0;
// Explicitly controlled native boundary. The actual installer, owned import
// duplicate planner, release/blob validation and capture are not mocked.
mock.module('../studio/model/model-resource-service.ts', {
  namedExports: {
    ModelResourceService: class {
      constructor(root) {
        this.root = root;
      }
      query(input) {
        inspections++;
        return {
          status: 'ready',
          sourceHash: hash(readFileSync(join(this.root, input.path))),
          manifestHash: hash(
            readFileSync(join(this.root, 'assets/asset-manifest.json')),
          ),
          artifactHash: null,
        };
      }
      publish(input) {
        publications++;
        const descriptor = load(this.root, input.path),
          key = hash(input.resourceId);
        const bytes = readFileSync(
          join(this.root, descriptor.sources[0].projectPath),
        );
        const path = `assets/models/${key}.glb`,
          provenance = `assets/provenance/model-${key}.json`;
        const source = {
          type: 'imported-mesh',
          path: input.path,
          modelId: descriptor.modelId,
          sourceHash: hash(readFileSync(join(this.root, input.path))),
        };
        const metadata = json({ ...source, license: descriptor.license });
        const asset = {
          id: input.resourceId,
          path,
          kind: 'mesh',
          mime: 'model/gltf-binary',
          bytes: bytes.length,
          sha256: hash(bytes),
          status: 'ready',
          source,
          provenance,
          provenanceSha256: hash(metadata),
        };
        const manifest = load(this.root, 'assets/asset-manifest.json');
        manifest.assets = [
          ...manifest.assets.filter((row) => row.id !== input.resourceId),
          asset,
        ];
        return {
          after: [
            state(path, bytes),
            state(provenance, metadata),
            state('assets/asset-manifest.json', json(manifest)),
          ],
        };
      }
    },
  },
});
const { planSharedAssetInstall } =
  await import('../studio/asset-library/project-install.ts');
const { captureSharedAsset } =
  await import('../studio/asset-library/capture.ts');
const out = resolve(
  process.argv[2] ?? 'artifacts/static-model-origin-' + Date.now(),
);
assert(!existsSync(out), 'Evidence output must be new.');
mkdirSync(out, { recursive: true });
const cases = [];
function check(id, body) {
  try {
    body();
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
const source = {
  schemaVersion: '1.0.0',
  type: 'generated',
  providerId: 'neutral',
  modelId: 'neutral',
  jobId: 'job:one',
  candidateId: 'candidate:one',
  reviewDecisionId: 'review:one',
  reviewedBy: 'human',
  license: 'CC0 neutral fixture',
  restrictions: ['retained across projects'],
  historicalPath: 'assets/missing-original.glb',
};
function originFixture() {
  const row = {
    version: 'shared-asset-origin/1',
    libraryId: 'library:neutral',
    assetId: 'asset:neutral',
    revision: 1,
    releaseHash: 'a'.repeat(64),
    sourceProject: { id: 'project:source', name: 'Source' },
    provenance: [source],
  };
  const path = `assets/provenance/library-${hash(row.libraryId + '/' + row.assetId).slice(0, 24)}.json`;
  const asset = { id: 'mesh:owned', kind: 'mesh', provenancePath: path };
  const bytes = json(row);
  const owner = {
    libraryId: row.libraryId,
    assetId: row.assetId,
    revision: row.revision,
    releaseHash: row.releaseHash,
    kind: 'model',
    assets: { [asset.id]: 'b'.repeat(64) },
    files: [{ path, sha256: hash(bytes), bytes: bytes.length }],
  };
  return {
    row,
    path,
    asset,
    bytes,
    owner,
    lock: { version: 'shared-asset-lock/1', installations: [owner] },
  };
}
check('explicit_current_origin_and_optional_lock', () => {
  const f = originFixture(),
    reads = [];
  const read = (path) => {
    reads.push(path);
    assert.equal(path, f.path);
    return f.bytes;
  };
  assert.deepEqual(
    readStaticModelOrigin(f.asset, read, () => json(f.lock)),
    [source],
  );
  assert.deepEqual(
    readStaticModelOrigin(f.asset, read, () => null),
    [source],
  );
  assert.deepEqual(reads, [f.path, f.path]);
  assert.equal(
    readStaticModelOrigin(
      { ...f.asset, provenancePath: undefined },
      () => assert.fail('no undeclared read'),
      () => assert.fail('no lock read'),
    ),
    undefined,
  );
});
check('origin_versions_fields_identity_and_budget_fail_closed', () => {
  for (const change of [
    (r) => (r.version = 'shared-asset-origin/2'),
    (r) => (r.extra = true),
    (r) => (r.assetId = 'asset:different'),
    (r) => (r.revision = 0),
    (r) => (r.releaseHash = 'bad'),
    (r) => (r.provenance = [null]),
    (r) => (r.provenance = Array(257).fill({})),
    (r) => (r.sourceProject = { id: 'project:a', name: 'A', extra: true }),
    (r) =>
      (r.sourceMetadata = [
        {
          sourcePath: '../escape',
          path: 'assets/no.json',
          sha256: 'a'.repeat(64),
        },
      ]),
  ]) {
    const f = originFixture();
    change(f.row);
    assert.throws(() =>
      readStaticModelOrigin(
        f.asset,
        () => json(f.row),
        () => null,
      ),
    );
  }
  const f = originFixture();
  assert.throws(() =>
    readStaticModelOrigin(
      f.asset,
      () => Buffer.alloc(2 * 1024 * 1024 + 1),
      () => null,
    ),
  );
});
check('lock_mismatch_duplicates_and_changed_origin_rejected', () => {
  for (const change of [
    (f) => (f.owner.releaseHash = 'b'.repeat(64)),
    (f) => f.owner.revision++,
    (f) => (f.owner.files[0].sha256 = 'b'.repeat(64)),
    (f) => f.owner.files[0].bytes++,
    (f) => (f.owner.assets = {}),
    (f) => f.lock.installations.push(f.owner),
    (f) => (f.lock.version = 'shared-asset-lock/unknown'),
    (f) => f.owner.files.push(f.owner.files[0]),
  ]) {
    const f = originFixture();
    change(f);
    assert.throws(() =>
      readStaticModelOrigin(
        f.asset,
        () => f.bytes,
        () => json(f.lock),
      ),
    );
  }
});
check('static_mode_never_expands_historical_metadata', () => {
  const f = originFixture();
  f.row.sourceMetadata = [
    {
      sourcePath: 'assets/original.json',
      path: 'assets/library/missing.json',
      sha256: 'c'.repeat(64),
    },
  ];
  const read = (path) => {
    assert.equal(path, f.path, 'No historical child read in static mode.');
    return json(f.row);
  };
  assert.deepEqual(
    readStaticModelOrigin(f.asset, read, () => null),
    [source],
  );
});

function sourceCapture() {
  const root = join(out, 'source'),
    id = 'import:neutral',
    base = `models/imports/${hash(id)}`;
  const glb = Buffer.from(
    'caller-verified neutral GLB stand-in; no decoder claim',
  );
  const raw = {
    id: 'asset:input',
    path: 'assets/imported/neutral.glb',
    kind: 'binary',
    mime: 'model/gltf-binary',
    status: 'ready',
    sha256: hash(glb),
    bytes: glb.length,
    source,
    provenancePath: 'assets/provenance/input.json',
  };
  const files = new Map([[raw.provenancePath, json(source)]]);
  const origins = planModelInputOriginArchive(
    undefined,
    [raw],
    (path) => files.get(path) ?? null,
  );
  for (const item of origins.writes) files.set(item.path, item.after);
  const mapping = json({ importId: id, entries: [] }),
    overrides = json({ importId: id, operations: [], images: [] });
  const descriptorPath = base + '/model.import.json';
  const descriptor = {
    kind: 'imported-mesh',
    importId: id,
    modelId: 'model:neutral',
    resourceId: 'mesh:neutral',
    license: source.license,
    mappingPath: base + '/identities.json',
    overridesPath: base + '/overrides.json',
    mappingHash: hash(mapping),
    overridesHash: hash(overrides),
    sources: [
      {
        path: raw.path,
        projectPath: base + '/source/' + raw.path,
        bytes: glb.length,
        sha256: hash(glb),
      },
    ],
  };
  const mesh = {
    id: descriptor.resourceId,
    path: 'assets/models/neutral.glb',
    kind: 'mesh',
    mime: 'model/gltf-binary',
    status: 'ready',
    bytes: glb.length,
    sha256: hash(glb),
    source: {
      type: 'imported-mesh',
      path: descriptorPath,
      modelId: descriptor.modelId,
      sourceHash: hash(json(descriptor)),
    },
  };
  files.set(descriptorPath, json(descriptor));
  files.set(descriptor.mappingPath, mapping);
  files.set(descriptor.overridesPath, overrides);
  files.set(descriptor.sources[0].projectPath, glb);
  files.set(mesh.path, glb);
  for (const [path, bytes] of files) put(root, path, bytes);
  put(root, 'assets/asset-manifest.json', {
    schemaVersion: '1.0.0',
    assets: [mesh],
    inputOrigins: origins.inputOrigins,
  });
  put(root, 'assets/unselected-private.json', {
    secret: 'must not enter selected package',
  });
  const captured = captureSharedAsset(
    root,
    mesh.id,
    'CONTROLLED_MODEL_NATIVE_BOUNDARY',
    { id: 'project:source', name: 'Source' },
  );
  assert(!captured.files.has(raw.path));
  assert(!captured.files.has('assets/unselected-private.json'));
  assert(captured.files.has(origins.writes[0].path));
  assert(captured.files.has(raw.provenancePath));
  return captured;
}
function target(name) {
  const root = join(out, name);
  put(root, 'project.aigame.json', {
    schemaVersion: '1.0.0',
    id: 'project:' + name,
    name,
    engine: { projectFormat: '1.0.0', version: '0.4.0-preview.1' },
    entry: { scene: 'scenes/main.scene.json' },
    templates: [{ id: 'fixture', version: '1' }],
    targets: ['windows'],
    defaultTarget: 'windows',
    capabilities: [],
    paths: {
      assets: 'assets',
      scenes: 'scenes',
      tests: 'tests',
      replays: 'replays',
    },
  });
  put(root, 'scripts/runtime.json', {
    version: 'game-project/10',
    resource_catalog: 'assets/runtime-catalog.json',
    rendering: { version: 'native-scene-render/1' },
  });
  put(root, 'assets/runtime-catalog.json', {
    version: 'native-resource-catalog/5',
    resources: [],
  });
  put(root, 'assets/asset-manifest.json', {
    schemaVersion: '1.0.0',
    assets: [],
  });
  return root;
}
function install(root, captured, name) {
  const release = {
    version: 'shared-asset-release/2',
    libraryId: 'library:' + name,
    assetId: 'asset:' + name,
    revision: 1,
    name,
    tags: [],
    note: '',
    createdAt: '2026-11-06T00:00:00.000Z',
    previousHash: null,
    content: captured.content,
  };
  const bytes = json(release),
    sourceRef = hash(bytes),
    base = '.aigame/local/shared-asset-inputs/' + sourceRef;
  put(root, base + '/release.json', bytes);
  for (const bytes of captured.files.values())
    put(root, base + '/blobs/' + hash(bytes), bytes);
  const plan = planSharedAssetInstall(
    root,
    root,
    { sourceRef, expectedInstalledHash: null },
    'CONTROLLED_MODEL_NATIVE_BOUNDARY',
  );
  for (const file of plan.after) {
    assert.notEqual(file.content, null);
    put(root, file.path, Buffer.from(file.content, file.encoding ?? 'utf8'));
  }
  assert.equal(
    load(root, 'assets/asset-manifest.json').inputOrigins,
    undefined,
  );
  assert(
    plan.data.files.every(
      (file) => !file.path.startsWith('assets/import-origins/'),
    ),
  );
  const originPath = `assets/provenance/library-${hash(release.libraryId + '/' + release.assetId).slice(0, 24)}.json`;
  const asset = load(root, 'assets/asset-manifest.json').assets.find(
    (asset) => asset.id === plan.data.resourceId,
  );
  assert.equal(asset.provenancePath, originPath);
  assert.deepEqual(
    load(root, originPath).provenance,
    captured.content.provenance,
  );
  return { plan, originPath, sourceRef };
}
let first;
check(
  'actual_static_install_plan_and_two_recaptures_keep_source_records',
  () => {
    const captured = sourceCapture(),
      root = target('target1');
    const installed = install(root, captured, 'first');
    const next = captureSharedAsset(
      root,
      installed.plan.data.resourceId,
      'CONTROLLED_MODEL_NATIVE_BOUNDARY',
      { id: 'project:target1', name: 'Target1' },
    );
    assert.equal(
      next.content.provenance.filter(
        (row) => JSON.stringify(row) === JSON.stringify(source),
      ).length,
      1,
    );
    assert(next.files.has(installed.originPath));
    assert(
      next.content.sourceGuards.some(
        (row) => row.path === 'assets/library-lock.json',
      ),
    );
    assert(!next.files.has('assets/library-lock.json'));
    assert(!next.files.has('assets/provenance/input.json'));
    assert(!next.files.has('assets/unselected-private.json'));
    const secondRoot = target('target2'),
      second = install(secondRoot, next, 'second');
    const third = captureSharedAsset(
      secondRoot,
      second.plan.data.resourceId,
      'CONTROLLED_MODEL_NATIVE_BOUNDARY',
      { id: 'project:target2', name: 'Target2' },
    );
    assert.equal(
      third.content.provenance.filter(
        (row) => JSON.stringify(row) === JSON.stringify(source),
      ).length,
      1,
    );
    assert.equal(publications, 2);
    assert(inspections >= 6);
    first = { root, installed };
  },
);
check('actual_recapture_rejects_modified_current_origin', () => {
  assert(first, 'The roundtrip prerequisite must pass.');
  const { root, installed } = first,
    path = installed.originPath;
  const original = readFileSync(join(root, path)),
    changed = JSON.parse(original);
  changed.provenance[0] = { forged: 'changed but well-formed source data' };
  put(root, path, changed);
  assert.throws(
    () =>
      captureSharedAsset(
        root,
        installed.plan.data.resourceId,
        'CONTROLLED_MODEL_NATIVE_BOUNDARY',
        null,
      ),
    /安装锁摘要/,
  );
  put(root, path, original);
});
const result = {
  status: cases.every((row) => row.status === 'PASS')
    ? 'PASS_CPU_SCOPED_NATIVE_PUBLICATION_CONTROLLED'
    : 'FAIL',
  cases,
  controlled: {
    ModelResourceService: {
      inspections,
      publications,
      meaning:
        'Only native model publication/admission is mocked. This is not an actual ordinary native install, ChangeSet approval, GPU or model decode pass.',
    },
  },
  actual: [
    'ordinary planSharedAssetInstall',
    'planImportDuplicate',
    'release/blob validation',
    'guarded capture and re-capture',
    'library origin ownership/hash checks',
  ],
  unrun: [
    'native publication and complete compiler',
    'real approved transaction/undo',
    'GPU/visual comparison',
  ],
  sources: [
    'studio/asset-library/capture.ts',
    'studio/asset-library/metadata.ts',
    'studio/asset-library/project-install.ts',
    'studio/model/model-input-origins.ts',
    'scripts/check-static-model-origin.mjs',
  ].map((path) => ({ path, sha256: hash(readFileSync(path)) })),
};
writeFileSync(join(out, 'result.json'), json(result));
if (result.status === 'FAIL') process.exitCode = 1;
