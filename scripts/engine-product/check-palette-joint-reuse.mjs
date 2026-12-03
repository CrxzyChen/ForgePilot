/** Exact within-call reuse, measured on complete palettes in real Electron. */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {build} from 'esbuild';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-PALETTE-JOINT-REUSE.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
assert.equal(hashFile(spec.source),spec.sourceSha256);assert.equal(hashFile(spec.snapshot),spec.sourceSha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/palette-joint-reuse-check-')),files=[],inputs=new Set([contract,spec.source,spec.snapshot,import.meta.filename,electron]);
function save(name,value){const p=join(out,name);writeFileSync(p,value);files.push(p);return p;}
let candidateSource=readFileSync(spec.snapshot,'utf8');
function replace(a,b){assert.equal(candidateSource.split(a).length,2,a);candidateSource=candidateSource.replace(a,()=>b);}
replace('    const first=new Float64Array(16),second=new Float64Array(16);',
 `    const first=new Float64Array(16),second=new Float64Array(16);
    // Invocation-local: validation still runs for every supplied world.
    const priorWorlds=this.#groups.map(()=>new Array<AnimationMatrix|undefined>(16));
    const priorPalettes=this.#groups.map(()=>new Array<Float32Array|undefined>(16));`);
replace('      const palettes=this.#groups.map(group=>{','      const palettes=this.#groups.map((group,groupIndex)=>{');
replace('          multiplyAnimationMatricesInto(group.inverseMesh,worlds.get(group.boneIds[i]!)!,first);',
 `          const world=worlds.get(group.boneIds[i]!)!,prior=priorWorlds[groupIndex]![i];
          if(prior&&world.every((value,lane)=>Object.is(value,prior[lane]))){
            const packed=priorPalettes[groupIndex]![i]!;
            for(let lane=0;lane<16;lane++)values[i*16+lane]=packed[i*16+lane]!;
            jointMatrices++;continue;
          }
          multiplyAnimationMatricesInto(group.inverseMesh,world,first);`);
replace('values.set(m,i*16);jointMatrices++;','values.set(m,i*16);jointMatrices++;\n          priorWorlds[groupIndex]![i]=world;priorPalettes[groupIndex]![i]=values;');
const candidate=save('candidate.ts',candidateSource);
const receipt=resolve('artifacts/engine-functional/R15/controller-project-admission/run-kuv0IQ/result.json'),gate=JSON.parse(readFileSync(receipt,'utf8'));inputs.add(receipt);
assert.equal(gate.status,'PASS');assert.equal(gate.cases.length,6);assert(!gate.failures.length&&!gate.skips.length);
const jp=Object.keys(gate.artifactHashes).find(p=>p.endsWith('journey.json')),sp=Object.keys(gate.artifactHashes).find(p=>/[\\/]animations[\\/]source.animation.json$/u.test(p));
for(const p of[jp,sp]){assert.equal(hashFile(p),gate.artifactHashes[p]);inputs.add(p);}
const journey=JSON.parse(readFileSync(jp,'utf8')),model=JSON.parse(readFileSync(sp,'utf8'));
const fixture={skins:model.skins,samples:journey.samples,pins:{poseSourceHash:journey.catalog.poseSourceHash,constraintHash:journey.catalog.constraintHash,morphHash:journey.catalog.morphHash,baseHash:journey.catalog.baseHash,targetIds:['morph:lift','morph:spread']}};
const mathPath=resolve('studio/engine-math/animation-math.ts'),math=readFileSync(mathPath,'utf8');inputs.add(mathPath);
const signature=/export function multiplyAnimationMatricesInto\([\s\S]*?\):[^{]+\{/u,match=math.match(signature);assert(match);
const instrumentedMath='let matrixProductCalls=0;export function takeMatrixProductCalls(){const result=matrixProductCalls;matrixProductCalls=0;return result;}\n'+math.replace(match[0],match[0]+'matrixProductCalls++;');
for(const[name,contents]of[['Baseline',readFileSync(spec.snapshot,'utf8')],['Candidate',candidateSource]]){
 const p=join(out,name+'.js'),result=await build({stdin:{contents:`export{NativeControllerPalettePlan}from'./studio/animation/native-controller-palette.ts';export{takeMatrixProductCalls}from'./studio/engine-math/animation-math.ts';`,resolveDir:process.cwd(),loader:'ts'},outfile:p,bundle:true,platform:'browser',format:'iife',globalName:name,metafile:true,logLevel:'silent',plugins:[{name:'joint-reuse',setup(b){b.onLoad({filter:/native-controller-palette\.ts$/},a=>({contents,loader:'ts',resolveDir:dirname(a.path)}));b.onLoad({filter:/animation-math\.ts$/},a=>({contents:instrumentedMath,loader:'ts',resolveDir:dirname(a.path)}));}}]});
 files.push(p);save(name+'-meta.json',JSON.stringify(result.metafile));for(const p of Object.keys(result.metafile.inputs))if(p!=='<stdin>')inputs.add(resolve(p));
}
function browserTests(fixture){
 const apis=[Baseline,Candidate],check=(v,m)=>{if(!v)throw Error(m);},key=v=>JSON.stringify(v,(_k,x)=>typeof x==='number'?(Object.is(x,-0)?'-0':String(x)):x),equal=(a,b,m)=>check(key(a)===key(b),m);
 const actors=fixture.samples[0].actors.map(a=>a.instance);
 const arms=[1,4].map(parts=>({parts,skins:fixture.skins.slice(0,parts),plans:apis.map(api=>new api.NativeControllerPalettePlan(fixture.skins.slice(0,parts),actors,fixture.pins,parts))}));
 const changed=fixture.samples.map((s,n)=>{const v=structuredClone(s);v.actors.forEach((a,i)=>Object.values(a.boneWorlds).forEach((m,j)=>{m[12]+=i*.173+n*.013+j*.007;}));return v;});
 const frameValue=(f,skins)=>({report:f.report(),palettes:actors.map(a=>skins.map(s=>Array.from(f.packedPalette(a,s.id)))),weights:actors.map(a=>f.morphWeights(a))});
 const outcome=fn=>{try{return{value:fn()};}catch(e){return{error:{name:e.name,message:e.message,issues:e.issues}};}};
 window.verify=()=>{
  let palettePairs=0,invalidPoses=0;const work=[];
  for(const arm of arms)for(const [mode,samples]of[['recorded',fixture.samples],['all-changing',changed]])for(const sample of samples){
   const values=apis.map((api,i)=>{api.takeMatrixProductCalls();const f=arm.plans[i].prepare(sample.actors,sample.tick);return{frame:f,calls:api.takeMatrixProductCalls()};});
   equal(frameValue(values[0].frame,arm.skins),frameValue(values[1].frame,arm.skins),'full frame bytes/report/weights');
   check(values[1].calls<=values[0].calls,'multiply work increased');work.push({parts:arm.parts,mode,tick:sample.tick,baseline:values[0].calls,candidate:values[1].calls});
   for(const actor of actors)for(const skin of arm.skins){const bytes=values[1].frame.packedPalette(actor,skin.id);bytes.fill(255);equal(Array.from(values[0].frame.packedPalette(actor,skin.id)),Array.from(values[1].frame.packedPalette(actor,skin.id)),'returned byte detachment');palettePairs++;}
  }
  for(const arm of arms)for(let mode=0;mode<8;mode++){
   const outcomes=arm.plans.map(plan=>{const s=structuredClone(fixture.samples[0]),p=s.actors.at(-1),bone=Object.keys(p.boneWorlds).at(-1);
    if(mode===0)p.boneWorlds[bone][0]=NaN;if(mode===1)p.boneWorlds[bone][3]=1;if(mode===2)p.boneWorlds[bone].fill(0,0,3);
    if(mode===3)p.boneWorlds[bone][12]=1e39;if(mode===4)p.committedTick++;if(mode===5)p.instance=s.actors[0].instance;
    if(mode===6)p.deformation.morphWeights['morph:lift']=2;if(mode===7)p.boneWorlds[bone][0]=Infinity;
    return outcome(()=>frameValue(plan.prepare(s.actors,s.tick),arm.skins));});
   check(outcomes[0].error,'invalid pose accepted');equal(outcomes[0],outcomes[1],'error parity');invalidPoses++;
   const sample=fixture.samples[0];equal(...arm.plans.map(p=>frameValue(p.prepare(sample.actors,sample.tick),arm.skins)),'recover after failure');
  }
  let getterCases=0;for(const arm of arms){
   const results=arm.plans.map(plan=>{const s=structuredClone(fixture.samples[0]),reads=[];for(let i=0;i<s.actors.length;i++)for(const [bone,m]of Object.entries(s.actors[i].boneWorlds)){
    m[1]=i%2?-0:0;s.actors[i].boneWorlds[bone]=new Proxy(m,{get(t,k){reads.push(i+':'+bone+':'+String(k));return t[k];}});}
    return{result:outcome(()=>frameValue(plan.prepare(s.actors,s.tick),arm.skins)),reads};});equal(results[0],results[1],'getter reads and signed zero');getterCases++;
   const first=fixture.samples[0],held=arm.plans.map(p=>p.prepare(first.actors,first.tick));const before=held.map(f=>frameValue(f,arm.skins));
   for(const s of changed)for(const p of arm.plans)p.prepare(s.actors,s.tick);
   equal(held.map(f=>frameValue(f,arm.skins)),before,'held frame unchanged');
  }
  check(work.filter(r=>r.mode==='recorded').every(r=>r.candidate<r.baseline),'no measured duplicate elimination');
  return{palettePairs,invalidPoses,getterCases,work,heldFrame:true,detachedOutput:true,failedCallCacheDiscarded:true};
 };
 window.timing=()=>{
  const result=[];for(const arm of arms)for(const [mode,samples]of[['recorded',fixture.samples],['all-changing',changed]]){
   const run=(index,count)=>{let sum=0;for(let n=0;n<count;n++){const s=samples[n%10];sum+=arm.plans[index].prepare(s.actors,s.tick).report().bytes;}return sum;};
   run(0,80);run(1,80);const rows=[];
   for(let round=0;round<21;round++){const v=[];for(const i of round%2?[1,0]:[0,1]){const start=performance.now(),sum=run(i,20);v[i]={ms:(performance.now()-start)/20,sum};}equal(v[0].sum,v[1].sum,'timed work');rows.push({round,originalMs:v[0].ms,candidateMs:v[1].ms});}
   result.push({parts:arm.parts,mode,rows});
  }return result;
 };
}
save('test.js','('+browserTests.toString()+')('+JSON.stringify(fixture)+');');
const html=save('index.html','<script src="Baseline.js"></script><script src="Candidate.js"></script><script src="test.js"></script>'),result=join(out,'result.json');files.push(result);
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const verify=await w.webContents.executeJavaScript('window.verify()'),timing=await w.webContents.executeJavaScript('window.timing()');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'PASS',versions:process.versions,verify,timing}));w.close();app.exit(0);}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e.stack)}));if(w)w.close();app.exit(1);}});`);
await runEngineGate('N08','engine-product-development/1','palette-joint-reuse','EXACT_WITHIN_CALL_JOINT_REUSE_COMPLETE_PALETTE_NOT_ORDINARY_LATENCY',[
 {id:'same-bytes-errors-readorder-detachment-held-frames-and-real-electron-complete-work',run(){
  const p=spawnSync(electron,[main],{encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:4*1024*1024});save('process.json',JSON.stringify({exit:p.status,error:p.error?.message,stdout:p.stdout,stderr:p.stderr}));assert(!p.error);
  const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(p.status,0,r.error);assert.equal(r.status,'PASS');assert.equal(r.verify.palettePairs,3200);assert.equal(r.verify.invalidPoses,16);assert.equal(r.verify.getterCases,2);assert.equal(r.verify.work.length,40);
  const median=v=>v.toSorted((a,b)=>a-b)[10],timing=r.timing.map(v=>{const original=median(v.rows.map(r=>r.originalMs)),candidate=median(v.rows.map(r=>r.candidateMs));return{parts:v.parts,mode:v.mode,originalMedianMs:original,candidateMedianMs:candidate,reduction:1-candidate/original};});
  const decision=timing.filter(r=>r.mode==='recorded').every(r=>r.reduction>=.10)?'ELIGIBLE_FOR_ORDINARY_TRIAL':'REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED';
  const a={decision,timing,verify:r.verify,candidate,candidateSha256:hashFile(candidate),productionChanged:false};save('analysis.json',JSON.stringify(a,null,2));return a;
 }}
],[...inputs],()=>files);
