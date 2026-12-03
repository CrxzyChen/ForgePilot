import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { prepareNativeSessionDefinition } from '../compiler/native-project-loader.ts';
import { composeProject } from '../project/template-composer.ts';
import { prepareNativePlayerPackage } from './player-build-service.ts';
import { StudioCommandRegistry } from './studio-command-registry.ts';
import { StudioChangeSetService } from './changesets/index.ts';

const kernelCliPath = resolve('target/debug', process.platform === 'win32' ? 'kernelctl.exe' : 'kernelctl');

function project() {
  const root = mkdtempSync(join(tmpdir(), 'studio-resource-authoring-'));
  composeProject({
    destination: root,
    templateRoot: resolve('templates'),
    name: 'Resource authoring',
    namespace: 'resource-test',
    engineVersion: '0.4.0-preview.1',
    preset: 'empty-2d',
  });
  const text = (path: string) => readFileSync(join(root, path), 'utf8');
  const json = (path: string) => JSON.parse(text(path));
  const write = (path: string, value: unknown) =>
    writeFileSync(join(root, path), JSON.stringify(value, null, 2));
  const registry = new StudioCommandRegistry({
    projectRoot: root,
    kernelCliPath,
  });
  return { root, text, json, write, registry };
}
const digest = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex');
const assets = 'assets/asset-manifest.json';

void test('file-tree move preserves both scene catalogs, import provenance, direct references and exact undo', () => {
  const { root, json, text, write, registry } = project();
  const from = 'assets/imported/hit-v1.wav',
    to = 'assets/过场铃声.wav';
  const clip = resolve('fixtures/authoring/tank-arena', from);
  const a = 'assets/entry.json',
    b = 'assets/second.json';
  const refs = 'settings/audio-notes.json';
  const readFiles = (paths: string[]) => paths.map(text);
  try {
    registry.importAsset(clip);
    const imported = json(assets).assets[0];
    assert.equal(imported.path, from);
    const row = {
      id: imported.id,
      kind: 'audio',
      sourceHash: imported.sha256,
      projectPath: from,
    };
    const runtime = {
      ...json('scripts/runtime.json'),
      version: 'game-project/6',
      prefabs: [],
      resource_catalog: a,
    };
    write('scripts/runtime.json', runtime);
    write('scenes/second.game.json', {
      ...json(runtime.scene),
      id: 'scene:second',
    });
    write('scripts/second.json', {
      ...runtime,
      scene: 'scenes/second.game.json',
      resource_catalog: b,
    });
    write('scripts/scenes.json', {
      version: 'native-scene-catalog/1',
      scenes: { 'scene:second': { manifest: 'scripts/second.json' } },
    });
    write(a, { version: 'native-resource-catalog/2', resources: [row] });
    write(b, {
      version: 'native-resource-catalog/2',
      resources: [{ ...row, id: 'clip:alternate' }],
    });
    write(refs, { file: from, unrelated: from + '.bak' });
    const sources = [assets, a, b, refs];
    const before = readFiles(sources);
    registry.execute('project.file.rename', {
      from: process.platform === 'win32' ? from.toUpperCase() : from,
      to,
    });
    assert(!existsSync(join(root, from)));
    assert.deepEqual(readFileSync(join(root, to)), readFileSync(clip));
    assert.deepEqual(json(assets).assets[0], { ...imported, path: to });
    assert.deepEqual(json(a).resources, [{ ...row, projectPath: to }]);
    assert.deepEqual(json(b).resources, [
      { ...row, id: 'clip:alternate', projectPath: to },
    ]);
    assert.deepEqual(json(refs), { file: to, unrelated: from + '.bak' });
    const after = readFiles(sources);
    registry.execute('history.undo');
    assert.deepEqual(readFiles(sources), before);
    assert.deepEqual(readFileSync(join(root, from)), readFileSync(clip));
    assert(!existsSync(join(root, to)));
    registry.execute('history.redo');
    assert.deepEqual(readFiles(sources), after);
    // A missing destination can still be owned by a different stable asset.
    write(assets, {
      ...json(assets),
      assets: [
        ...json(assets).assets,
        { ...imported, id: 'clip:other', path: from },
      ],
    });
    const occupied = readFiles(sources);
    assert.throws(
      () => registry.execute('project.file.rename', { from: to, to: from }),
      { code: 'RESOURCE_MOVE_DESTINATION_REGISTERED' },
    );
    assert.deepEqual(readFiles(sources), occupied);
    assert(existsSync(join(root, to)));
    assert(!existsSync(join(root, from)));
    assert.throws(
      () =>
        registry.execute('project.file.rename', {
          from: a,
          to: 'assets/renamed-catalog.json',
        }),
      { code: 'RESOURCE_REIMPORT_OWNER_REQUIRED' },
    );
    assert.deepEqual(readFiles(sources), occupied);
  } finally {
    registry.dispose();
  }
});

