import {NativeControllerPalettePlan} from '../../studio/animation/native-controller-palette.ts';
import {createControllerSkinPaletteBatch} from '../../studio/electron/renderer/selected-skin-palette-admission.ts';
import {SelectedSkinOutputPool} from '../../studio/electron/renderer/selected-skin-output-pool.ts';
const check=(v,m)=>{if(!v)throw Error(m);};
window.run=async()=>{
 const fixture=window.__paletteFixture,gl=document.createElement('canvas').getContext('webgl2');check(gl,'WebGL2');
 const owned=new Set();for(const kind of ['Buffer','Texture','Program','Shader','VertexArray','TransformFeedback','Sync','Framebuffer']){const make=kind==='Sync'?'fenceSync':'create'+kind,remove='delete'+kind,c=gl[make].bind(gl),d=gl[remove].bind(gl);gl[make]=(...args)=>{const r=c(...args);if(r)owned.add(r);return r;};gl[remove]=value=>{if(value)check(owned.delete(value),'Double delete');return d(value);};}
 let blocking=0;const wait=gl.clientWaitSync.bind(gl);gl.clientWaitSync=(s,f,t)=>{if(f||t)blocking++;return wait(s,f,t);};
 const finish=async(candidate,id)=>{const deadline=performance.now()+5000;for(;;){const r=candidate.poll(id);if(r.status==='ready')return r.value;check(performance.now()<deadline,'Deadline');await new Promise(r=>setTimeout(r,0));}};
 const vertices=new Uint8Array(384*128),v=new DataView(vertices.buffer);for(let i=0;i<384;i++)for(const[s,value]of [[0,i%3*.1],[1,i%7*.01],[3,1],[6,1],[8,1],[11,1],[14,1],[20,1]])v.setFloat32(i*128+s*4,value,true);
 const deltas=new Float32Array(384*24);for(let i=0;i<384;i++){deltas[i*24+1]=.025;deltas[i*24+12]=.05;}
 const morph={deltas,profileHash:'a'.repeat(64),baseHash:'b'.repeat(64),targetIds:['morph:a','morph:b'],defaultWeights:[0,0],partTransform:null,inverseTransform:null};
 const owners=Array.from({length:4},()=>({})),p=new NativeControllerPalettePlan(fixture.skins,fixture.actors,fixture.pins),privatePool=new SelectedSkinOutputPool(gl),genericPool=new SelectedSkinOutputPool(gl);
 let privateLive=[],genericLive=[],compared=0;const poses=[];
 const read=lease=>{const before=gl.getParameter(gl.COPY_READ_BUFFER_BINDING),data=new Float32Array(lease.byteLength/4);try{gl.bindBuffer(gl.COPY_READ_BUFFER,lease.buffer);gl.getBufferSubData(gl.COPY_READ_BUFFER,lease.byteOffset,data);check(gl.getError()===gl.NO_ERROR,'Read GL');return data;}finally{gl.bindBuffer(gl.COPY_READ_BUFFER,before);}};
 globalThis.__paletteWork={ownedCopies:0,ownedDispatchCopies:0,genericDispatchCopies:0};
 for(const sample of fixture.samples){const frame=p.prepare(sample.actors,sample.tick),batch=createControllerSkinPaletteBatch(),raw=[],privateRequests=[];
  for(const actor of fixture.actors)for(const [index,skin]of fixture.skins.entries()){
   const base={owner:owners[index],vertices,boneCount:16,morph:{input:morph,weights:[.25,.5]}};
   raw.push({...base,palette:frame.packedPalette(actor,skin.id)});privateRequests.push({...base,palette:batch.get(frame,actor,skin.id)});
  }batch.clear();const before=privatePool.report().deformations;
  globalThis.__palettePhase='owned';const privateCandidate=privatePool.beginAsyncInstancedBatch(privateRequests,'owned:'+sample.tick);const fresh=privatePool.report().deformations-before;const nextPrivate=await finish(privateCandidate,'owned:'+sample.tick);
  globalThis.__palettePhase='generic';const genericCandidate=genericPool.beginAsyncInstancedBatch(raw,'generic:'+sample.tick);for(const row of raw)row.palette.fill(255);const nextGeneric=await finish(genericCandidate,'generic:'+sample.tick);globalThis.__palettePhase='none';
  privateLive.forEach(l=>l.release());genericLive.forEach(l=>l.release());privateLive=nextPrivate;genericLive=nextGeneric;
  check(privateLive.length===128&&genericLive.length===128,'128 outputs');const all=new Float32Array(128*384*16);
  for(let part=0;part<128;part++){const a=read(privateLive[part]),b=read(genericLive[part]);for(let i=0;i<a.length;i++){check(Number.isFinite(a[i])&&Object.is(a[i],b[i]),'Exact private/generic field mismatch');compared++;}check(JSON.stringify(privateLive[part].bounds)===JSON.stringify(genericLive[part].bounds),'Bounds mismatch');all.set(a,part*384*16);}
  const digest=await crypto.subtle.digest('SHA-256',all.buffer),hash=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
  poses.push({tick:sample.tick,hash,fresh,work:{...globalThis.__paletteWork},batch:batch.report()});
 }
 privateLive.forEach(l=>l.release());genericLive.forEach(l=>l.release());privatePool.dispose();genericPool.dispose();check(!owned.size&&blocking===0,'Ownership/blocking');
 return{status:'PASS',poses,compared,work:globalThis.__paletteWork,ownedAfterClose:owned.size,blockingWaits:blocking,genericMutationAfterSubmitIsolated:true};
};
