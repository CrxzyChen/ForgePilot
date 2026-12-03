import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  statSync,
  utimesSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { prepareNativeSessionDefinition } from '../studio/compiler/native-project-loader.ts';
import { prepareNativeResources } from '../studio/compiler/native-resource-catalog.ts';
import { prepareNativePlayerPackage } from '../studio/workspace/player-build-service.ts';

const base = resolve('artifacts/r10-native-audio-resources-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const hash = (data: string | Buffer) =>
  createHash('sha256').update(data).digest('hex');
const paths = [
  'scripts/check-r10-native-audio-resources.ts',
  'studio/compiler/native-resource-catalog.ts',
  'studio/compiler/native-project-loader.ts',
  'studio/workspace/player-build-service.ts',
  'crates/player/src/native_resources.rs',
  'crates/player/src/native_player.rs',
  'crates/player/src/native_player_scenes.rs',
  'crates/player/src/native_player_scenes_test.rs',
  'docs/testing/R10-NATIVE-AUDIO-RESOURCES-v1.json',
];
const hashes = Object.fromEntries(paths.map((p) => [p, hash(readFileSync(p))]));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: 'test',
});
// A valid PCM WAV: 8 mono samples at 8 kHz. This test does not claim playback.
const wav = Buffer.alloc(60);
wav.write('RIFF');
wav.writeUInt32LE(52, 4);
wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(8000, 24);
wav.writeUInt32LE(16000, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write('data', 36);
wav.writeUInt32LE(16, 40);
const cases: unknown[] = [];
for (const preset of ['empty-2d', 'empty-3d', 'empty'] as const) {
  const { root } = manager.createProject({
    parentDirectory: output,
    directoryName: preset,
    name: 'Audio resources',
    preset,
    initializeGit: false,
  });
  try {
    const put = (p: string, v: unknown) =>
      writeFileSync(join(root, p), JSON.stringify(v));
    const manifest = JSON.parse(
      readFileSync(join(root, 'scripts/runtime.json'), 'utf8'),
    );
    if (preset === 'empty-2d') {
      manifest.version = 'game-project/6';
      manifest.prefabs = [];
    }
    manifest.resource_catalog = 'assets/native-resources.json';
    put('scripts/runtime.json', manifest);
    writeFileSync(join(root, 'assets/tone.wav'), wav);
    const entry = {
      id: 'fixture:tone',
      kind: 'audio',
      projectPath: 'assets/tone.wav',
      sourceHash: hash(wav),
    };
    const catalog = {
      version: 'native-resource-catalog/2',
      resources: [entry],
    };
    put('assets/native-resources.json', catalog);
    const first = prepareNativeSessionDefinition(root);
    assert.deepEqual(first.resources, [entry]);
    assert.equal(first, prepareNativeSessionDefinition(root));
    assert(!JSON.stringify(first.command).includes('assets/tone.wav'));
    const project = { id: 'fixture:audio', name: 'Audio', version: '1' };
    const pack = () =>
      prepareNativePlayerPackage(root, project, manifest.scene, 'test');
    const single = pack();
    assert.equal(single.payload.runtime.native.version, 'native-player/5');
    assert.deepEqual(single.reachability.assets, ['assets/tone.wav']);
    writeFileSync(
      join(output, `${preset}.json`),
      JSON.stringify(single.payload),
    );
    const old = statSync(join(root, entry.projectPath));
    const changed = Buffer.from(wav);
    changed.writeInt16LE(123, 44);
    writeFileSync(join(root, entry.projectPath), changed);
    utimesSync(join(root, entry.projectPath), old.atime, old.mtime);
    assert.throws(() => prepareNativeSessionDefinition(root), {
      code: 'NATIVE_RESOURCE_HASH_MISMATCH',
    });
    entry.sourceHash = hash(changed);
    put('assets/native-resources.json', catalog);
    const next = prepareNativeSessionDefinition(root);
    assert.notEqual(
      first.command.project_revision,
      next.command.project_revision,
    );
    assert.equal(first.resources[0]!.sourceHash, hash(wav));
    put('scripts/scenes.json', {
      version: 'native-scene-catalog/1',
      scenes: { 'fixture:next': { manifest: 'scripts/runtime.json' } },
    });
    const multiple = pack();
    assert.equal(multiple.payload.runtime.native.version, 'native-player/6');
    const admit = (c: unknown, v: unknown = manifest.version) =>
      prepareNativeResources(
        'catalog.json',
        v,
        () => JSON.stringify(c),
        () => ({ hash: entry.sourceHash, bytes: 60 }),
      );
    assert.throws(() =>
      admit({ ...catalog, version: 'native-resource-catalog/1' }),
    );
    assert.throws(() => admit(catalog, 'game-project/5'), {
      code: 'NATIVE_RESOURCE_VERSION',
    });
    assert.throws(() => admit(catalog, ['game-project/6']), {
      code: 'NATIVE_RESOURCE_VERSION',
    });
    for (const invalid of [
      { ...entry, projectPath: '../tone.wav' },
      { ...entry, projectPath: 'assets/tone.mp3' },
      { ...entry, kind: 'image' },
      { ...entry, sourceHash: 'bad' },
      { ...entry, derivedHash: null },
    ])
      assert.throws(() => admit({ ...catalog, resources: [invalid] }), {
        code: 'NATIVE_RESOURCE_ENTRY',
      });
    assert.throws(() => admit({ ...catalog, resources: [entry, entry] }), {
      code: 'NATIVE_RESOURCE_ENTRY',
    });
    const budgets: number[] = [];
    prepareNativeResources(
      'catalog.json',
      manifest.version,
      () =>
        JSON.stringify({
          ...catalog,
          resources: [entry, { ...entry, id: 'fixture:alias' }],
        }),
      (_p, limit) => {
        budgets.push(limit);
        return { hash: entry.sourceHash, bytes: 60 };
      },
    );
    assert.deepEqual(budgets, [67108864]);
    put('assets/native-resources.json', {
      ...catalog,
      resources: [{ ...entry, projectPath: 'assets/missing.wav' }],
    });
    assert.throws(() => pack());
    cases.push({
      preset,
      manifest: manifest.version,
      singleVersion: single.payload.runtime.native.version,
      sceneVersion: multiple.payload.runtime.native.version,
      firstRevision: first.command.project_revision,
      nextRevision: next.command.project_revision,
      status: 'PASS',
    });
  } finally {
    manager.closeProject();
  }
}
for (const p of paths) assert.equal(hash(readFileSync(p)), hashes[p]);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      scope: 'resource admission and package metadata; no codec/playback claim',
      cases,
      hashes,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ status: 'PASS', cases: cases.length, output }));
