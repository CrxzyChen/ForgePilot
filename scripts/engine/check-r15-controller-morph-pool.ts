import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';
import {NativeRuntimeClient} from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {validateNativeAnimationPoseObservation} from '../../studio/resource-validation/native-animation-pose.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-controller-morph-pool',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-morph-pool/run-')),files:string[]=[];
const save=(n:string,s:string)=>{const p=join(out,n);writeFileSync(p,s);files.push(p);return p;};
const parent='artifacts/engine-functional/R15/deformation-runtime/run-87tfza/result.json',baseline='artifacts/engine-functional/R15/controller-morph-pool-baseline/run-0LIa2c/result.json';
const report=JSON.parse(readFileSync(parent,'utf8')),sourcePath=Object.keys(report.artifactHashes).find(p=>p.endsWith('program.json'))!;
const program=JSON.parse(readFileSync(sourcePath,'utf8'));
const rename=(value:any,tail:string):any=>typeof value==='string'?value.replaceAll('actor-01','actor-'+tail):Array.isArray(value)?value.map(v=>rename(v,tail)):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([k,v])=>[k,rename(v,tail)])):value;
for(let i=2;i<32;i++){
  const tail=String(i).padStart(2,'0');program.objects.push('actor:actor-'+tail);
  for(const c of program.components.filter(([k]:any)=>k.object==='actor:actor-01')){const copy=rename(c,tail);if(copy[1].component_type==='core:transform3d')copy[1].value.position.x=i*4;program.components.push(copy);}
  program.physics.world.bodies.push(rename(program.physics.world.bodies.find((b:any)=>b.id==='body:actor-01'),tail));
  for(const key of program.engine_write_policy.components.filter((k:any)=>k.object==='actor:actor-01'))program.engine_write_policy.components.push(rename(key,tail));
  for(const name of ['actions','controllers','deformations','events','roots'])program.animation[name].bindings.push(rename(program.animation[name].bindings[1],tail));
  program.animation.bindings.push(rename(program.animation.bindings[1],tail));
  for(const key of program.systems[0].writable.filter((k:any)=>k.object==='actor:actor-01'))program.systems[0].writable.push(rename(key,tail));
}
program.physics.world.capacity=33;
for(const [key,c] of program.components)if(c.component_type==='animation:deformation-parameters'){
  const i=Number(key.object.split('actor-')[1]);c.value.targetY=1+i*.01;c.value.morphA=i/32;
}
program.modules[0].code=program.modules[0].code.replace('for(let i=0;i<2;i++){','for(let i=0;i<32;i++){ctx.writeField("actor:actor-"+String(i).padStart(2,"0"),"instance:deformation","/morphA",Math.sin(ctx.tick/30+i)*.75);');
const sha=(v:Uint8Array|string)=>createHash('sha256').update(v).digest('hex'),sorted=(v:any):any=>Array.isArray(v)?v.map(sorted):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,sorted(v[k])])):v;
const base=new Uint8Array(1536*128),view=new DataView(base.buffer);
for(let i=0;i<1536;i++){const values=[i/1536,0,0,1,0,0,1,0,1,0,0,i%2?-1:1,0,0,1,0];values.forEach((v,j)=>view.setFloat32(i*128+j*4,v,true));view.setUint32(i*128+64,1,true);view.setFloat32(i*128+80,1,true);}
const baseHash=sha(base),cornerIds=Array.from({length:1536},(_,i)=>'vertex:v'+i%256);
const profile=sorted({version:'native-controller-morph/1',baseSourceHash:baseHash,cornerIds,
  targets:[{id:'morph:lift',name:'Lift',defaultWeight:0,deltas:Array.from({length:256},(_,i)=>({vertexId:'vertex:v'+i,position:[0,.125,0],normal:[0,.1,.05],tangent:[0,.02,.04]}))},
    {id:'morph:spread',name:'Spread',defaultWeight:0,deltas:Array.from({length:256},(_,i)=>({vertexId:'vertex:v'+i,position:[.2,0,.01],normal:null,tangent:[0,0,.03]}))}],partTransform:null});