void test('unregistered notes remain movable when an unrelated runtime catalog needs repair', () => {
  const { root, json, text, write, registry } = project();
  const note = 'docs/note.md',
    destination = 'docs/renamed.md';
  try {
    writeFileSync(join(root, note), 'note');
    const manifest = text(assets);
    write('scripts/runtime.json', {
      ...json('scripts/runtime.json'),
      resource_catalog: 'assets/broken.json',
    });
    writeFileSync(join(root, 'assets/broken.json'), '{');
    registry.execute('project.file.rename', { from: note, to: destination });
    assert.equal(text(destination), 'note');
    assert.equal(text('assets/broken.json'), '{');
    assert.equal(text(assets), manifest);
    registry.execute('history.undo');
    assert.equal(text(note), 'note');
  } finally {
    registry.dispose();
  }
});

void test('reviewed move includes selected catalog-only audio and preserves stale pins during relocation', async () => {
  const { root, json, text, write, registry } = project();
  const from = 'assets/hit.wav',
    to = 'assets/过场.wav',
    catalog = 'assets/active.json';
  const bytes = readFileSync(
    'fixtures/authoring/tank-arena/assets/imported/hit-v1.wav',
  );
  const registration = {
    id: 'sound:hit',
    kind: 'audio',
    sourceHash: digest(bytes),
    projectPath: from,
  };
  writeFileSync(join(root, from), bytes);
  write('scripts/runtime.json', {
    ...json('scripts/runtime.json'),
    version: 'game-project/6',
    prefabs: [],
    resource_catalog: catalog,
  });
  write(catalog, {
    version: 'native-resource-catalog/2',
    resources: [registration],
  });
  const originalCatalog = text(catalog),
    originalManifest = text(assets);
  const service = new StudioChangeSetService({
    projectRoot: root,
    registry,
    kernelCliPath,
    defaultReviewProtocol: 'changeset-review/2',
  });
  try {
    const proposal = await service.propose({
      summary: 'Move selected clip',
      operations: [{ command: 'project.file.rename', input: { from, to } }],
    });
    assert.deepEqual(
      proposal.files.map((f) => f.path).sort(),
      [catalog, from, to].sort(),
    );
    assert.equal(text(catalog), originalCatalog);
    assert(!existsSync(join(root, to)));
    service.approve(proposal.id);
    assert.equal(service.apply(proposal.id).status, 'applied');
    assert.deepEqual(json(catalog).resources, [
      { ...registration, projectPath: to },
    ]);
    assert.equal(text(assets), originalManifest);
    assert.deepEqual(readFileSync(join(root, to)), bytes);
    const rollback = await service.proposeRollback({
      id: proposal.id,
      expectedProposalHash: proposal.proposalHash,
      summary: 'Restore selected clip',
    });
    service.approve(rollback.id);
    assert.equal(service.apply(rollback.id).status, 'applied');
    assert.equal(text(catalog), originalCatalog);
    assert.deepEqual(readFileSync(join(root, from)), bytes);

    // Physical renaming must never approve an unrelated external byte change.
    const edited = Buffer.from(bytes);
    edited.writeInt16LE(2900, 50);
    writeFileSync(join(root, from), edited);
    registry.execute('project.file.rename', { from, to });
    assert.deepEqual(json(catalog).resources, [
      { ...registration, projectPath: to },
    ]);
    assert.deepEqual(readFileSync(join(root, to)), edited);
    assert.throws(() => prepareNativeSessionDefinition(root), {
      code: 'NATIVE_RESOURCE_HASH_MISMATCH',
    });
  } finally {
    registry.dispose();
  }
});

