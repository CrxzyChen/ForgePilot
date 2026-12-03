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
import { join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';
import { ownedProcessObserverSource } from './owned-process-observer-source.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
const dpi = Number(process.argv[2] ?? 1);
assert([1, 1.5, 2].includes(dpi));
const rust = verifiedRustRegression();
const buildReceiptPath = process.argv[3] ?? 'artifacts/engine-functional/R16/studio-input-latency/run-CGxm0o/result.json';
const buildReceipt = JSON.parse(readFileSync(buildReceiptPath, 'utf8'));
assert.equal(buildReceipt.status,'PASS'); assert.deepEqual(buildReceipt.changedInputs,[]);
for (const [p,h] of Object.entries({...buildReceipt.hashes,...buildReceipt.artifactHashes})) assert.equal(hashFile(p),h,p);
const priorApp = resolve(buildReceipt.cases[0].details.appRoot ?? 'artifacts/engine-functional/r16-studio-input-latency/run-O7JE2A/app');

mkdirSync('artifacts/engine-functional/r16-mixed-workbench-input-trace', {
  recursive: true,
});
const out = mkdtempSync(
  resolve('artifacts/engine-functional/r16-mixed-workbench-input-trace/run-'),
);
const appRoot = join(out, 'app'),
  root = join(out, 'project'),
  buildRoot = join(appRoot, 'dist/electron');
mkdirSync(appRoot, { recursive: true });
const fixtureRoot = resolve('artifacts/engine-functional/r16-studio-input-latency/run-O7JE2A/dpi-1-rep-0/project');
cpSync(fixtureRoot, root, { recursive: true });
const manifestPath=join(root,'scripts/runtime.json'),manifest=JSON.parse(readFileSync(manifestPath,'utf8'));
const actionsPath=join(root,'input/actions.json'),actions=JSON.parse(readFileSync(actionsPath,'utf8'));
for(const key of ['H','J','K','L']){manifest.input_actions['control:'+key]='number';actions.actions.push({id:'control:'+key,bindings:['Key'+key]});}
manifest.input_actions['game:key']='number';actions.actions.push({id:'game:key',bindings:['KeyA']});
writeFileSync(manifestPath,JSON.stringify(manifest,null,2));writeFileSync(actionsPath,JSON.stringify(actions,null,2));
const scriptPath=join(root,'scripts/ui-audio.ts');let script=readFileSync(scriptPath,'utf8');
const control="for(const event of ctx.inputEvents()){if(event.value!==1)continue;const values={H:['visible',false],J:['visible',true],K:['enabled',false],L:['enabled',true]} as const;const key=event.action.slice(8) as keyof typeof values;if(event.action.startsWith('control:')&&values[key])ctx.writeField('fixture:row-000','instance:ui','/'+values[key][0],values[key][1]);if(event.action.startsWith('game:')){const old=String(ctx.readField('fixture:row-001','instance:ui','/text'));ctx.writeField('fixture:row-001','instance:ui','/text','游戏'+((Number(old.slice(2))||0)+1));}}";
assert(script.includes('ctx.setState('));script=script.replace('ctx.setState(',control+'ctx.setState(');writeFileSync(scriptPath,script);
const scenePath=join(root,'scenes/main.game.json'),scene=JSON.parse(readFileSync(scenePath,'utf8'));
scene.objects.find((o:{id:string})=>o.id==='fixture:row-001').components.find((c:{type:string})=>c.type==='ui:state').data.text='游戏0';writeFileSync(scenePath,JSON.stringify(scene,null,2));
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
  'scripts/engine/check-r16-mixed-workbench-input-trace.ts',
  'scripts/engine/owned-process-observer-source.ts',
  'scripts/engine/owned-process-tree.py',
  'docs/testing/R16-MIXED-WORKBENCH-INPUT-TRACE.json',
  'scripts/engine/r16-mixed-workbench-input-probe.mjs',
  buildReceiptPath,
  ...Object.keys(buildReceipt.hashes),
  ...Object.keys(buildReceipt.artifactHashes),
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
writeFileSync(entry,readFileSync('scripts/engine/r16-mixed-workbench-input-probe.mjs','utf8').replace('__CONFIG__',JSON.stringify({out,root,appRoot,dpi})).replace('__OBSERVER__(execFile);',ownedProcessObserverSource(resolve('scripts/engine/owned-process-tree.py'))));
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
  'mixed-workbench-input-trace-dpi-' + dpi,
  'CURRENT_MIXED_UI200_AUDIO32_INPUT_TRACE_NOT_PERFORMANCE_QUALIFICATION',
  [
    {
      id: 'verified-current-build-and-real-mixed-Workbench-input-trace',
      async run() {
        assert(existsSync(join(buildRoot,'main/main.js')));
        files.push(...allFiles(buildRoot));
        const env = { ...process.env };
        delete env.ELECTRON_RUN_AS_NODE;
        for (const key of Object.keys(env))
          if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE'))
            delete env[key];
        const ran = await processRun(electron, [entry], env, 'process', 120000);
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
        assert.equal(result.cases.length, 9);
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
          cases: 9,
          fullWorkbench: true,
          buildReceipt: buildReceiptPath,
        };
      },
    },
  ],
  [...new Set(inputs)],
  () => files,
);
