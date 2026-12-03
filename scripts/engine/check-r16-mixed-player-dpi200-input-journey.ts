import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createAudio2PublicFixture } from './audio2-public-fixture.ts';
import contract from '../../docs/design/R16-MEASUREMENT-CONTRACT.json' with { type: 'json' };
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createNativePlayerPackagePreparer } from '../../studio/workspace/player-build-service.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const base = resolve('artifacts/engine-functional/r16-mixed-player-dpi200-input-journey');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const fixture = createAudio2PublicFixture(join(out, 'fixture'), 'mixed');
const root = fixture.root;
const buildPath = process.argv[2]!;
assert(buildPath, 'Pass current Release build receipt');
const receipt = JSON.parse(readFileSync(buildPath, 'utf8'));
assert.equal(receipt.status, 'PASS'); assert.deepEqual(receipt.changedInputs, []);
const bound = { ...receipt.hashes, ...receipt.artifactHashes } as Record<string,string>;
for (const [p,h] of Object.entries(bound)) assert.equal(hashFile(p), h, p);
assert.equal(fixture.audio.voices.length, 32);
assert.equal(fixture.document.nodes.filter(n => n.parent === 'list').length, 200);
for (const r of contract.fixture.resources) assert.equal(hashFile(join(root,r.projectPath)), r.sourceHash);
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
const voices=${JSON.stringify(fixture.audio.voices.map((v,i)=>({voice:v.id,clip:'clip:tone-'+(i%4)})))} as const;
export const update=defineSystem({onFixedUpdate(ctx){
if(ctx.tick===0)for(const row of voices)ctx.controlAudio!({voice:row.voice,control:{op:'play',clip:row.clip,looping:true}});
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
const binary = resolve('target/release/ai-game-player.exe');
const compiled = createNativePlayerPackagePreparer({
  imageInspectorExecutable: binary,
  uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),
})(
  root,
  { id: 'fixture:player-ui-input', name: 'R16 Player UI Input', version: '1' },
  manifest.scene,
  'functional-r16',
);
assert.equal(compiled.payload.runtime.native.version, 'native-player/15');
const packagePath = join(root, 'input.player.json');
writeFileSync(packagePath, JSON.stringify(compiled.payload));
const files = (directory: string) =>
  readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
const deps = await build({ entryPoints:[process.argv[1]!],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent' });
const sources = [
  buildPath, ...Object.keys(bound), ...Object.keys(deps.metafile!.inputs),
  'scripts/engine/check-r16-player-input-window.py',
  'docs/testing/R16-MIXED-PLAYER-DPI200-INPUT.json',
  'scripts/engine/check-r16-mixed-player-dpi200-input-journey.ts',
  'scripts/engine/check-r16-mixed-player-input-window.py',
  'scripts/engine/check-r16-mixed-player-dpi200-input-window.py',
  'scripts/engine/check-r16-mixed-player-dpi150-input-window.py',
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
  'mixed-player-dpi200-input-journey',
  'CURRENT_RELEASE_MIXED_UI200_AUDIO32_UNCHANGED_INPUT_ACTUAL_DPI200_NOT_FULL_ACCEPTANCE',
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
        resolve('scripts/engine/check-r16-mixed-player-dpi200-input-window.py'),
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
