import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';
import {NativeRuntimeClient} from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {validateNativeAnimationPoseObservation} from '../../studio/resource-validation/native-animation-pose.ts';
import {compileAnimationMorphGpuInput} from '../../studio/animation/animation-morph-gpu-input.ts';
import {compileNativeControllerMorphGpuInput,nativeControllerMorphGpuWeights} from '../../studio/animation/native-controller-morph-gpu.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-controller-morph-gpu',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-morph-gpu/run-')),files:string[]=[];
const save=(n:string,s:string)=>{const p=join(out,n);writeFileSync(p,s);files.push(p);return p;};
const sha=(value:Uint8Array|string)=>createHash('sha256').update(value).digest('hex');
const sorted=(v:any):any=>Array.isArray(v)?v.map(sorted):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,sorted(v[k])])):v;
const runtime=resolve('target/debug/game-runtime.exe');
const base=new Uint8Array(1536*128),view=new DataView(base.buffer);
for(let i=0;i<1536;i++){
  const normal=i%2?[0,1,0]:[0,0,1],values=[i%3*.1,0,0,1,...normal,0,1,0,0,i%2?-1:1,...normal,0];
  values.forEach((v,j)=>view.setFloat32(i*128+j*4,v,true));view.setUint32(i*128+64,1,true);view.setFloat32(i*128+80,1,true);
}
const cornerIds=Array.from({length:1536},(_,i)=>'vertex:v'+i%256),baseHash=sha(base);
const targets=[{id:'morph:lift',name:'Lift',defaultWeight:0,deltas:Array.from({length:256},(_,i)=>({vertexId:'vertex:v'+i,position:[0,.125,0],normal:[0,.1,.05],tangent:[0,.02,.04]}))},
  {id:'morph:spread',name:'Spread',defaultWeight:0,deltas:Array.from({length:256},(_,i)=>({vertexId:'vertex:v'+i,position:[.2,0,.01],normal:null,tangent:[0,0,.03]}))}];