void test('importing colliding names preserves both resources and their reimport identities', () => {
  const { root, json, write, registry } = project();
  const external = mkdtempSync(join(tmpdir(), 'studio-import-sources-'));
  const first = join(external, '波纹.wav');
  const second = join(external, '回声.wav');
  writeFileSync(first, 'first');
  writeFileSync(second, 'second');
  const registered = (name: string) =>
    json(assets).assets.find((asset: { source?: { originalName?: string } }) =>
      asset.source?.originalName === name,
    );
  try {
    registry.importAsset(first);
    const original = registered('波纹.wav');
    assert.equal(original.path, 'assets/imported/-.wav');
    registry.importAsset(second);
    const distinct = registered('回声.wav');
    assert.notEqual(original.id, distinct.id);
    assert.notEqual(original.path, distinct.path);
    assert.equal(readFileSync(join(root, original.path), 'utf8'), 'first');
    assert.equal(readFileSync(join(root, distinct.path), 'utf8'), 'second');
    registry.execute('history.undo');
    assert.equal(registered('回声.wav'), undefined);
    assert.deepEqual(registered('波纹.wav'), original);
    registry.execute('history.redo');
    assert.deepEqual(registered('回声.wav'), distinct);

    // A file that still exists without registration belongs to neither import.
    write(assets, { ...json(assets), assets: [distinct] });
    writeFileSync(second, 'updated second');
    registry.importAsset(second);
    assert.equal(registered('回声.wav').id, distinct.id);
    assert.equal(readFileSync(join(root, distinct.path), 'utf8'), 'updated second');
    registry.importAsset(first);
    assert.notEqual(registered('波纹.wav').path, original.path);
    assert.equal(readFileSync(join(root, original.path), 'utf8'), 'first');
  } finally {
    registry.dispose();
  }
});

void test('import refuses occupied paths even when the colliding IDs have different file extensions', () => {
  const { root, text, json, registry } = project();
  const external = mkdtempSync(join(tmpdir(), 'studio-import-extensions-'));
  const svg = join(external, 'signal.svg');
  const clip = join(external, 'signal.wav');
  writeFileSync(svg, '<svg/>');
  writeFileSync(clip, 'clip');
  try {
    registry.importAsset(svg);
    const originalManifest = text(assets);
    registry.importAsset(clip);
    const imported = json(assets).assets.find(
      (asset: { source: { originalName: string } }) => asset.source.originalName === 'signal.wav',
    );
    registry.execute('history.undo');
    const occupied = join(root, imported.path);
    writeFileSync(occupied, 'unregistered');
    assert.throws(() => registry.importAsset(clip), { code: 'WORKSPACE_ASSET_IMPORT_CONFLICT' });
    assert.equal(text(assets), originalManifest);
    assert.equal(readFileSync(occupied, 'utf8'), 'unregistered');
    assert.equal(text('assets/imported/signal.svg'), '<svg/>');
  } finally {
    registry.dispose();
  }
});

