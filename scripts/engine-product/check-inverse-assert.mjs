/** Compare complete palette preparation and exact scratch arithmetic in Electron. */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {build} from 'esbuild';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-INVERSE-ASSERT.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
assert.equal(hashFile(spec.source),spec.sourceSha256);assert.equal(hashFile(spec.snapshot),spec.sourceSha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/inverse-assert-check-')),files=[],inputs=new Set([import.meta.filename,contract,spec.source,spec.snapshot]);
function save(name,content){const p=join(out,name);writeFileSync(p,content);files.push(p);return p;}
const original=readFileSync(spec.snapshot,'utf8');
const normalized=original.replaceAll('\r\n','\n');const start=normalized.indexOf('  if (\n    m.some'),end=normalized.indexOf('  const result = output ??',start);assert(start>0&&end>start);
const helper=`
/** Validate an inverse that the caller does not consume. Preserve the same
 * coefficient/translation arithmetic and all finite, affine and range checks. */
export function assertAnimationMatrixInverse(m:AnimationMatrix,path='/matrix'):void {
${normalized.slice(start,end)}
  const r0=(e*i-f*h)/determinant,r1=(f*g-d*i)/determinant,r2=(d*h-e*g)/determinant;
  const r4=(c*h-b*i)/determinant,r5=(a*i-c*g)/determinant,r6=(b*g-a*h)/determinant;
  const r8=(b*f-c*e)/determinant,r9=(c*d-a*f)/determinant,r10=(a*e-b*d)/determinant;
  const r12=-(r0*m[12]+r4*m[13]+r8*m[14]);
  const r13=-(r1*m[12]+r5*m[13]+r9*m[14]);
  const r14=-(r2*m[12]+r6*m[13]+r10*m[14]);
  // The other four affine lanes are literal0,0,0,1 in the original inverse.
  if(!Number.isFinite(r0)||!Number.isFinite(r1)||!Number.isFinite(r2)
    ||!Number.isFinite(r4)||!Number.isFinite(r5)||!Number.isFinite(r6)
    ||!Number.isFinite(r8)||!Number.isFinite(r9)||!Number.isFinite(r10)
    ||!Number.isFinite(r12)||!Number.isFinite(r13)||!Number.isFinite(r14))
    matrixError(path,'Matrix inverse overflowed.');
}
`;
const candidate=save('candidate.ts',original+helper);
const paletteSpec=spec.sources[1];assert.equal(hashFile(paletteSpec.path),paletteSpec.sha256);assert.equal(hashFile(paletteSpec.snapshot),paletteSpec.sha256);inputs.add(paletteSpec.path);inputs.add(paletteSpec.snapshot);
let paletteCandidate=readFileSync(paletteSpec.snapshot,'utf8');
for(const[before,after]of [
 ['{invertAnimationMatrix,multiplyAnimationMatricesInto}','{invertAnimationMatrix,assertAnimationMatrixInverse,multiplyAnimationMatricesInto}'],
 ['inverseScratch?:Float64Array','validateInverseOnly=false'],
 ["if(inverseScratch)invertAnimationMatrix(copy,'/matrix',inverseScratch);else invertAnimationMatrix(copy);","if(validateInverseOnly)assertAnimationMatrixInverse(copy,'/matrix');else invertAnimationMatrix(copy);"],
 [',inverseScratch=new Float64Array(16)',''],
 ['matrix(pose.boneWorlds[id],inverseScratch)','matrix(pose.boneWorlds[id],true)'],
]){assert.equal(paletteCandidate.split(before).length,2,before);paletteCandidate=paletteCandidate.replace(before,after);}
const paletteCandidatePath=save('palette-candidate.ts',paletteCandidate);
const receipt=resolve('artifacts/engine-functional/R15/controller-project-admission/run-kuv0IQ/result.json'),gate=JSON.parse(readFileSync(receipt,'utf8'));inputs.add(receipt);
assert.equal(gate.status,'PASS');assert.equal(gate.cases.length,6);assert.deepEqual(gate.failures,[]);assert.deepEqual(gate.skips,[]);
const journeyPath=Object.keys(gate.artifactHashes).find(p=>p.endsWith('journey.json'));
const sourcePath=Object.keys(gate.artifactHashes).find(p=>/[\\/]animations[\\/]source.animation.json$/u.test(p));
for(const p of [journeyPath,sourcePath]){assert.equal(hashFile(p),gate.artifactHashes[p]);inputs.add(p);}
const journey=JSON.parse(readFileSync(journeyPath,'utf8')),model=JSON.parse(readFileSync(sourcePath,'utf8'));
const fixture={skins:model.skins,samples:journey.samples,pins:{poseSourceHash:journey.catalog.poseSourceHash,constraintHash:journey.catalog.constraintHash,morphHash:journey.catalog.morphHash,baseHash:journey.catalog.baseHash,targetIds:['morph:lift','morph:spread']}};
assert.equal(fixture.samples.length,10);assert(fixture.samples.every(s=>s.actors.length===32));
for(const[name,source]of [['Baseline',original+"\nexport function assertAnimationMatrixInverse(m,path='/matrix'){invertAnimationMatrix(m,path);}"],['Candidate',readFileSync(candidate,'utf8')]]){
 const bundle=join(out,name+'.js');
 const built=await build({stdin:{contents:`export {NativeControllerPalettePlan} from './studio/animation/native-controller-palette.ts';export {multiplyAnimationMatricesInto,invertAnimationMatrix,assertAnimationMatrixInverse} from './studio/engine-math/animation-math.ts';`,resolveDir:process.cwd(),loader:'ts'},outfile:bundle,bundle:true,platform:'browser',format:'iife',globalName:name,metafile:true,logLevel:'silent',plugins:[{name:'frozen-math',setup(b){b.onLoad({filter:/animation-math\.ts$/},args=>({contents:source,loader:'ts',resolveDir:dirname(args.path)}));b.onLoad({filter:/native-controller-palette\.ts$/},args=>({contents:name==='Candidate'?paletteCandidate:readFileSync(paletteSpec.snapshot,'utf8'),loader:'ts',resolveDir:dirname(args.path)}));}}]});
 files.push(bundle);save(name+'-meta.json',JSON.stringify(built.metafile));for(const p of Object.keys(built.metafile.inputs))if(p!=='<stdin>')inputs.add(resolve(p));
}
save('test.js',`const fixture=${JSON.stringify(fixture)};
const check=(v,m)=>{if(!v)throw Error(m)},key=v=>JSON.stringify(v,(_k,x)=>typeof x==='number'?(Object.is(x,-0)?'-0':String(x)):x),equal=(a,b,m)=>check(key(a)===key(b),m);
const apis=[Baseline,Candidate],actors=fixture.samples[0].actors.map(a=>a.instance),plans=apis.map(a=>new a.NativeControllerPalettePlan(fixture.skins,actors,fixture.pins));
const outcome=fn=>{try{return{value:Array.from(fn())}}catch(e){return{error:{name:e.name,message:e.message,issues:e.issues}}}};
window.verify=()=>{
 let seed=1801,matrices=0,rejections=0,palettes=0;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
 const compare=(a,b)=>{const r=apis.map(api=>outcome(()=>api.multiplyAnimationMatricesInto(a,b,new Float64Array(16))));equal(r[0],r[1],'matrix result/order');matrices++;if(r[0].error)rejections++};
 for(let n=0;n<2000;n++)compare(Array.from({length:16},()=>random()*20-10),Array.from({length:16},()=>random()*20-10));
 for(let lane=0;lane<16;lane++)for(const v of [0,-0,NaN,Infinity,-Infinity,Number.MAX_VALUE])for(const side of [0,1]){const a=new Array(16).fill(-0),b=new Array(16).fill(1);(side?b:a)[lane]=v;compare(a,b);}
 let inverseCases=0,inverseRejects=0,customCases=0;const identity=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
 const inverseCompare=(matrix)=>{const rows=apis.map(api=>{const storage=new Float64Array(16).fill(123);const result=outcome(()=>api.invertAnimationMatrix(matrix,'/fixture',storage));let assertion;try{api.assertAnimationMatrixInverse(matrix,'/fixture');assertion={valid:true}}catch(e){assertion={error:{name:e.name,message:e.message,issues:e.issues}}}equal(assertion,result.error?{error:result.error}:{valid:true},'assertion versus original inverse');return{result,assertion,storage:Array.from(storage)}});equal(rows[0],rows[1],'inverse values/errors/partial stores');inverseCases++;if(rows[0].result.error)inverseRejects++;};
 for(let lane=0;lane<16;lane++)for(const value of [0,-0,NaN,Infinity,-Infinity,1e-320,1e-13,1e-12,1e-11,1e150,1e308]){const m=[...identity];m[lane]=value;inverseCompare(m);}
 for(const s of fixture.samples)for(const a of s.actors)for(const m of Object.values(a.boneWorlds))inverseCompare(m);
 for(let mode=0;mode<4;mode++){const rows=apis.map(api=>{let calls=0,storage=new Float64Array(16);const some=()=>{calls++;return true};let cleanup=()=>{};
  if(mode===0)storage.some=some;
  if(mode===1){class Sub extends Float64Array{some(){return some()}}storage=new Sub(16);}
  if(mode===2){Object.defineProperty(storage,'some',{get(){calls++;return some}});}
  if(mode===3){Object.defineProperty(Float64Array.prototype,'some',{configurable:true,value:some});cleanup=()=>delete Float64Array.prototype.some;}
  let result;try{result=outcome(()=>api.invertAnimationMatrix(identity,'/fixture',storage));}finally{cleanup();}return{result,calls,storage:Array.from(storage)}});equal(rows[0],rows[1],'custom some dispatch');check(rows[0].result.error,'custom inverse failure');customCases++;}
 let assertionReadCases=0;for(let n=0;n<32;n++){const m=[...identity];m[12]=n*.03;const rows=apis.map(api=>{const reads=[],proxy=new Proxy(m,{get(t,k,receiver){reads.push(String(k));return Reflect.get(t,k,receiver)}});api.assertAnimationMatrixInverse(proxy,'/fixture');return reads});equal(rows[0],rows[1],'assertion matrix read order');assertionReadCases++;}
 let accessCases=0;for(const alias of [false,true]){
  const rows=apis.map(api=>{const buffer=new ArrayBuffer(256),a=new Float64Array(buffer,0,16),b=new Float64Array(16).fill(2),output=alias?new Float64Array(buffer,0,16):new Float64Array(16);a.fill(1);const reads=[];
   const wrap=(value,name)=>new Proxy(value,{get(t,k){reads.push(name+String(k));return t[k]}});return{result:outcome(()=>api.multiplyAnimationMatricesInto(wrap(a,'a'),wrap(b,'b'),output)),reads,output:Array.from(output)}});equal(rows[0],rows[1],'getter and distinct view alias');accessCases++;
 }
 for(const sample of fixture.samples){const frames=plans.map(p=>p.prepare(sample.actors,sample.tick));equal(frames[0].report(),frames[1].report(),'report');for(const actor of actors)for(const skin of fixture.skins){const bytes=frames.map(f=>f.packedPalette(actor,skin.id));equal(Array.from(bytes[0]),Array.from(bytes[1]),'palette bytes');bytes[1].fill(255);equal(Array.from(frames[1].packedPalette(actor,skin.id)),Array.from(bytes[0]),'detachment');palettes++;}}
 let invalidPoses=0;for(let mode=0;mode<7;mode++){const rows=apis.map((_a,i)=>{const sample=structuredClone(fixture.samples[0]),p=sample.actors.at(-1),bone=Object.keys(p.boneWorlds).at(-1);if(mode===0)p.boneWorlds[bone][0]=NaN;if(mode===1)p.boneWorlds[bone][3]=1;if(mode===2)p.boneWorlds[bone].fill(0,0,3);if(mode===3)p.boneWorlds[bone][12]=1e39;if(mode===4)p.committedTick++;if(mode===5)p.instance=sample.actors[0].instance;if(mode===6)p.deformation.morphWeights['morph:lift']=2;try{plans[i].prepare(sample.actors,sample.tick);return{accepted:true}}catch(e){return{error:{name:e.name,message:e.message,issues:e.issues}}}});check(rows[0].error,'invalid pose accepted');equal(rows[0],rows[1],'pose error');invalidPoses++;}
 const held=plans.map(p=>p.prepare(fixture.samples[0].actors,fixture.samples[0].tick));for(const p of plans)p.prepare(fixture.samples[1].actors,fixture.samples[1].tick);equal(Array.from(held[0].packedPalette(actors[0],fixture.skins[0].id)),Array.from(held[1].packedPalette(actors[0],fixture.skins[0].id)),'held frame');
 return{matrices,rejections,accessCases,palettes,invalidPoses,inverseCases,inverseRejects,customCases,assertionReadCases,heldFrame:true,detachedOutput:true};
};
window.timing=()=>{const run=(index,count)=>{let total=0;for(let n=0;n<count;n++){const s=fixture.samples[n%10];total+=plans[index].prepare(s.actors,s.tick).report().bytes;}return total};run(0,80);run(1,80);const rows=[];for(let round=0;round<21;round++){const values=[];for(const i of round%2?[1,0]:[0,1]){const start=performance.now(),sum=run(i,20);values[i]={ms:(performance.now()-start)/20,sum}}equal(values[0].sum,values[1].sum,'work mismatch');rows.push({round,originalMs:values[0].ms,candidateMs:values[1].ms});}return rows;};`);
const html=save('index.html','<script src="Baseline.js"></script><script src="Candidate.js"></script><script src="test.js"></script>');
const result=join(out,'result.json');files.push(result);
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user-data'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const verify=await w.webContents.executeJavaScript('window.verify()'),timing=await w.webContents.executeJavaScript('window.timing()');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'PASS',versions:process.versions,verify,timing}));w.close();app.exit(0);}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e.stack)}));if(w)w.close();app.exit(1);}});`);
await runEngineGate('N08','engine-product-development/1','inverse-assert','EXACT_INVERSE_ASSERTION_AND_COMPLETE_PALETTE_PREPARATION_NOT_ORDINARY_LATENCY',[
 {id:'exact-ordered-matrices-complete-palettes-and-alternating-electron-timing',run(){const proc=spawnSync(electron,[main],{windowsHide:true,encoding:'utf8',timeout:90000,maxBuffer:4*1024*1024});save('process.json',JSON.stringify({exit:proc.status,error:proc.error?.message,stdout:proc.stdout,stderr:proc.stderr}));assert(!proc.error);const data=JSON.parse(readFileSync(result,'utf8'));assert.equal(proc.status,0,data.error);assert.equal(data.status,'PASS');assert.equal(data.verify.palettes,1280);assert.equal(data.verify.matrices,2192);assert.equal(data.verify.invalidPoses,7);assert.equal(data.verify.inverseCases,5296);assert.equal(data.verify.customCases,4);assert.equal(data.verify.assertionReadCases,32);
 const median=a=>a.toSorted((a,b)=>a-b)[Math.floor(a.length/2)],originalMedianMs=median(data.timing.map(r=>r.originalMs)),candidateMedianMs=median(data.timing.map(r=>r.candidateMs));
 const analysis={originalMedianMs,candidateMedianMs,reduction:1-candidateMedianMs/originalMedianMs,verify:data.verify,productionChanged:false,candidate,candidateSha256:hashFile(candidate),paletteCandidate:paletteCandidatePath,paletteCandidateSha256:hashFile(paletteCandidatePath)};analysis.candidateDecision=analysis.reduction>=.10?'ELIGIBLE_FOR_ORDINARY_TRIAL':'REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED';save('analysis.json',JSON.stringify(analysis,null,2));return analysis;}
}],[...inputs],()=>files);
