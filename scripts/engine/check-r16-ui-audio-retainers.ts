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

// Separate diagnostic only. Heap snapshots can collect garbage and pause the
// process. Their RSS/timing must NEVER be used as lifecycle qualification.
const sourcePath = process.argv[2];
assert(sourcePath, 'Pass the completed current mixed lifecycle receipt');
const receipt = JSON.parse(readFileSync(sourcePath, 'utf8'));
assert.equal(receipt.cases[0].status, 'PASS');
assert.deepEqual(receipt.changedInputs, []);
for (const [p, hash] of Object.entries({
  ...receipt.hashes,
  ...receipt.artifactHashes,
}))
  assert.equal(hashFile(p), hash, p);
const prior = dirname(receipt.cases[0].details.receipt);
mkdirSync('artifacts/engine-functional/r16-ui-audio-retainers', {
  recursive: true,
});
const out = mkdtempSync(
  resolve('artifacts/engine-functional/r16-ui-audio-retainers/run-'),
);
const appRoot = join(out, 'app'),
  root = join(out, 'project');
mkdirSync(join(appRoot, 'dist'), { recursive: true });
cpSync(join(prior, 'project'), root, { recursive: true });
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
change(JSON.stringify(prior), JSON.stringify(out));
change(JSON.stringify(join(prior, 'project')), JSON.stringify(root));
change(JSON.stringify(join(prior, 'app')), JSON.stringify(appRoot));
change(
  "import assert from 'node:assert/strict';",
  "import assert from 'node:assert/strict';import {Session} from 'node:inspector';import {appendFileSync} from 'node:fs';",
);
change(
  'for(let cycle=0;cycle<30;cycle++){',
  `
const inspector=new Session();inspector.connect();
const mainCommand=(method,params={})=>new Promise((yes,no)=>inspector.post(method,params,(e,r)=>e?no(e):yes(r)));
const rendererCommand=(method,params={})=>win.webContents.debugger.sendCommand(method,params);
const profileSamples=[];
await mainCommand('HeapProfiler.startSampling',{samplingInterval:32768,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true});
await rendererCommand('HeapProfiler.startSampling',{samplingInterval:32768,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true});
async function snapshots(label){
 for(const host of ['main','renderer']){
  const file=out+'/'+label+'-'+host+'.heapsnapshot';let bytes=0,overflow=false;writeFileSync(file,'');
  const chunk=value=>{bytes+=Buffer.byteLength(value);if(bytes>256*1024*1024){overflow=true;return;}appendFileSync(file,value);};
  const listener=host==='main'?message=>chunk(message.params.chunk):(_event,method,params)=>{if(method==='HeapProfiler.addHeapSnapshotChunk')chunk(params.chunk)};
  if(host==='main')inspector.on('HeapProfiler.addHeapSnapshotChunk',listener);else win.webContents.debugger.on('message',listener);
  try{await (host==='main'?mainCommand:rendererCommand)('HeapProfiler.takeHeapSnapshot',{reportProgress:false});}finally{if(host==='main')inspector.off('HeapProfiler.addHeapSnapshotChunk',listener);else win.webContents.debugger.off('message',listener);}
  assert(!overflow&&bytes>1000,'Heap snapshot unavailable or exceeded256MiB');
 }
 write(label+'-heap-observation',{main:process.memoryUsage(),renderer:await rendererCommand('Runtime.getHeapUsage'),dom:await rendererCommand('Memory.getDOMCounters'),note:'Diagnostic heap snapshot may collect garbage; never use this RSS as performance acceptance'});
}
for(let cycle=0;cycle<8;cycle++){`,
);
change(
  "write('cycles',cycles);console.log",
  `write('cycles',cycles);
profileSamples.push({cycle,main:process.memoryUsage(),renderer:await rendererCommand('Runtime.getHeapUsage'),dom:await rendererCommand('Memory.getDOMCounters')});write('profile-samples',profileSamples);
if(cycle===0)await snapshots('warm');
if(cycle===7){write('main-allocation-profile',await mainCommand('HeapProfiler.stopSampling'));write('renderer-allocation-profile',await rendererCommand('HeapProfiler.stopSampling'));await snapshots('last');write('last-detached-dom',await rendererCommand('DOM.getDetachedDomNodes').catch(e=>({status:'NOT_RUN',error:String(e)})));inspector.disconnect();}
console.log`,
);
change(
  "phase:'ui2-workbench-lifecycle'",
  "phase:'ui-audio-retainer-diagnostic'",
);
change('total:30,ticks:', 'total:8,ticks:');
change(
  'same-real-Workbench-parent-30-cycles120-committed-ticks120-composed-captures-live-DPI-transition-and-retirement',
  'diagnostic-eight-cycles-with-sampling-and-heap-snapshots-not-qualification',
);
change(
  "scope:'Mixed UI200/audio32 actual complete Workbench lifecycle.",
  "scope:'DIAGNOSTIC ONLY: eight cycles with allocation sampling and heap-snapshot GC. No timing/RSS qualification. Mixed UI200/audio32 actual complete Workbench lifecycle.",
);
const entry = join(out, 'probe.mjs');
writeFileSync(entry, probe);
const electron = createRequire(import.meta.url)('electron') as string;
const files = [entry];
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'ui-audio-retainer-diagnostic',
  'EIGHT_CYCLE_HEAP_SNAPSHOT_GC_DIAGNOSTIC_NOT_PERFORMANCE',
  [
    {
      id: 'actual-same-build-eight-cycles-and-owned-main-renderer-heap-snapshots',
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
        child.stderr.on('data', (b) => {
          stderr = (stderr + b).slice(-200000);
        });
        const timer = setTimeout(() => child.kill(), 300000);
        const exit = await new Promise<number | null>((yes, no) => {
          child.on('close', yes);
          child.on('error', no);
        }).finally(() => clearTimeout(timer));
        const processPath = join(out, 'process.json');
        writeFileSync(
          processPath,
          JSON.stringify({ exit, stdout, stderr }, null, 2),
        );
        files.push(
          ...readdirSync(out)
            .filter((n) => /[.](json|heapsnapshot|png)$/.test(n))
            .map((n) => join(out, n)),
        );
        const result = JSON.parse(
          readFileSync(join(out, 'workbench-result.json'), 'utf8'),
        );
        assert.equal(exit, 0, JSON.stringify(result));
        assert.equal(result.status, 'PASS');
        assert.equal(result.cycles, 8);
        for (const label of ['warm', 'last'])
          for (const host of ['main', 'renderer'])
            assert(existsSync(join(out, `${label}-${host}.heapsnapshot`)));
        return {
          output: out,
          cycles: 8,
          scope:
            'Allocation samples include collected objects; heap snapshots after warm and last close may force GC. No qualification or baseline replacement.',
        };
      },
    },
  ],
  [
    process.argv[1]!,
    sourcePath,
    ...Object.keys(receipt.hashes),
    ...Object.keys(receipt.artifactHashes),
    electron,
  ],
  () => files,
);
