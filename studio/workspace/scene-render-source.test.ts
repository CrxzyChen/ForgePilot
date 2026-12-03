import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { createDirectionalProject } from '../../scripts/engine/directional-project-fixture.ts';
import { compileNativeSceneSource } from '../compiler/native-player-package.ts';
import { prepareNativeProjectDefinition, prepareNativeProjectSourceDefinition } from '../compiler/native-project-loader.ts';
import { validatePlayerPresentation } from '../presentation/player-preflight.ts';
import { prepareSceneRenderSource } from './scene-render-source.ts';

const hash = (content: string) => createHash('sha256').update(content).digest('hex');
function fixture() {
  const parent = mkdtempSync(join(tmpdir(), 'native-editor-source-'));
  const f = createDirectionalProject(parent, 'complete-source');
  const source = readFileSync(join(f.root, f.manifest.scene), 'utf8');
  return {
    ...f, source,
    input: {
      kind: 'scene-render-preview' as const, projectRoot: f.root,
      path: f.manifest.scene as string, expectedSourceHash: hash(source),
      requestId: 'editor_source_owner', inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
      outputDirectory: parent,
    },
    close: () => rmSync(parent, { recursive: true, force: true }),
  };
}

void test('native editor overlay preserves ordinary source and binds the exact candidate revision', () => {
  const f = fixture();
  try {
    // This is a real declared module, not an empty placeholder: compiling an
    // initial-state source must not evaluate its body or callback.
    const code = "import {defineSystem} from '@aigame/sdk'; throw new Error('EDITOR_MODULE_BODY_EXECUTED'); export const update=defineSystem({onFixedUpdate(){throw new Error('EDITOR_TICK_EXECUTED');}});";
    f.put('scripts/light.ts', code);
    const ordinary = prepareNativeProjectDefinition(f.root);
    const base = compileNativeSceneSource(f.root, 'scripts/runtime.json', undefined, validatePlayerPresentation);
    assert.deepEqual(base.runtime.native.program, ordinary.command);
    assert.deepEqual(base.scene, ordinary.scene);
    const candidate = JSON.parse(f.source);
    const transform = candidate.objects.find((object: { id: string }) => object.id === 'fixture:mesh').components[0];
    transform.data.position.x += 2;
    const content = JSON.stringify(candidate);
    const overlay = compileNativeSceneSource(f.root, 'scripts/runtime.json', {
      path: f.input.path, expectedSourceHash: f.input.expectedSourceHash, content,
    }, validatePlayerPresentation);
    assert.equal(overlay.runtime.native.source_index.entries[0]!.sourceSha256, hash(content));
    assert.equal(base.runtime.native.source_index.entries[0]!.sourceSha256, hash(f.source));
    assert.notEqual(overlay.runtime.native.program.project_revision, base.runtime.native.program.project_revision);
    assert.deepEqual(overlay.scene, candidate);
    assert.ok(overlay.runtime.native.program.modules[0]!.code.includes('EDITOR_MODULE_BODY_EXECUTED'));
    assert.deepEqual(prepareNativeProjectDefinition(f.root), ordinary);
    assert.equal(readFileSync(join(f.root, f.input.path), 'utf8'), f.source);
    assert.equal(readFileSync(join(f.root, 'scripts/light.ts'), 'utf8'), code);
    overlay.assertCurrent();
  } finally { f.close(); }
});

