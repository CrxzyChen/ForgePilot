import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';
import { ownedProcessObserverSource } from './owned-process-observer-source.ts';
import { readObservedCanvasPixels, retireObservedCanvasPixels } from './ui2-canvas-observer.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
const dpi = Number(process.argv[2] ?? 1);
assert([1, 1.5, 2].includes(dpi));
const rust = verifiedRustRegression();
const buildReceiptPath = process.argv[3] ?? 'artifacts/engine-functional/R16/studio-input-latency/run-CGxm0o/result.json';
const buildReceipt = JSON.parse(readFileSync(buildReceiptPath, 'utf8'));
assert.equal(buildReceipt.status,'PASS'); assert.deepEqual(buildReceipt.changedInputs,[]);
for (const [p,h] of Object.entries({...buildReceipt.hashes,...buildReceipt.artifactHashes})) assert.equal(hashFile(p),h,p);
const priorApp = resolve(buildReceipt.cases[0].details.appRoot ??
  (buildReceipt.cases[0].details.receipt ? join(dirname(buildReceipt.cases[0].details.receipt), 'app') :
    'artifacts/engine-functional/r16-studio-input-latency/run-O7JE2A/app'));
assert(Object.keys(buildReceipt.artifactHashes).some(p => resolve(p) === join(priorApp, 'dist/electron/main/main.js')), 'Main build must be bound by supplied receipt');

mkdirSync('artifacts/engine-functional/r16-mixed-workbench-glyph-pressure', {
  recursive: true,
});
const out = mkdtempSync(
  resolve('artifacts/engine-functional/r16-mixed-workbench-glyph-pressure/run-'),
);
const appRoot = join(out, 'app'),
  root = join(out, 'project'),
  buildRoot = join(appRoot, 'dist/electron');
mkdirSync(appRoot, { recursive: true });
const fixtureRoot = resolve('artifacts/engine-functional/r16-studio-input-latency/run-O7JE2A/dpi-1-rep-0/project');
cpSync(fixtureRoot, root, { recursive: true });
const scriptPath=join(root,'scripts/ui-audio.ts');let script=readFileSync(scriptPath,'utf8');
const pressure="for(const event of ctx.inputEvents())if(event.action==='ui:activate'&&Number.isInteger(event.value)&&event.value>=2&&event.value<=3073)ctx.writeField('fixture:row-000','instance:ui','/text',String.fromCodePoint(0x4e00+event.value-2));";
assert(script.includes('ctx.setState('));script=script.replace('ctx.setState(',pressure+'ctx.setState(');writeFileSync(scriptPath,script);
// Isolated development composition: shared read-only installation inputs, no
// copied credentials and no package/install/restart of the user's active app.
for (const name of ['templates', 'schemas', 'third-party', 'assets'])
  symlinkSync(resolve(name), join(appRoot, name), 'junction');
