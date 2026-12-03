import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const hold = process.argv.includes('--hold');
const base = resolve('artifacts/r10-native-window-input-trace-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const binary = resolve('target/debug/ai-game-player.exe');
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: output,
  name: 'R10 Window input trace',
  directoryName: 'project',
  preset: 'empty-2d',
  initializeGit: false,
});
createNativeAccessFixture(project.root);
const scenePath = join(project.root, 'scenes/main.game.json');
const scene = JSON.parse(readFileSync(scenePath, 'utf8'));
const reference = JSON.parse(
  readFileSync('fixtures/r10/native-render-2d/scenes/main.game.json', 'utf8'),
);
scene.objects[0].components.push(...reference.objects[1].components);
scene.objects[0].components.find(
  (component: { type: string }) => component.type === 'render:shape2d',
).data.shape = 'rectangle';
scene.objects[511].components.push(...reference.objects[0].components);
const cameraTransform = structuredClone(reference.objects[1].components[0]);
cameraTransform.data.position.x = 0;
scene.objects[511].components.push(cameraTransform);
assert.equal(scene.objects.length, 512);
writeFileSync(scenePath, JSON.stringify(scene));
const manifestPath = join(project.root, 'scripts/runtime.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
manifest.builtin_components = [
  'core:transform2d',
  'render:camera2d',
  'render:shape2d',
];
manifest.input_actions = { 'input:move': 'number' };
manifest.modules.push({
  id: 'fixture:movement',
  source: 'scripts/movement.ts',
});
manifest.systems.push({
  id: 'fixture:movement',
  module: 'fixture:movement',
  export: 'movement',
  writable: [{ object: 'fixture:object-0', component: 'instance:transform' }],
  object_namespace: null,
});
writeFileSync(manifestPath, JSON.stringify(manifest));
writeFileSync(
  join(project.root, 'scripts/movement.ts'),
  `export const movement={onFixedUpdate(ctx){for(const input of ctx.inputEvents()){if(input.action==='input:move'&&input.value===1)ctx.writeField('fixture:object-0','instance:transform','/position/x',ctx.readField('fixture:object-0','instance:transform','/position/x')+2);}}};`,
);
writeFileSync(
  join(project.root, 'input/actions.json'),
  JSON.stringify({
    schemaVersion: '1.0.0',
    actions: [{ id: 'input:move', bindings: ['KeyD'] }],
  }),
);
const built = await new StudioGameBuildService({
  projectRoot: project.root,
  runtimeExecutablePath: binary,
  engineVersion: '0.4.0-preview.1',
}).build('development');
writeFileSync(
  join(output, 'launch.json'),
  JSON.stringify(
    {
      output,
      project: project.root,
      binary: join(built.outputDirectory, built.executable),
      args: [
        '--package',
        join(built.outputDirectory, 'game/player-package.json'),
        '--native-debug-controls',
        '--native-window-input-probe',
        ...(hold ? ['--native-window-input-hold'] : []),
      ],
    },
    null,
    2,
  ) + '\n',
);
const walk = (directory: string) => readdirSync(directory, { recursive: true })
  .filter((name) => statSync(join(directory, String(name))).isFile())
  .map((name) => join(directory, String(name)));
const paths = [...new Set([...nativeRuntimeEvidenceSources(), ...walk('crates/player'),
  ...walk(project.root), 'scripts/prepare-r10-window-input-trace.ts',
  'scripts/check-r10-window-input-trace.mjs', 'scripts/run-r10-native-os-input.ts',
  'docs/testing/R10-NATIVE-WINDOW-INPUT-TRACE-v1.json', join(output, 'launch.json')])];
writeFileSync(join(output, 'source-hashes.json'), JSON.stringify(Object.fromEntries(paths.map((path) =>
  [resolve(path), createHash('sha256').update(readFileSync(path)).digest('hex')])), null, 2));
console.log(output);
