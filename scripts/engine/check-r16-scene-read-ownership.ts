import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { SceneAuthoringService } from '../../studio/workspace/scene-authoring-service.ts';
import { createAudio2PublicFixture } from './audio2-public-fixture.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const base = resolve('artifacts/engine-functional/r16-scene-read-ownership');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const fixture = createAudio2PublicFixture(out, 'mixed');
const scenePath = fixture.manifest.scene as string;
const file = join(fixture.root, scenePath);
const original = readFileSync(file, 'utf8');
const service = new SceneAuthoringService(fixture.root);
const artifacts = [...fixture.files];
function record(name: string, value: unknown) {
  const path = join(out, name + '.json'); writeFileSync(path, JSON.stringify(value, null, 2)); artifacts.push(path);
}
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
await runEngineGate('R16', 'r16-scene-read-ownership/1', 'scene-read-ownership', process.argv.includes('--baseline') ? 'BASELINE' : 'FRESH_SCENE_OWNERSHIP_AND_COPY_WORK_NOT_RSS', [
  { id: 'hundred-fresh-reads-value-parity-without-second-full-scene-copy', run() {
    const clone = globalThis.structuredClone;
    let calls = 0, copiedObjects = 0;
    globalThis.structuredClone = <T>(value: T, options?: StructuredSerializeOptions): T => {
      calls++; copiedObjects += (value as { objects?: unknown[] }).objects?.length ?? 0;
      return clone(value, options);
    };
    let values: ReturnType<SceneAuthoringService['readScene']>[];
    try { values = Array.from({ length: 100 }, () => service.readScene(scenePath)); }
    finally { globalThis.structuredClone = clone; }
    assert.equal(new Set(values).size, 100);
    assert.equal(new Set(values.map(v => v.objects)).size, 100);
    assert.equal(new Set(values.map(v => v.objects[0]!.components[0]!.data)).size, 100);
    const expected = JSON.parse(original);
    for (const value of values) assert.deepEqual(value, expected);
    record('copy-work', { reads: 100, calls, copiedObjects, objectsPerScene: expected.objects.length });
    assert.equal(calls, 0, 'Fresh JSON tree must not be copied again');
    return { reads: 100, fullSceneCopies: calls, independentlyOwnedNestedTrees: 100 };
  } },
  { id: 'nested-edit-isolation-and-proposal-leaves-live-file-unchanged', run() {
    const sha = hashFile(file), first = service.readScene(scenePath), second = service.readScene(scenePath);
    first.objects[0]!.name = 'Caller-local edit';
    first.objects[0]!.components[0]!.data['caller:test'] = { nested: [1, 2, 3] };
    first.objects.push({ ...first.objects[0]!, id: 'caller:extra' });
    assert.deepEqual(second, JSON.parse(original)); assert.deepEqual(service.readScene(scenePath), second);
    assert.equal(hashFile(file), sha);
    const proposal = service.mutate('scene.rename', { scene: scenePath, name: 'Proposed scene' });
    assert.equal(hashFile(file), sha);
    assert.equal(JSON.parse(proposal.after.find(row => row.path === scenePath)!.content!).name, 'Proposed scene');
    assert.equal(proposal.before.find(row => row.path === scenePath)!.content, original);
    record('proposal', proposal);
    return { callerIsolation: true, diskUnchanged: true, proposalIsolated: true };
  } },
  { id: 'fresh-same-size-disk-content-and-json-special-key-ownership', run() {
    const modified = JSON.parse(original);
    modified.name = [...modified.name].reverse().join('');
    assert.notEqual(modified.name, JSON.parse(original).name);
    const initial = statSync(file);
    const replacement = JSON.stringify(modified, null, 2) + '\n';
    assert.equal(Buffer.byteLength(replacement), Buffer.byteLength(original));
    try {
      writeFileSync(file, replacement); utimesSync(file, initial.atime, initial.mtime);
      assert.equal(service.readScene(scenePath).name, modified.name);
      const special = JSON.parse(original);
      Object.defineProperty(special, '__proto__', { value: { local: true }, enumerable: true });
      writeFileSync(file, JSON.stringify(special));
      const result = service.readScene(scenePath);
      assert.equal(Object.getPrototypeOf(result), Object.prototype);
      assert(Object.hasOwn(result, '__proto__'));
      assert.deepEqual(Object.getOwnPropertyDescriptor(result, '__proto__')!.value, { local: true });
      assert(!Object.hasOwn(Object.prototype, 'local'));
    } finally { writeFileSync(file, original); utimesSync(file, initial.atime, initial.mtime); }
    return { sameSizeMtimeRestoredChangeObserved: true, specialKeyStaysOwnData: true };
  } },
  { id: 'original-path-json-schema-and-file-errors-preserved', run() {
    try {
      writeFileSync(file, '{'); assert.throws(() => service.readScene(scenePath), SyntaxError);
      for (const field of ['schemaVersion', 'objects', 'id', 'name', 'space']) {
        const invalid = JSON.parse(original); delete invalid[field]; writeFileSync(file, JSON.stringify(invalid));
        assert.throws(() => service.readScene(scenePath), { code: 'SCENE_FORMAT_UNSUPPORTED' });
      }
    } finally { writeFileSync(file, original); }
    assert.throws(() => service.readScene('../outside.json'), { code: 'PROJECT_PATH_ESCAPE' });
    assert.throws(() => service.readScene('scene.json'), { code: 'PROJECT_PATH_INVALID' });
    assert.throws(() => service.readScene('scenes/missing.json'), { code: 'ENOENT' });
    assert.deepEqual(service.readScene(scenePath), JSON.parse(original));
    return { schemaRejects: 5, invalidJson: true, pathEscape: true, invalidPath: true, missing: true, recovery: true };
  } },
], [...Object.keys(deps.metafile.inputs), ...fixture.files, 'docs/testing/R16-SCENE-READ-OWNERSHIP.json'], () => artifacts);
