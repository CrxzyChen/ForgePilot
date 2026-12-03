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
import { runEngineGate } from './evidence.ts';

const base = resolve('artifacts/engine-functional/r16-player-input-journey');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const root = join(out, 'project');
cpSync(
  'artifacts/engine-functional/r16-project10-ui-delivery/run-frh8KF/neutral-ui-audio',
  root,
  { recursive: true },
);
const actions = {
  'ui:activate': 'F10',
  'game:enter': 'Enter',
  'game:space': 'Space',
  'game:click': 'Mouse0',
  'game:key': 'KeyA',
  'input:hide': 'KeyH',
  'input:show': 'KeyJ',
  'input:disable': 'KeyD',
  'input:enable': 'KeyE',
};
const manifestPath = join(root, 'scripts/runtime.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
manifest.input_actions = Object.fromEntries(
  Object.keys(actions).map((id) => [id, 'number']),
);
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
writeFileSync(
  join(root, 'input/actions.json'),
  JSON.stringify(
    {
      version: 'input-actions/1',
      actions: Object.entries(actions).map(([id, binding]) => ({
        id,
        bindings: [binding],
      })),
    },
    null,
    2,
  ),
);
writeFileSync(
  join(root, 'scripts/ui-audio.ts'),
  `import {defineSystem} from '@aigame/sdk';
export const update=defineSystem({onFixedUpdate(ctx){
const object='fixture:row-000',component='instance:ui';
if(ctx.tick===0){ctx.writeField(object,component,'/text','触发0');ctx.writeField('fixture:row-001',component,'/text','释放0');}
for(const event of ctx.inputEvents()){
if(event.action==='game:key'&&event.value===0){const before=String(ctx.readField('fixture:row-001',component,'/text'));ctx.writeField('fixture:row-001',component,'/text','释放'+((Number(before.slice(2))||0)+1));}
if(event.value!==1)continue;
if(event.action==='ui:activate'){const before=String(ctx.readField(object,component,'/text'));ctx.writeField(object,component,'/text','触发'+((Number(before.slice(2))||0)+1));}
if(event.action==='input:hide'||event.action==='input:show')ctx.writeField(object,component,'/visible',event.action==='input:show');
if(event.action==='input:disable'||event.action==='input:enable')ctx.writeField(object,component,'/enabled',event.action==='input:enable');
}}});\n`,
);
const binary = resolve('target/debug/ai-game-player.exe');
const compiled = createNativePlayerPackagePreparer({
  imageInspectorExecutable: binary,
  uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),
})(
  root,
  { id: 'fixture:player-ui-input', name: 'R16 Player UI Input', version: '1' },
  manifest.scene,
  'functional-r16',
);
const packagePath = join(root, 'input.player.json');
writeFileSync(packagePath, JSON.stringify(compiled.payload));
const files = (directory: string) =>
  readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
const sources = [
  'scripts/engine/check-r16-player-input-journey.ts',
  'scripts/engine/check-r16-player-input-window.py',
  'scripts/engine/evidence.ts',
  'Cargo.lock',
  'Cargo.toml',
  'rust-toolchain.toml',
  'package-lock.json',
  binary,
  'third-party/ai-game-sans-sc/AIGameSansSC.ttf',
  ...files('crates').filter((path) => /\.(rs|toml)$/.test(path)),
  ...files('studio/compiler'),
  ...files('studio/workspace').filter((path) =>
    path.includes('player-build-service'),
  ),
  ...files(root),
];
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'player-input-journey',
  'ORDINARY_DEBUG_PLAYER_POSTED_INPUT_ACTUAL_SYSTEM_DPI_NOT_FULL_ACCEPTANCE',
  [null, 0, 12, 24, 120, 4320, 10000, -24].map((offset) => ({
    id:
      offset === null
        ? 'owned-ordinary-window-UI-game-input-focus-capture-and-retirement'
        : `ordinary-window-wheel-${offset}-clipping-and-retirement`,
    run() {
      const output = join(out, offset === null ? 'input' : `wheel-${offset}`);
      mkdirSync(output);
      const args = [
        '-X',
        'utf8',
        resolve('scripts/engine/check-r16-player-input-window.py'),
        binary,
        packagePath,
        output,
        ...(offset === null ? [] : [String(offset)]),
      ];
      const process = spawnSync('python', args, {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 90000,
        maxBuffer: 1024 * 1024,
      });
      writeFileSync(
        join(output, 'process.json'),
        JSON.stringify(
          {
            command: ['python', ...args],
            pid: process.pid,
            exit: process.status,
            error: process.error?.message,
            stdout: process.stdout,
            stderr: process.stderr,
          },
          null,
          2,
        ),
      );
      assert(!process.error, process.error?.message);
      assert.equal(process.status, 0, process.stdout + process.stderr);
      const result = JSON.parse(
        readFileSync(join(output, 'result.json'), 'utf8'),
      );
      assert.equal(result.status, 'PASS');
      return {
        receipt: join(output, 'result.json'),
        cases: result.cases,
        scope: result.scope,
        dpi: result.dpi,
      };
    },
  })),
  sources,
  () => files(out),
);