void test('repairing a missing registered clip repins the replacement in the same undoable transaction', () => {
  const { root, text, json, write, registry } = project();
  const missing = 'assets/hit.wav',
    replacement = 'assets/new-hit.wav',
    catalog = 'assets/audio.json';
  const wav = readFileSync(
    'fixtures/authoring/tank-arena/assets/imported/hit-v1.wav',
  );
  const changed = Buffer.from(wav);
  changed.writeInt16LE(2900, 50);
  writeFileSync(join(root, replacement), changed);
  const runtime = {
    ...json('scripts/runtime.json'),
    version: 'game-project/6',
    prefabs: [],
    resource_catalog: catalog,
  };
  write('scripts/runtime.json', runtime);
  const row = {
    id: 'clip:hit',
    kind: 'audio',
    sourceHash: digest(wav),
    projectPath: missing,
  };
  const registrySource = {
    schemaVersion: '1.0.0',
    assets: [
      {
        id: row.id,
        path: missing,
        kind: 'audio',
        mime: 'audio/wav',
        bytes: wav.length,
        sha256: row.sourceHash,
        status: 'ready',
        source: { path: missing },
      },
    ],
  };
  write(assets, registrySource);
  write(catalog, { version: 'native-resource-catalog/2', resources: [row] });
  const originals = [assets, catalog].map(text);
  const repair = () =>
    registry.execute('resource.repair_reference', {
      missingPath: missing,
      replacementPath: replacement,
    });
  const build = () =>
    prepareNativePlayerPackage(
      root,
      { id: 'test:audio', name: 'Audio', version: '1' },
      runtime.scene,
      'test',
    );
  try {
    repair();
    prepareNativeSessionDefinition(root);
    build();
    assert.equal(json(assets).assets[0].path, replacement);
    assert.equal(json(assets).assets[0].sha256, digest(changed));
    assert.equal(json(assets).assets[0].source.path, missing);
    assert.deepEqual(json(catalog).resources[0], {
      ...row,
      projectPath: replacement,
      sourceHash: digest(changed),
    });
    registry.execute('history.undo');
    assert.deepEqual([assets, catalog].map(text), originals);
    registry.execute('history.redo');
    build();
    registry.execute('history.undo');
    write(catalog, {
      version: 'native-resource-catalog/2',
      resources: [{ ...row, derivedHash: row.sourceHash }],
    });
    const protectedSources = [assets, catalog].map(text);
    assert.throws(repair, { code: 'RESOURCE_REIMPORT_OWNER_REQUIRED' });
    assert.deepEqual([assets, catalog].map(text), protectedSources);
    write(catalog, {
      version: 'native-resource-catalog/2',
      resources: [row, { ...row, id: 'clip:target', projectPath: replacement }],
    });
    const aliasSources = [assets, catalog].map(text);
    assert.throws(repair, { code: 'RESOURCE_REPLACEMENT_STALE' });
    assert.deepEqual([assets, catalog].map(text), aliasSources);
    write(catalog, { version: 'native-resource-catalog/2', resources: [row] });
    writeFileSync(join(root, replacement), Buffer.from('not PCM'));
    assert.throws(repair, { code: 'NATIVE_AUDIO_WAVE_INVALID' });
    assert.deepEqual([assets, catalog].map(text), originals);
    const libraryId = 'library:test',
      assetId = 'asset:hit',
      lock = 'assets/library-lock.json';
    const slot = digest(Buffer.from(libraryId + '/' + assetId)).slice(0, 24);
    const managed = 'assets/library/' + slot + '/audio/hit.wav';
    write(lock, {
      version: 'shared-asset-lock/3',
      installations: [
        {
          libraryId,
          assetId,
          revision: 1,
          kind: 'audio',
          name: 'Hit',
          resourceId: row.id,
          identities: {},
          releaseHash: row.sourceHash,
          assets: { [row.id]: row.sourceHash },
          runtime: { [row.id]: row.sourceHash },
          files: [{ path: managed, sha256: row.sourceHash, bytes: wav.length }],
        },
      ],
    });
    write(assets, {
      ...registrySource,
      assets: [{ ...registrySource.assets[0], path: managed }],
    });
    write(catalog, {
      version: 'native-resource-catalog/2',
      resources: [{ ...row, projectPath: managed }],
    });
    writeFileSync(join(root, replacement), changed);
    const managedBefore = [lock, assets, catalog].map(text);
    assert.throws(
      () =>
        registry.execute('resource.repair_reference', {
          missingPath: managed,
          replacementPath: replacement,
        }),
      { code: 'RESOURCE_REIMPORT_OWNER_REQUIRED' },
    );
    assert.deepEqual([lock, assets, catalog].map(text), managedBefore);
  } finally {
    registry.dispose();
  }
});

