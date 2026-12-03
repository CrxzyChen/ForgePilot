import assert from 'node:assert/strict';
import { spawn, spawnSync, execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { ownedProcessObserverSource } from './owned-process-observer-source.ts';
import { gpuCapabilityProbe } from './r16-gpu-capability-probe.mjs';
import { hashFile, runEngineGate } from './evidence.ts';

type ProcessRow = { status: string; pid: number; birthFileTime100ns: string; diagnosticCommandLine?: { status: string; value: string } };
type Observation = { status: string; error?: string; rootPid?: number; rootBirth?: string; uncertainAncestry?: unknown[]; processes?: ProcessRow[] };

const contract = 'docs/testing/R16-GPU-INFO-RETRY.json';
const spec = JSON.parse(readFileSync(contract, 'utf8'));
const baseline = JSON.parse(readFileSync(spec.baselineGate, 'utf8'));
const priorAudit = JSON.parse(readFileSync(spec.priorAudit,'utf8'));
assert.equal(priorAudit.status,'PASS');
for(const [p,h] of Object.entries(priorAudit.hashes)) assert.equal(hashFile(p),h,p);
const baselineResult = JSON.parse(readFileSync(baseline.cases[0].details.receipt,'utf8'));
const source = JSON.parse(readFileSync(spec.sourceGate, 'utf8'));
assert.equal(source.status, 'FAIL'); assert.equal(source.cases[0].status, 'PASS');
for (const [p, h] of Object.entries({ ...source.hashes, ...source.artifactHashes })) assert.equal(hashFile(p), h, p);
const manifest = JSON.parse(readFileSync(spec.sourceManifest, 'utf8'));
for (const s of manifest.sources) assert.equal(hashFile(s.path), s.sha256);
const prior = dirname(source.cases[0].details.receipt), appRoot = join(prior, 'app');
const base = resolve('artifacts/engine-functional/r16-gpu-info-retry'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), root = join(out, 'project'); cpSync(join(prior, 'project'), root, { recursive: true });
const main = join(out, 'main.mjs'), electron = createRequire(import.meta.url)('electron') as string;
writeFileSync(main, `import{app}from'electron';import{writeFileSync}from'node:fs';import{pathToFileURL}from'node:url';
const out=${JSON.stringify(out)};process.env.AIGAME_STUDIO_ROOT=${JSON.stringify(appRoot)};process.env.AIGAME_STUDIO_USER_DATA=out+'/user-data';process.env.AIGAME_STUDIO_UI2_GATE_PROJECT=${JSON.stringify(root)};delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
app.commandLine.appendSwitch('disable-gpu-process-for-dx12-info-collection');app.commandLine.appendSwitch('force-device-scale-factor','1');let win;const metrics=[];const write=(n,v)=>writeFileSync(out+'/'+n+'.json',JSON.stringify(v,null,2));
app.once('ready',()=>{const timer=setInterval(()=>{if(process.uptime()>=110)metrics.push({uptime:process.uptime(),wallTimeMs:Date.now(),metrics:app.getAppMetrics()});},100);
setTimeout(async()=>{clearInterval(timer);try{write('gpu-work',await win.webContents.executeJavaScript(${JSON.stringify('('+gpuCapabilityProbe.toString()+')()')}));}catch(e){write('gpu-work',{error:String(e)});}write('metrics',metrics);write('result',{status:'PASS',versions:process.versions,pid:process.pid,uptime:process.uptime(),gpuFeatures:app.getGPUFeatureStatus(),qualification:'NOT_RUN'});win?.destroy();app.exit(0);},140000);});
app.on('browser-window-created',(_e,w)=>{win=w;w.webContents.once('did-finish-load',()=>{w.showInactive();write('ready',{pid:process.pid,versions:process.versions,at:Date.now()});});});
await import(pathToFileURL(${JSON.stringify(join(appRoot, 'dist/electron/main/main.js'))}).href);`);
const syntax = spawnSync(process.execPath, ['--check', main], { encoding: 'utf8', windowsHide: true });
assert.equal(syntax.status, 0, syntax.stderr);
const reader = resolve('scripts/engine/owned-process-command-lines.py');
const samples: Array<{ index: number; requestedMs: number; completedMs: number; path: string; observation: Observation }> = [];
await runEngineGate('R16', spec.identity, 'gpu-info-retry', 'SHARED_THREE_ATTEMPT_OBSERVER_ALL_FAILURES_RETAINED_NOT_RSS', [
  { id: 'same-Studio-candidate-delayed-window-owned-metadata', async run() {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    for (const k of Object.keys(env)) if (k.startsWith('AIGAME_STUDIO_') && k.includes('GATE')) delete env[k];
    const started = performance.now();
    const child = spawn(electron, [main], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', ended = false;
    child.stdout.on('data', b => stdout += b); child.stderr.on('data', b => stderr += b);
    const done = new Promise<number | null>((yes, no) => { child.on('close', code => { ended = true; yes(code); }); child.on('error', no); });
    const timer = setTimeout(() => child.kill(), 170000);
    let birth: string | undefined;
    try {
      type Attempt = { attempt: number; startedAt: number; completedAt: number; stdout: string; stderr: string; exit: number | string; error: string | null };
      // eslint-disable-next-line typescript/no-implied-eval -- Execute the exact repository-owned generated probe with the isolated child identity and recorder.
      const createObserver = new Function('assert','execFile','write','performance','process', ownedProcessObserverSource(reader)+'return {tree,processObservations};');
      const observer = createObserver(assert,execFile,(name:string,value:unknown)=>writeFileSync(join(out,name+'.json'),JSON.stringify(value,null,2)),performance,{pid:child.pid}) as { tree:(label:string)=>Promise<Observation>; processObservations:Array<{observation:number;label:string;attempts:Attempt[]}> };
      const observe = async () => {
        const requestedMs=performance.now()-started;
        const observation=await observer.tree('sample-'+samples.length);
        assert.equal(observation.rootPid,child.pid);birth??=observation.rootBirth;assert.equal(observation.rootBirth,birth);
        const completedMs=performance.now()-started;
        const attempts=observer.processObservations.at(-1)!.attempts;
        const path=join(out,'sample-'+samples.length+'.json');
        writeFileSync(path,JSON.stringify({requestedMs,completedMs,attempts},null,2));
        samples.push({index:samples.length,requestedMs,completedMs,path,observation});
      };
      await observe();
      assert(birth, 'Owned root identity unavailable');
      while (performance.now() - started < 136000 && !ended) {
        if (performance.now() - started >= 112000) await observe();
        await new Promise(r => setTimeout(r, performance.now() - started < 111500 ? 500 : 50));
      }
      const exit = await done;
      writeFileSync(join(out, 'process.json'), JSON.stringify({ exit, pid: child.pid, birth, elapsedMs: performance.now() - started, stdout, stderr }, null, 2));
      writeFileSync(join(out, 'samples.json'), JSON.stringify(samples.map(({ observation: _observation, ...r }) => r), null, 2));
      assert.equal(exit, 0); assert(existsSync(join(out, 'ready.json')));
      const result = JSON.parse(readFileSync(join(out, 'result.json'), 'utf8'));
      assert.equal(result.versions.chrome, '152.0.7977.65'); assert.equal(result.status, 'PASS');
      assert(samples.filter(s => s.requestedMs >= 112000).length >= 30);
      return { receipt: join(out, 'result.json'), samples: join(out, 'samples.json'), observations: samples.length, rootPid: child.pid, rootBirth: birth };
    } finally { clearTimeout(timer); if (!ended) { child.kill(); await done; } }
  } },
  { id: 'all-bounded-observations-complete-and-no-positive-helper-in-any-attempt', run() {
    for(const sample of samples){const raw=JSON.parse(readFileSync(sample.path,'utf8'));
      assert(raw.attempts.length>=1&&raw.attempts.length<=3);
      for(const attempt of raw.attempts){let value:Observation;try{value=JSON.parse(attempt.stdout);}catch{continue;}
        for(const p of value.processes??[]){const cmd=p.diagnosticCommandLine;if(p.status==='MEASURED'&&cmd?.status==='MEASURED')assert(!['--type=gpu-process','--disable-gpu-sandbox','--use-gl=disabled'].every(flag=>cmd.value.includes(flag)),'Positive info helper sighting retained even in a failed attempt');}
      }
    }
    const late = samples.filter(s=>s.requestedMs>=112000);
    for (const s of late) {
      assert.equal(s.observation.status,'MEASURED');
      assert.deepEqual(s.observation.uncertainAncestry,[]);
      const gpu = s.observation.processes!.filter((p:ProcessRow)=>{
        assert.equal(p.status,'MEASURED');assert.equal(p.diagnosticCommandLine?.status,'MEASURED');
        return p.diagnosticCommandLine!.value.includes('--type=gpu-process');
      });
      assert.equal(gpu.length,1);assert(!gpu[0]!.diagnosticCommandLine!.value.includes('--use-gl=disabled'));
    }
    const receipt=join(out,'classification.json');
    writeFileSync(receipt,JSON.stringify({status:'PASS',lateSamples:late.length,firstMs:late[0]?.requestedMs,lastMs:late.at(-1)?.completedMs,maxGapMs:Math.max(...late.slice(1).map((s,i)=>s.requestedMs-late[i]!.completedMs)),scope:'Bounded complete observations only; failed attempts remain unmeasured gaps,not continuous process event tracing',qualification:'NOT_RUN'},null,2));
    return {receipt};
  } },
  { id: 'complete-feature-map-parity-and-real-webgl-webgl2-webgpu-work', run() {
    const receipt=join(out,'gpu-work.json');const result=JSON.parse(readFileSync(join(out,'result.json'),'utf8'));
    assert.deepEqual(result.gpuFeatures,baselineResult.gpuFeatures);
    const work=JSON.parse(readFileSync(receipt,'utf8'));assert(!work.error,work.error);
    assert.deepEqual(work.gl.map((r:{kind:string})=>r.kind),['webgl','webgl2']);
    for(const row of work.gl){assert.equal(row.error,0);assert.deepEqual(row.pixel,[255,0,0,255]);assert(!/swiftshader|software/i.test(row.renderer));}
    assert.equal(work.webgpu.value,123456789);assert.deepEqual(work.webgpu.errors,[]);
    return {receipt,gpuFeatures:result.gpuFeatures};
  } },
], [process.argv[1]!, 'scripts/engine/r16-gpu-capability-probe.mjs', spec.baselineGate, spec.priorAudit, ...Object.keys(priorAudit.hashes), 'scripts/engine/owned-process-observer-source.ts', contract, spec.sourceGate, spec.sourceManifest, ...manifest.sources.map((s: { path: string }) => s.path), reader, 'scripts/engine/owned-process-tree.py', electron, ...Object.keys(source.hashes), ...Object.keys(source.artifactHashes)],
() => readdirSync(out).filter(n => /[.](json|mjs)$/.test(n)).map(n => join(out, n)));
