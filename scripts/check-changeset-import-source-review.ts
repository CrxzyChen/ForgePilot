import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { isImportedModelSourceReviewPath } from '../studio/contracts/changeset-resource-review.ts';
import { inspectBinaryReview } from '../studio/workspace/binary-review-inspection.ts';
import {
  extractChangeSetModelImages,
  buildChangeSetModelGeometry,
  type ModelReviewImageEvidence,
} from '../studio/workspace/changesets/resource-model-review.ts';
import { validateChangeSetResourceReview } from '../studio/electron/renderer/changeset-resource-review.ts';
import type { StudioChangeSet } from '../studio/contracts/commands/changesets.ts';
// Explicit fixture: raw authoring material needs conversion, unlike runtime GLB.
const input = process.argv[2];
assert(input, 'Pass an existing raw static GLB fixture.');
const outRoot = resolve('artifacts/changeset-import-source-review');
mkdirSync(outRoot, { recursive: true });
const out = mkdtempSync(join(outRoot, 'run-'));
const bytes = new Uint8Array(readFileSync(resolve(input))),
  sha = createHash('sha256').update(bytes).digest('hex'),
  path = 'models/imports/' + sha + '/source/asset.glb',
  exe = resolve('target/debug/ai-game-player.exe'),
  signal = new AbortController().signal;
const review = {
  id: 'change:source-review',
  proposalHash: 'a'.repeat(64),
  path,
  before: { side: 'before' as const, fileHash: null, bytes: null },
  after: { side: 'after' as const, fileHash: sha, bytes },
};
const cases: string[] = [];
assert(isImportedModelSourceReviewPath(path));
assert(!isImportedModelSourceReviewPath('assets/models/source.glb'));
assert(
  !isImportedModelSourceReviewPath(path.replace('/asset.glb', '/../asset.glb')),
);
cases.push('source-role-separate-from-runtime');
await assert.rejects(
  inspectBinaryReview(
    'assets/models/runtime.glb',
    Buffer.from(bytes),
    exe,
    signal,
  ),
);
cases.push('raw-source-still-rejected-as-runtime-product');
const extracted = extractChangeSetModelImages(review),
  evidence: ModelReviewImageEvidence[] = [];
for (const image of extracted.after.images) {
  const decoded = await inspectBinaryReview(
    image.mimeType === 'image/png' ? 'image.png' : 'image.jpg',
    Buffer.from(image.bytes),
    exe,
    signal,
  );
  assert.equal(decoded.kind, 'model-image');
  evidence.push(decoded as ModelReviewImageEvidence);
}
const prepared = buildChangeSetModelGeometry(review, {
  before: [],
  after: evidence,
}).after.model;
assert(
  prepared &&
    prepared.draw.geometry.meshes.length > 0 &&
    prepared.draw.geometry.triangleCount > 0,
);
cases.push('existing-importer-with-native-image-evidence');
const inspection = {
  kind: 'static-glb' as const,
  admission: 'authoring-source' as const,
  parts: prepared.draw.geometry.meshes.length,
  triangles: prepared.draw.geometry.triangleCount,
  images: prepared.images.length,
  gpuRendered: false as const,
};
const change = {
  id: review.id,
  proposalHash: review.proposalHash,
  files: [{ path, beforeHash: null, afterHash: sha }],
} as StudioChangeSet;
const resource = {
  ...review,
  mime: 'model/gltf-binary' as const,
  before: { ...review.before, inspection: null },
  after: { ...review.after, inspection },
};
await validateChangeSetResourceReview(change, path, resource, signal);
cases.push('renderer-validates-exact-authoring-source');
const runtimePath = 'assets/models/runtime.glb';
await assert.rejects(
  validateChangeSetResourceReview(
    { ...change, files: [{ ...change.files[0]!, path: runtimePath }] },
    runtimePath,
    { ...resource, path: runtimePath },
    signal,
  ),
);
cases.push('source-evidence-cannot-grant-runtime-admission');
assert.throws(() =>
  extractChangeSetModelImages({
    ...review,
    after: { ...review.after, fileHash: '0'.repeat(64) },
  }),
);
cases.push('stale-source-bytes-rejected');
const broken = new Uint8Array(bytes);
broken[0] = 0;
assert.throws(() =>
  extractChangeSetModelImages({
    ...review,
    after: {
      ...review.after,
      bytes: broken,
      fileHash: createHash('sha256').update(broken).digest('hex'),
    },
  }),
);
cases.push('corrupt-glb-rejected');
assert.throws(() =>
  buildChangeSetModelGeometry(review, { before: [], after: [] }),
);
cases.push('missing-image-evidence-rejected');
const cancelled = new AbortController();
cancelled.abort();
await assert.rejects(
  inspectBinaryReview(path, Buffer.from(bytes), exe, cancelled.signal),
);
cases.push('cancelled-native-inspection-rejected');
writeFileSync(
  join(out, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      fixture: resolve(input),
      sha256: sha,
      parts: inspection.parts,
      triangles: inspection.triangles,
      cases: cases.map((id) => ({ id, status: 'PASS' })),
      skipped: 0,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ out, passed: cases.length, skipped: 0 }));