void test('reimport commits source media pins in each selected scene with one undo and redo', () => {
  const { root, json, text, write, registry } = project();
  const path = 'assets/hit.wav',
    entry = 'assets/entry-catalog.json',
    second = 'assets/second-catalog.json';
  const wav = readFileSync(
    'fixtures/authoring/tank-arena/assets/imported/hit-v1.wav',
  );
  writeFileSync(join(root, path), wav);
  const runtime = {
    ...json('scripts/runtime.json'),
    version: 'game-project/6',
    prefabs: [],
    resource_catalog: entry,
  };
  const scene = { ...json(runtime.scene), id: 'scene:chapter' };
  write('scripts/runtime.json', runtime);
  write('scenes/chapter.game.json', scene);
  write('scripts/chapter.json', {
    ...runtime,
    scene: 'scenes/chapter.game.json',
    resource_catalog: second,
  });
  write('scripts/scenes.json', {
    version: 'native-scene-catalog/1',
    scenes: { 'scene:chapter': { manifest: 'scripts/chapter.json' } },
  });
  const row = {
    id: 'clip:hit',
    kind: 'audio',
    projectPath: path,
    sourceHash: digest(wav),
  };
  write(assets, {
    schemaVersion: '1.0.0',
    assets: [
      {
        id: 'clip:hit',
        path,
        sha256: row.sourceHash,
        bytes: wav.length,
        status: 'ready',
      },
    ],
  });
  write(entry, { version: 'native-resource-catalog/2', resources: [row] });
  write(second, {
    version: 'native-resource-catalog/2',
    resources: [{ ...row, id: 'clip:other' }],
  });
  const original = [assets, entry, second].map(text);
  const preview = () =>
    prepareNativeSessionDefinition(root, 'scripts/chapter.json');
  const build = () =>
    prepareNativePlayerPackage(
      root,
      { id: 'test:audio', name: 'Audio', version: '1' },
      runtime.scene,
      'test',
    );
  try {
    preview();
    build();
    const changed = Buffer.from(wav);
    changed.writeInt16LE(3000, 50);
    writeFileSync(join(root, path), changed);
    assert.throws(build, { code: 'NATIVE_RESOURCE_HASH_MISMATCH' });
    registry.execute('resource.reimport', { path });
    for (const catalog of [entry, second])
      assert.equal(json(catalog).resources[0].sourceHash, digest(changed));
    assert.equal(json(assets).assets[0].sha256, digest(changed));
    preview();
    build();
    registry.execute('history.undo');
    assert.deepEqual([assets, entry, second].map(text), original);
    assert.throws(preview, { code: 'NATIVE_RESOURCE_HASH_MISMATCH' });
    registry.execute('history.redo');
    preview();
    build();
    writeFileSync(join(root, path), Buffer.from('invalid WAV'));
    const ready = [assets, entry, second].map(text);
    assert.throws(() => registry.execute('resource.reimport', { path }), {
      code: 'NATIVE_AUDIO_WAVE_INVALID',
    });
    assert.deepEqual([assets, entry, second].map(text), ready);
    writeFileSync(join(root, path), wav);
    const protectedRow = { ...row, derivedHash: digest(changed) };
    write(second, {
      version: 'native-resource-catalog/2',
      resources: [protectedRow],
    });
    const beforeDerived = [assets, entry, second].map(text);
    assert.throws(() => registry.execute('resource.reimport', { path }), {
      code: 'RESOURCE_REIMPORT_OWNER_REQUIRED',
    });
    assert.deepEqual([assets, entry, second].map(text), beforeDerived);
  } finally {
    registry.dispose();
  }
});

