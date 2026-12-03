import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { StudioCommandRegistry } from './studio-command-registry.ts';
import { NATIVE_MATERIAL_DESCRIPTOR } from '../contracts/native-material-descriptor.ts';
import { validateNativeAuthoringSource } from './native-authoring-source-validation.ts';

void test('secondary scene saves use their selected resource catalog and final transaction candidates', t => {
  const root = mkdtempSync(join(tmpdir(), 'chapter-source-validation-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync('fixtures/authoring/pong-2d', root, { recursive: true });
  const chapter = 'scenes/chapter.game.json';
  const put = (path: string, value: unknown) => writeFileSync(join(root, path), JSON.stringify(value));
  const manifest = {
    version: 'game-project/9', registry: 'capabilities/components.json', modules: [], systems: [],
    seed: 1, input_actions: {}, builtin_components: [], prefabs: [], rendering: { version: 'native-scene-render/1' },
  };
  put('scripts/runtime.json', { ...manifest, scene: 'scenes/main.game.json' });
  put('scripts/chapter.json', { ...manifest, scene: chapter, resource_catalog: 'assets/chapter.json' });
  put('scripts/scenes.json', { version: 'native-scene-catalog/1', scenes: { 'test:chapter': { manifest: 'scripts/chapter.json' } } });
  const image = { id: 'image:chapter', kind: 'image', sourceHash: 'a'.repeat(64), projectPath: 'assets/room.png' };
  const catalog = { version: 'native-resource-catalog/3', resources: [image] };
  put('assets/chapter.json', catalog);
  const data = Object.fromEntries(NATIVE_MATERIAL_DESCRIPTOR.fields.map(f => [f.name, f.default]));
  const scene = { schemaVersion: '2.0.0-alpha.1', id: 'test:chapter', name: 'Chapter', space: '3d', objects: [{
    id: 'test:box', name: 'Box', parentId: null, enabled: true, order: 0,
    components: [{ id: 'test:material', type: 'render:material', enabled: true, data: { ...data, texture: image.id } }],
  }] };
  put(chapter, scene);
  const registry = new StudioCommandRegistry({ projectRoot: root, kernelCliPath: join(root, 'unused') });
  t.after(() => registry.dispose());
  const prior = registry.readText(chapter);
  const saved = JSON.stringify({ ...scene, name: 'Renamed chapter' });
  registry.execute('project.file.write', { path: chapter, content: saved, baseHash: prior.hash });
  assert.equal(registry.readText(chapter).source, saved);
  registry.execute('history.undo');
  assert.equal(registry.readText(chapter).source, prior.source);
  for (const path of ['scenes/./chapter.game.json', 'scenes/CHAPTER.GAME.JSON']) {
    if (!existsSync(join(root, path))) continue;
    registry.execute('project.file.write', { path, content: saved, baseHash: prior.hash });
    assert.equal(registry.readText(chapter).source, saved);
    registry.execute('history.undo');
  }
  const next = JSON.stringify(scene).replace('image:chapter', 'image:new');
  assert.throws(() => validateNativeAuthoringSource(root, chapter, next), { code: 'NATIVE_RENDER_RESOURCE_INVALID' });
  const overlay = new Map([['assets/chapter.json', Buffer.from(JSON.stringify({ ...catalog, resources: [{ ...image, id: 'image:new' }] }))]]);
  validateNativeAuthoringSource(root, chapter, next, overlay);
  assert.throws(() => validateNativeAuthoringSource(root, chapter, next, new Map([['scripts/scenes.json', null]])), { code: 'NATIVE_RENDER_RESOURCE_INVALID' });
});

void test('scene validation and ordinary saves reject historical Game IR before replacing the file', t => {
  const root = mkdtempSync(join(tmpdir(), 'studio-scene-validation-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync('fixtures/authoring/pong-2d', root, { recursive: true });
  const registry = new StudioCommandRegistry({ projectRoot: root, kernelCliPath: join(root, 'absent-kernelctl') });
  const entry = 'scenes/main.game.json';
  const legacy = readFileSync('examples/tank-legacy-regression/examples/minimal.game.json', 'utf8');
  const prior = registry.readText(entry);
  const rejected = { code: 'SCENE_FORMAT_UNSUPPORTED' };

  assert.equal((registry.execute('project.validate').data as { ok: boolean }).ok, true);
  assert.throws(() => registry.execute('project.file.write', { path: entry, content: legacy, baseHash: prior.hash }), rejected);
  assert.equal(registry.readText(entry).source, prior.source);
  const secondary = 'scenes/new.scene.json';
  assert.throws(() => registry.execute('project.file.create', { path: secondary, content: legacy }), rejected);
  assert.equal(existsSync(join(root, secondary)), false);
  writeFileSync(join(root, 'legacy.json'), legacy);
  assert.throws(() => registry.execute('project.file.duplicate', { from: 'legacy.json', to: secondary }), rejected);
  assert.equal(existsSync(join(root, secondary)), false);

  const customEntry = 'scenes/start.json';
  const manifestPath = join(root, 'project.aigame.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.entry.scene = customEntry;
  writeFileSync(manifestPath, JSON.stringify(manifest));
  writeFileSync(join(root, customEntry), legacy);
  assert.throws(() => registry.execute('project.validate'), rejected);
  const legacyHash = registry.readText(customEntry).hash;
  assert.throws(() => registry.execute('project.file.write', { path: customEntry, content: legacy, baseHash: legacyHash }), rejected);
  registry.execute('project.file.write', { path: customEntry, content: prior.source, baseHash: legacyHash });
  const currentHash = registry.readText(customEntry).hash;
  const aliases = ['scenes/./start.json'];
  if (existsSync(join(root, 'SCENES/START.JSON'))) aliases.push('SCENES/START.JSON');
  for (const path of aliases) {
    assert.throws(() => registry.execute('project.file.write', { path, content: legacy, baseHash: currentHash }), rejected);
    assert.equal(registry.readText(customEntry).hash, currentHash);
  }
  assert.equal((registry.execute('project.validate').data as { ok: boolean }).ok, true);
});