const baseline='artifacts/engine-functional/R15/controller-morph-gpu-baseline/run-68F2pr/result.json';
const parent='artifacts/engine-functional/R15/deformation-runtime/run-87tfza/result.json';
const prior=JSON.parse(readFileSync(parent,'utf8')),fixturePath=Object.keys(prior.artifactHashes).find(p=>p.endsWith('program.json'))!;
const original=JSON.parse(readFileSync(fixturePath,'utf8'));
let samples:any[]=[];
const normalize=(v:number[])=>{const l=Math.hypot(...v);assert(l>1e-12);return v.map(x=>x/l);};
function expected(input:Uint8Array,m:number[]) {
  const v=new DataView(input.buffer,input.byteOffset,input.byteLength),out=new Float32Array(1536*16);
  const a=m.slice(0,3),b=m.slice(4,7),c=m.slice(8,11),cross=(x:number[],y:number[])=>[x[1]!*y[2]!-x[2]!*y[1]!,x[2]!*y[0]!-x[0]!*y[2]!,x[0]!*y[1]!-x[1]!*y[0]!],dot=(x:number[],y:number[])=>x.reduce((s,n,i)=>s+n*y[i]!,0),
    co=[cross(b,c),cross(c,a),cross(a,b)],sign=Math.sign(dot(a,cross(b,c))),dir=(x:number[])=>[0,1,2].map(i=>a[i]!*x[0]!+b[i]!*x[1]!+c[i]!*x[2]!),normal=(x:number[])=>normalize([0,1,2].map(i=>(co[0]![i]!*x[0]!+co[1]![i]!*x[1]!+co[2]![i]!*x[2]!)*sign));
  for(let i=0;i<1536;i++){
    const read=(o:number)=>[0,1,2].map(j=>v.getFloat32(i*128+o+j*4,true)),p=dir(read(0)).map((n,j)=>n+m[12+j]!),n=normal(read(16)),raw=dir(read(32)),d=dot(n,raw),t=normalize(raw.map((x,j)=>x-n[j]!*d)),o=normal(read(48));
    out.set([...p,1,...n,1,...t,v.getFloat32(i*128+44,true)*sign,...o,0],i*16);
  }return Array.from(out);
}
await runEngineGate('R15','r15-render-animation/1','controller-morph-gpu','ACTUAL_PROCESS_TO_WEBGL_KERNEL_PARTIAL_NOT_ACCEPTED',[
  {id:'actual-runtime-source7-owned-pose-and-semantic-weights-to-cold-gpu-resource',async run(){
    const client=new NativeRuntimeClient({executable:runtime,projectRoot:resolve('.')});
    try{
      for(const transform of [null,[-2,0,0,0,0,3,0,0,0,0,4,0,5,6,7,1]]){
        const program=structuredClone(original),profile=sorted({version:'native-controller-morph/1',baseSourceHash:baseHash,cornerIds,targets,partTransform:transform});
        const bytes=JSON.stringify(profile),profileHash=sha(bytes);program.animation.deformations.morph=profile;
        program.modules[0].code=program.modules[0].code.replace('for(let i=0;i<2;i++){','for(let i=0;i<2;i++){ctx.writeField("actor:actor-"+String(i).padStart(2,"0"),"instance:deformation","/morphA",Math.sin(ctx.tick/30+i)*.75);');
        const cold=compileNativeControllerMorphGpuInput(profile,profileHash,baseHash);
        let identity=await client.request<any>(program),sequence=0;
        const reference=compileAnimationMorphGpuInput({schemaVersion:'1.0.0',id:'morph-set:gpu',animationId:'animation:actor',meshResourceId:'resource:actor',meshPartId:'part:actor',meshSourceHash:baseHash,tracks:[],
          targets:targets.map(t=>({...t,deltas:t.deltas.map(d=>({...d,...(d.normal===null?{normal:undefined}:{})}))}))} as any,transform??undefined);
        const hash=program.animation.deformations.constraints.poseSourceHash;
        const actors=[0,1].map(i=>({instance:'animation-instance:actor-'+String(i).padStart(2,'0'),sourceHash:hash,actorWorld:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1] as any}));
        for(let tick=0;tick<=600;tick++){
          if([0,1,16,126,250,331,480,600].includes(tick)){
            const raw=await client.request({op:'observe_animation_poses',request:{version:'native-animation-pose-observation/1',session:identity.session,revision:identity.revision,expected_tick:identity.tick,actors}});
            const receipt=validateNativeAnimationPoseObservation(raw,actors,identity);
            for(const pose of receipt.actors){assert.equal(pose.deformation!.morphHash,profileHash);assert.equal(pose.deformation!.morphBaseHash,baseHash);
              const weights=nativeControllerMorphGpuWeights(cold,pose.deformation!.morphWeights),palette=Object.keys(pose.boneWorlds).sort((a,b)=>Number(a.split('receiver')[1])-Number(b.split('receiver')[1])).flatMap(id=>pose.boneWorlds[id]!);
              const morphed=reference(base,cornerIds,pose.deformation!.morphWeights);assert.deepEqual(base.slice(64,128),morphed.slice(64,128));
              samples.push({transform,profile,profileHash,weights,palette,expected:expected(morphed,palette.slice(16,32)),tick,instance:pose.instance});
            }
          }
          if(tick<600){const r=await client.request<any>({op:'advance',request:{protocol:'native-session/6',session:identity.session,revision:identity.revision,sequence:sequence++,expected_tick:identity.tick,ticks:1,inputs:[[]]}});assert.equal(r.failure,null);identity.tick=r.next_tick;}
        }
        await client.request({op:'close',session:identity.session,revision:identity.revision});
      }
      save('process-samples.json',JSON.stringify(samples));return{actors:2,ticksPerVariant:600,variants:2,actualSnapshots:samples.length,corners:1536,profileAndBaseByteHashesVerifiedByHarness:true};
    }finally{await client.dispose();}
  }},
  {id:'actual-webgl-morph-before-skin-seams-transforms-zero-hot-vertex-uploads-and-lifecycle',async run(){
    assert.equal(samples.length,32);
    const kernel=resolve('studio/electron/renderer/webgl-animation-skinner.ts').replaceAll('\\','/'),compiler=resolve('studio/animation/native-controller-morph-gpu.ts').replaceAll('\\','/');
    const renderer=save('renderer.ts',`import{WebGlSkinner}from${JSON.stringify(kernel)};import{compileNativeControllerMorphGpuInput}from${JSON.stringify(compiler)};
const samples=${JSON.stringify(samples)},base=new Uint8Array(${JSON.stringify([...base])}),baseHash=${JSON.stringify(baseHash)};
window.run=()=>{const check=(v,m)=>{if(!v)throw Error(m)},reject=fn=>{let yes=false;try{fn()}catch{yes=true}check(yes,'Expected rejection')},gl=document.querySelector('canvas').getContext('webgl2');check(gl,'No WebGL2');
const owned=new Set();for(const k of ['Buffer','Texture','VertexArray','TransformFeedback','Program','Shader']){const c=gl['create'+k].bind(gl),d=gl['delete'+k].bind(gl);gl['create'+k]=(...a)=>{const r=c(...a);if(r)owned.add(r);return r};gl['delete'+k]=r=>{if(r)owned.delete(r);return d(r)}}
let coldUploads=0,hotVertices=0;const image=gl.texImage2D.bind(gl),sub=gl.bufferSubData.bind(gl);gl.texImage2D=(...a)=>{if(a[3]===6)coldUploads++;return image(...a)};gl.bufferSubData=(...a)=>{hotVertices++;return sub(...a)};
const textures=[gl.createTexture(),gl.createTexture()];gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,textures[0]);gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,textures[1]);gl.activeTexture(gl.TEXTURE3);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
gl.pixelStorei(gl.UNPACK_ROW_LENGTH,32);gl.pixelStorei(gl.UNPACK_SKIP_ROWS,2);gl.pixelStorei(gl.UNPACK_SKIP_PIXELS,1);gl.pixelStorei(gl.UNPACK_ALIGNMENT,8);
const assertState=()=>{check(gl.getParameter(gl.ACTIVE_TEXTURE)===gl.TEXTURE3,'Active texture leak');check(gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL)&&gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL),'Unpack state leak');for(const[p,v]of[[gl.UNPACK_ROW_LENGTH,32],[gl.UNPACK_SKIP_ROWS,2],[gl.UNPACK_SKIP_PIXELS,1],[gl.UNPACK_ALIGNMENT,8]])check(gl.getParameter(p)===v,'Unpack shape leaked');for(let i=0;i<2;i++){gl.activeTexture(gl.TEXTURE0+i);check(gl.getParameter(gl.TEXTURE_BINDING_2D)===textures[i],'Texture binding leak')}gl.activeTexture(gl.TEXTURE3)};
let maxError=0,checks=0,negativeCount=0;for(const transformed of [false,true]){
const group=samples.filter(s=>Boolean(s.transform)===transformed),first=group[0],cold=compileNativeControllerMorphGpuInput(first.profile,first.profileHash,baseHash),kernel=new WebGlSkinner(gl,base,16,cold);assertState();
const output=kernel.createOutputBuffer();check(kernel.gpuPayloadBytes===1536*(192+96)+16*64,'Missing morph residency bytes');
// Mutating the caller's cold packing after construction cannot affect its resident copy.
cold.deltas.fill(999);for(const sample of group){const p=new Uint8Array(new Float32Array(sample.palette).buffer);kernel.updateMorphOutput(p,sample.weights,output);assertState();const got=kernel.readOutput(output);for(let i=0;i<got.length;i++){const e=Math.abs(got[i]-sample.expected[i]);check(Number.isFinite(got[i])&&e<3e-5,'GPU mismatch '+i+': '+got[i]+' != '+sample.expected[i]);maxError=Math.max(maxError,e);checks++;}}
const before=Array.from(kernel.readOutput(output)),palette=new Uint8Array(new Float32Array(first.palette).buffer);for(const weights of [[2,0],[NaN,0],[0],[0,Infinity],new Array(2)]){reject(()=>kernel.updateMorphOutput(palette,weights,output));check(JSON.stringify(Array.from(kernel.readOutput(output)))===JSON.stringify(before),'Invalid weight modified output');negativeCount++;}
const bad=palette.slice();new DataView(bad.buffer).setFloat32(0,NaN,true);reject(()=>kernel.updateMorphOutput(bad,[0,0],output));negativeCount++;
reject(()=>kernel.update(palette,base));negativeCount++;gl.deleteBuffer(output);kernel.dispose();kernel.dispose();reject(()=>kernel.updateMorphOutput(palette,[0,0],output));negativeCount++;
const rebuilt=new WebGlSkinner(gl,base,16,compileNativeControllerMorphGpuInput(first.profile,first.profileHash,baseHash)),rebuiltOutput=rebuilt.createOutputBuffer();rebuilt.updateMorphOutput(palette,first.weights,rebuiltOutput);const got=rebuilt.readOutput(rebuiltOutput);first.expected.forEach((e,i)=>check(Math.abs(got[i]-e)<3e-5,'Rebuild mismatch'));gl.deleteBuffer(rebuiltOutput);rebuilt.dispose();}
const plain=new WebGlSkinner(gl,base,16),plainOutput=plain.createOutputBuffer();reject(()=>plain.updateMorphOutput(new Uint8Array(new Float32Array(samples[0].palette).buffer),[0,0],plainOutput));negativeCount++;gl.deleteBuffer(plainOutput);plain.dispose();textures.forEach(t=>gl.deleteTexture(t));check(owned.size===0,'GPU object leak');check(coldUploads===4&&hotVertices===0,'Recurring morph/input uploads');check(gl.getError()===gl.NO_ERROR,'GPU error');return{status:'PASS',actualDevice:gl.getParameter(gl.VERSION),cornerFieldsCompared:checks,maxError,coldUploads,hotVertices,negativeCount,ownedAfterClose:owned.size,unpackShapeRestored:true,scope:'Actual process DTO weights/palettes to WebGL kernel; selected compiler/host frame transaction and Player remain unavailable'};};`);
    const deps=await build({entryPoints:[renderer],outfile:join(out,'renderer.js'),bundle:true,platform:'browser',metafile:true,logLevel:'silent'});files.push(join(out,'renderer.js'));
    const html=save('index.html','<canvas width="64" height="64"></canvas><script src="renderer.js"></script>'),result=join(out,'gpu.json');
    const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user-data'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,focusable:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(await w.webContents.executeJavaScript('(()=>{try{return window.run()}catch(e){return{status:"FAIL",error:String(e),stack:e.stack}}})()')));w.destroy();app.exit(0)}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({error:String(e)}));w?.destroy();app.exit(1)}});`);
    const c=spawnSync(electron as unknown as string,[main],{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:4*1024*1024});save('process.json',JSON.stringify({exit:c.status,error:c.error?.message,stdout:c.stdout,stderr:c.stderr}));files.push(result);
    assert(!c.error);assert.equal(c.status,0);const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(r.status,'PASS',JSON.stringify(r));assert.equal(r.cornerFieldsCompared,32*1536*16);assert.equal(r.ownedAfterClose,0);return r;
  }},
  {id:'cold-profile-and-semantic-weight-negatives-preserve-source',run(){
    const p=samples[0].profile,before=JSON.stringify(p),compile=(v:unknown)=>compileNativeControllerMorphGpuInput(v,samples[0].profileHash,baseHash);
    for(let i=0;i<10;i++){const bad=structuredClone(p);switch(i){case 0:bad.version='future';break;case 1:bad.baseSourceHash='a'.repeat(64);break;case 2:bad.cornerIds.pop();break;case 3:bad.targets[1].id=bad.targets[0].id;break;case 4:bad.targets[1].name=bad.targets[0].name;break;case 5:bad.targets[0].defaultWeight=2;break;case 6:bad.targets[0].deltas[0].vertexId='vertex:absent';break;case 7:bad.targets[0].deltas.push(bad.targets[0].deltas[0]);break;case 8:bad.targets[0].deltas[0].position[0]=Infinity;break;default:bad.partTransform=Array(16).fill(0);}assert.throws(()=>compile(bad));}
    const input=compile(p);for(const weights of [{'morph:absent':1},{'morph:lift':2},{'morph:lift':NaN}] as Record<string,number>[])assert.throws(()=>nativeControllerMorphGpuWeights(input,weights));
    const optional=structuredClone(p);delete optional.partTransform;for(const d of optional.targets[1].deltas)delete d.normal;
    const optionalInput=compileNativeControllerMorphGpuInput(optional,sha(JSON.stringify(sorted(optional))),baseHash);
    assert.deepEqual(optionalInput.deltas,input.deltas);assert.equal(optionalInput.partTransform,null);
    const unknown=structuredClone(p);unknown.targets[0].deltas[0].unknown=0;assert.throws(()=>compile(unknown));
    assert.equal(JSON.stringify(p),before);return{coldNegatives:11,weightNegatives:3,optionalNullAndOmittedSameNumericPacking:true,sourceUnchanged:true,parent:'P82-02_NOT_RUN'};
  }}
],['scripts/engine/check-r15-controller-morph-gpu.ts','scripts/engine/evidence.ts','docs/design/R15-CONTROLLER-MORPH-GPU-CONTRACT.json',
  'studio/contracts/native-controller-morph-gpu.ts','studio/animation/native-controller-morph-gpu.ts','studio/electron/renderer/webgl-animation-skinner.ts',
  'studio/animation/animation-morph-gpu-input.ts','studio/animation/animation-morph.ts','studio/engine-math/animation-math.ts',baseline,parent,fixturePath,runtime,...nativeRuntimeEvidenceSources()],()=>files);
