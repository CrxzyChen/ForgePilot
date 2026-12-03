import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';

const contract = 'docs/testing/R16-REFERENCE-UTF8-FAST-HASH.json';
const spec = JSON.parse(readFileSync(contract, 'utf8'));
assert.equal(hashFile(spec.snapshot), spec.sha256);
const out = mkdtempSync(resolve('artifacts/engine-functional/r16-reference-utf8-fast-hash/allocation-'));
const work=JSON.parse(readFileSync('artifacts/engine-functional/R16/reference-stream-hash/run-IEmQaZ/result.json','utf8'));
const root=Object.keys(work.artifactHashes).find(p=>p.endsWith('main.json'))!;assert(root);assert.equal(hashFile(root),work.artifactHashes[root]);
const worker = join(out, 'worker.mjs');
writeFileSync(worker, `import assert from 'node:assert/strict';import {Session} from 'node:inspector';import {createHash} from 'node:crypto';import {readFileSync,writeFileSync} from 'node:fs';import {pathToFileURL} from 'node:url';
const [source,root,out]=process.argv.slice(2),{referenceSourceFileHash}=await import(pathToFileURL(source).href),scratch=new Uint8Array(65536);
const expected=createHash('sha256').update(readFileSync(root,'utf8')).digest('hex');assert.equal(referenceSourceFileHash(root,scratch),expected);const inspector=new Session();inspector.connect();
const call=(method,params={})=>new Promise((yes,no)=>inspector.post(method,params,(e,r)=>e?no(e):yes(r)));
await call('HeapProfiler.startSampling',{samplingInterval:4096,stackDepth:32,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true});
let last;const start=performance.now();for(let i=0;i<30;i++)last=referenceSourceFileHash(root,scratch);const elapsedMs=performance.now()-start;
const raw=await call('HeapProfiler.stopSampling');inspector.disconnect();assert.deepEqual(last,expected);writeFileSync(out+'/profile.json',JSON.stringify(raw));
let bytes=0,nodes=0;const visit=n=>{nodes++;bytes+=n.selfSize;for(const c of n.children)visit(c);};visit(raw.profile.head);
writeFileSync(out+'/result.json',JSON.stringify({status:'PASS',queries:30,digest:last,estimatedBytes:bytes,nodes,samples:raw.profile.samples.length,elapsedMs,pid:process.pid,versions:process.versions,scope:'Cumulative allocation with instrumentation,not RSS/CPU qualification'},null,2));`);
const files = [worker];
const cases = [];
for (let repetition = 1; repetition <= 3; repetition++) for (const mode of repetition % 2 ? ['baseline', 'current'] : ['current', 'baseline']) {
  cases.push({ id: `${mode}-${repetition}-thirty-warm-complete-queries`, run() {
    const arm = mkdtempSync(join(out, mode + '-'));
    const result = spawnSync(process.execPath, [worker, resolve(mode === 'baseline' ? spec.snapshot : spec.source), root, arm], { encoding: 'utf8', windowsHide: true, timeout: 120000 });
    const log = join(arm, 'process.json'); writeFileSync(log, JSON.stringify({ exit: result.status, stdout: result.stdout, stderr: result.stderr }));
    const receipt = join(arm, 'result.json'), profile = join(arm, 'profile.json'); files.push(log, receipt, profile);
    assert.equal(result.status, 0, result.stderr);
    return { mode, repetition, receipt, profile, ...JSON.parse(readFileSync(receipt, 'utf8')) };
  } });
}
await runEngineGate('R16', spec.identity, 'reference-utf8-hash-allocation', 'SAME_FIXTURE_NODE_QUERY_ALLOCATION_NOT_WORKBENCH_RSS', cases,
  [process.argv[1]!, contract, spec.source, spec.snapshot, root, 'scripts/engine/evidence.ts', 'package-lock.json', process.execPath], () => files);
