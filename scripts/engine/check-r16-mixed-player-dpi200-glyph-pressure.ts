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

const base = resolve('artifacts/engine-functional/r16-mixed-player-dpi200-glyph-pressure');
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
const manifest = JSON.parse(readFileSync(join(root, 'scripts/runtime.json'), 'utf8'));
writeFileSync(join(root, 'scripts/ui-audio.ts'),
  `import {defineSystem} from '@aigame/sdk';
const voices=${JSON.stringify(fixture.audio.voices.map((v,i)=>({voice:v.id,clip:'clip:tone-'+(i%4)})))} as const;
export const update=defineSystem({onFixedUpdate(ctx){
if(ctx.tick===0)for(const row of voices)ctx.controlAudio!({voice:row.voice,control:{op:'play',clip:row.clip,looping:true}});
if(ctx.tick>=240&&ctx.tick<=6382&&ctx.tick%2===0)ctx.writeField('fixture:row-000','instance:ui','/text',String.fromCodePoint(0x4e00+(ctx.tick-240)/2));
if(ctx.tick>=6384&&ctx.tick<=6503)ctx.writeField('fixture:row-000','instance:ui','/text',String.fromCodePoint(0x59ff));
}});\n`);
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
  'docs/testing/R16-MIXED-PLAYER-DPI200-GLYPH-PRESSURE.json',
  'scripts/engine/check-r16-mixed-player-dpi200-glyph-pressure.ts',
  'scripts/engine/check-r16-mixed-player-input-window.py',
  'scripts/engine/check-r16-mixed-player-glyph-window.py',
  'scripts/engine/check-r16-mixed-player-dpi200-glyph-window.py',
  'scripts/engine/check-r16-mixed-player-dpi200-input-window.py',
  'scripts/engine/check-r16-mixed-player-dpi150-input-window.py',
  'docs/design/R16-FONT-PROFILE-2.json',
  'docs/testing/R16-MIXED-PLAYER-GLYPH-PRESSURE.json',
  'docs/testing/R16-MIXED-PLAYER-DPI200-INPUT.json',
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
  'mixed-player-dpi200-glyph-pressure',
  'CURRENT_RELEASE_MIXED_UI200_AUDIO32_GLYPH_PRESSURE_ACTUAL_DPI200_AGGREGATE_NOT_FULL_ACCEPTANCE',
  ['cold', 'pressure'].map((mode) => ({
    id: `ordinary-mixed-window-${mode}-glyph-residency-and-retirement`,
    run() {
      const output = join(out, mode);
      mkdirSync(output);
      const args = ['-X', 'utf8', resolve('scripts/engine/check-r16-mixed-player-dpi200-glyph-window.py'), binary, packagePath, output];
      const child = spawnSync('python', args, { encoding:'utf8', windowsHide:true, timeout:180000, maxBuffer:4*1024*1024,
        env:{...process.env,R16_GLYPH_MODE:mode} });
      writeFileSync(join(output,'process.json'),JSON.stringify({command:['python',...args],pid:child.pid,exit:child.status,
        error:child.error?.message,stdout:child.stdout,stderr:child.stderr},null,2));
      assert(!child.error,child.error?.message);
      assert.equal(child.status,0,child.stdout+child.stderr);
      const result=JSON.parse(readFileSync(join(output,'result.json'),'utf8'));
      assert.equal(result.status,'PASS');
      return {receipt:join(output,'result.json'),cases:result.cases,dpi:result.dpi};
    },
  })),
  sources,
  () => files(out),
);
