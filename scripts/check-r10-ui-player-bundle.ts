import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { prepareNativePlayerPackage } from '../studio/workspace/player-build-service.ts';
import { nativeUiDelivery } from '../studio/compiler/native-ui-delivery.ts';
import { prepareNativeProjectDefinition } from '../studio/compiler/native-project-loader.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';
const stateMode = process.argv.includes('--state');
const base = resolve(
  stateMode
    ? 'artifacts/r10-ui-player-state-bundle-v1'
    : 'artifacts/r10-ui-player-bundle-v1',
);
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const root = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(out, 'settings'),
  engineVersion: 'test',
}).createProject({
  parentDirectory: out,
  directoryName: 'project',
  name: 'UI package',
  preset: 'empty-2d',
  initializeGit: false,
}).root;
cpSync('fixtures/r10/native-project', root, { recursive: true });
cpSync('tests/fixtures/r10-ui-source/menu.ui.json', join(root, 'menu.ui.json'));
const put = (path: string, value: unknown) =>
  writeFileSync(join(root, path), JSON.stringify(value));
const manifest = JSON.parse(
  readFileSync(join(root, 'scripts/runtime.json'), 'utf8'),
);
manifest.ui = { version: 'native-ui-catalog/3', source: 'ui-catalog.json' };
put('scripts/runtime.json', manifest);
put('input/actions.json', {
  actions: [{ id: 'input:move', bindings: ['KeyW'] }],
});
put('ui-catalog.json', {
  version: 'native-ui-catalog/3',
  entry: 'ui:menu',
  documents: [
    {
      id: 'ui:menu',
      source: 'menu.ui.json',
      bindings: [{ node: 'menu:start', action: 'input:move' }],
    },
  ],
});
const hash = (p: string) =>
  createHash('sha256').update(readFileSync(p)).digest('hex');
