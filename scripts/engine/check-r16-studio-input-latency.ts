import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { hashFile, runEngineGate } from './evidence.ts';
import { referenceMachine } from './reference-machine.ts';
import contract from '../../docs/design/R16-MEASUREMENT-CONTRACT.json' with { type: 'json' };

const paths = process.argv.slice(2);
assert.equal(paths.length, 2, 'Pass current Player input measurement and Release Runtime build receipts');
const receipts = paths.map(p => {
  const r = JSON.parse(readFileSync(p, 'utf8'));
  assert.equal(r.status, 'PASS'); assert.deepEqual(r.changedInputs, []);
  for (const [name, h] of Object.entries({ ...r.hashes, ...r.artifactHashes })) assert.equal(hashFile(name), h, name);
  return r;
});
const sourcePackage = Object.keys(receipts[0].artifactHashes).find(p => p.endsWith('input-latency.player.json'))!;
assert(sourcePackage);
const source = dirname(sourcePackage);
const rust = verifiedRustRegression();
const base = 'artifacts/engine-functional/r16-studio-input-latency'; mkdirSync(base, { recursive: true });
const out = mkdtempSync(resolve(base, 'run-')), appRoot = join(out, 'app'), buildRoot = join(appRoot, 'dist/electron');
mkdirSync(join(appRoot, 'target/debug'), { recursive: true });
const nativePaths = ['target/release/game-runtime.exe', 'target/release/ai-game-player.exe', 'target/debug/ui-runtime-v2.exe', 'target/debug/kernelctl.exe', 'target/debug/studio-host-clock.exe'];
for (const p of nativePaths) cpSync(p, join(appRoot, 'target/debug', p.split('/').at(-1)!));
for (const name of ['templates', 'schemas', 'third-party', 'assets']) symlinkSync(resolve(name), join(appRoot, name), 'junction');
const all = (dir: string) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => join(e.parentPath, e.name));
const hardware = referenceMachine(); assert.equal(hardware.id, contract.reference.id);
writeFileSync(join(out, 'hardware.json'), JSON.stringify(hardware, null, 2));
const electron = createRequire(import.meta.url)('electron') as string;
const probe = resolve('scripts/engine/r16-studio-input-latency-probe.mjs');
const files = [join(out, 'hardware.json'), ...all(join(appRoot, 'target'))];
async function run(executable: string, args: string[], env: NodeJS.ProcessEnv, destination: string, timeout: number) {
  const child = spawn(executable, args, { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '', stderr = '';
  child.stdout.on('data', value => { stdout += value; }); child.stderr.on('data', value => { stderr += value; });
  const timer = setTimeout(() => child.kill(), timeout);
  const exit = await new Promise<number | null>((yes, no) => { child.once('close', yes); child.once('error', no); }).finally(() => clearTimeout(timer));
  const p = join(destination, 'process.json'); writeFileSync(p, JSON.stringify({ executable, args, exit, stdout, stderr }, null, 2));
  files.push(p); return { exit, stdout, stderr };
}
let built = false;
await runEngineGate('R16', 'r16-game-ui-audio/1', 'studio-input-latency',
  'ACTUAL_COMPLETE_WORKBENCH_THREE_DPR_INPUT_COMPOSED_PIXEL_UPPER_BOUND_NOT_FULL_QUALIFICATION', [{
    id: 'fresh-isolated-ordinary-Workbench-build-current-native-binaries',
    async run() {
      const r = await run(process.execPath, ['scripts/build-electron.mjs'], { ...process.env, AIGAME_STUDIO_BUILD_OUTPUT: buildRoot }, out, 300000);
      assert.equal(r.exit, 0, r.stderr); files.push(...all(buildRoot)); built = true;
      return { buildRoot, nativePaths, currentRust: rust.report };
    },
  }, ...[1, 1.5, 2].flatMap(dpi => [0, 1, 2].map(repetition => ({
    id: 'twenty-ordinary-Workbench-inputs-dpr-' + dpi + '-repetition-' + repetition,
    async run() {
      assert(built);
      const destination = join(out, 'dpi-' + dpi + '-rep-' + repetition); mkdirSync(destination);
      const root = join(destination, 'project'); cpSync(source, root, { recursive: true });
      const config = join(destination, 'config.json'); writeFileSync(config, JSON.stringify({ out: destination, root, appRoot, dpi, repetition,
        processObserver: resolve('scripts/engine/owned-process-tree.py') }, null, 2));
      const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
      for (const key of Object.keys(env)) if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE')) delete env[key];
      const r = await run(electron, [probe, config], env, destination, 90000);
      files.push(...all(destination));
      assert.equal(r.exit, 0, r.stdout + r.stderr + '\n' + readFileSync(join(destination, 'result.json'), 'utf8'));
      const measured = JSON.parse(readFileSync(join(destination, 'result.json'), 'utf8'));
      assert.equal(measured.status, 'PASS'); assert.equal(measured.actions.length, 20); assert.equal(measured.dpi, dpi);
      assert(measured.p95UpperBoundMs <= contract.budgets.inputToComposedPixelP95Ms);
      console.log(JSON.stringify({ dpi, repetition, p95UpperBoundMs: measured.p95UpperBoundMs }));
      return { destination, dpi, repetition, actions: 20, p95UpperBoundMs: measured.p95UpperBoundMs, qualification: 'NOT_RUN' };
    },
  })))], [process.argv[1]!, probe, ...paths, ...Object.keys(receipts[0].hashes), ...Object.keys(receipts[1].hashes),
    ...all('studio'), ...all('schemas'), ...all('templates'), ...all(source), rust.report, ...nativePaths, electron,
    'package-lock.json', 'scripts/build-electron.mjs', 'scripts/mikktspace-bundle-plugin.mjs', 'scripts/copy-installed-authoring-fixtures.mjs',
    'scripts/engine/owned-process-tree.py', 'docs/testing/R16-STUDIO-INPUT-LATENCY.json', 'docs/design/R16-MEASUREMENT-CONTRACT.json'], () => files);
