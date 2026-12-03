import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { createAudio2PublicFixture } from './audio2-public-fixture.ts';
import { createNativePlayerPackagePreparer } from '../../studio/workspace/player-build-service.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { hashFile, runEngineGate } from './evidence.ts';
import { referenceMachine } from './reference-machine.ts';
import contract from '../../docs/design/R16-MEASUREMENT-CONTRACT.json' with { type: 'json' };

const buildPath = process.argv[2]; assert(buildPath, 'Pass current Release Player build receipt');
const receipt = JSON.parse(readFileSync(buildPath, 'utf8'));
assert.equal(receipt.status, 'PASS'); assert.deepEqual(receipt.changedInputs, []);
const bound = { ...receipt.hashes, ...receipt.artifactHashes } as Record<string, string>;
for (const [p, h] of Object.entries(bound)) assert.equal(hashFile(p), h, p);
const base = 'artifacts/engine-functional/r16-player-input-latency-dpi200'; mkdirSync(base, { recursive: true });
const out = mkdtempSync(resolve(base, 'run-'));
const f = createAudio2PublicFixture(join(out, 'fixture'), 'mixed');
const sourcePath = join(f.root, 'scripts/ui-audio.ts');
const source = readFileSync(sourcePath, 'utf8');
const old = " if(ctx.tick%60===0)ctx.writeField('fixture:row-000','instance:ui','/text','当前 Tick '+ctx.tick);";
assert.equal(source.split(old).length, 2);
writeFileSync(sourcePath, source.replace(old, `
 if(ctx.tick===0)ctx.writeField('fixture:row-000','instance:ui','/text','触发0');
 for(const event of ctx.inputEvents())if(event.action==='ui:activate'&&event.value===1){
 const old=String(ctx.readField('fixture:row-000','instance:ui','/text'));
 ctx.writeField('fixture:row-000','instance:ui','/text','触发'+((Number(old.slice(2))||0)+1));
 }`));
const actions = { 'ui:activate': 'F10', 'game:enter': 'Enter', 'game:space': 'Space', 'game:click': 'Mouse0' };
const manifestPath = join(f.root, 'scripts/runtime.json'); const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
manifest.input_actions = Object.fromEntries(Object.keys(actions).map(id => [id, 'number']));
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
writeFileSync(join(f.root, 'input/actions.json'), JSON.stringify({ version: 'input-actions/1',
  actions: Object.entries(actions).map(([id, binding]) => ({ id, bindings: [binding] })) }, null, 2));
assert.equal(f.document.nodes.filter(n => n.parent === 'list').length, 200); assert.equal(f.audio.voices.length, 32);
for (const resource of contract.fixture.resources) assert.equal(hashFile(join(f.root, resource.projectPath)), resource.sourceHash);
const binary = resolve('target/release/ai-game-player.exe');
const program = createNativePlayerPackagePreparer({ imageInspectorExecutable: binary,
  uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') })(f.root,
  { id: 'fixture:r16-input-latency', name: 'R16 Player UI Input', version: '1' }, manifest.scene, 'functional-r16');
assert.equal(program.payload.runtime.native.version, 'native-player/15');
const packagePath = join(f.root, 'input-latency.player.json'); writeFileSync(packagePath, JSON.stringify(program.payload));
const hardware = referenceMachine(); assert.equal(hardware.id, contract.reference.id);
writeFileSync(join(out, 'hardware.json'), JSON.stringify(hardware, null, 2));
const allFiles = (p: string) => readdirSync(p, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => join(e.parentPath, e.name));
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm',
  packages: 'external', write: false, metafile: true, logLevel: 'silent' });
await runEngineGate('R16', 'r16-game-ui-audio/1', 'player-input-latency-dpi200',
  'ACTUAL_CURRENT_DPI_RELEASE_POSTED_INPUT_COMPOSED_PIXEL_UPPER_BOUND_NOT_FULL_QUALIFICATION',
  [0, 1, 2].map(repetition => ({ id: 'twenty-accepted-inputs-current-dpi-repetition-' + repetition,
    run() {
      const destination = join(out, 'repetition-' + repetition); mkdirSync(destination);
      const args = ['-X', 'utf8', resolve('scripts/engine/measure-r16-player-input-latency-dpi200.py'), binary, packagePath, destination];
      const result = spawnSync('python', args, { encoding: 'utf8', windowsHide: true, timeout: 90000, maxBuffer: 2 * 1024 * 1024 });
      writeFileSync(join(destination, 'process.json'), JSON.stringify({ command: ['python', ...args], exit: result.status,
        error: result.error?.message, stdout: result.stdout, stderr: result.stderr }, null, 2));
      assert(!result.error, result.error?.message); assert.equal(result.status, 0, result.stdout + result.stderr);
      const measured = JSON.parse(readFileSync(join(destination, 'result.json'), 'utf8'));
      assert.equal(measured.dpi, 2); assert.equal(measured.status, 'PASS'); assert.equal(measured.actions.length, 20);
      assert(measured.p95UpperBoundMs <= contract.budgets.inputToComposedPixelP95Ms);
      console.log(JSON.stringify({ repetition, dpi: measured.dpi, p95UpperBoundMs: measured.p95UpperBoundMs }));
      return { repetition, destination, dpi: measured.dpi, actions: 20, p95UpperBoundMs: measured.p95UpperBoundMs,
        qualification: 'NOT_RUN', scope: measured.scope };
    },
  })), [process.argv[1]!, buildPath, ...Object.keys(bound), ...Object.keys(deps.metafile!.inputs), ...nativeRuntimeEvidenceSources(),
    ...allFiles(f.root), 'scripts/engine/measure-r16-player-input-latency.py', 'docs/testing/R16-PLAYER-INPUT-LATENCY.json', 'docs/testing/R16-PLAYER-INPUT-LATENCY-DPI200.json',
    'scripts/engine/measure-r16-player-input-latency-dpi200.py', 'scripts/engine/check-r16-mixed-player-dpi150-input-window.py', 'scripts/engine/check-r16-mixed-player-dpi200-input-window.py', 'scripts/engine/check-r16-player-input-latency.ts',
    'docs/design/R16-MEASUREMENT-CONTRACT.json', 'third-party/ai-game-sans-sc/AIGameSansSC.ttf'], () => allFiles(out));
