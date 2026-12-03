import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';

// Separate attribution only: tracing may affect process memory and scheduling.
// Keep actual product/frame/lifetime behavior but never reuse diagnostic RSS.
const sourcePath = process.argv[2];
const compactObserver = false;
const transferStages = false;
const diagnosticCycles = 6;
assert(sourcePath, 'Pass current completed mixed lifecycle receipt');
const receipt = JSON.parse(readFileSync(sourcePath, 'utf8'));
assert.equal(receipt.cases[0].status, 'PASS');
assert.deepEqual(receipt.changedInputs, []);
for (const [p, h] of Object.entries({
  ...receipt.hashes,
  ...receipt.artifactHashes,
}))
  assert.equal(hashFile(p), h, p);
const prior = dirname(receipt.cases[0].details.receipt);
mkdirSync('artifacts/engine-functional/r16-working-set-regions', {
  recursive: true,
});
const out = mkdtempSync(
  resolve('artifacts/engine-functional/r16-working-set-regions/run-'),
);
const root = join(out, 'project'),
  appRoot = join(out, 'app');
cpSync(join(prior, 'project'), root, { recursive: true });
mkdirSync(join(appRoot, 'dist'), { recursive: true });
for (const name of ['target', 'templates', 'schemas', 'third-party', 'assets'])
  symlinkSync(resolve(name), join(appRoot, name), 'junction');
