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
import { join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';
import { ownedProcessObserverSource } from './owned-process-observer-source.ts';

// Separate attribution only: tracing may affect process memory and scheduling.
// Keep actual product/frame/lifetime behavior but never reuse diagnostic RSS.
const sourcePath = process.argv[2];
const mode = 'baseline';
assert(sourcePath, 'Pass source lifecycle receipt');
const receipt = JSON.parse(readFileSync(sourcePath, 'utf8'));
assert.deepEqual(receipt.changedInputs, []);
const prior = resolve('artifacts/engine-functional/r16-ui-audio-workbench-lifecycle/run-vM9BYV');
assert.equal(JSON.parse(readFileSync(join(prior, 'build.json'), 'utf8')).exit, 0);
assert.equal(receipt.status, 'FAIL');
const snapshots: Record<string, string> = {
  'scripts/engine/check-r16-ui-audio-workbench-lifecycle.ts': join(prior, 'runner-before-recorded-observations.ts'),
  'docs/testing/R16-UI-AUDIO-CYCLE-MEASUREMENT.json': join(prior, 'contract-before-recorded-observations.json'),
};
const verifiedInputs: string[] = [];
for (const [p, h] of Object.entries({ ...receipt.hashes, ...receipt.artifactHashes })) {
  const path = snapshots[p] ?? p;
  assert.equal(hashFile(path), h, p); verifiedInputs.push(path);
}
assert(verifiedInputs.some(p => p === join(prior, 'probe.mjs')));
mkdirSync('artifacts/engine-functional/r16-closed-window-geometry', {
  recursive: true,
});
const out = mkdtempSync(
  resolve('artifacts/engine-functional/r16-closed-window-geometry/run-'),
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
function change(from: string, to: string) {
  assert(probe.includes(from), 'Frozen probe anchor changed: ' + from);
  probe = probe.replace(from, to);
}
const oldTree = probe.slice(probe.indexOf('const tree=async()=>'), probe.indexOf('const initialTree=await tree();'));
assert(oldTree.startsWith('const tree=async()=>') && oldTree.endsWith('let rootBirth;'));
change(oldTree, ownedProcessObserverSource(resolve('scripts/engine/owned-process-tree.py')));
change('const initialTree=await tree();', "const initialTree=await tree('initial');");
change('beforeCloseTree=await tree()', "beforeCloseTree=await tree('before-close-'+cycle)");
change('afterCloseTree=await tree()', "afterCloseTree=await tree('after-close-'+cycle)");
const canvasSetup = `(()=>{
 const mode=${JSON.stringify(mode)}, records={mode,glyphs:{calls:0,requested:0,attributes:{}},surface:{calls:0,requested:0,attributes:{}}};
 function wrap(proto,kind){const original=proto.getContext;proto.getContext=function(type,options,...rest){
  if(type!=='2d'||(kind==='surface'&&!this.classList.contains('native-ui2-pixels')))return original.call(this,type,options,...rest);
  const record=records[kind],request=mode===kind||mode==='both';record.calls++;if(request)record.requested++;
  const context=original.call(this,type,request?{...options,willReadFrequently:true}:options,...rest);
  const attributes=JSON.stringify(context?.getContextAttributes?.()??null);record.attributes[attributes]=(record.attributes[attributes]??0)+1;return context;
 };}
 wrap(OffscreenCanvas.prototype,'glyphs');wrap(HTMLCanvasElement.prototype,'surface');window.canvasBackingRecords=records;
})()`;
change('const initialTree=', 'await js('+JSON.stringify(canvasSetup)+');const initialTree=');
change("write('cycles',cycles);", "write('canvas-backing',await js('window.canvasBackingRecords'));write('cycles',cycles);");
change(JSON.stringify(prior), JSON.stringify(out));
change(JSON.stringify(join(prior, 'project')), JSON.stringify(root));
change(JSON.stringify(join(prior, 'app')), JSON.stringify(appRoot));
change(
  "import assert from 'node:assert/strict';",
  "import assert from 'node:assert/strict';import {appendFileSync} from 'node:fs';",
);
change(
  'for(let cycle=0;cycle<30;cycle++){',
  `
const traceCommand=(method,params={})=>win.webContents.debugger.sendCommand(method,params);
await traceCommand('Tracing.start',{categories:'-*,disabled-by-default-memory-infra',transferMode:'ReturnAsStream',streamFormat:'json'});
const memoryDumps=[],closedGeometry=[];
const geometry=async()=>({zoom:win.webContents.getZoomFactor(),contentSize:win.getContentSize(),renderer:await js('[devicePixelRatio,innerWidth,innerHeight]')});
async function dump(label){
 const result=await traceCommand('Tracing.requestMemoryDump',{deterministic:false,levelOfDetail:'detailed'});
 memoryDumps.push({label,result,tree:await tree('dump-'+label),metrics:app.getAppMetrics()});write('memory-dumps',memoryDumps);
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
for(let cycle=0;cycle<6;cycle++){`,
);
change(
  "write('cycles',cycles);console.log",
  `write('cycles',cycles);
 const originalGeometry=await geometry(),controlStarted=performance.now();
 await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
 const controlTree=await tree('geometry-control-'+cycle),controlGeometry=await geometry(),controlCompleted=performance.now();
 assert.deepEqual(controlGeometry,originalGeometry);
 const resizeStarted=performance.now();await scale(1.5);
 const normalizedGeometry=await geometry();assert.equal(normalizedGeometry.zoom,1.5);assert.deepEqual(normalizedGeometry.contentSize,[3000,2400]);assert.equal(normalizedGeometry.renderer[0],1.5);
 const normalizedTree=await tree('geometry-normalized-'+cycle),resizeCompleted=performance.now();
 closedGeometry.push({cycle,originalGeometry,originalTree:afterCloseTree,controlGeometry,controlTree,normalizedGeometry,normalizedTree,controlStarted,controlCompleted,resizeStarted,resizeCompleted});write('closed-geometry',closedGeometry);
 await dump('closed-'+cycle);if(cycle===5)await finishTrace();console.log`,
);
change(
  "phase:'ui2-workbench-lifecycle'",
  "phase:'ui-audio-native-memory-diagnostic'",
);
change('total:30,ticks:', 'total:6,ticks:');
change(
  'same-real-Workbench-parent-30-cycles120-committed-ticks120-composed-captures-live-DPI-transition-and-retirement',
  'diagnostic-six-cycles-Chromium-memory-infra-no-performance-qualification',
);
change(
  "scope:'Mixed UI200/audio32 actual complete Workbench lifecycle.",
  "scope:'DIAGNOSTIC ONLY: six cycles with detailed Chromium native memory tracing. Explicit deterministic:false; no forced GC, but tracing can perturb allocation/timing. Not RSS qualification. Mixed UI200/audio32 actual complete Workbench lifecycle.",
);
change('product canvas readback options unchanged.', 'baseline canvas options unchanged; diagnostic additionally samples two-frame no-op control and fixed3000x2400-DPR1.5 closed geometry without replacing original RSS samples.');
const entry = join(out, 'probe.mjs');
writeFileSync(entry, probe);
const syntax=spawnSync(process.execPath,['--check',entry],{encoding:'utf8',windowsHide:true});assert.equal(syntax.status,0,syntax.stderr);
const electron = createRequire(import.meta.url)('electron') as string,
  files = [entry];
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'closed-window-geometry',
  'PAIRED_CLOSED_WINDOW_GEOMETRY_DIAGNOSTIC_NOT_PERFORMANCE',
  [
    {
      id: 'actual-same-build-six-cycles-and-Chromium-native-memory-dumps',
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
        const timer = setTimeout(() => child.kill(), 240000);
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
        assert.equal(result.cycles, 6);
        const trace = JSON.parse(
          readFileSync(join(out, 'trace-result.json'), 'utf8'),
        );
        assert.equal(trace.status, 'COLLECTED');
        assert.equal(trace.memoryDumps.length, 6);
        return {
          output: out,
          mode,
          cycles: 6,
          traceBytes: trace.bytes,
          scope:
            'Paired original/no-op-control/fixed-geometry closed samples. No original sample or first-warm baseline replacement; not timing/RSS acceptance.',
        };
      },
    },
  ],
  [
    process.argv[1]!,
    sourcePath,
    ...verifiedInputs,
    'scripts/engine/owned-process-observer-source.ts',
    'docs/testing/R16-CANVAS-BACKING-DIAGNOSTIC.json',
    'docs/testing/R16-CLOSED-WINDOW-GEOMETRY-DIAGNOSTIC.json',
    electron,
  ],
  () => files,
);
