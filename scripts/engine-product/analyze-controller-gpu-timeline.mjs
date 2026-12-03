import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {hashFile} from '../engine/evidence.ts';
const read=p=>JSON.parse(readFileSync(p,'utf8')),gatePath=resolve(process.argv[2]),gate=read(gatePath);
assert.equal(gate.status,'PASS');assert.equal(gate.cases.length,1);assert.deepEqual(gate.failures,[]);assert.deepEqual(gate.skips,[]);assert.deepEqual(gate.changedInputs,[]);
const bindings={[gatePath]:hashFile(gatePath),[import.meta.filename]:hashFile(import.meta.filename)};
for(const [p,h]of Object.entries({...gate.hashes,...gate.artifactHashes})){assert.equal(hashFile(p),h,p);bindings[p]=h;}
const paths=Object.keys(gate.artifactHashes).filter(p=>p.endsWith('presentation-fence-timeline.json'));assert.equal(paths.length,1);
const tracePath=paths[0],trace=read(tracePath),cpuPath=join(dirname(tracePath),'early-candidate-analysis.json'),cpu=read(cpuPath);
assert.equal(cpu.status,'ANALYZED');assert.equal(cpu.trace,tracePath);assert.equal(cpu.negativeControls.length,7);bindings[cpuPath]=hashFile(cpuPath);
function validate(trace){
 const gpu=trace.gpu;assert(gpu,'GPU_OBSERVATION_MISSING');assert.equal(gpu.version,'n08-controller-gpu-timeline/1');assert.equal(gpu.status,'MEASURED');assert.deepEqual(gpu.errors,[]);
 assert(gpu.rows.length>0&&gpu.rows.length<=1024);assert.equal(gpu.live,0);assert.equal(gpu.created,gpu.deleted);assert.equal(gpu.created,gpu.rows.length);
 const submissions=new Map(trace.rows.filter(r=>r[0]===1).map(r=>[r[2],r[1]]));assert.equal(submissions.size,trace.candidates);
 const ids=new Set(),measured=[];
 for(const[i,row]of gpu.rows.entries()){
  assert.equal(row.ordinal,i+1);assert(['MEASURED','PENDING','CANCELED','ACTIVE'].includes(row.status));
  assert([row.outputs,row.chunks,row.outputBytes,row.firstGatherBytes].every(n=>Number.isSafeInteger(n)&&n>0));
  assert.equal(row.chunks,1,'GPU_SCOPE_REQUIRES_ONE_CHUNK');assert.equal(row.firstGatherBytes,row.outputBytes);
  assert(Number.isFinite(row.beginMs)&&row.beginMs>=0);assert(Number.isFinite(row.endMs)&&row.endMs>=row.beginMs);
  assert(Number.isSafeInteger(row.fenceId)&&submissions.has(row.fenceId));assert(!ids.has(row.fenceId));ids.add(row.fenceId);assert(row.endMs<=submissions.get(row.fenceId));
  if(row.status==='MEASURED'){
   assert(Number.isFinite(row.nanoseconds)&&row.nanoseconds>=0);assert(Number.isFinite(row.resultAtMs)&&row.resultAtMs>=row.endMs);
   measured.push(row);
  }else assert.equal(row.nanoseconds,undefined);
 }
 assert(measured.length>0);return measured;
}
const measured=validate(trace),negativeControls=[];
for(const[name,mutate]of [
 ['unavailable',t=>{t.gpu.status='UNAVAILABLE';}],['live-query',t=>{t.gpu.live=1;}],['leaked-query',t=>{t.gpu.deleted--;}],
 ['foreign-fence',t=>{t.gpu.rows[0].fenceId=t.candidates+1;}],['duplicate-fence',t=>{t.gpu.rows[1].fenceId=t.gpu.rows[0].fenceId;}],
 ['negative-gpu-time',t=>{t.gpu.rows.find(r=>r.status==='MEASURED').nanoseconds=-1;}],
 ['disjoint',t=>{t.gpu.errors.push('GPU_TIMELINE_DISJOINT_OR_LOST');}],['wrong-chunk-scope',t=>{t.gpu.rows[0].chunks=2;}],
 ['reversed-host-time',t=>{t.gpu.rows[0].endMs=t.gpu.rows[0].beginMs-1;}],
 ['pending-with-measured-value',t=>{t.gpu.rows.find(r=>r.status==='MEASURED').status='PENDING';}],
]){const copy=structuredClone(trace);mutate(copy);assert.throws(()=>validate(copy),undefined,name);negativeControls.push(name);}
const stats=values=>{const a=values.toSorted((a,b)=>a-b);return{count:a.length,min:a[0],p50:a[Math.ceil(a.length*.5)-1],p95:a[Math.ceil(a.length*.95)-1],max:a.at(-1)};};
const fences=new Map(cpu.fences.map(f=>[f.id,f]));
const rawPath=join(dirname(tracePath),'result.json'),raw=read(rawPath);bindings[rawPath]=hashFile(rawPath);
assert(cpu.frameCpu.length>1);
if(!raw.warmup.drained){assert.equal(raw.warmup.continuous,true);assert.equal(raw.warmup.drained,false);}
const leftCensoredCpuPicture=raw.warmup.drained?null:cpu.frameCpu[0],completeCpuPictures=raw.warmup.drained?cpu.frameCpu:cpu.frameCpu.slice(1);
const pairs=measured.filter(r=>fences.has(r.fenceId)).map(r=>{const f=fences.get(r.fenceId);return{fenceId:r.fenceId,gpuMilliseconds:r.nanoseconds/1e6,outputs:r.outputs,outputBytes:r.outputBytes,submitToValidationMs:f.submitToValidationMs,validationCpuMs:f.validationMs,polls:f.polls.length,validatedIn:f.polls.at(-1).phase};});
assert(pairs.length>0);
const result={identity:'n08-controller-gpu-timeline-analysis/1',status:'MEASURED_NOT_QUALIFIED',qualification:'NOT_RUN',gate:gatePath,trace:tracePath,cpuAnalysis:cpuPath,
 queries:{created:trace.gpu.created,deleted:trace.gpu.deleted,live:trace.gpu.live,availabilityChecks:trace.gpu.availabilityChecks},measured:measured.length,
 pending:trace.gpu.rows.filter(r=>r.status!=='MEASURED'),measuredWithoutCompletedFence:measured.filter(r=>!fences.has(r.fenceId)).map(r=>r.ordinal),
 gpuMilliseconds:stats(measured.map(r=>r.nanoseconds/1e6)),pairedSubmitToValidationMs:stats(pairs.map(r=>r.submitToValidationMs)),pairedValidationCpuMs:stats(pairs.map(r=>r.validationCpuMs)),
 completedPictureCpuMs:stats(completeCpuPictures.map(r=>r.cpuMs)),leftCensoredCpuPicture,originalAllPictureCpuMs:cpu.completedFrameCpuMs,pairs,negativeControls,bindings,
 limits:['One15second instrumented ordinary window; not performance qualification. GPU intervals cover deformation submissions and first gather only; every measured batch has one chunk.',
 'GPU query elapsed time may contain GPU scheduling gaps inside its interval. Host fence latency is a different clock and interval; no latency subtraction or pure shader claim.',
 'Readback/numeric validation, main scene drawing, complete frame, OS/compositor presents and physical input are outside the GPU interval. All pending/canceled or unmatched rows remain explicit.',
 'For continuous captures without a drain, the first completed CPU picture may have work before activation and is retained separately/excluded from complete-picture CPU statistics. Drained captures retain every complete picture. GPU queries begin only after activation. This analysis alone does not accept resume controls.']};
const output=join(dirname(tracePath),'controller-gpu-analysis.json');writeFileSync(output,JSON.stringify(result,null,2),{flag:'wx'});
console.log(JSON.stringify({output,...Object.fromEntries(Object.entries(result).filter(([k])=>!['bindings','pairs','pending'].includes(k))),pending:result.pending.length}));
