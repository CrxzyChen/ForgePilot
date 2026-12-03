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
const diagnosticCycles = 3;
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
mkdirSync('artifacts/engine-functional/r16-compositor-pool-policy', {
  recursive: true,
});
const out = mkdtempSync(
  resolve('artifacts/engine-functional/r16-compositor-pool-policy/run-'),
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
assert.equal(inputCycles,30,'Use the current complete long-run source');
function change(from: string, to: string) {
  assert(probe.includes(from), 'Frozen probe anchor changed: ' + from);
  probe = probe.replace(from, () => to);
}
change('let win,started=false;', `app.commandLine.appendSwitch('js-flags','--max-semi-space-size=4');app.commandLine.appendSwitch('force-gpu-mem-available-mb','128');writeFileSync(out+'/requested-policy.json',JSON.stringify({jsFlags:app.commandLine.getSwitchValue('js-flags'),compositorBudgetMiB:app.commandLine.getSwitchValue('force-gpu-mem-available-mb'),versions:process.versions}));let win,started=false;`);
change(JSON.stringify(prior), JSON.stringify(out));
change(JSON.stringify(join(prior, 'project')), JSON.stringify(root));
change(JSON.stringify(join(prior, 'app')), JSON.stringify(appRoot));
change(
  "import assert from 'node:assert/strict';",
  "import assert from 'node:assert/strict';import {appendFileSync} from 'node:fs';",
);
change(
  `for(let cycle=0;cycle<${inputCycles};cycle++){`,
  `
const traceCommand=(method,params={})=>win.webContents.debugger.sendCommand(method,params);
await traceCommand('Tracing.start',{categories:'-*,disabled-by-default-memory-infra',transferMode:'ReturnAsStream',streamFormat:'json'});
const memoryDumps=[],preciseClosed=[];
async function dump(label){
 const result=await traceCommand('Tracing.requestMemoryDump',{deterministic:false,levelOfDetail:'detailed'});
 const geometry=await js('({dpi:devicePixelRatio,width:innerWidth,height:innerHeight,fonts:[...document.fonts].map(f=>({family:f.family,status:f.status})),audio:window.cycleAudio()})');
 const stageHeap=await traceCommand('Runtime.getHeapUsage'),stageDom=await traceCommand('Memory.getDOMCounters');
 memoryDumps.push({label,result,tree:await tree('memory-dump-'+label),metrics:app.getAppMetrics(),geometry,stageHeap,stageDom});write('memory-dumps',memoryDumps);
 assert.equal(result.success,true,'Native memory dump unavailable');
}
async function finishTrace(){
 let listener;
 const completed=new Promise((yes,no)=>{const timer=setTimeout(()=>no(Error('TRACE_COMPLETION_TIMEOUT')),15000);listener=(_event,method,params)=>{if(method==='Tracing.tracingComplete'){clearTimeout(timer);yes(params);}};win.webContents.debugger.on('message',listener);});
 try{await traceCommand('Tracing.end');const result=await completed;assert(result.stream&&!result.dataLossOccurred,'Trace missing or truncated');const path=out+'/native-memory-trace.json';writeFileSync(path,'');let bytes=0;
 try{for(;;){const part=await traceCommand('IO.read',{handle:result.stream,size:1048576});const data=Buffer.from(part.data,part.base64Encoded?'base64':'utf8');bytes+=data.length;assert(bytes<=128*1024*1024,'TRACE_SIZE_LIMIT');appendFileSync(path,data);if(part.eof)break;}}finally{await traceCommand('IO.close',{handle:result.stream});}
 write('trace-result',{status:'COLLECTED',bytes,memoryDumps,qualification:'NOT_RUN',forcedGc:false});
 }finally{win.webContents.debugger.off('message',listener);}
}
for(let cycle=0;cycle<${diagnosticCycles};cycle++){`,
);
change(
  "write('cycles',cycles);console.log",
  `write('cycles',cycles);preciseClosed.push({cycle,heap:await traceCommand('Runtime.getHeapUsage'),dom:await traceCommand('Memory.getDOMCounters')});write('precise-closed',preciseClosed);if([0,1,2].includes(cycle))await dump('closed-'+cycle);if(cycle===${diagnosticCycles - 1})await finishTrace();console.log`,
);
change(
  "phase:'ui2-workbench-lifecycle'",
  "phase:'ui-audio-native-memory-diagnostic'",
);
change(`total:${inputCycles},ticks:`, `total:${diagnosticCycles},ticks:`);
change(
  `same-real-Workbench-parent-${inputCycles}-cycles120-committed-ticks120-composed-captures-live-DPI-transition-and-retirement`,
  `diagnostic-${diagnosticCycles}-cycles-three-Chromium-memory-dumps-no-performance-qualification`,
);
change(
  "qualification:'NOT_RUN',scope:'",
  `qualification:'NOT_RUN',scope:'DIAGNOSTIC ONLY: ${diagnosticCycles} cycles and three detailed Chromium native memory dumps. Explicit deterministic:false; no forced GC, but tracing can perturb allocation/timing. Not RSS qualification. Inherited workload description below describes the full original runner; only ${diagnosticCycles} cycles executed here. `,
);
const entry = join(out, 'probe.mjs');
writeFileSync(entry, probe);
const syntax = spawnSync(process.execPath, ['--check', entry], { encoding: 'utf8', windowsHide: true });
writeFileSync(join(out, 'syntax-check.json'), JSON.stringify({ status: syntax.status, stdout: syntax.stdout, stderr: syntax.stderr }));
assert.equal(syntax.status, 0, syntax.stderr);
const electron = createRequire(import.meta.url)('electron') as string,
  files = [entry];
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'compositor-pool-policy-128',
  'COMPOSITOR_POOL_POLICY_NOT_ADOPTED',
  [
    {
      id: `actual-same-build-${diagnosticCycles}-cycles-and-three-Chromium-native-memory-dumps`,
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
        const timer = setTimeout(() => child.kill(), 180000);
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
        const trace = JSON.parse(
          readFileSync(join(out, 'trace-result.json'), 'utf8'),
        );
        assert.equal(trace.status, 'COLLECTED');
        const policy=JSON.parse(readFileSync(join(out,'requested-policy.json'),'utf8'));assert.equal(policy.jsFlags,'--max-semi-space-size=4');assert.equal(policy.compositorBudgetMiB,'128');
        assert.equal(trace.memoryDumps.length, 3);
        assert.deepEqual(trace.memoryDumps.map((d: {label: string})=>d.label),['closed-0','closed-1','closed-2']);
        const precise=JSON.parse(readFileSync(join(out,'precise-closed.json'),'utf8'));
        assert.equal(precise.length,3);
        for(const [i,p] of precise.entries()){assert.equal(p.cycle,i);for(const k of ['usedSize','totalSize','embedderHeapUsedSize','backingStorageSize'])assert(Number.isFinite(p.heap[k])&&p.heap[k]>=0);for(const k of ['nodes','documents','jsEventListeners'])assert(Number.isSafeInteger(p.dom[k])&&p.dom[k]>=0);}
        return {
          output: out,
          preciseClosedSamples: 3,
          cycles: diagnosticCycles,
          traceBytes: trace.bytes,
          scope:
            'Native allocator attribution only; no original first-warm baseline replacement or timing/RSS acceptance.',
        };
      },
    },
  ],
  [
    process.argv[1]!,
    sourcePath,
    'docs/testing/R16-COMPOSITOR-POOL-POLICY.json',
    ...Object.keys(receipt.hashes),
    ...Object.keys(receipt.artifactHashes),
    electron,
  ],
  () => files,
);
