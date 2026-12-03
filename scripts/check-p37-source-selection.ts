import assert from 'node:assert/strict';
import {
  closeSync,
  ftruncateSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectSelectedModelSource } from '../studio/model/model-source-selection.ts';
import { ModelInputStore } from '../studio/model/model-input-store.ts';

const root = mkdtempSync(join(tmpdir(), 'forgepilot-selected-source-'));
const selected = join(root, 'selected');
mkdirSync(selected);
mkdirSync(join(selected, 'textures'));
const source = join(selected, 'model.gltf');
const bin = Buffer.from([1, 2, 3, 4]);
const document = {
  asset: { version: '2.0' },
  buffers: [{ uri: 'geometry.bin', byteLength: 4 }],
  images: [{ uri: 'textures/base%20color.png' }],
};
const write = (value: unknown) => writeFileSync(source, JSON.stringify(value));
write(document);
writeFileSync(join(selected, 'geometry.bin'), bin);
writeFileSync(
  join(selected, 'textures/base color.png'),
  Buffer.from('not decoded by selection collector'),
);
writeFileSync(join(selected, 'unrelated-private.txt'), 'not part of model');
const before = readdirSync(selected, { recursive: true });
const result = collectSelectedModelSource(source);
assert.deepEqual(
  [...result.files.keys()],
  ['model.gltf', 'geometry.bin', 'textures/base color.png'],
);
assert.deepEqual(Buffer.from(result.files.get('geometry.bin')!), bin);
assert.deepEqual(result, collectSelectedModelSource(source));
assert.deepEqual(readdirSync(selected, { recursive: true }), before);
assert.deepEqual(readFileSync(source), Buffer.from(JSON.stringify(document)));
const project = join(root, 'project');
mkdirSync(project);
const store = new ModelInputStore(project);
const snapshotInput = {
  sourcePath: result.sourcePath,
  files: result.dependencies.map((file) => ({
    ...file,
    content: result.files.get(file.path)!,
  })),
};
const cached = store.put(snapshotInput);
assert.equal(cached.snapshotHash, result.snapshotHash);
assert.deepEqual(store.put(snapshotInput), cached);
assert.deepEqual(readdirSync(project), ['.aigame']);
const reopened = new ModelInputStore(project).get(cached.sourceRef);
assert.deepEqual(reopened.files, result.files);
assert.equal(reopened.sourcePath, 'model.gltf');
assert.equal(reopened.snapshotHash, result.snapshotHash);
assert.equal(reopened.sourceHash, result.sourceHash);
const otherProject = join(root, 'other-project');
mkdirSync(otherProject);
assert.throws(() => new ModelInputStore(otherProject).get(cached.sourceRef));
assert.deepEqual(new ModelInputStore(otherProject).put(snapshotInput), cached);
assert.throws(() => store.get('model-input:../../outside'));
assert.throws(
  () =>
    store.put({
      ...snapshotInput,
      files: [...snapshotInput.files, snapshotInput.files[0]],
    }),
  /Invalid input file/,
);
assert.throws(
  () =>
    store.put({
      ...snapshotInput,
      files: snapshotInput.files.map((file) => ({
        ...file,
        sha256: '0'.repeat(64),
      })),
    }),
  /hash mismatch/,
);
const cacheDirectory = join(
  project,
  '.aigame/local/model-inputs',
  cached.snapshotHash,
);
const cachedBin = join(cacheDirectory, 'payload/geometry.bin');
writeFileSync(cachedBin, Buffer.from([4, 3, 2, 1]));
assert.throws(() => store.get(cached.sourceRef), /integrity/);
assert.throws(() => store.put(snapshotInput), /integrity/);
writeFileSync(cachedBin, bin);
const manifestPath = join(cacheDirectory, 'snapshot.json');
const manifest = readFileSync(manifestPath);
const unsafeManifest = JSON.parse(manifest.toString());
unsafeManifest.files[0].path = '../../../../outside/private.bin';
writeFileSync(manifestPath, JSON.stringify(unsafeManifest));
assert.throws(() => store.get(cached.sourceRef));
writeFileSync(manifestPath, manifest);
assert.deepEqual(store.get(cached.sourceRef).files, result.files);
assert(!manifest.toString().includes(root));
for (const uri of [
  '../outside.bin',
  'https://example.com/a',
  'file:///x',
  'C:/outside.bin',
  '%2e%2e/outside.bin',
  'missing.bin',
]) {
  write({ ...document, buffers: [{ uri, byteLength: 4 }] });
  assert.throws(() => collectSelectedModelSource(source));
}
write({
  ...document,
  images: [{ uri: 'geometry.bin' }, { uri: 'GEOMETRY.bin' }],
});
assert.throws(() => collectSelectedModelSource(source), /collision/);
const outside = join(root, 'outside');
mkdirSync(outside);
writeFileSync(join(outside, 'private.bin'), bin);
symlinkSync(outside, join(selected, 'linked'), 'junction');
write({
  ...document,
  buffers: [{ uri: 'linked/private.bin', byteLength: 4 }],
  images: [],
});
assert.throws(() => collectSelectedModelSource(source), /authorized/);
assert.deepEqual(readFileSync(join(outside, 'private.bin')), bin);
const oversized = join(selected, 'oversized.glb');
const fd = openSync(oversized, 'w');
ftruncateSync(fd, 128 * 1024 * 1024 + 1);
closeSync(fd);
assert.throws(() => collectSelectedModelSource(oversized), /bounded/);
assert.throws(
  () => collectSelectedModelSource(join(selected, 'mesh.fbx')),
  /GLB\/glTF\/OBJ only/,
);
assert.throws(() => collectSelectedModelSource('relative.gltf'), /absolute/);
write({
  ...document,
  buffers: Array(257).fill({ uri: 'geometry.bin', byteLength: 4 }),
});
assert.throws(() => collectSelectedModelSource(source), /table/);
write(document);
const jsonBytes = Buffer.from(
  JSON.stringify({ asset: { version: '2.0' }, buffers: [{ byteLength: 4 }] }),
);
const padded = Buffer.alloc(Math.ceil(jsonBytes.length / 4) * 4, 32);
jsonBytes.copy(padded);
const glb = Buffer.alloc(28 + padded.length + bin.length);
glb.writeUInt32LE(0x46546c67, 0);
glb.writeUInt32LE(2, 4);
glb.writeUInt32LE(glb.length, 8);
glb.writeUInt32LE(padded.length, 12);
glb.writeUInt32LE(0x4e4f534a, 16);
padded.copy(glb, 20);
glb.writeUInt32LE(bin.length, 20 + padded.length);
glb.writeUInt32LE(0x004e4942, 24 + padded.length);
bin.copy(glb, 28 + padded.length);
writeFileSync(join(selected, 'model.glb'), glb);
assert.deepEqual(
  [...collectSelectedModelSource(join(selected, 'model.glb')).files.keys()],
  ['model.glb'],
);
console.log(
  'PASS selected GLB/glTF dependency-only reads, unchanged source, deterministic hashes, missing paths, URI/junction escape, case collision and pre-allocation budgets. No geometry/decoder or UI acceptance claimed.',
);
console.log(
  'PASS immutable local input store: logical hashes independent of cache/project path, repeat/reopen, payload integrity, traversal refusal, project isolation and no asset writes.',
);
