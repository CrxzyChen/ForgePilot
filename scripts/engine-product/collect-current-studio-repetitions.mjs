/** Sequential repeated ordinary windows; stop on any original collection failure. */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createWriteStream,readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {hashFile} from '../engine/evidence.ts';
import {referenceMachine} from '../engine/reference-machine.ts';
const read=p=>JSON.parse(readFileSync(p,'utf8').replace(/^\uFEFF/u,''));
const contractPath=resolve('docs/development/contracts/N08-CURRENT-STUDIO-REPETITIONS.json'),contract=read(contractPath);
for(const[p,h]of Object.entries(contract.sourceHashes))assert.equal(hashFile(p),h,p);
const args=process.argv.slice(2);assert.equal(args.length,3);
const presets=['mixed','3d','2d'],prepared=Object.fromEntries(args.map((p,i)=>[presets[i],resolve(p)]));
const bindings={[contractPath]:hashFile(contractPath),[import.meta.filename]:hashFile(import.meta.filename)};
for(const[preset,path]of Object.entries(prepared)){
 const r=read(path);assert.equal(r.profile.preset,preset);assert.equal(r.profile.total,4200);
 bindings[path]=hashFile(path);
 for(const[p,h]of Object.entries({...r.sourceHashes,...r.artifactHashes,...r.projectHashes})){assert.equal(hashFile(p),h,p);bindings[p]=h;}
}
const out=mkdtempSync(resolve('artifacts/engine-product/N08/studio-repetitions-'));
const hardware=referenceMachine(),reference=read('docs/design/R16-MEASUREMENT-CONTRACT.json');
assert.equal(hardware.id,reference.reference.id);
const hardwarePath=join(out,'hardware-before.json');writeFileSync(hardwarePath,JSON.stringify(hardware,null,2));bindings[hardwarePath]=hashFile(hardwarePath);
const result={identity:'n08-current-studio-repetitions/1',status:'RUNNING',qualification:'NOT_RUN',out,prepared,hardware:hardwarePath,runs:[],hashes:bindings};
const save=()=>writeFileSync(join(out,'result.json'),JSON.stringify(result,null,2));
save();console.log(JSON.stringify({started:out,windows:contract.matrix.length,hardware:hardware.id}));
try{
 for(const sample of contract.matrix){
  const label=sample.repetition+'-'+sample.preset,log=join(out,label+'.log');
  // Hash reads and validation are outside the timed child window.
  for(const[p,h]of Object.entries(bindings))assert.equal(hashFile(p),h,p);
  const command=[resolve('scripts/engine-product/capture-palette-joint-window.mjs'),prepared[sample.preset]];
  const stream=createWriteStream(log,{flags:'wx'}),child=spawn(process.execPath,command,{windowsHide:true,stdio:['ignore','pipe','pipe']});
  child.stdout.pipe(stream,{end:false});child.stderr.pipe(stream,{end:false});
  const terminal=await new Promise((done,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>done({code,signal}));});
  await new Promise(done=>stream.end(done));bindings[log]=hashFile(log);
  const lines=readFileSync(log,'utf8').trim().split(/\r?\n/u),last=lines.filter(l=>l.startsWith('{')).at(-1);
  const summary=last?JSON.parse(last):null;
  const row={...sample,command:[process.execPath,...command],log,terminal,raw:summary?.raw??null};result.runs.push(row);save();
  assert.deepEqual(terminal,{code:0,signal:null},label);assert(summary);assert.equal(summary.status,'PASS',label);
  const raw=read(summary.raw);assert.equal(raw.status,'PASS');assert(raw.sourcePreserved);assert.deepEqual(raw.exit,{code:0,signal:null});assert(!raw.forcedCleanup);
  const census=raw.runningProcesses.processes;assert(census.every(r=>r.status==='MEASURED'));
  assert.equal(new Set(census.map(r=>r.pid+':'+r.birth)).size,census.length);assert.deepEqual(raw.retirement,{checked:census.length,alive:[]});
  const m=raw.measurement;assert.equal(m.profile.preset,sample.preset);assert.equal(m.profile.objects,sample.objects);
  assert.equal(m.drawCallbacks,4200);assert.equal(m.commitWindow.intervals,3600);assert.equal(m.drawWindow.samples,3600);
  assert.equal(m.segments.length,6);assert(m.segments.every(s=>s.intervals===600));assert.equal(raw.negativeControls.length,12);
  assert.deepEqual(raw.pause.afterHold,{tick:raw.pause.tick,status:'paused'});
  assert.equal(raw.audioClosed.liveCursors,0);assert.equal(raw.audioClosed.starts,raw.audioClosed.stops);
  const visible=raw.initial.renderSnapshot.payload.drawables.filter(d=>d.visible),controller=sample.preset!=='2d';
  assert.equal(Boolean(raw.initial.renderSnapshot.payload.controller),controller);assert.equal(visible.filter(d=>d.animation).length,controller?128:0);
  assert.equal(raw.rendererHardware.attributes.desynchronized,false);
  if(controller)assert.equal(raw.rendererHardware.attributes.preserveDrawingBuffer,true);
  const gateFolder=lines.find(l=>l.startsWith('PASS '))?.split('; ').at(-1);assert(gateFolder);
  const gatePath=join(gateFolder,'result.json'),g=read(gatePath);
  assert.equal(g.status,'PASS');assert.equal(g.cases.length,1);assert.equal(g.cases[0].status,'PASS');assert(!g.failures.length&&!g.skips.length&&!g.changedInputs.length);
  for(const[p,h]of Object.entries({...g.hashes,...g.artifactHashes})){assert.equal(hashFile(p),h,p);bindings[p]=h;}
  bindings[gatePath]=hashFile(gatePath);bindings[summary.raw]=hashFile(summary.raw);
  Object.assign(row,{status:'PASS',gate:gatePath,measurement:m,normalRetirements:census.length,negativeControls:raw.negativeControls,
   actualHardware:raw.rendererHardware,visibleSpaces:Object.fromEntries(['2d','3d'].map(s=>[s,visible.filter(d=>d.space===s).length]))});
  save();console.log(JSON.stringify({completed:label,nativeHz:m.commitWindow.commitsPerSecond,callbackP95Ms:m.drawWindow.callbackP95Ms,cadenceP95Ms:m.drawWindow.startCadenceP95Ms,retired:census.length}));
 }
 const after=referenceMachine();assert.equal(after.id,hardware.id);const path=join(out,'hardware-after.json');writeFileSync(path,JSON.stringify(after,null,2));bindings[path]=hashFile(path);
 result.status='NINE_CURRENT_STUDIO_ORDINARY_WINDOWS_VERIFIED';save();console.log(JSON.stringify({result:join(out,'result.json'),status:result.status,runs:result.runs.length}));
}catch(error){result.status='FAILED_OR_INCOMPLETE_MATRIX';result.error=String(error.stack??error);save();console.error(JSON.stringify({result:join(out,'result.json'),status:result.status,error:result.error}));process.exitCode=1;}