void test('missing resource repair replaces complete references and rejects a directory', () => {
  const { root, write, text, json, registry } = project();
  const missing = 'assets/imported/hit.wav',
    next = 'assets/imported/new.wav';
  const license = missing + '.license.json',
    refs = 'assets/credits.json';
  writeFileSync(join(root, next), Buffer.from('data'));
  write(license, { license: 'CC0' });
  write(assets, {
    schemaVersion: '1.0.0',
    assets: [{ path: missing, id: 'clip:hit' }],
  });
  write(refs, {
    [missing]: 'original key',
    creditFile: license,
    used: missing,
    description: 'missing clip ' + missing,
  });
  const original = [assets, refs].map(text);
  try {
    assert.throws(
      () =>
        registry.execute('resource.repair_reference', {
          missingPath: missing,
          replacementPath: 'assets/imported/',
        }),
      { code: 'RESOURCE_REPLACEMENT_MISSING' },
    );
    assert.deepEqual([assets, refs].map(text), original);
    registry.execute('resource.repair_reference', {
      missingPath: missing,
      replacementPath: next,
    });
    assert.equal(json(assets).assets[0].path, next);
    assert.deepEqual(json(refs), {
      [missing]: 'original key',
      creditFile: license,
      used: next,
      description: 'missing clip ' + missing,
    });
    const absent = registry.execute('resource.missing').data as {
      path: string;
    }[];
    const sdk = 'scripts/game-sdk.d.ts';
    const declaration = text(sdk);
    assert(declaration.includes('scripts/scenes.json'));
    assert(!absent.some((ref) => ref.path === 'scripts/scenes.json'));
    assert.throws(
      () =>
        registry.execute('resource.repair_reference', {
          missingPath: 'scripts/scenes.json',
          replacementPath: next,
        }),
      { code: 'RESOURCE_REFERENCE_NOT_FOUND' },
    );
    assert.equal(text(sdk), declaration);
    assert(
      !absent.some(
        (ref) => ref.path === missing || ref.path === next + '.license.json',
      ),
    );
    registry.execute('history.undo');
    assert.deepEqual([assets, refs].map(text), original);
    const script = 'scripts/hit-path.ts',
      quoted = "assets/imported/player's-hit.wav";
    writeFileSync(join(root, script), `export const hit = '${missing}';`);
    writeFileSync(join(root, quoted), Buffer.from('data'));
    assert.throws(
      () =>
        registry.execute('resource.repair_reference', {
          missingPath: missing,
          replacementPath: quoted,
        }),
      { code: 'RESOURCE_REFERENCE_REPLACEMENT_INVALID' },
    );
    assert.deepEqual([assets, refs].map(text), original);
    assert.equal(text(script), `export const hit = '${missing}';`);
    // Older releases accepted the chooser's default directory as an asset.
    write(assets, {
      schemaVersion: '1.0.0',
      assets: [{ path: 'assets/imported/', id: 'clip:hit' }],
    });
    write(refs, { clipDirectory: 'assets/imported/' });
    const badDirectory = () =>
      (registry.execute('resource.missing').data as { path: string }[]).some(
        (ref) => ref.path === 'assets/imported/',
      );
    assert(badDirectory());
    registry.execute('resource.repair_reference', {
      missingPath: 'assets/imported/',
      replacementPath: next,
    });
    assert.equal(json(assets).assets[0].path, next);
    assert(!badDirectory());
    assert.equal(json(refs).clipDirectory, 'assets/imported/');
  } finally {
    registry.dispose();
  }
});
