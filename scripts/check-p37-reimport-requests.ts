import assert from 'node:assert/strict';
import { ModelImportPreviewRequests, type ModelImportReimportRequest } from '../studio/electron/model-import-preview-requests.ts';
const requests = new ModelImportPreviewRequests();
let hash = 'a'.repeat(64),
  current = true;
let resolve!: (value: never) => void;
let options!: {
  signal?: AbortSignal;
  onProgress?: (phase: 'reading' | 'building') => void;
};
let received: unknown;
const owner = {
  readText(path: string) {
    return { path, source: '', hash };
  },
  previewImportedReimport(_id: string, source: unknown, opts: typeof options) {
    received = source;
    options = opts;
    return new Promise<never>((done) => {
      resolve = done;
    });
  },
};
const input: ModelImportReimportRequest = {
  requestId: 'reimport-check',
  source: {
    importId: 'import:one',
    expectedDescriptorHash: hash,
    sourcePath: 'incoming/a.glb',
    files: ['incoming/a.glb'],
    resolutions: [],
  },
};
const phases: string[] = [];
const run = () =>
  requests.reimport(
    owner,
    input,
    () => current,
    (event) => phases.push(event.phase),
  );
let pending = run();
input.source.files!.push('incoming/late.png');
assert.deepEqual((received as typeof input.source).files, ['incoming/a.glb']);
input.source.files!.pop();
options.onProgress!('reading');
await assert.rejects(run(), /already active/);
assert.equal(requests.cancel({ ...owner }, input.requestId), false);
assert.equal(requests.cancel(owner, input.requestId), true);
assert(options.signal!.aborted);
options.onProgress!('building');
assert.deepEqual(phases, ['reading']);
resolve({} as never);
await assert.rejects(pending, /cancelled|changed/);
pending = run();
current = false;
resolve({} as never);
await assert.rejects(pending, /workspace changed/);
current = true;
pending = run();
hash = 'b'.repeat(64);
resolve({} as never);
await assert.rejects(pending, /changed during/);
hash = input.source.expectedDescriptorHash;
pending = run();
resolve({ marker: 'valid' } as never);
assert.deepEqual(await pending, { marker: 'valid' });
for (const source of [
  { ...input.source, sourceRef: `model-input:${hash}` },
  { ...input.source, executable: 'cmd.exe' },
  { ...input.source, files: [] },
  {
    ...input.source,
    resolutions: [{ previousId: 'part:one', sourceKey: 'index:0' }],
  },
  { ...input.source, objSettings: { metersPerUnit: -1, upAxis: 'Y' } },
])
  await assert.rejects(
    requests.reimport(
      owner,
      { ...input, source } as ModelImportReimportRequest,
      () => true,
      () => {},
    ),
  );
console.log(
  'PASS reimport request ownership, detached inputs, progress, cancel, stale workspace/revision and invalid payload rejection.',
);
