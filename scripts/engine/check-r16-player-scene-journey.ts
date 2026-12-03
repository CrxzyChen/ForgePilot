import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createNativePlayerPackagePreparer } from '../../studio/workspace/player-build-service.ts';
import { modelPng } from '../fixtures/model-png.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const rust = verifiedRustRegression();
const base = resolve('artifacts/engine-functional/r16-player-scene-journey');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const root = join(out, 'project');
cpSync(
  'artifacts/engine-functional/r16-project10-ui-delivery/run-frh8KF/neutral-ui-audio',
  root,
  { recursive: true },
);
const read = (path: string) =>
  JSON.parse(readFileSync(join(root, path), 'utf8'));
const put = (path: string, value: unknown) =>
  writeFileSync(
    join(root, path),
    typeof value === 'string' || Buffer.isBuffer(value)
      ? value
      : JSON.stringify(value, null, 2),
  );
const main = read('scripts/runtime.json');
main.persistence = 'native-persistence-mailbox/2';
const second = structuredClone(main);
const scene = read(main.scene);
const nextScene = structuredClone(scene);
const catalog = read('ui/catalog.json');
const nextCatalog = structuredClone(catalog);
const document = read('ui/main.ui.json');
const nextDocument = structuredClone(document);
const bindings = {
  'ui:main': 'F10',
  'ui:next': 'F11',
  'scene:next': 'KeyN',
  'scene:main': 'KeyB',
  'game:enter': 'Enter',
  'game:space': 'Space',
  'game:click': 'Mouse0',
  'game:key': 'KeyA',
};
put('input/actions.json', {
  version: 'input-actions/1',
  actions: Object.entries(bindings).map(([id, key]) => ({
    id,
    bindings: [key],
  })),
});
main.input_actions = {
  'ui:main': 'number',
  'scene:next': 'number',
  'game:enter': 'number',
  'game:space': 'number',
  'game:click': 'number',
  'game:key': 'number',
};
second.input_actions = {
  ...main.input_actions,
  'ui:next': 'number',
  'scene:main': 'number',
};
delete second.input_actions['ui:main'];
delete second.input_actions['scene:next'];
second.scene = 'scenes/next.game.json';
second.modules[0].source = 'scripts/ui-next.ts';
second.ui.source = 'ui/next-catalog.json';
nextCatalog.documents[0].source = 'ui/next.ui.json';
for (const binding of catalog.documents[0].bindings) binding.action = 'ui:main';
for (const binding of nextCatalog.documents[0].bindings)
  binding.action = 'ui:next';
document.nodes.find((n: { id: string }) => n.id === 'title').text =
  '主场景 · 图像与输入';
nextDocument.nodes.find((n: { id: string }) => n.id === 'title').text =
  '新场景 · 图像与输入';
nextDocument.nodes.find(
  (n: { id: string }) => n.id === 'image',
).image.resource = 'image:alternate';
for (const [target, prefix] of [
  [scene, '主场'],
  [nextScene, '新场'],
] as const) {
  const object = target.objects.find(
    (o: { id: string }) => o.id === 'fixture:row-000',
  );
  object.components.find(
    (c: { type: string }) => c.type === 'ui:state',
  ).data.text = prefix + '触发0';
}
put('assets/alternate-ui.png', modelPng(16, 255, 16, [255, 0, 255]));
const resources = read('assets/native-resources.json');
resources.resources.push({
  id: 'image:alternate',
  kind: 'image',
  projectPath: 'assets/alternate-ui.png',
  sourceHash: hashFile(join(root, 'assets/alternate-ui.png')),
});
put('assets/native-resources.json', resources);
for (const [source, prefix, action, next, trigger] of [
  ['scripts/ui-audio.ts', '主场', 'ui:main', 'scene:next', 'scene:next'],
  ['scripts/ui-next.ts', '新场', 'ui:next', 'scene:main', 'scene:main'],
]) {
  put(
    source!,
    `import {defineSystem} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){for(const event of ctx.inputEvents()){if(event.value!==1)continue;if(event.action==='${action}'){const old=String(ctx.readField('fixture:row-000','instance:ui','/text'));ctx.writeField('fixture:row-000','instance:ui','/text','${prefix}触发'+((Number(old.slice(4))||0)+1));}if(event.action==='${trigger}')ctx.requestScene('${next}');}}});\n`,
  );
}
put('scripts/runtime.json', main);
put('scripts/next-runtime.json', second);
put(main.scene, scene);
put(second.scene, nextScene);
put('ui/catalog.json', catalog);
put('ui/next-catalog.json', nextCatalog);
put('ui/main.ui.json', document);
put('ui/next.ui.json', nextDocument);
put('scripts/scenes.json', {
  version: 'native-scene-catalog/1',
  scenes: {
    'scene:main': { manifest: 'scripts/runtime.json' },
    'scene:next': { manifest: 'scripts/next-runtime.json' },
  },
});
const binary = resolve('target/debug/ai-game-player.exe');
const compiled = createNativePlayerPackagePreparer({
  imageInspectorExecutable: binary,
  uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),
})(
  root,
  { id: 'fixture:player-ui-scene', name: 'R16 Player UI Input', version: '1' },
  main.scene,
  'functional-r16',
);
assert.equal(compiled.payload.runtime.native.version, 'native-player/16');
put('scene.player.json', compiled.payload);
const files = (dir: string) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name));
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'player-scene-journey',
  'ORDINARY_DEBUG_PLAYER_SCENE_REPLACEMENT_ACTUAL_DPI1_NOT_LIFECYCLE_PERFORMANCE_QUALIFICATION',
  ['normal', 'image-changed', 'image-missing'].map((mode) => ({
    id: `ordinary-Player16-scene-replacement-${mode}`,
    run() {
      const output = join(out, mode);
      mkdirSync(output);
      const args = [
        '-X',
        'utf8',
        resolve('scripts/engine/check-r16-player-scene-window.py'),
        binary,
        join(root, 'scene.player.json'),
        output,
      ];
      const child = spawnSync('python', args, {
        windowsHide: true,
        encoding: 'utf8',
        timeout: 90000,
        maxBuffer: 4 * 1024 * 1024,
        env: { ...process.env, R16_SCENE_JOURNEY_MODE: mode },
      });
      writeFileSync(
        join(output, 'process.json'),
        JSON.stringify(
          {
            command: ['python', ...args],
            mode,
            pid: child.pid,
            exit: child.status,
            error: child.error?.message,
            stdout: child.stdout,
            stderr: child.stderr,
          },
          null,
          2,
        ),
      );
      assert(!child.error, child.error?.message);
      assert.equal(child.status, 0, child.stdout + child.stderr);
      const result = readFileSync(join(output, 'result.json'), 'utf8');
      const report = JSON.parse(result);
      assert.equal(report.status, 'PASS');
      return {
        receipt: join(output, 'result.json'),
        cases: report.cases,
        transitions: report.transitions,
        dpi: report.dpi,
        mutation: report.mutation,
        terminal: report.terminal,
      };
    },
  })),
  [
    'scripts/engine/check-r16-player-scene-journey.ts',
    'scripts/engine/check-r16-player-scene-window.py',
    'scripts/engine/check-r16-player-input-window.py',
    'scripts/fixtures/model-png.ts',
    'scripts/engine/evidence.ts',
    'package-lock.json',
    'third-party/ai-game-sans-sc/AIGameSansSC.ttf',
    rust.report,
    ...Object.keys(rust.hashes),
    ...Object.keys(rust.binaries),
    ...files('studio/compiler'),
    ...files(root),
  ],
  () => files(out),
);
