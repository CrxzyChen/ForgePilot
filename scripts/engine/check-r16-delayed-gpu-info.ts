import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';

type ProcessRow = { status: string; pid: number; birthFileTime100ns: string; diagnosticCommandLine?: { status: string; value: string } };
type Observation = { status: string; error?: string; rootPid?: number; rootBirth?: string; uncertainAncestry?: unknown[]; processes?: ProcessRow[] };

const contract = 'docs/testing/R16-DELAYED-GPU-INFO.json';
const spec = JSON.parse(readFileSync(contract, 'utf8'));
const source = JSON.parse(readFileSync(spec.sourceGate, 'utf8'));
assert.equal(source.status, 'FAIL'); assert.equal(source.cases[0].status, 'PASS');
for (const [p, h] of Object.entries({ ...source.hashes, ...source.artifactHashes })) assert.equal(hashFile(p), h, p);
const manifest = JSON.parse(readFileSync(spec.sourceManifest, 'utf8'));
for (const s of manifest.sources) assert.equal(hashFile(s.path), s.sha256);
const prior = dirname(source.cases[0].details.receipt), appRoot = join(prior, 'app');
const base = resolve('artifacts/engine-functional/r16-delayed-gpu-info'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), root = join(out, 'project'); cpSync(join(prior, 'project'), root, { recursive: true });
const main = join(out, 'main.mjs'), electron = createRequire(import.meta.url)('electron') as string;
writeFileSync(main, `import{app}from'electron';import{writeFileSync}from'node:fs';import{pathToFileURL}from'node:url';
const out=${JSON.stringify(out)};process.env.AIGAME_STUDIO_ROOT=${JSON.stringify(appRoot)};process.env.AIGAME_STUDIO_USER_DATA=out+'/user-data';process.env.AIGAME_STUDIO_UI2_GATE_PROJECT=${JSON.stringify(root)};delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
app.commandLine.appendSwitch('force-device-scale-factor','1');let win;const metrics=[];const write=(n,v)=>writeFileSync(out+'/'+n+'.json',JSON.stringify(v,null,2));
app.once('ready',()=>{const timer=setInterval(()=>{if(process.uptime()>=110)metrics.push({uptime:process.uptime(),wallTimeMs:Date.now(),metrics:app.getAppMetrics()});},100);
setTimeout(()=>{clearInterval(timer);write('metrics',metrics);write('result',{status:'PASS',versions:process.versions,pid:process.pid,uptime:process.uptime(),gpuFeatures:app.getGPUFeatureStatus(),qualification:'NOT_RUN'});win?.destroy();app.exit(0);},140000);});
app.on('browser-window-created',(_e,w)=>{win=w;w.webContents.once('did-finish-load',()=>{w.showInactive();write('ready',{pid:process.pid,versions:process.versions,at:Date.now()});});});
await import(pathToFileURL(${JSON.stringify(join(appRoot, 'dist/electron/main/main.js'))}).href);`);
const syntax = spawnSync(process.execPath, ['--check', main], { encoding: 'utf8', windowsHide: true });
assert.equal(syntax.status, 0, syntax.stderr);
const reader = resolve('scripts/engine/owned-process-command-lines.py');
const samples: Array<{ index: number; requestedMs: number; completedMs: number; path: string; observation: Observation }> = [];
await runEngineGate('R16', spec.identity, 'delayed-gpu-info', 'SAME_BUILD_IDLE_PROCESS_KIND_DIAGNOSTIC_NOT_GAMEPLAY_OR_RSS', [
  { id: 'unchanged-Studio-default-delayed-window-owned-metadata', async run() {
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
      const observe = () => {
        const requestedMs = performance.now() - started;
        const r = spawnSync('python', ['-X', 'utf8', reader, String(child.pid), ...(birth ? [birth] : [])], { encoding: 'utf8', windowsHide: true, timeout: 15000 });
        const completedMs = performance.now() - started;
        let observation: Observation; try { observation = JSON.parse(r.stdout); } catch { observation = { status: 'NOT_RUN', error: 'NO_JSON' }; }
        if (!birth && observation.status === 'MEASURED') { assert.equal(observation.rootPid, child.pid); birth = observation.rootBirth; }
        if (birth && observation.status === 'MEASURED') assert.equal(observation.rootBirth, birth);
        const path = join(out, 'sample-' + samples.length + '.json');
        writeFileSync(path, JSON.stringify({ requestedMs, completedMs, exit: r.status, stdout: r.stdout, stderr: r.stderr }, null, 2));
        samples.push({ index: samples.length, requestedMs, completedMs, path, observation });
      };
      while (!birth && performance.now() - started < 10000 && !ended) { observe(); if (!birth) await new Promise(r => setTimeout(r, 100)); }
      assert(birth, 'Owned root identity unavailable');
      while (performance.now() - started < 136000 && !ended) {
        if (performance.now() - started >= 112000) observe();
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
  { id: 'directly-observed-info-collection-command-line-and-retirement', run() {
    const matches = samples.flatMap(s => (s.observation.processes ?? []).filter((p: ProcessRow) => {
      const cmd = p.diagnosticCommandLine;
      return p.status === 'MEASURED' && cmd?.status === 'MEASURED' && cmd.value.includes('--type=gpu-process') && cmd.value.includes('--disable-gpu-sandbox') && cmd.value.includes('--use-gl=disabled');
    }).map((p: ProcessRow) => ({ sample: s.index, requestedMs: s.requestedMs, completedMs: s.completedMs, process: p })));
    const result = { status: matches.length ? 'OBSERVED' : 'NOT_OBSERVED', matches, historicalPid30224: 'INFERRED_ONLY_NOT_DIRECTLY_IDENTIFIED', qualification: 'NOT_RUN' };
    const receipt = join(out, 'classification.json'); writeFileSync(receipt, JSON.stringify(result, null, 2));
    assert(matches.length > 0, 'Info collection process not observed in this window');
    for (const m of matches) assert(samples.some(s => s.index > m.sample && s.observation.status === 'MEASURED' && !s.observation.processes!.some((p: ProcessRow) => p.pid === m.process.pid && p.birthFileTime100ns === m.process.birthFileTime100ns)), 'No later complete absence observation');
    return { receipt, observations: matches.length };
  } },
], [process.argv[1]!, contract, spec.sourceGate, spec.sourceManifest, ...manifest.sources.map((s: { path: string }) => s.path), reader, 'scripts/engine/owned-process-tree.py', electron, ...Object.keys(source.hashes), ...Object.keys(source.artifactHashes)],
() => readdirSync(out).filter(n => /[.](json|mjs)$/.test(n)).map(n => join(out, n)));