symlinkSync(
  join(prior, 'app/dist/electron'),
  join(appRoot, 'dist/electron'),
  'junction',
);
let probe = readFileSync(join(prior, 'probe.mjs'), 'utf8');
const cycleMatch = probe.match(/for\(let cycle=0;cycle<(6|30);cycle\+\+\)\{/g);
assert.equal(cycleMatch?.length, 1, 'Expected one original six/thirty-cycle loop');
const inputCycles = cycleMatch![0]!.includes('<30;') ? 30 : 6;
assert.equal(inputCycles,30);
const originalProbe = probe;
const edits: Array<{before:string;after:string}> = [];
function change(from: string, to: string) {
  assert.equal(probe.split(from).length,2,'Frozen probe anchor changed: '+from);
  edits.push({before:from,after:to});
  probe = probe.replace(from, () => to);
}
if (compactObserver) {
  change(
    'window.aiGameStudio.workspace.onRuntimeState(s=>{window.lifecycleRuntime=',
    'window.aiGameStudio.workspace.onRuntimePublication(p=>{const s=p.runtime;window.lifecycleRuntime=',
  );
}
change(JSON.stringify(prior), JSON.stringify(out));
change(JSON.stringify(join(prior, 'project')), JSON.stringify(root));
change(JSON.stringify(join(prior, 'app')), JSON.stringify(appRoot));
change(
  `for(let cycle=0;cycle<${inputCycles};cycle++){`,
  `
const workingSets=[];
async function observeWorkingSet(cycle){
 const before=performance.now();const folder=out+'/working-set-'+cycle;
 const observed=await new Promise((yes,no)=>execFile('python',['-X','utf8',${JSON.stringify(resolve('scripts/engine/owned-working-set.py'))},String(process.pid),initialTree.rootBirth,folder],{windowsHide:true,encoding:'utf8',timeout:30000},(error,stdout,stderr)=>error?no(Error(String(error)+' '+stderr)):yes(JSON.parse(stdout))));
 assert.equal(observed.status,'MEASURED');
 const geometry=await js('({dpi:devicePixelRatio,width:innerWidth,height:innerHeight})');
 workingSets.push({cycle,beforeMs:before,afterMs:performance.now(),observed,geometry,metrics:app.getAppMetrics()});write('working-set-observations',workingSets);
}
for(let cycle=0;cycle<${diagnosticCycles};cycle++){`,
);
change(
  "write('cycles',cycles);console.log",
  `write('cycles',cycles);await observeWorkingSet(cycle);console.log`,
);

change(
  "phase:'ui2-workbench-lifecycle'",
  "phase:'working-set-regions-diagnostic'",
);
change(`total:${inputCycles},ticks:`, `total:${diagnosticCycles},ticks:`);
change(
  `same-real-Workbench-parent-${inputCycles}-cycles120-committed-ticks120-composed-captures-live-DPI-transition-and-retirement`,
  `diagnostic-${diagnosticCycles}-cycles-working-set-region-metadata-no-performance-qualification`,
);
change(
  "qualification:'NOT_RUN',scope:'",
  `qualification:'NOT_RUN',scope:'DIAGNOSTIC ONLY: ${diagnosticCycles} cycles and six metadata-only Windows working-set observations. No forced GC or page-content reads; sequential metadata queries can perturb timing and are not atomic. Not RSS qualification. Inherited workload description below describes the full original runner; only ${diagnosticCycles} cycles executed here. `,
);
const entry = join(out, 'probe.mjs');
writeFileSync(entry, probe);
const syntax = spawnSync(process.execPath, ['--check', entry], { encoding: 'utf8', windowsHide: true });
writeFileSync(join(out, 'syntax-check.json'), JSON.stringify({ status: syntax.status, stdout: syntax.stdout, stderr: syntax.stderr }));
assert.equal(syntax.status, 0, syntax.stderr);
const specialization=join(out,'specialization.json');writeFileSync(specialization,JSON.stringify({source:sourcePath,original:join(prior,'probe.mjs'),originalSha256:hashFile(join(prior,'probe.mjs')),candidate:entry,candidateSha256:hashFile(entry),edits,productChange:false},null,2));
assert.equal(originalProbe,readFileSync(join(prior,'probe.mjs'),'utf8'));
const electron = createRequire(import.meta.url)('electron') as string,
  files = [entry];
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  transferStages ? 'transfer-buffer-stages' : compactObserver
    ? 'ui-audio-native-memory-compact-observer'
    : 'working-set-regions-diagnostic',
  'SIX_WORKING_SET_REGION_OBSERVATIONS_NOT_PERFORMANCE',
  [
    {
      id: `actual-same-build-${diagnosticCycles}-cycles-and-six-working-set-observations`,
      async run() {
        const env = { ...process.env };
        delete env.ELECTRON_RUN_AS_NODE;
        for (const key of Object.keys(env))
          if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE'))
            delete env[key];
        const child = spawn(electron, [entry], {
          env,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        let stdout = '',
          stderr = '';
        child.stdout.on('data', (b) => {
          stdout = (stdout + b).slice(-200000);
          process.stdout.write(b);
        });
        child.stderr.on('data', (b) => (stderr = (stderr + b).slice(-200000)));
        const timer = setTimeout(() => child.kill(), 900000);
        const exit = await new Promise<number | null>((yes, no) => {
          child.on('close', yes);
          child.on('error', no);
        }).finally(() => clearTimeout(timer));
        writeFileSync(
          join(out, 'process.json'),
          JSON.stringify({ exit, stdout, stderr }, null, 2),
        );
        files.push(
          ...readdirSync(out)
            .filter((n) => /[.](json|png)$/.test(n))
            .map((n) => join(out, n)),
        );
        const result = JSON.parse(
          readFileSync(join(out, 'workbench-result.json'), 'utf8'),
        );
        assert.equal(exit, 0, JSON.stringify(result));
        assert.equal(result.status, 'PASS');
        assert.equal(result.cycles, diagnosticCycles);
        const observations = JSON.parse(readFileSync(join(out, 'working-set-observations.json'), 'utf8')) as Array<{observed: {result: string}}>;
        assert.equal(observations.length, diagnosticCycles);
        for (const observation of observations) {
          const folder = dirname(observation.observed.result);
          files.push(...readdirSync(folder).map(name => join(folder, name)));
          const details = JSON.parse(readFileSync(observation.observed.result, 'utf8'));
          assert.equal(details.status, 'MEASURED');
          assert(details.processes.length >= 3);
        }
        return {
          output: out,
          specialization,
          compactRuntimeObserver: compactObserver,
          cycles: diagnosticCycles,
          observations: observations.length,
          scope:
            'Windows page/region attribution only; no original first-warm baseline replacement or timing/RSS acceptance.',
        };
      },
    },
  ],
  [
    process.argv[1]!,
    sourcePath,
    'docs/testing/R16-WORKING-SET-REGIONS.json',
    'scripts/engine/owned-working-set.py',
    'scripts/engine/owned-process-tree.py',
    ...(transferStages ? ['docs/testing/R16-TRANSFER-BUFFER-STAGES.json'] : []),
    ...Object.keys(receipt.hashes),
    ...Object.keys(receipt.artifactHashes),
    electron,
  ],
  () => files,
);
