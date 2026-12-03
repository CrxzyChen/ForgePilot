import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { planImportInputRetirement } from '../studio/model/model-import-input-retirement.ts';
import { resolveGltfSource } from '../studio/model/model-gltf-source.ts';
import { captureChangeSetAssetSource } from '../studio/workspace/changesets/asset-source-snapshot.ts';
import { readModelInputOrigin } from '../studio/model/model-input-origins.ts';
import { ModelDocumentError } from '../studio/contracts/model-error.ts';

const out = resolve(
  process.argv[2] ?? `artifacts/model-input-retirement-${Date.now()}`,
);
assert(
  !existsSync(out),
  'Use a new evidence directory; preserve every failed attempt.',
);
mkdirSync(out, { recursive: true });
const hash = (v: Uint8Array | string) =>
  createHash('sha256').update(v).digest('hex');
const encode = (v: unknown) => Buffer.from(JSON.stringify(v, null, 2) + '\n');
const cases: Array<{ id: string; status: 'PASS' | 'FAIL'; error?: string }> =
  [];
let serial = 0;
const sources = [
  'studio/model/model-import-input-retirement.ts',
  'studio/model/model-input-origins.ts',
  'scripts/check-model-import-input-retirement.ts',
];
const sourceBefore = Object.fromEntries(
  sources.map((p) => [p, hash(readFileSync(p))]),
);
const put = (root: string, path: string, value: unknown) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(
    join(root, path),
    Buffer.isBuffer(value) ? value : encode(value),
  );
};
function fixture() {
  const root = join(out, 'fixtures', String(++serial));
  const doc = {
    asset: { version: '2.0' },
    buffers: [{ byteLength: 72 }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 36 },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 3,
        type: 'VEC3',
        min: [0, 0, 0],
        max: [1, 1, 0],
      },
      { bufferView: 1, componentType: 5126, count: 3, type: 'VEC3' },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 } }] }],
    nodes: [{ mesh: 0 }],
    scenes: [{ nodes: [0] }],
    scene: 0,
  };
  const js = Buffer.from(JSON.stringify(doc)),
    padded = Buffer.alloc(Math.ceil(js.length / 4) * 4, 0x20);
  js.copy(padded);
  const bin = Buffer.alloc(72);
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1].forEach((v, i) =>
    bin.writeFloatLE(v, i * 4),
  );
  const glb = Buffer.alloc(28 + padded.length + bin.length);
  [0x46546c67, 2, glb.length, padded.length, 0x4e4f534a].forEach((v, i) =>
    glb.writeUInt32LE(v, i * 4),
  );
  padded.copy(glb, 20);
  glb.writeUInt32LE(bin.length, 20 + padded.length);
  glb.writeUInt32LE(0x004e4942, 24 + padded.length);
  bin.copy(glb, 28 + padded.length);
  const importId = 'import:retirement-neutral',
    base = `models/imports/${hash(importId)}`;
  const originalPath = 'assets/imported/neutral-retirement.glb',
    ownedPath = `${base}/source/${originalPath}`;
  const mapping = { schemaVersion: '1.0.0', importId, entries: [] };
  const overlay = { schemaVersion: '1.0.0', importId, operations: [] };
  const source = resolveGltfSource(
    originalPath,
    new Map([[originalPath, glb]]),
  );
  const descriptor = {
    schemaVersion: '1.0.0',
    kind: 'imported-mesh',
    importerVersion: 'forgepilot-gltf/2',
    importId,
    modelId: 'model:retirement-neutral',
    resourceId: 'mesh:retirement-neutral',
    sourcePath: originalPath,
    sourceHash: hash(glb),
    snapshotHash: source.snapshotHash,
    sources: source.snapshot.map((s) => ({
      ...s,
      projectPath: `${base}/source/${s.path}`,
    })),
    units: 'meters',
    coordinateSystem: 'right-handed-y-up',
    mappingPath: `${base}/identities.json`,
    mappingHash: hash(encode(mapping)),
    overridesPath: `${base}/overrides.json`,
    overridesHash: hash(encode(overlay)),
    compatibilityReport: { dependencies: source.snapshot },
    license: 'CC0-1.0',
  };
  const descriptorPath = `${base}/model.import.json`;
  const original = {
    id: 'asset:retirement-neutral',
    kind: 'binary',
    mime: 'model/gltf-binary',
    status: 'ready',
    path: originalPath,
    bytes: glb.length,
    sha256: hash(glb),
    source: {
      schemaVersion: '1.0.0',
      type: 'generated',
      providerId: 'neutral-fixture',
      license: 'CC0-1.0',
      reviewedBy: 'human',
      restrictions: ['retain this neutral origin'],
      candidateSha256: hash(glb),
    },
    importSettings: { taskAuthorization: 'neutral:author-selected' },
    provenancePath: 'assets/provenance/neutral-retirement.json',
  };
  const derivedSource = {
    type: 'imported-mesh',
    path: descriptorPath,
    modelId: descriptor.modelId,
    sourceHash: hash(encode(descriptor)),
  };
  const shared = {
    schemaVersion: '1.0.0',
    resourceId: descriptor.resourceId,
    sourcePath: descriptorPath,
    sourceHash: derivedSource.sourceHash,
    artifactHash: hash(glb),
  };
  const settings = {
    ...shared,
    compatibilityReport: { dependencies: source.snapshot },
  };
  const provenance = { ...shared, sourceDependencies: source.snapshot };
  const mesh = {
    id: descriptor.resourceId,
    path: 'assets/models/published-neutral.glb',
    kind: 'mesh',
    status: 'ready',
    mime: 'model/gltf-binary',
    bytes: glb.length,
    sha256: hash(glb),
    source: derivedSource,
    importSettings: 'assets/import-settings/model-neutral.json',
    importSettingsSha256: hash(encode(settings)),
    provenance: 'assets/provenance/model-neutral.json',
    provenanceSha256: hash(encode(provenance)),
  };
  const manifest = { schemaVersion: '1.0.0', assets: [original, mesh] };
  const files = new Map<string, unknown>([
    [originalPath, glb],
    [ownedPath, glb],
    [descriptorPath, descriptor],
    [descriptor.mappingPath, mapping],
    [descriptor.overridesPath, overlay],
    ['assets/asset-manifest.json', manifest],
    [original.provenancePath, original.source],
    [
      'assets/import-settings/neutral-retirement.json',
      {
        schemaVersion: '1.0.0',
        assetId: original.id,
        ...original.importSettings,
      },
    ],
    [mesh.path, glb],
    [mesh.importSettings, settings],
    [mesh.provenance, provenance],
    ['scripts/runtime.json', { version: 'game-project/10' }],
  ]);
  for (const [p, v] of files) put(root, p, v);
  return {
    root,
    original,
    mesh,
    glb,
    descriptor,
    descriptorPath,
    ownedPath,
    manifest,
    input: {
      importId,
      expectedDescriptorHash: hash(encode(descriptor)),
      inputs: [{ assetId: original.id, expectedHash: hash(glb) }],
    },
  };
}
function check(id: string, run: () => void) {
  try {
    run();
    cases.push({ id, status: 'PASS' });
    console.log('PASS', id);
  } catch (error) {
    cases.push({
      id,
      status: 'FAIL',
      error: JSON.stringify(
        error instanceof Error
          ? {
              message: error.message,
              diagnostic:
                error instanceof ModelDocumentError
                  ? error.diagnostic
                  : undefined,
            }
          : error,
      ),
    });
    throw error;
  }
}
try {
  check(
    'immutable_plan_removes_only_original_and_preserves_exact_origin_metadata',
    () => {
      const f = fixture(),
        before = captureChangeSetAssetSource(f.root);
      const plan = planImportInputRetirement(f.root, f.input);
      assert.deepEqual(plan, planImportInputRetirement(f.root, f.input));
      assert.equal(
        captureChangeSetAssetSource(f.root).fingerprint,
        before.fingerprint,
      );
      assert.equal(plan.baseFingerprint, before.fingerprint);
      assert.equal(plan.data.reclaimedBytes, f.glb.length);
      assert.deepEqual(
        plan.after.filter((s) => s.content === null).map((s) => s.path),
        [f.original.path],
      );
      const bytes = new Map(
        plan.after.map((s) => [
          s.path,
          s.content === null ? null : Buffer.from(s.content, 'base64'),
        ]),
      );
      const next = JSON.parse(
        bytes.get('assets/asset-manifest.json')!.toString(),
      );
      assert.deepEqual(next.assets, [f.mesh]);
      assert(bytes.get(f.ownedPath)!.equals(f.glb));
      assert(bytes.get(f.descriptorPath)!.equals(encode(f.descriptor)));
      const origin = readModelInputOrigin(
        next.inputOrigins,
        hash(f.glb),
        f.glb.length,
        (p) => bytes.get(p) ?? null,
      )!;
      assert.deepEqual(origin.assets[0].asset, f.original);
      assert.equal(origin.assets[0].metadata.length, 2);
      assert(
        bytes.get(f.original.provenancePath)!.equals(encode(f.original.source)),
      );
      assert(
        plan.before.some(
          (s) =>
            s.path === next.inputOrigins.entries[0].path && s.content === null,
        ),
      );
    },
  );
  check('explicit_identity_digest_and_duplicate_selection_fail_closed', () => {
    const f = fixture();
    assert.throws(
      () =>
        planImportInputRetirement(f.root, {
          ...f.input,
          expectedDescriptorHash: '0'.repeat(64),
        }),
      /Descriptor changed/,
    );
    assert.throws(
      () =>
        planImportInputRetirement(f.root, {
          ...f.input,
          inputs: [{ ...f.input.inputs[0], expectedHash: '0'.repeat(64) }],
        }),
      /ready binary/,
    );
    assert.throws(
      () =>
        planImportInputRetirement(f.root, {
          ...f.input,
          inputs: [f.input.inputs[0], f.input.inputs[0]],
        }),
      /Duplicate/,
    );
    assert.throws(
      () =>
        planImportInputRetirement(f.root, {
          ...f.input,
          inputs: [{ assetId: f.mesh.id, expectedHash: f.mesh.sha256 }],
        }),
      /ready binary/,
    );
  });
  check(
    'original_and_owned_bytes_must_match_with_complete_mapping_guards',
    () => {
      for (const path of ['original', 'owned', 'mapping'] as const) {
        const f = fixture();
        const p =
          path === 'original'
            ? f.original.path
            : path === 'owned'
              ? f.ownedPath
              : f.descriptor.mappingPath;
        const bytes = readFileSync(join(f.root, p));
        bytes[bytes.length - 1] ^= 1;
        put(f.root, p, bytes);
        assert.throws(
          () => planImportInputRetirement(f.root, f.input),
          /integrity|exactly match|identity mismatch/,
        );
      }
    },
  );
  check(
    'all_author_reference_kinds_and_escaped_script_strings_block_retirement',
    () => {
      const paths = [
        'assets/runtime-catalog.json',
        'scenes/main.game.json',
        'prefabs/actor.json',
        'animations/clip.animation.json',
        'assets/materials/paint.material.json',
        'effects/cue.effect.json',
        'other-author-document.json',
      ];
      for (const p of paths) {
        const f = fixture();
        put(f.root, p, { arbitrary: { value: f.original.id } });
        assert.throws(
          () => planImportInputRetirement(f.root, f.input),
          /Unexplained author reference/,
        );
      }
      const f = fixture();
      put(
        f.root,
        'scripts/use.ts',
        Buffer.from('const x = "asset:\\u0072etirement-neutral";'),
      );
      assert.throws(
        () => planImportInputRetirement(f.root, f.input),
        /Escaped author-script reference/,
      );
      const g = fixture();
      put(g.root, 'notes.md', Buffer.from(`Keep ${g.original.path}`));
      assert.throws(
        () => planImportInputRetirement(g.root, g.input),
        /Author text references/,
      );
    },
  );
  check(
    'descriptor_and_history_are_leaf_scoped_not_whole_file_exemptions',
    () => {
      const f = fixture();
      const changed = { ...f.descriptor, unexpectedConsumer: f.original.path };
      put(f.root, f.descriptorPath, changed);
      const descriptorHash = hash(encode(changed));
      f.mesh.source.sourceHash = descriptorHash;
      for (const [path, digest] of [
        [f.mesh.importSettings, 'importSettingsSha256'],
        [f.mesh.provenance, 'provenanceSha256'],
      ] as const) {
        const metadata = JSON.parse(readFileSync(join(f.root, path), 'utf8'));
        metadata.sourceHash = descriptorHash;
        put(f.root, path, metadata);
        f.mesh[digest] = hash(encode(metadata));
      }
      put(f.root, 'assets/asset-manifest.json', f.manifest);
      assert.throws(
        () =>
          planImportInputRetirement(f.root, {
            ...f.input,
            expectedDescriptorHash: descriptorHash,
          }),
        /Unexplained author reference/,
      );
      const g = fixture();
      const p = 'assets/import-settings/neutral-retirement.json';
      put(g.root, p, {
        schemaVersion: '1.0.0',
        assetId: g.original.id,
        ...g.original.importSettings,
        surprise: g.original.path,
      });
      assert.throws(
        () => planImportInputRetirement(g.root, g.input),
        /Ambiguous historical/,
      );
      const h = fixture();
      put(h.root, 'models/extra.json', { sourcePath: h.original.path });
      assert.throws(
        () => planImportInputRetirement(h.root, h.input),
        /Unexplained author reference/,
      );
    },
  );
  check(
    'unsupported_origin_versions_missing_metadata_and_unindexed_receipts_reject',
    () => {
      const f = fixture();
      put(f.root, 'assets/asset-manifest.json', {
        ...f.manifest,
        inputOrigins: { version: 'model-input-origins/999', entries: [] },
      });
      assert.throws(
        () => planImportInputRetirement(f.root, f.input),
        /Unsupported origin/,
      );
      const g = fixture();
      put(g.root, g.original.provenancePath, {
        ...g.original.source,
        license: 'different',
      });
      assert.throws(
        () => planImportInputRetirement(g.root, g.input),
        /Provenance differs/,
      );
      const h = fixture();
      put(h.root, `assets/import-origins/${hash(h.glb)}.json`, {});
      assert.throws(
        () => planImportInputRetirement(h.root, h.input),
        /Unindexed/,
      );
    },
  );
  check(
    'readguards_and_complete_fingerprint_bind_author_edits_after_preview',
    () => {
      const f = fixture(),
        plan = planImportInputRetirement(f.root, f.input);
      const originalGuard = plan.before.find(
        (s) => s.path === f.original.path,
      )!;
      assert.equal(
        hash(Buffer.from(originalGuard.content!, 'base64')),
        f.original.sha256,
      );
      put(
        f.root,
        'scripts/later.ts',
        Buffer.from(`const newlyReferenced = '${f.original.id}';`),
      );
      assert.notEqual(
        captureChangeSetAssetSource(f.root).fingerprint,
        plan.baseFingerprint,
      );
      assert.throws(
        () => planImportInputRetirement(f.root, f.input),
        /Author text references/,
      );
    },
  );
  check(
    'unknown_binary_documents_and_deep_reference_scan_are_not_skipped',
    () => {
      const f = fixture();
      put(f.root, 'unknown.author', Buffer.from([0xff, 0xfe, 0xff]));
      assert.throws(
        () => planImportInputRetirement(f.root, f.input),
        /Unknown binary/,
      );
      const g = fixture();
      put(g.root, 'unknown.json', Buffer.from('{'.repeat(130)));
      assert.throws(
        () => planImportInputRetirement(g.root, g.input),
        /Corrupt author JSON/,
      );
      const h = fixture();
      let deep: unknown = 0;
      for (let i = 0; i < 130; i++) deep = { next: deep };
      put(h.root, 'deep.json', deep);
      assert.throws(
        () => planImportInputRetirement(h.root, h.input),
        /Reference scan budget/,
      );
    },
  );
} catch (error) {
  writeFileSync(
    join(out, 'failure.json'),
    JSON.stringify({ error: String(error), cases }, null, 2) + '\n',
  );
  process.exitCode = 1;
} finally {
  const sourceAfter = Object.fromEntries(
    sources.map((p) => [p, hash(readFileSync(p))]),
  );
  const sourceUnchanged =
    JSON.stringify(sourceBefore) === JSON.stringify(sourceAfter);
  writeFileSync(
    join(out, 'result.json'),
    JSON.stringify(
      {
        status:
          cases.some((c) => c.status === 'FAIL') || !sourceUnchanged
            ? 'FAIL'
            : 'PASS_CPU_RETIREMENT_PLAN_SCOPED',
        passed: cases.filter((c) => c.status === 'PASS').length,
        failed: cases.filter((c) => c.status === 'FAIL').length,
        ignored: 0,
        cases,
        sourceBefore,
        sourceAfter,
        sourceUnchanged,
        scope:
          'Pure model plan and neutral GLB/source checks only. No real-project deletion, native model validation, ChangeSet commit/undo, GPU or game window.',
      },
      null,
      2,
    ) + '\n',
  );
  if (!sourceUnchanged) process.exitCode = 1;
}
