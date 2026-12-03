import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';

const contract = 'docs/testing/R16-LIFECYCLE-RECORD-WRITES.json';
const spec = JSON.parse(readFileSync(contract, 'utf8'));
const source = JSON.parse(readFileSync(spec.sourceGate, 'utf8'));
assert.equal(source.status, 'FAIL'); assert.equal(source.cases[0].status, 'PASS');
assert.deepEqual(source.changedInputs, []);
const cyclePath = resolve(spec.raw, 'cycles.json'), observationPath = resolve(spec.raw, 'process-observations.json');
for (const p of [cyclePath, observationPath]) assert.equal(hashFile(p), source.artifactHashes[p]);
const base = resolve('artifacts/engine-functional/r16-lifecycle-record-writes'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), main = join(out, 'main.mjs');
const electron = createRequire(import.meta.url)('electron') as string;
writeFileSync(main, `import{app}from'electron';import{Session}from'node:inspector';import assert from'node:assert/strict';import{readFileSync,writeFileSync}from'node:fs';
const [mode,out]=process.argv.slice(2);assert(['whole','row'].includes(mode));app.setPath('userData',out+'/user-data');
void app.whenReady().then(async()=>{let failure;try{
const expectedCycles=JSON.parse(readFileSync(${JSON.stringify(cyclePath)},'utf8')),expectedObservations=JSON.parse(readFileSync(${JSON.stringify(observationPath)},'utf8'));assert.equal(expectedCycles.length,30);assert.equal(expectedObservations.length,61);
const cycles=[],observations=[],writes=[];let serializedBytes=0,writeCount=0;
const write=(name,value)=>{const text=JSON.stringify(value,null,2);serializedBytes+=Buffer.byteLength(text);writeCount++;writeFileSync(out+'/'+name+'.json',text);writes.push({name,bytes:Buffer.byteLength(text)});};
const session=new Session();session.connect();const call=(m,p={})=>new Promise((yes,no)=>session.post(m,p,(e,r)=>e?no(e):yes(r)));
const sampling={samplingInterval:4096,stackDepth:32,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true};await call('HeapProfiler.startSampling',sampling);const before=process.memoryUsage(),started=performance.now();
function observation(value){const row={...value,attempts:[]};observations.push(row);for(const sample of value.attempts){row.attempts.push(sample);if(mode==='whole')write('process-observations',observations);else write('process-observation-'+value.observation+'-'+sample.attempt,{observation:value.observation,label:value.label,sample});}}
observation(expectedObservations[0]);
for(let i=0;i<30;i++){observation(expectedObservations[1+i*2]);observation(expectedObservations[2+i*2]);cycles.push(expectedCycles[i]);if(mode==='whole')write('cycles',cycles);else write('cycle-'+i,expectedCycles[i]);}
const measuredMs=performance.now()-started,after=process.memoryUsage(),profile=await call('HeapProfiler.stopSampling');session.disconnect();writeFileSync(out+'/profile.json',JSON.stringify(profile));
const rebuiltCycles=mode==='whole'?JSON.parse(readFileSync(out+'/cycles.json','utf8')):expectedCycles.map((_,i)=>JSON.parse(readFileSync(out+'/cycle-'+i+'.json','utf8')));
const rebuiltObservations=mode==='whole'?JSON.parse(readFileSync(out+'/process-observations.json','utf8')):expectedObservations.map(o=>({observation:o.observation,label:o.label,attempts:o.attempts.map(a=>{const r=JSON.parse(readFileSync(out+'/process-observation-'+o.observation+'-'+a.attempt+'.json','utf8'));assert.equal(r.observation,o.observation);assert.equal(r.label,o.label);return r.sample;})}));
assert.deepEqual(rebuiltCycles,expectedCycles);assert.deepEqual(rebuiltObservations,expectedObservations);
assert.equal(JSON.stringify(rebuiltCycles,null,2),readFileSync(${JSON.stringify(cyclePath)},'utf8'));assert.equal(JSON.stringify(rebuiltObservations,null,2),readFileSync(${JSON.stringify(observationPath)},'utf8'));
let estimatedBytes=0,nodes=0;const walk=n=>{nodes++;estimatedBytes+=n.selfSize;for(const c of n.children)walk(c);};walk(profile.profile.head);
writeFileSync(out+'/result.json',JSON.stringify({status:'PASS',mode,parent:app.getAppMetrics().find(p=>p.pid===process.pid),cycles:30,observations:61,attempts:expectedObservations.reduce((n,o)=>n+o.attempts.length,0),serializedBytes,writeCount,writes,estimatedBytes,nodes,samples:profile.profile.samples.length,before,after,measuredMs,sampling,versions:process.versions,canonicalBytesEqual:true,qualification:'NOT_RUN'},null,2));
}catch(e){failure=String(e.stack??e);writeFileSync(out+'/result.json',JSON.stringify({status:'FAIL',mode,failure}));}finally{app.exit(failure?1:0);}});`);
const cases = [];
for (let rep = 1; rep <= 3; rep++) for (const mode of rep % 2 ? ['whole', 'row'] : ['row', 'whole']) cases.push({
  id: `${mode}-${rep}-complete-records-and-canonical-byte-parity`, async run() {
    const arm = join(out, mode + '-' + rep); mkdirSync(arm);
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(electron, [main, mode, arm], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = ''; child.stdout.on('data', b => stdout += b); child.stderr.on('data', b => stderr += b);
    const timer = setTimeout(() => child.kill(), 90000);
    const exit = await new Promise<number | null>((yes, no) => { child.on('close', yes); child.on('error', no); }).finally(() => clearTimeout(timer));
    writeFileSync(join(arm, 'process.json'), JSON.stringify({ exit, pid: child.pid, stdout, stderr }));
    const receipt = join(arm, 'result.json'), r = JSON.parse(readFileSync(receipt, 'utf8'));
    assert.equal(exit, 0, JSON.stringify(r)); assert.equal(r.status, 'PASS');
    return { receipt, profile: join(arm, 'profile.json'), ...r };
  },
});
await runEngineGate('R16', spec.identity, 'lifecycle-record-writes', 'ISOLATED_COMPLETE_RECORDED_VALUES_NOT_LIVE_WORKBENCH_RSS', cases,
  [process.argv[1]!, contract, spec.sourceGate, cyclePath, observationPath, electron, 'scripts/engine/evidence.ts'],
  () => readdirSync(out, { recursive: true, withFileTypes: true }).filter(e => e.isFile() && !e.parentPath.includes('user-data')).map(e => join(e.parentPath, e.name)));