symlinkSync(join(priorApp,'target'),join(appRoot,'target'),'junction');
mkdirSync(join(appRoot,'dist'));symlinkSync(join(priorApp,'dist/electron'),buildRoot,'junction');
const files: string[] = [];
const allFiles = (dir: string) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name));
const inputs = [
  ...allFiles('studio'),
  ...allFiles('schemas'),
  ...allFiles('templates'),
  ...allFiles(root).filter(
    (p) => !p.includes('.aigame\\local') && !p.includes('.aigame/local'),
  ),
  'scripts/build-electron.mjs',
  'scripts/mikktspace-bundle-plugin.mjs',
  'scripts/copy-installed-authoring-fixtures.mjs',
  'scripts/engine/check-r16-mixed-workbench-glyph-pressure.ts',
  'scripts/engine/owned-process-observer-source.ts',
  'scripts/engine/owned-process-tree.py',
  'docs/testing/R16-MIXED-WORKBENCH-GLYPH-PRESSURE.json',
  'scripts/engine/r16-mixed-workbench-glyph-probe.mjs',
  buildReceiptPath,
  ...Object.keys(buildReceipt.hashes),
  ...Object.keys(buildReceipt.artifactHashes),
  'scripts/engine/r16-glyph-canvas-observer.mjs',
  'scripts/engine/ui2-canvas-observer.ts',
  'scripts/engine/evidence.ts',
  'package-lock.json',
  'third-party/ai-game-sans-sc/AIGameSansSC.ttf',
  rust.report,
  ...Object.keys(rust.binaries),
  'target/debug/ui-runtime-v2.exe',
];
const electron = createRequire(import.meta.url)('electron') as string;
inputs.push(electron);
const entry = join(out, 'probe.mjs');
writeFileSync(entry,readFileSync('scripts/engine/r16-mixed-workbench-glyph-probe.mjs','utf8').replace('__CONFIG__',JSON.stringify({out,root,appRoot,dpi})).replace('__OBSERVER__(execFile);',ownedProcessObserverSource(resolve('scripts/engine/owned-process-tree.py'))).replace('__GLYPH_OBSERVER__',JSON.stringify(readFileSync('scripts/engine/r16-glyph-canvas-observer.mjs','utf8'))).replace('__PIXELS__',readObservedCanvasPixels.toString()).replace('__RETIRE_PIXELS__',retireObservedCanvasPixels.toString()));
files.push(entry);
async function processRun(
  executable: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  name: string,
  timeout: number,
) {
  const started = Date.now(),
    child = spawn(executable, args, {
      env,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  let stdout = '',
    stderr = '';
  child.stdout.on('data', (data) => {
    stdout = (stdout + data).slice(-200000);
  });
  child.stderr.on('data', (data) => {
    stderr = (stderr + data).slice(-200000);
  });
  const timer = setTimeout(() => child.kill(), timeout);
  const exit = await new Promise<number | null>((yes, no) => {
    child.on('close', yes);
    child.on('error', no);
  }).finally(() => clearTimeout(timer));
  const path = join(out, name + '.json');
  writeFileSync(
    path,
    JSON.stringify(
      {
        executable,
        args,
        exit,
        stdout,
        stderr,
        elapsedMs: Date.now() - started,
      },
      null,
      2,
    ),
  );
  files.push(path);
  return { exit, stdout, stderr };
}
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'mixed-workbench-glyph-pressure-dpi-' + dpi,
  'CURRENT_MIXED_UI200_AUDIO32_GLYPH_PRESSURE_NOT_PERFORMANCE_QUALIFICATION',
  [
    {
      id: 'verified-current-build-and-real-mixed-Workbench-glyph-pressure',
      async run() {
        assert(existsSync(join(buildRoot,'main/main.js')));
        files.push(...allFiles(buildRoot));
        const syntax = await processRun(process.execPath, ['--check',entry], process.env, 'probe-syntax', 10000);
        assert.equal(syntax.exit,0,syntax.stderr);
        const env = { ...process.env };
        delete env.ELECTRON_RUN_AS_NODE;
        for (const key of Object.keys(env))
          if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE'))
            delete env[key];
        const ran = await processRun(electron, [entry], env, 'process', 600000);
        files.push(...readdirSync(out).filter(n=>/[.](json|png)$/.test(n)).map(n=>join(out,n)));
        assert(
          existsSync(join(out, 'result.json')),
          JSON.stringify(ran),
        );
        const result = JSON.parse(
          readFileSync(join(out, 'result.json'), 'utf8'),
        );
        assert.equal(ran.exit, 0, JSON.stringify(result));
        assert.equal(result.status, 'PASS');
        assert.equal(result.cases.length, 4);
        assert(
          result.cases.every((c: { status: string }) => c.status === 'PASS'),
        );
        assert.equal(result.errors.length, 0);
        assert.equal(
          (result.consoleErrors??[]).filter((e: { level: number }) => e.level >= 3)
            .length,
          0,
        );
        return {
          receipt: join(out, 'result.json'),
          cases: 4,
          fullWorkbench: true,
          buildReceipt: buildReceiptPath,
        };
      },
    },
  ],
  [...new Set(inputs)],
  () => files,
);
