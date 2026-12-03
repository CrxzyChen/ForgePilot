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
import { reconstructLifecycleRecords } from './lifecycle-record-writes.ts';

// Separate attribution only: tracing may affect process memory and scheduling.
// Keep actual product/frame/lifetime behavior but never reuse diagnostic RSS.
const sourcePath = process.argv[2];
const compactObserver = false;
const transferStages = false;
const diagnosticCycles = 30;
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
mkdirSync('artifacts/engine-functional/r16-natural-idle-residency', {
  recursive: true,
});
const out = mkdtempSync(
  resolve('artifacts/engine-functional/r16-natural-idle-residency/run-'),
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
  "import assert from 'node:assert/strict';",
  "import assert from 'node:assert/strict';import {appendFileSync} from 'node:fs';",
);
change(
  `for(let cycle=0;cycle<${inputCycles};cycle++){`,
  `
const traceCommand=(method,params={})=>win.webContents.debugger.sendCommand(method,params);
await traceCommand('Tracing.start',{categories:'-*,disabled-by-default-memory-infra',transferMode:'ReturnAsStream',streamFormat:'json'});
const memoryDumps=[];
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
  "write('cycle-'+cycle,sample);console.log",
  `write('cycle-'+cycle,sample);if(cycle===2||cycle===29)await dump('closed-'+cycle);if(cycle===${diagnosticCycles - 1}){
 const idleStart=performance.now(),idleObservations=[];
 console.log(JSON.stringify({phase:'natural-idle-start',cycles:cycle+1,requestedSeconds:[30,120]}));
 for(const seconds of [30,120]){
  await new Promise(r=>setTimeout(r,Math.max(0,idleStart+seconds*1000-performance.now())));
  const state=await js('({gameUI:!!document.querySelector("[data-game-ui]"),runtime:window.lifecycleRuntime,audio:window.cycleAudio(),dpi:devicePixelRatio})');
  assert.equal(state.gameUI,false);assert.equal(state.audio.contexts.length,0);assert.equal(state.audio.liveCursors,0);assert.equal(state.audio.starts,audioClosed.starts);assert.equal(state.audio.decodes,audioClosed.decodes);assert.equal(state.dpi,1);assert.notEqual(state.runtime?.status,'running');assert.equal(resourceRequests,audioReady.resourceRequests);
  const elapsedMs=performance.now()-idleStart;assert(elapsedMs>=seconds*1000-1);
  idleObservations.push({seconds,elapsedMs,state,main:process.memoryUsage()});write('idle-observations',idleObservations);
  await dump('idle-'+seconds);console.log(JSON.stringify({phase:'natural-idle-observation',seconds,elapsedMs}));
 }
 await finishTrace();
}console.log`,
);
if (transferStages) {
  change('await scale(dpi);const openedAt=', "await scale(dpi);if(cycle===1)await dump('cycle1-before-open-after-scale');const openedAt=");
  change('const initial=await read();', "if(cycle===1)await dump('cycle1-ready');const initial=await read();");
  change('previousPixels=pixels;', "previousPixels=pixels;if(cycle===1&&frame===0)await dump('cycle1-first-captured-frame');");
  change('await scale(expectedDpi);}', "await scale(expectedDpi);if(cycle===1)await dump('cycle1-after-DPR-transition-before-capture');}");
}
change(
  "phase:'ui2-workbench-lifecycle'",
  "phase:'full-state-relay-native-memory-diagnostic'",
);
change(`total:${inputCycles},ticks:`, `total:${diagnosticCycles},ticks:`);
change(
  `same-real-Workbench-parent-${inputCycles}-cycles120-committed-ticks120-composed-captures-live-DPI-transition-and-retirement`,
  `diagnostic-${diagnosticCycles}-cycles-natural-idle-dumps-no-performance-qualification`,
);
change(
  "qualification:'NOT_RUN',scope:'",
  `qualification:'NOT_RUN',scope:'DIAGNOSTIC ONLY: ${diagnosticCycles} cycles followed by passive30s/120s idle and four detailed Chromium native memory dumps. Explicit deterministic:false; no forced GC, but tracing can perturb allocation/timing. Not RSS qualification. Inherited workload description below describes the full original runner; only ${diagnosticCycles} cycles executed here. `,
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
    : 'natural-idle-native-residency-diagnostic',
  'NATURAL_IDLE_ALLOCATOR_RETIREMENT_NOT_PERFORMANCE',
  [
    {
      id: `actual-same-build-${diagnosticCycles}-cycles-and-two-natural-idle-boundaries`,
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
        reconstructLifecycleRecords(out);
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
        assert.deepEqual(trace.memoryDumps.map((d: {label: string}) => d.label), ['closed-2', 'closed-29', 'idle-30', 'idle-120']);
        return {
          output: out,
          specialization,
          compactRuntimeObserver: compactObserver,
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
    'docs/testing/R16-NATURAL-IDLE-RESIDENCY.json',
    'scripts/engine/lifecycle-record-writes.ts',
    ...(transferStages ? ['docs/testing/R16-TRANSFER-BUFFER-STAGES.json'] : []),
    ...Object.keys(receipt.hashes),
    ...Object.keys(receipt.artifactHashes),
    electron,
  ],
  () => files,
);