void test('native editor overlay rejects wrong base path hidden fields and invalid candidate without writing', () => {
  const f = fixture();
  try {
    const overlay = { path: f.input.path, expectedSourceHash: f.input.expectedSourceHash, content: f.source };
    const prepare = (value: typeof overlay) => prepareNativeProjectSourceDefinition(f.root, 'scripts/runtime.json', value);
    assert.throws(() => prepare({ ...overlay, path: 'scenes/other.game.json' }), { code: 'NATIVE_SCENE_OVERLAY_INVALID' });
    assert.throws(() => prepare({ ...overlay, expectedSourceHash: '0'.repeat(64) }), { code: 'NATIVE_PROJECT_CHANGED' });
    assert.throws(() => prepare({ ...overlay, unexpected: true } as typeof overlay), { code: 'NATIVE_SCENE_OVERLAY_INVALID' });
    const invalid = JSON.parse(f.source);
    invalid.objects[0].components[0].enabled = 'yes';
    assert.throws(() => prepare({ ...overlay, content: JSON.stringify(invalid) }), { code: 'NATIVE_SCENE_METADATA' });
    assert.throws(() => prepare({ ...overlay, content: '{' }), SyntaxError);
    assert.equal(readFileSync(join(f.root, f.input.path), 'utf8'), f.source);
  } finally { f.close(); }
});

void test('native editor source retains every compiler dependency and rejects changed scripts or disk source', () => {
  const f = fixture();
  try {
    const prepared = prepareNativeProjectSourceDefinition(f.root, 'scripts/runtime.json');
    for (const path of [f.input.path, 'scripts/runtime.json', 'scripts/light.ts', f.manifest.registry])
      assert.ok(prepared.dependencies.some(dependency => dependency.path === path), path);
    prepared.assertCurrent();
    const script = readFileSync(join(f.root, 'scripts/light.ts'), 'utf8');
    f.put('scripts/light.ts', script + '\n// dependency changed');
    assert.throws(() => prepared.assertCurrent(), { code: 'NATIVE_PROJECT_CHANGED' });
    f.put('scripts/light.ts', script);
    prepared.assertCurrent();
    writeFileSync(join(f.root, f.input.path), f.source + '\n');
    assert.throws(() => prepared.assertCurrent(), { code: 'NATIVE_PROJECT_CHANGED' });
  } finally { f.close(); }
});

void test('ordinary native editor host builds stable owner semantic candidates and rejects cancellation and incomplete manifests', async () => {
  const f = fixture();
  try {
    const lifetime = new AbortController();
    const source = await prepareSceneRenderSource(f.input, lifetime.signal, false);
    const base = JSON.parse(source.snapshot);
    assert.deepEqual(Object.keys(base), ['version', 'owner', 'native', 'scene']);
    assert.equal(base.version, 'scene-preview-source/1');
    assert.equal(base.owner, f.input.requestId);
    assert.equal(base.native.source_index.entries[0].sourceSha256, f.input.expectedSourceHash);
    const candidate = JSON.parse(source.transform({ objectId: 'fixture:mesh', tool: 'move', delta: { x: 1, y: 0, z: 0 } }));
    assert.equal(candidate.owner, base.owner);
    assert.notEqual(candidate.native.source_index.entries[0].sourceSha256, f.input.expectedSourceHash);
    assert.notDeepEqual(candidate.scene, base.scene);
    assert.equal(source.transform(null), source.snapshot);
    assert.equal(readFileSync(join(f.root, f.input.path), 'utf8'), f.source);
    await source.assertCurrent();
    lifetime.abort();
    assert.throws(() => source.transform(null), { code: 'SCENE_RENDER_PREVIEW_CANCELLED' });
    await assert.rejects(source.assertCurrent(), { code: 'SCENE_RENDER_PREVIEW_CANCELLED' });
    await assert.rejects(prepareSceneRenderSource(f.input, lifetime.signal, false), { code: 'SCENE_RENDER_PREVIEW_CANCELLED' });
    await assert.rejects(prepareSceneRenderSource({ ...f.input, expectedSourceHash: '0'.repeat(64) }, new AbortController().signal, false), { code: 'SCENE_RENDER_PREVIEW_STALE' });
    // Preserve the explicit new admission boundary instead of repairing a legacy
    // fixture with fabricated empty gameplay declarations or falling back to TS.
    f.put('scripts/runtime.json', { version: 'game-project/9', scene: f.input.path, rendering: { version: 'native-scene-render/1' } });
    await assert.rejects(prepareSceneRenderSource(f.input, new AbortController().signal, false), { code: 'NATIVE_PROJECT_SEED' });
  } finally { f.close(); }
});