const profileHash=sha(JSON.stringify(profile));program.animation.deformations.morph=profile;
const degenerateProfile=structuredClone(profile);for(const d of degenerateProfile.targets[0].deltas)d.normal=[0,0,-1];
const degenerateHash=sha(JSON.stringify(degenerateProfile));
const runtime=resolve('target/debug/game-runtime.exe');let epochs:any[]=[];
await runEngineGate('R15','r15-render-animation/1','controller-morph-pool','ACTUAL32_RUNTIME_TO_GPU_PARTITION_TRANSACTION_PARTIAL_NOT_ACCEPTED',[
  {id:'actual32-source7-committed-poses-and-two-weights-600ticks-with-complete-physics-restore',async run(){
    const client=new NativeRuntimeClient({executable:runtime,projectRoot:resolve('.')});
    try{
      let identity=await client.request<any>(program),sequence=0;
      const actors=Array.from({length:32},(_,i)=>({instance:'animation-instance:actor-'+String(i).padStart(2,'0'),sourceHash:program.animation.deformations.constraints.poseSourceHash,actorWorld:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1] as any}));
      const observe=async()=>validateNativeAnimationPoseObservation(await client.request({op:'observe_animation_poses',request:{version:'native-animation-pose-observation/1',session:identity.session,revision:identity.revision,expected_tick:identity.tick,actors}}),actors,identity);
      for(let tick=0;tick<=600;tick++){
        if([0,1,16,126,250,331,480,600].includes(tick)){
          const receipt=await observe();assert.equal(receipt.actors.length,32);
          epochs.push(receipt.actors.map(p=>{assert.equal(p.deformation!.morphHash,profileHash);assert.equal(p.deformation!.morphBaseHash,baseHash);return{tick,instance:p.instance,weights:p.deformation!.morphWeights,
            palette:Object.keys(p.boneWorlds).sort((a,b)=>Number(a.split('receiver')[1])-Number(b.split('receiver')[1])).flatMap(id=>p.boneWorlds[id]!)};}));
          if(tick===480){const checkpoint=await client.request({op:'checkpoint_physics',session:identity.session,revision:identity.revision});const previous=identity.session;
            identity=await client.request<any>({op:'restore_physics',program,checkpoint,expected_session:identity.session,expected_revision:identity.revision});sequence=0;assert.notEqual(identity.session,previous);assert.deepEqual((await observe()).actors,receipt.actors);}
        }
        if(tick<600){const r=await client.request<any>({op:'advance',request:{protocol:'native-session/6',session:identity.session,revision:identity.revision,sequence:sequence++,expected_tick:identity.tick,ticks:1,inputs:[[]]}});assert.equal(r.failure,null);identity.tick=r.next_tick;}
      }
      save('program.json',JSON.stringify(program));save('epochs.json',JSON.stringify(epochs));return{actors:32,ticks:600,epochs:8,ownedPoseSnapshots:256,completeSolverRestore:480,guestScalarWrites:true};
    }finally{await client.dispose();}
  }},
  {id:'actual128-gpu-parts-atomic-weights-sharing-errors-budgets-release-and-rebuild',async run(){
    assert.equal(epochs.length,8);
    const pool=resolve('studio/electron/renderer/selected-skin-output-pool.ts').replaceAll('\\','/'),cold=resolve('studio/animation/native-controller-morph-gpu.ts').replaceAll('\\','/'),reference=resolve('studio/animation/animation-morph-gpu-input.ts').replaceAll('\\','/');
    const renderer=save('renderer.ts',`import{SelectedSkinOutputPool}from${JSON.stringify(pool)};import{compileNativeControllerMorphGpuInput,nativeControllerMorphGpuPart,nativeControllerMorphGpuWeights}from${JSON.stringify(cold)};import{compileAnimationMorphGpuInput}from${JSON.stringify(reference)};
const epochs=${JSON.stringify(epochs)},profile=${JSON.stringify(profile)},profileHash=${JSON.stringify(profileHash)},degenerateProfile=${JSON.stringify(degenerateProfile)},degenerateHash=${JSON.stringify(degenerateHash)},baseHash=${JSON.stringify(baseHash)},base=new Uint8Array(${JSON.stringify([...base])});
window.run=()=>{const check=(v,m)=>{if(!v)throw Error(m)},reject=(fn,code)=>{let e;try{fn()}catch(error){e=String(error)}check(e&&(!code||e.includes(code)),'Wrong/missing rejection '+e)},gl=document.querySelector('canvas').getContext('webgl2');check(gl,'No WebGL2');
const owned=new Set();for(const k of ['Buffer','Texture','VertexArray','TransformFeedback','Program','Shader']){const c=gl['create'+k].bind(gl),d=gl['delete'+k].bind(gl);gl['create'+k]=(...a)=>{const r=c(...a);if(r)owned.add(r);return r};gl['delete'+k]=r=>{if(r)owned.delete(r);return d(r)}}
let coldUploads=0,vertexUploads=0;const image=gl.texImage2D.bind(gl),sub=gl.bufferSubData.bind(gl);gl.texImage2D=(...a)=>{if(a[3]===6)coldUploads++;return image(...a)};gl.bufferSubData=(...a)=>{vertexUploads++;return sub(...a)};
const input=compileNativeControllerMorphGpuInput(profile,profileHash,baseHash),parts=Array.from({length:4},(_,p)=>({owner:{},vertices:base.slice(p*384*128,(p+1)*384*128),morph:nativeControllerMorphGpuPart(input,p*384,384)}));
const originalStringify=JSON.stringify;let signatureSerializations=0;JSON.stringify=(v,...a)=>{if(Array.isArray(v)&&v.length===6&&v[0]===profileHash&&v[1]===baseHash)signatureSerializations++;return originalStringify(v,...a)};
reject(()=>nativeControllerMorphGpuPart(input,1535,2));reject(()=>nativeControllerMorphGpuPart(input,-1,1));
const reference=compileAnimationMorphGpuInput({schemaVersion:'1.0.0',id:'morph-set:pool',animationId:'animation:test',meshResourceId:'resource:pool',meshPartId:'part:pool',meshSourceHash:baseHash,tracks:[],targets:profile.targets.map(t=>({...t,deltas:t.deltas.map(d=>({...d,...(d.normal===null?{normal:undefined}:{}),...(d.tangent===null?{tangent:undefined}:{})}))}))});
const pool=new SelectedSkinOutputPool(gl),allowance=256*1024*1024,requests=epoch=>epoch.flatMap(a=>{const palette=new Uint8Array(new Float32Array(a.palette).buffer),weights=nativeControllerMorphGpuWeights(input,a.weights);return parts.map(p=>({owner:p.owner,vertices:p.vertices,boneCount:16,palette,morph:{input:p.morph,weights}}))});
const read=buffer=>{const old=gl.getParameter(gl.COPY_READ_BUFFER_BINDING),out=new Float32Array(384*16);try{gl.bindBuffer(gl.COPY_READ_BUFFER,buffer);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,out);return out}finally{gl.bindBuffer(gl.COPY_READ_BUFFER,old)}};
let live=[],last,fields=0,maxError=0;const cases=[];
for(const epoch of epochs){const next=pool.acquireAll(requests(epoch),allowance);check(next.length===128,'Part count');live.forEach(r=>r.release());live=next;last=epoch;
for(let actor=0;actor<32;actor++){const a=epoch[actor],m=new Float32Array(a.palette).slice(16,32),cpu=reference(base,profile.cornerIds,a.weights),view=new DataView(cpu.buffer);for(let part=0;part<4;part++){const output=read(live[actor*4+part].buffer);for(let v=0;v<384;v++){const index=(part*384+v)*128,p=[0,1,2].map(i=>view.getFloat32(index+i*4,true));for(let axis=0;axis<3;axis++){const expected=m[axis]*p[0]+m[axis+4]*p[1]+m[axis+8]*p[2]+m[axis+12],error=Math.abs(output[v*16+axis]-expected);check(Number.isFinite(output[v*16+axis])&&error<3e-5,'GPU position differs');maxError=Math.max(maxError,error);fields++;}}}}
check(pool.report().residentUniqueOutputs===128&&pool.report().residentInputKernels===4,'Unbounded history/input rebuild');}
cases.push('actual32x4part1536corners','coldFourKernelsHotZeroVertexUploads');check(coldUploads===4&&vertexUploads===0,'Hot morph uploads');check(signatureSerializations===4,'Owned immutable metadata serialized on hot path');JSON.stringify=originalStringify;cases.push('immutableOwnedMetadataNoHotSerialization');
const work=pool.report(),req=requests(last),oldBuffers=live.map(r=>r.buffer),oldValues=live.map(r=>Array.from(read(r.buffer)));
const verify=()=>{const same=pool.acquireAll(req,allowance);same.forEach((r,i)=>{check(r.buffer===oldBuffers[i],'Old row replaced');check(JSON.stringify(Array.from(read(r.buffer)))===JSON.stringify(oldValues[i]),'Old output modified');r.release()});check(pool.report().residentUniqueOutputs===128,'Leaked rows')};
let bad=req.map(r=>({...r,morph:{...r.morph,weights:[...r.morph.weights]}}));bad[127].morph.weights[1]=2;reject(()=>pool.acquireAll(bad,allowance),'SELECTED_SKIN_MORPH_WEIGHT_INVALID');check(pool.report().deformations===work.deformations,'Late invalid weights issued GPU work');verify();cases.push('lateInvalidWeightsBeforeGpu');
bad=req.map(r=>({...r,morph:{...r.morph,input:{...r.morph.input}}}));bad[127].morph.input.profileHash='f'.repeat(64);reject(()=>pool.acquireAll(bad,allowance),'SELECTED_SKIN_INPUT_OWNER_CHANGED');verify();cases.push('pinnedProfileChangedOnLiveOwner');
let mutableHash=profileHash;const fakeFrozen=Object.freeze({...req[0].morph.input,get profileHash(){return mutableHash}}),fakeRequest={...req[0],morph:{...req[0].morph,input:fakeFrozen}};
pool.acquireAll([fakeRequest],allowance).forEach(r=>r.release());mutableHash='f'.repeat(64);reject(()=>pool.acquireAll([fakeRequest],allowance),'SELECTED_SKIN_INPUT_OWNER_CHANGED');verify();cases.push('fakeFrozenAccessorCannotEnterOwnedMetadataCache');
reject(()=>pool.acquireAll([{...req[0],morph:undefined}],allowance),'SELECTED_SKIN_INPUT_OWNER_CHANGED');reject(()=>pool.acquire(req[0].owner,req[0].vertices,16,req[0].palette),'SELECTED_SKIN_INPUT_OWNER_CHANGED');verify();cases.push('installationChangeRejected');
const next=req.map(r=>({...r,morph:{...r.morph,weights:[.125,.125]}}));reject(()=>pool.acquireAll(next,1),'SELECTED_SKIN_OUTPUT_BUDGET_EXCEEDED');verify();cases.push('combinedMorphResidencyBudget');
const originalRead=gl.getBufferSubData.bind(gl);gl.getBufferSubData=()=>{throw Error('Injected morph read failure')};reject(()=>pool.acquireAll(next,allowance),'Injected morph read failure');gl.getBufferSubData=originalRead;verify();cases.push('readFailureKeepsOldLeases');
const invalidDirection=nativeControllerMorphGpuPart(compileNativeControllerMorphGpuInput(degenerateProfile,degenerateHash,baseHash),0,384);
reject(()=>pool.acquireAll([{...req[0],owner:{},morph:{input:invalidDirection,weights:[1,0]}}],allowance),'退化切线框架');verify();check(pool.report().residentInputKernels===4,'Failed numeric output kept fresh kernel');cases.push('actualGpuDegenerateMorphRejectedBeforePublication');
const shared=pool.acquireAll(Array(4).fill(req[0]),allowance);check(shared.every(r=>r.buffer===shared[0].buffer),'Four compatible consumers not sharing');shared.forEach(r=>r.release());cases.push('compatibleConsumersShareOneOutput');
const divergent=pool.acquireAll([req[0],{...req[0],morph:{...req[0].morph,weights:[.875,-.875]}}],allowance);check(divergent[0].buffer!==divergent[1].buffer,'Different morph weights falsely shared');divergent.forEach(r=>r.release());cases.push('divergentWeightsNeverAlias');
live.forEach(r=>r.release());check(pool.report().residentInputKernels===0&&pool.report().residentUniqueOutputs===0&&pool.report().residentGpuPayloadBytes===0&&pool.report().residentImmutableInputBytes===0,'Last release retained morph resources');pool.dispose();check(owned.size===0,'GPU leaks');cases.push('lastLeaseClearsMorphAndStaging');
const rebuilt=new SelectedSkinOutputPool(gl),rows=rebuilt.acquireAll(req,allowance);check(rows.length===128&&rebuilt.report().residentInputKernels===4,'Rebuild failed');rows.forEach(r=>r.release());rebuilt.dispose();check(owned.size===0,'Rebuild leaks');cases.push('rebuildOwnsFreshKernels');
return{status:'PASS',cases,actors:32,parts:4,totalActorCorners:1536,epochs:8,positionFieldsCompared:fields,maxError,coldUploadsBeforeFailureTests:4,coldMetadataSerializations:signatureSerializations,totalColdUploadsWithFailedAndRebuiltKernels:coldUploads,hotVertexUploads:vertexUploads,ownedAfterClose:owned.size,finalWork:pool.report(),scope:'Actual32 source7 to private GPU pool; no selected3 compiler, Studio viewport publication or Player support'};};`);
    const deps=await build({entryPoints:[renderer],outfile:join(out,'renderer.js'),bundle:true,platform:'browser',metafile:true,logLevel:'silent'});files.push(join(out,'renderer.js'));
    const html=save('index.html','<canvas width="64" height="64"></canvas><script src="renderer.js"></script>'),result=join(out,'gpu.json');
    const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user-data'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,focusable:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(await w.webContents.executeJavaScript('(()=>{try{return window.run()}catch(e){return{status:"FAIL",error:String(e),stack:e.stack}}})()')));w.destroy();app.exit(0)}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({error:String(e)}));w?.destroy();app.exit(1)}});`);
    const c=spawnSync(electron as unknown as string,[main],{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:4*1024*1024});save('process.json',JSON.stringify({exit:c.status,error:c.error?.message,stdout:c.stdout,stderr:c.stderr}));files.push(result);assert(!c.error);assert.equal(c.status,0);
    const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(r.status,'PASS',JSON.stringify(r));assert.equal(r.positionFieldsCompared,8*32*1536*3);assert.equal(r.cases.length,14);return r;
  }}
],['scripts/engine/check-r15-controller-morph-pool.ts','scripts/engine/evidence.ts','docs/design/R15-CONTROLLER-MORPH-POOL-CONTRACT.json',
  'studio/contracts/native-controller-morph-gpu.ts','studio/animation/native-controller-morph-gpu.ts','studio/electron/renderer/webgl-animation-skinner.ts',
  'studio/electron/renderer/selected-skin-output-pool.ts','studio/electron/renderer/selected-palette-byte-key.ts','studio/animation/animation-morph-gpu-input.ts',
  'studio/animation/animation-morph.ts','studio/engine-math/animation-math.ts',baseline,parent,sourcePath,runtime,...nativeRuntimeEvidenceSources()],()=>files);