if (stateMode) {
  manifest.version = 'game-project/5';
  manifest.builtin_components = [];
  manifest.prefabs = [];
  manifest.ui = { version: 'native-ui-catalog/4', source: 'ui-catalog.json' };
  const key = { object: 'fixture:actor', component: 'instance:ui' };
  manifest.systems[0].writable.push(key);
  put('scripts/runtime.json', manifest);
  const scene = JSON.parse(readFileSync(join(root, manifest.scene), 'utf8'));
  scene.objects
    .find((object: { id: string }) => object.id === key.object)
    .components.push({
      id: key.component,
      type: 'ui:state',
      enabled: true,
      data: {
        schemaVersion: 'native-ui-state/1',
        text: '初始',
        visible: true,
        enabled: true,
      },
    });
  put(manifest.scene, scene);
  put('ui-catalog.json', {
    version: 'native-ui-catalog/4',
    entry: 'ui:menu',
    documents: [
      {
        id: 'ui:menu',
        source: 'menu.ui.json',
        bindings: [{ node: 'menu:start', action: 'input:move' }],
        stateBindings: [{ node: 'menu:title', key, maxTextBytes: 128 }],
      },
    ],
  });
  writeFileSync(
    join(root, 'scripts/movement.ts'),
    "export const movement={onFixedUpdate(ctx){ctx.writeField('fixture:actor','instance:ui','/text','独立包 · 已更新')}};",
  );
}
const sources = [
  ...nativeRuntimeEvidenceSources(),
  ...['crates/player', 'crates/ui'].flatMap((directory) =>
    readdirSync(directory, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name)),
  ),
  'studio/compiler/native-ui-delivery.ts',
  'studio/workspace/player-build-service.ts',
  'studio/compiler/native-ui-catalog.ts',
  'crates/player/Cargo.toml',
  'crates/player/src/native_ui_bundle.rs',
  'crates/player/src/native_player.rs',
  'crates/player/src/native_player_scenes.rs',
  'crates/player/src/main.rs',
  'crates/player/src/native_audio_validation.rs',
  'crates/player/src/native_audio_validation_tests.rs',
  'Cargo.lock',
  'docs/testing/R10-UI-PLAYER-BUNDLE-v1.json',
  'docs/testing/R10-NATIVE-UI-PLAYER-DELIVERY-v1.json',
  'scripts/check-r10-ui-player-bundle.ts',
];
const before = Object.fromEntries(sources.map((p) => [p, hash(p)]));
const cases: string[] = [];
let error: string | undefined;
try {
  const definition = prepareNativeProjectDefinition(root);
  const source = readFileSync(join(root, 'menu.ui.json'), 'utf8');
  writeFileSync(join(root, 'menu.ui.json'), source + ' ');
  assert.throws(() => nativeUiDelivery(root, definition.ui), {
    code: 'NATIVE_UI_SOURCE_CHANGED',
  });
  writeFileSync(join(root, 'menu.ui.json'), source);
  cases.push('changed-source-rejected-before-export');
  const single = prepareNativePlayerPackage(
    root,
    { id: 'fixture:ui', name: 'UI', version: '1' },
    manifest.scene,
    'test',
  );
  assert.equal(single.payload.runtime.native.version, 'native-player/7');
  assert.equal(
    single.payload.runtime.native.ui?.version,
    stateMode ? 'native-ui-bundle/2' : 'native-ui-bundle/1',
  );
  if (stateMode)
    assert.deepEqual(
      single.payload.runtime.native.ui?.documents[0]?.stateBindings,
      definition.ui!.stateDocuments![0]!.bindings,
    );
  assert.equal(single.payload.runtime.native.ui?.documents[0]?.text, source);
  assert.equal(
    single.payload.runtime.native.ui?.documents[0]?.sha256,
    hash(join(root, 'menu.ui.json')),
  );
  writeFileSync(join(out, 'single.json'), JSON.stringify(single.payload));
  put('scripts/scenes.json', {
    version: 'native-scene-catalog/1',
    scenes: { 'scene:next': { manifest: 'scripts/runtime.json' } },
  });
  const multi = prepareNativePlayerPackage(
    root,
    { id: 'fixture:ui', name: 'UI', version: '1' },
    manifest.scene,
    'test',
  );
  assert.equal(multi.payload.runtime.native.version, 'native-player/8');
  writeFileSync(join(out, 'multi.json'), JSON.stringify(multi.payload));
  cases.push('single-and-scene-catalog-packages-contain-ui');
  renameSync(root, join(out, 'source-not-at-original-path'));
  for (const name of ['single', 'multi']) {
    const child = spawnSync(
      'cargo',
      [
        'test',
        '-p',
        'ai-game-player',
        '--bin',
        'ai-game-player',
        'native_ui_bundle',
        '--',
        '--include-ignored',
      ],
      {
        env: {
          ...process.env,
          AIGAME_UI_BUNDLE_PROJECT: join(out, `${name}.json`),
          ...(stateMode ? { AIGAME_UI_EXPECTED_TEXT: '独立包 · 已更新' } : {}),
        },
        windowsHide: true,
        encoding: 'utf8',
        timeout: 300000,
      },
    );
    writeFileSync(join(out, `${name}.log`), child.stdout + child.stderr);
    assert.equal(child.status, 0, child.stdout + child.stderr);
    assert.match(
      child.stdout,
      /test result: ok\. \d+ passed; 0 failed; 0 ignored/,
    );
    assert(
      child.stdout.includes(
        '::ordinary_export_opens_without_source_checkout ... ok',
      ),
    );
  }
  cases.push('rust-ordinary-package-admission-without-original-source-path');
  assert.deepEqual(
    Object.fromEntries(sources.map((p) => [p, hash(p)])),
    before,
  );
} catch (e) {
  error = String(e instanceof Error ? e.stack : e);
}
writeFileSync(
  join(out, 'result.json'),
  JSON.stringify(
    {
      status: error ? 'FAIL' : 'PASS',
      cases,
      error,
      before,
      window: 'NOT_RUN',
      qualification: 'NOT_RUN',
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ status: error ? 'FAIL' : 'PASS', out, error }));
if (error) process.exitCode = 1;
