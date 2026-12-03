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

mkdirSync('artifacts/engine-functional/r16-native-heap-sampling', {

  recursive: true,

});

const out = mkdtempSync(

  resolve('artifacts/engine-functional/r16-native-heap-sampling/run-'),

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

  "import assert from 'node:assert/strict';import {contentTracing} from 'electron';",

);

change(

  `for(let cycle=0;cycle<${inputCycles};cycle++){`,

  `

const traceCommand=(method,params={})=>win.webContents.debugger.sendCommand(method,params);

const heapSampling={mode:'all',samplingRate:65536,stackMode:'native-with-thread-names'};

assert.equal(typeof contentTracing.enableHeapProfiling,'function','NATIVE_HEAP_SAMPLING_UNAVAILABLE');

await contentTracing.enableHeapProfiling(heapSampling);write('heap-sampling',{options:heapSampling,versions:process.versions});

await contentTracing.startRecording({included_categories:['disabled-by-default-memory-infra'],excluded_categories:['*'],recording_mode:'record-until-full'});

const memoryDumps=[];

async function dump(label){

 const result=await traceCommand('Tracing.requestMemoryDump',{deterministic:false,levelOfDetail:'detailed'});

 const geometry=await js('({dpi:devicePixelRatio,width:innerWidth,height:innerHeight,fonts:[...document.fonts].map(f=>({family:f.family,status:f.status})),audio:window.cycleAudio()})');

 const stageHeap=await traceCommand('Runtime.getHeapUsage'),stageDom=await traceCommand('Memory.getDOMCounters');

 memoryDumps.push({label,result,tree:await tree('memory-dump-'+label),metrics:app.getAppMetrics(),geometry,stageHeap,stageDom});write('memory-dumps',memoryDumps);

 assert.equal(result.success,true,'Native memory dump unavailable');

}

async function finishTrace(){

 const path=await contentTracing.stopRecording(out+'/native-memory-trace.json');

 write('trace-result',{status:'COLLECTED',path,memoryDumps,qualification:'NOT_RUN',forcedGc:false,sampling:heapSampling});

}



for(let cycle=0;cycle<${diagnosticCycles};cycle++){`,

);

change(

  "write('cycles',cycles);console.log",

  `write('cycles',cycles);await dump('closed-'+cycle);if(cycle===${diagnosticCycles - 1})await finishTrace();console.log`,

);

if (transferStages) {

  change('await scale(dpi);const openedAt=', "await scale(dpi);if(cycle===1)await dump('cycle1-before-open-after-scale');const openedAt=");

  change('const initial=await read();', "if(cycle===1)await dump('cycle1-ready');const initial=await read();");

  change('previousPixels=pixels;', "previousPixels=pixels;if(cycle===1&&frame===0)await dump('cycle1-first-captured-frame');");

  change('await scale(expectedDpi);}', "await scale(expectedDpi);if(cycle===1)await dump('cycle1-after-DPR-transition-before-capture');}");

}

change(

  "phase:'ui2-workbench-lifecycle'",

  "phase:'native-heap-long-diagnostic'",

);

change(`total:${inputCycles},ticks:`, `total:${diagnosticCycles},ticks:`);

change(

  `same-real-Workbench-parent-${inputCycles}-cycles120-committed-ticks120-composed-captures-live-DPI-transition-and-retirement`,

  `diagnostic-${diagnosticCycles}-cycles-thirty-Chromium-memory-dumps-no-performance-qualification`,

);

change(

  "qualification:'NOT_RUN',scope:'",

  `qualification:'NOT_RUN',scope:'DIAGNOSTIC ONLY: ${diagnosticCycles} cycles and thirty detailed Chromium native sampled heap dumps. Explicit deterministic:false; no forced GC, but tracing can perturb allocation/timing. Not RSS qualification. Inherited workload description below describes the full original runner; only ${diagnosticCycles} cycles executed here. `,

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

    : 'native-heap-long-diagnostic',

  'THIRTY_DUMP_NATIVE_HEAP_SAMPLING_NOT_PERFORMANCE',

  [

    {

      id: `actual-same-build-${diagnosticCycles}-cycles-and-thirty-Chromium-native-memory-dumps`,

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

        const trace = JSON.parse(

          readFileSync(join(out, 'trace-result.json'), 'utf8'),

        );

        assert.equal(trace.status, 'COLLECTED');

        assert.equal(trace.memoryDumps.length, diagnosticCycles);

        const raw = JSON.parse(readFileSync(trace.path, 'utf8')) as {

          traceEvents: Array<{ pid: number; id?: string; args?: { dumps?: { heaps_v2?: { allocators?: Record<string, { sizes?: number[] }> } } } }>;

        };

        const sampled = raw.traceEvents.filter(event => Object.values(

          event.args?.dumps?.heaps_v2?.allocators ?? {},

        ).some(allocator => allocator.sizes?.some(size => size > 0)));

        assert(new Set(sampled.map(event => event.id)).size >= diagnosticCycles,

          'NATIVE_HEAP_SAMPLES_MISSING');

        return {

          output: out,

          specialization,

          compactRuntimeObserver: compactObserver,

          cycles: diagnosticCycles,

          tracePath: trace.path,

          heapSampling: trace.sampling,

          sampledHeapEvents: sampled.length,

          sampledPids: [...new Set(sampled.map(event => event.pid))],

          scope:

            'Native allocator attribution only; no original first-warm baseline replacement or timing/RSS acceptance.',

        };

      },

    },

  ],

  [

    process.argv[1]!,

    sourcePath,

    'docs/testing/R16-NATIVE-HEAP-LONG.json',

    'node_modules/electron/electron.d.ts',

    ...(transferStages ? ['docs/testing/R16-TRANSFER-BUFFER-STAGES.json'] : []),

    ...Object.keys(receipt.hashes),

    ...Object.keys(receipt.artifactHashes),

    electron,

  ],

  () => files,

);

