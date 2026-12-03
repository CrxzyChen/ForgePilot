/** Real owner admission, generic compatibility, and complete preparation timing. */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {build} from 'esbuild';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-PALETTE-OWNED-ADMISSION.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/palette-owned-admission-check-')),files=[],inputs=new Set([contract,import.meta.filename,electron]);
function save(name,value){const p=join(out,name);writeFileSync(p,value);files.push(p);return p;}
for(const row of Object.values(spec.sources))for(const [p,h]of [[row.source,row.sourceSha256],[row.snapshot,row.sourceSha256],[row.candidate,row.candidateSha256]]){assert.equal(hashFile(p),h);inputs.add(p);}
const receipt=resolve('artifacts/engine-functional/R15/controller-project-admission/run-kuv0IQ/result.json'),g=JSON.parse(readFileSync(receipt,'utf8'));inputs.add(receipt);
assert.equal(g.status,'PASS');assert.equal(g.cases.length,6);assert(!g.failures.length&&!g.skips.length);
const jp=Object.keys(g.artifactHashes).find(p=>p.endsWith('journey.json')),sp=Object.keys(g.artifactHashes).find(p=>/[\\/]animations[\\/]source.animation.json$/u.test(p));
for(const p of[jp,sp]){assert.equal(hashFile(p),g.artifactHashes[p]);inputs.add(p);}
const journey=JSON.parse(readFileSync(jp,'utf8')),model=JSON.parse(readFileSync(sp,'utf8'));
const fixture={skins:model.skins,samples:journey.samples,catalog:journey.catalog,pins:{poseSourceHash:journey.catalog.poseSourceHash,constraintHash:journey.catalog.constraintHash,morphHash:journey.catalog.morphHash,baseHash:journey.catalog.baseHash,targetIds:['morph:lift','morph:spread']}};
for(const name of ['Baseline','Candidate']){
 const p=join(out,name+'.js'),result=await build({stdin:{contents:`export{NativeControllerPalettePlan}from'./studio/animation/native-controller-palette.ts';
export{packNativeControllerRender}from'./studio/presentation/native-controller-wire.ts';
export{ownPresentationNativeControllerRender,ownTransferredPresentationNativeControllerRender,ownNativeControllerRender${name==='Candidate'?',isOwnedPresentationControllerMatrix':''}}from'./studio/resource-validation/native-controller-render.ts';
export{materializePresentationControllerNumbers}from'./studio/resource-validation/native-controller-number-admission.ts';`,resolveDir:process.cwd(),loader:'ts'},
  outfile:p,bundle:true,platform:'browser',format:'iife',globalName:name,metafile:true,logLevel:'silent',plugins:[{name:'private-owned-proof',setup(b){
   b.onLoad({filter:/(?:native-controller-palette|native-controller-render|native-controller-number-admission)\.ts$/},a=>{
    const row=Object.values(spec.sources).find(r=>resolve(r.source)===resolve(a.path));assert(row);
    return{contents:readFileSync(row[name==='Baseline'?'snapshot':'candidate'],'utf8'),loader:'ts',resolveDir:dirname(a.path)};
   });
  }}]});files.push(p);save(name+'-meta.json',JSON.stringify(result.metafile));for(const q of Object.keys(result.metafile.inputs))if(q!=='<stdin>')inputs.add(resolve(q));
}
function browser(fixture){
 const apis=[Baseline,Candidate],check=(v,m)=>{if(!v)throw Error(m);},key=v=>JSON.stringify(v,(_k,x)=>typeof x==='number'?(Object.is(x,-0)?'-0':String(x)):x),equal=(a,b,m)=>check(key(a)===key(b),m);
 const outcome=fn=>{try{return{value:fn()};}catch(e){return{error:{name:e.name,message:e.message,issues:e.issues}};}};
 const changed=structuredClone(fixture.samples);changed.forEach((s,n)=>s.actors.forEach((a,i)=>Object.values(a.boneWorlds).forEach((m,j)=>{m[12]+=i*.173+n*.013+j*.007;})));
 const packet=s=>({version:'native-controller-render/1',catalog:fixture.catalog,observation:{version:'native-animation-pose-observation/1',session:'session:owned-palette',revision:'owned-palette',tick:s.tick,actors:s.actors}});
 const modes=[{name:'recorded',samples:fixture.samples},{name:'all-changing',samples:changed}];
 for(const m of modes)m.wires=m.samples.map(s=>Baseline.packNativeControllerRender(packet(s)));
 const actors=fixture.samples[0].actors.map(a=>a.instance),arms=[1,4].map(parts=>({parts,skins:fixture.skins.slice(0,parts),
  plans:apis.map(api=>new api.NativeControllerPalettePlan(fixture.skins.slice(0,parts),actors,fixture.pins,parts))}));
 const value=(f,skins)=>({report:f.report(),palettes:actors.map(a=>skins.map(s=>Array.from(f.packedPalette(a,s.id)))),weights:actors.map(a=>f.morphWeights(a))});
 let bytePairs=0,errors=0,customCases=0;
 for(const arm of arms)for(const mode of modes)for(const wire of mode.wires){
  const fs=apis.map((api,i)=>{const p=api.ownPresentationNativeControllerRender(wire);return arm.plans[i].prepare(p.observation.actors,p.observation.tick);});
  equal(value(fs[0],arm.skins),value(fs[1],arm.skins),'owned frame bytes');
  for(const actor of actors)for(const skin of arm.skins){fs[1].packedPalette(actor,skin.id).fill(255);equal(Array.from(fs[0].packedPalette(actor,skin.id)),Array.from(fs[1].packedPalette(actor,skin.id)),'output isolation');bytePairs++;}
 }
 // Existing finite/affine admission errors and inverse-only singularity/overflow
 // must remain observable in the same operation, including after a failed call.
 for(const arm of arms)for(let mode=0;mode<9;mode++){
  const outcomes=apis.map((api,i)=>{
   const s=structuredClone(fixture.samples[0]),a=s.actors.at(-1),m=Object.values(a.boneWorlds).at(-1);
   if(mode===0)m[0]=NaN;if(mode===1)m[3]=1;if(mode===2)m.fill(0,0,3);if(mode===3)m[12]=1e39;
   if(mode===4)a.committedTick++;if(mode===5)a.instance=s.actors[0].instance;if(mode===6)a.deformation.morphWeights['morph:lift']=2;
   if(mode===7)m[0]=Infinity;if(mode===8){m[0]=1e-100;m[5]=1e-100;m[10]=1e-100;m[12]=1e300;}
   return outcome(()=>{const p=api.ownPresentationNativeControllerRender(Baseline.packNativeControllerRender(packet(s)));return value(arm.plans[i].prepare(p.observation.actors,p.observation.tick),arm.skins);});
  });
  check(outcomes[0].error,'bad input accepted');equal(outcomes[0],outcomes[1],'owned invalid parity');errors++;
 }
 for(const arm of arms)for(let mode=0;mode<7;mode++){
  const outcomes=arm.plans.map(plan=>{
   const s=structuredClone(fixture.samples[0]),m=Object.values(s.actors.at(-1).boneWorlds)[3],original=m.slice(),reads=[];
   if(mode===0)m[Symbol.iterator]=function*(){reads.push('iterator');yield* original;yield 1;};
   if(mode===1){m.some=()=>{reads.push('some');return false;};m[Symbol.iterator]=function*(){reads.push('iterator');yield NaN;yield* original.slice(1);};}
   if(mode===2){m[0]=Infinity;m.some=()=>{reads.push('some');return false;};}
   if(mode===3){let n=0;Object.defineProperty(m,0,{get(){reads.push('getter');return++n===1?original[0]:NaN;}});}
   if(mode===4){m.some=()=>{reads.push('some');return false;};m[Symbol.iterator]=function*(){reads.push('iterator');yield* original;};}
   if(mode===5)m.some=function(fn){reads.push('reentrant');plan.prepare(fixture.samples[0].actors,fixture.samples[0].tick);return Array.prototype.some.call(this,fn);};
   if(mode===6)for(const a of s.actors)for(const value of Object.values(a.boneWorlds)){const copy=value.slice();value[Symbol.iterator]=function*(){reads.push('oversized');yield* copy;yield 13;};}
   return{result:outcome(()=>value(plan.prepare(s.actors,s.tick),arm.skins)),reads};
  });equal(outcomes[0],outcomes[1],'generic custom methods unchanged');customCases++;
 }
 const wire=structuredClone(modes[0].wires[0]),owned=Candidate.ownPresentationNativeControllerRender(wire),first=()=>Object.values(owned.observation.actors[0].boneWorlds)[0];
 new Float64Array(wire.values).fill(NaN);check(first().every(Number.isFinite),'caller wire detached');
 check(Candidate.isOwnedPresentationControllerMatrix(first())&&Object.isFrozen(first()),'private proof');
 const forged=Object.freeze([...first()]);check(!Candidate.isOwnedPresentationControllerMatrix(forged),'frozen caller cannot mint');
 check(!Candidate.isOwnedPresentationControllerMatrix(structuredClone(first())),'clone cannot mint');
 const unsafe=Candidate.materializePresentationControllerNumbers(modes[0].wires[0]);
 check(!Candidate.isOwnedPresentationControllerMatrix(Object.values(unsafe.actors[0].boneWorlds)[0]),'pure materializer cannot mint');
 check(!Candidate.isOwnedPresentationControllerMatrix(Object.values(Candidate.ownNativeControllerRender(packet(fixture.samples[0])).observation.actors[0].boneWorlds)[0]),'canonical ownership alone insufficient');
 const transferred=structuredClone(modes[0].wires[0]),buffer=transferred.values,p=Candidate.ownTransferredPresentationNativeControllerRender(transferred);
 check(buffer.byteLength===0,'transfer alias detached');check(Candidate.isOwnedPresentationControllerMatrix(Object.values(p.observation.actors[0].boneWorlds)[0]),'transferred private proof');
 const held=arms[1].plans[1].prepare(owned.observation.actors,owned.observation.tick),before=value(held,arms[1].skins);
 for(const s of changed)arms[1].plans[1].prepare(s.actors,s.tick);
 equal(value(held,arms[1].skins),before,'held frame remains detached');
 const timing=[];
 for(const arm of arms)for(const mode of modes)for(const scope of ['first-read','admission-plus-prepare','generic']){
  const run=(index,count)=>{
   const api=apis[index],packets=scope==='first-read'?Array.from({length:count},(_,n)=>api.ownPresentationNativeControllerRender(mode.wires[n%10])):null;
   let sum=0;const start=performance.now();
   for(let n=0;n<count;n++){
    const o=scope==='generic'?mode.samples[n%10]:(packets?.[n]??api.ownPresentationNativeControllerRender(mode.wires[n%10])).observation;
    sum+=arm.plans[index].prepare(o.actors,o.tick).report().bytes;
   }return{ms:(performance.now()-start)/count,sum};
  };
  run(0,80);run(1,80);const rows=[];
  for(let round=0;round<21;round++){const v=[];for(const i of round%2?[1,0]:[0,1])v[i]=run(i,20);equal(v[0].sum,v[1].sum,'complete timed work');rows.push({round,originalMs:v[0].ms,candidateMs:v[1].ms});}
  timing.push({parts:arm.parts,mode:mode.name,scope,rows});
 }
 return{status:'PASS',verify:{bytePairs,errors,customCases,ownershipControls:7,heldFrame:true,outputIsolation:true},timing};
}
save('test.js','window.run=()=>('+browser.toString()+')('+JSON.stringify(fixture)+');');
const html=save('index.html','<script src="Baseline.js"></script><script src="Candidate.js"></script><script src="test.js"></script>'),raw=join(out,'result.json');files.push(raw);
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const result=await w.webContents.executeJavaScript('window.run()');fs.writeFileSync(${JSON.stringify(raw)},JSON.stringify({...result,versions:process.versions}));w.close();app.exit(0);}catch(e){fs.writeFileSync(${JSON.stringify(raw)},JSON.stringify({status:'FAIL',error:String(e.stack)}));if(w)w.close();app.exit(1);}});`);
await runEngineGate('N08','engine-product-development/1','palette-owned-admission','PRIVATE_FINITE_PROOF_FULL_INVERSE_RETAINED',[
 {id:'owner-proof-generic-errors-detachment-held-frame-and-complete-preparation',run(){
  const p=spawnSync(electron,[main],{encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:4*1024*1024});save('process.json',JSON.stringify({exit:p.status,error:p.error?.message,stdout:p.stdout,stderr:p.stderr}));assert(!p.error);
  const r=JSON.parse(readFileSync(raw,'utf8'));assert.equal(p.status,0,r.error);assert.equal(r.status,'PASS');
  assert.equal(r.verify.bytePairs,3200);assert.equal(r.verify.errors,18);assert.equal(r.verify.customCases,14);assert.equal(r.timing.length,12);
  const timing=r.timing.map(t=>{assert.equal(t.rows.length,21);const median=vs=>vs.toSorted((a,b)=>a-b)[10],a=median(t.rows.map(r=>r.originalMs)),b=median(t.rows.map(r=>r.candidateMs));return{parts:t.parts,mode:t.mode,scope:t.scope,originalMs:a,candidateMs:b,reduction:1-b/a};});
  const decision=timing.filter(t=>t.scope==='first-read'&&t.mode==='recorded').every(t=>t.reduction>=.10)?'ELIGIBLE_FOR_ORDINARY_TRIAL':'REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED';
  const a={decision,verify:r.verify,timing,productionChanged:false};save('analysis.json',JSON.stringify(a,null,2));return a;
 }}
],[...inputs],()=>files);
