import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import ts from 'typescript';
const result = JSON.parse(readFileSync(process.argv[2], 'utf8')),
  root = result.root,
  output = dirname(resolve(process.argv[2]));
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const manifest = JSON.parse(read('scripts/runtime.json')),
  project = JSON.parse(read('project.aigame.json'));
const modules = manifest.modules.map((m: { source: string }) => ({
  ...m,
  code: ts.transpileModule(read(m.source), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  }).outputText,
}));
const fixture = join(output, 'runtime.json');
writeFileSync(
  fixture,
  JSON.stringify(
    {
      root,
      ticks: 61,
      request: {
        scene: JSON.parse(read(project.entry.scene)),
        assets: JSON.parse(read('assets/asset-manifest.json')).assets,
        manifest,
        modules,
      },
      expectedScene: result.full.scene,
      expectedSnapshot: result.full.renderSnapshot,
      expectedEvents: result.full.timeline.filter(
        (e: { kind: string; type: string }) =>
          e.kind === 'event:emit' && e.type === 'animation:event',
      ),
    },
    null,
    2,
  ),
);
const native = spawnSync(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    'animation_event_resource::tests::normal_player_dispatch_matches_studio',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: { ...process.env, AIGAME_EVENT_DISPATCH_FIXTURE: fixture },
  },
);
writeFileSync(
  join(output, 'native-runtime.log'),
  native.stdout + native.stderr,
);
assert.equal(native.status, 0, native.stdout + native.stderr);
console.log(
  'PASS native robot script observation, per-tick/batch and socket snapshot parity: ' +
    output,
);
