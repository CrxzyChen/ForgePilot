import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile, runEngineGate } from '../engine/evidence.ts';
import { RuntimePublicationCharge } from '../../studio/electron/runtime-publication-charge.ts';

const baselinePath = resolve('artifacts/engine-product/N08/publication-charge-before/runtime-publication-charge.ts');
assert.equal(hashFile(baselinePath), '7d97c6170a1005590c340ae5f66b7b2fe09bd04278a2a86b41f54a704d2393f3');
const Baseline = (await import(pathToFileURL(baselinePath).href)).RuntimePublicationCharge;
const currentPath = resolve('studio/electron/runtime-publication-charge.ts');
const out = mkdtempSync(resolve('artifacts/engine-product/N08/publication-charge-check-')), artifacts = [], differences = [];
const inputFiles = [process.argv[1], process.execPath, baselinePath, currentPath, 'docs/development/contracts/N08-PUBLICATION-CHARGE-ALLOCATION.md'];
const outcome = run => { try { return { value: run() }; } catch (e) { return { name: e.name, message: e.message }; } };
function compare(id, scenario) {
  const before = scenario(Baseline), after = scenario(RuntimePublicationCharge);
  assert.deepEqual(after, before, id); differences.push({ id, results: after });
}
const deep = (value, depth) => { for (let i = 0; i < depth; i++) value = { child: value }; return value; };
function freeze(value) { if (value && typeof value === 'object') { for (const child of Object.values(value)) freeze(child); Object.freeze(value); } return value; }
const probe = join(out, 'allocation-probe.mjs');
writeFileSync(probe, `import assert from 'node:assert/strict';import {Session} from 'node:inspector';import {writeFileSync} from 'node:fs';import {pathToFileURL} from 'node:url';
const [source,output]=process.argv.slice(2),{RuntimePublicationCharge}=await import(pathToFileURL(source).href),charge=new RuntimePublicationCharge();
const value={runtime:{status:'running',tick:0,seed:1701},rows:Array.from({length:256},(_,i)=>({id:'neutral:'+i,text:'中文 row '+i,visible:true,bounds:{x:i,y:i%16,width:128,height:20}}))};
const session=new Session();session.connect();const call=(method,params={})=>new Promise((yes,no)=>session.post(method,params,(error,value)=>error?no(error):yes(value)));
const sampling={samplingInterval:16384,stackDepth:32,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true};
await call('HeapProfiler.startSampling',sampling);let visited=0,bytes=0;
for(let i=0;i<250;i++){value.runtime.tick=i;const r=charge.measure(value,64*1024*1024);visited+=r.visited;bytes+=r.bytes;}
const reply=await call('HeapProfiler.stopSampling');session.disconnect();let all=0,owned=0;const url=pathToFileURL(source).href;
function walk(node,parent){const owner=parent||node.callFrame.url===url;all+=node.selfSize;if(owner)owned+=node.selfSize;for(const child of node.children)walk(child,owner);}walk(reply.profile.head,false);
assert(owned>0);writeFileSync(output,JSON.stringify({source,sampling,versions:process.versions,iterations:250,rows:256,visited,bytes,estimatedAllBytes:all,estimatedChargeBytes:owned,reply,forcedGc:false,qualification:'NOT_RUN'}));
`);
inputFiles.push(probe);
await runEngineGate('N08', 'engine-product-development/1', 'publication-charge-allocation', 'SCOPED_ACCOUNTING_REGRESSION', [
  { id: 'prior-implementation-differential-values-errors-caches-and-reentrancy', run() {
    compare('scalars-plain-records-and-boundaries', Charge => {
      const charge = new Charge(), values = [null, undefined, true, false, 1, NaN, Infinity, -0, '', '中文😀', {}, [], Object.assign(Array(3), {0:1,2:3}), Object.assign(Object.create(null), {x: 1}), {a: [1, 'x', {b: true}]}];
      return values.flatMap(value => [0, 8, 31, 32, 64, 1024, 1e8].map(limit => outcome(() => charge.measure(value, limit))));
    });
    compare('mutable-and-shallow-frozen-child-not-cached', Charge => {
      const charge = new Charge(), child = {text: 'x'}, outer = Object.freeze({child}), rows = [];
      for (const text of ['x', 'longer text', '中文']) { child.text = text; rows.push(charge.measure(outer, 4096)); }
      return rows;
    });
    compare('deep-frozen-cache-and-cached-height', Charge => {
      const charge = new Charge(), value = freeze(deep({text:'ok'}, 15));
      return [charge.measure(value, 1e8), charge.measure(value, 1e8), outcome(() => charge.measure(deep(value, 114), 1e8)), charge.measure(value, 1e8)];
    });
    compare('cycles-accessors-prototypes-and-recovery', Charge => {
      const charge = new Charge(), cycle = {}; cycle.self = cycle; let getterCalls = 0;
      const accessor = { get x() { getterCalls++; return 1; } };
      const invalid = [cycle, accessor, new Date(), new Map(), /x/u, Symbol('x'), () => 1, 1n, deep(null, 129)];
      return {results: invalid.map(v => outcome(() => charge.measure(v, 1e8))), getterCalls, recovered: charge.measure({valid: true}, 1024)};
    });
    compare('visit-count-capacity', Charge => {
      const charge = new Charge(); return [outcome(() => charge.measure(Array(131072).fill(null), 1e8)), charge.measure([1,2],1024)];
    });
    compare('full-backing-resize-detach-and-shared-rejection', Charge => {
      const charge = new Charge(), buffer = new ArrayBuffer(128, {maxByteLength:1024}), view = new Uint8Array(buffer, 8, 4), owner = Object.freeze({view}), rows = [];
      for (const size of [128, 512, 256]) { buffer.resize(size); rows.push(charge.measure(owner, 4096)); }
      rows.push(charge.measure(new DataView(buffer, 0, 1), 4096)); buffer.transfer(0); rows.push(charge.measure(owner, 4096));
      rows.push(outcome(() => charge.measure(new Uint8Array(new SharedArrayBuffer(16)), 4096))); return rows;
    });
    compare('reentrant-proxy-callback-keeps-invocations-independent', Charge => {
      const charge = new Charge(), inner = freeze(deep({text:'inner'}, 8)), calls = [];
      const proxy = new Proxy({value:{text:'outer'}}, { ownKeys(target) { calls.push(charge.measure(inner,4096)); return Reflect.ownKeys(target); } });
      const value = charge.measure({proxy, tail:{x:1}}, 4096); return {value, calls};
    });
    compare('deterministic-varied-trees-and-cache-replays', Charge => {
      const charge = new Charge(); let seed = 1701;
      const next = () => { seed = (Math.imul(seed,1664525)+1013904223)>>>0; return seed; };
      function tree(depth) { const n = next(); if (!depth || n%3===0) return [null,true,n,'value:'+n][n%4]; return n%2 ? {a:tree(depth-1),b:tree(depth-1)} : [tree(depth-1),tree(depth-1)]; }
      const rows = []; for(let i=0;i<100;i++) { const value=tree(5); if(i%2)freeze(value); for(const limit of [64,1024,65536,65536])rows.push(outcome(()=>charge.measure(value,limit))); } return rows;
    });
    const path = join(out, 'differential.json'); writeFileSync(path, JSON.stringify({status:'PASS',scenarios:differences},null,2)); artifacts.push(path);
    return {scenarios:differences.length,receipt:path};
  } },
  { id: 'fixed-allocation-work-same-charges-and-lower-sampled-allocation', run() {
    const results = {};
    for (const [name, source] of [['baseline',baselinePath],['candidate',currentPath]]) {
      const path = join(out, name + '.json'), execution = spawnSync(process.execPath,[probe,source,path],{encoding:'utf8',windowsHide:true,timeout:60000});
      const processPath = join(out,name+'-process.json'); writeFileSync(processPath,JSON.stringify({exit:execution.status,stdout:execution.stdout,stderr:execution.stderr,error:execution.error?.message},null,2));artifacts.push(processPath,path);
      assert.equal(execution.status,0,execution.stderr);results[name]=JSON.parse(readFileSync(path,'utf8'));
    }
    assert.equal(results.baseline.visited,results.candidate.visited);assert.equal(results.baseline.bytes,results.candidate.bytes);
    assert(results.candidate.estimatedChargeBytes<results.baseline.estimatedChargeBytes,'No observed charge allocation reduction');
    return {iterations:250,rows:256,visited:results.candidate.visited,chargedBytes:results.candidate.bytes,
      baselineEstimatedBytes:results.baseline.estimatedChargeBytes,candidateEstimatedBytes:results.candidate.estimatedChargeBytes,
      ratio:results.candidate.estimatedChargeBytes/results.baseline.estimatedChargeBytes,qualification:'NOT_RUN'};
  } },
], inputFiles, () => artifacts);
console.log(JSON.stringify({out}));
