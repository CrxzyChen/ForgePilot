import {SkinOutputCertificate} from '../../studio/electron/renderer/skin-output-certificate.ts';
import {SelectedSkinOutputPool} from '../../studio/electron/renderer/selected-skin-output-pool.ts';
import {WebGlSkinner} from '../../studio/electron/renderer/webgl-animation-skinner.ts';
const check=(v,m)=>{if(!v)throw Error(m);};
const reject=fn=>{let error;try{fn();}catch(e){error=String(e);}check(error,'Expected rejection');return error;};
const finish=async(c,id)=>{const end=performance.now()+5000;for(;;){const r=c.poll(id);if(r.status==='ready')return r.value;check(performance.now()<end,'Deadline');await new Promise(r=>setTimeout(r,0));}};
window.run=async()=>{
 const canvas=document.createElement('canvas'),gl=canvas.getContext('webgl2',{desynchronized:false,preserveDrawingBuffer:true});check(gl,'WebGL2');
 const owned=new Set(),payload=new Map(),pattern=[],cases=[],accounting=[];let allocated=0,deleted=0,attempt=0,faultAt=0,record=false;
 for(const type of ['Buffer','Texture','Program','Shader','VertexArray','TransformFeedback','Sync','Framebuffer']){
  const name=type==='Sync'?'fenceSync':'create'+type,make=gl[name].bind(gl),remove=gl['delete'+type].bind(gl);
  gl[name]=(...a)=>{attempt++;if(record)pattern.push(type);if(attempt===faultAt)return null;const v=make(...a);if(v){owned.add(v);allocated++;}return v;};
  gl['delete'+type]=v=>{if(v){check(owned.delete(v),'Double delete '+type);payload.delete(v);deleted++;}return remove(v);};
 }
 const bufferData=gl.bufferData.bind(gl),texStorage=gl.texStorage2D.bind(gl),texImage=gl.texImage2D.bind(gl);
 const binding=new Map([[gl.ARRAY_BUFFER,gl.ARRAY_BUFFER_BINDING],[gl.COPY_WRITE_BUFFER,gl.COPY_WRITE_BUFFER_BINDING],[gl.COPY_READ_BUFFER,gl.COPY_READ_BUFFER_BINDING],[gl.PIXEL_PACK_BUFFER,gl.PIXEL_PACK_BUFFER_BINDING]]);
 gl.bufferData=(target,data,...rest)=>{check(binding.has(target),'Untracked buffer target');payload.set(gl.getParameter(binding.get(target)),typeof data==='number'?data:data.byteLength);return bufferData(target,data,...rest);};
 gl.texStorage2D=(target,levels,format,w,h)=>{check(levels===1&&(format===gl.RGBA32UI||format===gl.RGBA32F),'Untracked texture storage');payload.set(gl.getParameter(gl.TEXTURE_BINDING_2D),w*h*16);return texStorage(target,levels,format,w,h);};
 gl.texImage2D=(...a)=>{check(a.length===9&&a[2]===gl.RGBA32F,'Untracked texture image');payload.set(gl.getParameter(gl.TEXTURE_BINDING_2D),a[3]*a[4]*16);return texImage(...a);};
 const validateBounds=leases=>{for(const lease of leases){const before=gl.getParameter(gl.COPY_READ_BUFFER_BINDING),values=new Float32Array(lease.byteLength/4);try{gl.bindBuffer(gl.COPY_READ_BUFFER,lease.buffer);gl.getBufferSubData(gl.COPY_READ_BUFFER,lease.byteOffset,values);}finally{gl.bindBuffer(gl.COPY_READ_BUFFER,before);}const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];for(let i=0;i<values.length;i+=16)for(let a=0;a<3;a++){min[a]=Math.min(min[a],values[i+a]);max[a]=Math.max(max[a],values[i+a]);}check(min.every((v,a)=>Object.is(v,lease.bounds.min[a]))&&max.every((v,a)=>Object.is(v,lease.bounds.max[a])),'Actual full-position bounds mismatch');}};
 const actual=()=>Array.from(payload.values()).reduce((a,b)=>a+b,0);
 const account=(pool,label)=>{const report=pool.report();check(actual()===report.residentGpuPayloadBytes,label+' GPU '+actual()+' != '+report.residentGpuPayloadBytes);check(report.residentInputCpuPayloadBytes+report.pendingCpuBytes<=64*1024*1024,label+' CPU budget');accounting.push({label,actualGpuBytes:actual(),report});return report;};
 record=true;const first=new SkinOutputCertificate(gl);record=false;check(actual()===SkinOutputCertificate.gpuBytes,'Certificate allocation sum');first.dispose();check(!owned.size,'Owner cleanup');
 const faults=[];
 for(let at=1;at<=pattern.length;at++){attempt=0;faultAt=at;const error=reject(()=>new SkinOutputCertificate(gl));faultAt=0;check(!owned.size&&!actual(),'Allocation leak '+at);check(gl.getError()===gl.NO_ERROR,'Allocation GL');faults.push({at,type:pattern[at-1],error});}
 for(const [name,param]of [['getShaderParameter',gl.COMPILE_STATUS],['getProgramParameter',gl.LINK_STATUS]]){const original=gl[name].bind(gl);gl[name]=(o,p)=>p===param?false:original(o,p);try{faults.push({type:name,error:reject(()=>new SkinOutputCertificate(gl))});}finally{gl[name]=original;}check(!owned.size,'Shader/link leak');}
 const vertices=new Uint8Array(384*128),view=new DataView(vertices.buffer);for(let i=0;i<384;i++)for(const[s,v]of[[0,i%3*.1],[1,i%7*.01],[3,1],[6,1],[8,1],[11,1],[14,1],[20,1]])view.setFloat32(i*128+s*4,v,true);
 const deltas=new Float32Array(384*24);for(let i=0;i<384;i++){deltas[i*24+1]=.025;deltas[i*24+12]=.05;}
 const morph={deltas,profileHash:'a'.repeat(64),baseHash:'b'.repeat(64),targetIds:['morph:a','morph:b'],defaultWeights:[0,0],partTransform:null,inverseTransform:null},owners=Array.from({length:4},()=>({}));
 const requests=frame=>Array.from({length:128},(_,i)=>{const actor=Math.floor(i/4),p=new Float32Array(256);for(let b=0;b<16;b++){for(const s of[0,5,10,15])p[b*16+s]=1;p[b*16+12]=actor+frame*.01;}return{owner:owners[i%4],vertices,boneCount:16,palette:new Uint8Array(p.buffer),morph:{input:morph,weights:[.25,.5]}};});
 const pool=new SelectedSkinOutputPool(gl);let c=pool.beginAsyncInstancedBatch(requests(0),'first');const cold=account(pool,'cold-pending');check(cold.pendingCpuBytes===4*(384*448+256*(16*64+8))+128*1024+4*16+196628+128*64,'Exact pending CPU charge');let live=await finish(c,'first');let report=account(pool,'cold-ready');check(report.certifiedOutputs===128&&report.residentCertificateCpuBytes===196628&&!report.residentReadbackScratchBytes,'Certificate execution');check(report.residentInputCpuPayloadBytes===4*(384*448+256*(16*64+8))+196628&&!report.pendingCpuBytes,'Exact live CPU charge');validateBounds(live);
 c=pool.beginAsyncInstancedBatch(requests(1),'warm');account(pool,'overlap-pending');let ready=await finish(c,'warm');live.forEach(l=>l.release());live=ready;report=account(pool,'warm-ready');check(report.certificateSubmissions===2&&report.certifiedOutputs===256,'Warm certificate');
 const budget=report.residentGpuPayloadBytes-1,before=report.certificateSubmissions;
 c=pool.beginAsyncInstancedBatch(requests(2),'budget',budget);report=account(pool,'budget-pending');check(!report.residentCertificateGpuBytes&&actual()<=budget,'Optional GPU cache not reclaimed');ready=await finish(c,'budget');live.forEach(l=>l.release());live=ready;report=account(pool,'budget-ready');check(report.certificateSubmissions===before&&report.residentReadbackScratchBytes===128*384*64,'Budget did not use original full CPU');cases.push('optional-cache-reclamation-original-CPU-fallback');
 c=pool.beginAsyncInstancedBatch(requests(3),'recreate');ready=await finish(c,'recreate');live.forEach(l=>l.release());live=ready;account(pool,'recreated');
 const submit=WebGlSkinner.submitUnpublishedInstancedBatch;
 const corrupt=(slot,value)=>{WebGlSkinner.submitUnpublishedInstancedBatch=(...args)=>{const arena=submit(...args),previous=gl.getParameter(gl.COPY_WRITE_BUFFER_BINDING);try{gl.bindBuffer(gl.COPY_WRITE_BUFFER,arena.buffer);gl.bufferSubData(gl.COPY_WRITE_BUFFER,arena.bytes-64+slot*4,new Float32Array([value]));}finally{gl.bindBuffer(gl.COPY_WRITE_BUFFER,previous);}return arena;};};
 corrupt(6,Math.sqrt(1.0008));try{c=pool.beginAsyncInstancedBatch(requests(4),'uncertain');}finally{WebGlSkinner.submitUnpublishedInstancedBatch=submit;}ready=await finish(c,'uncertain');live.forEach(l=>l.release());live=ready;report=account(pool,'uncertain-ready');check(report.certificateFallbacks===1&&report.residentReadbackScratchBytes===128*384*64,'Valid uncertain output bypassed CPU');validateBounds(live);cases.push('actual-late-valid-uncertain-full-CPU-fallback');
 corrupt(7,0);try{c=pool.beginAsyncInstancedBatch(requests(5),'invalid');}finally{WebGlSkinner.submitUnpublishedInstancedBatch=submit;}let rejected=false;try{await finish(c,'invalid');}catch{rejected=true;}check(rejected&&pool.report().residentUniqueOutputs===128,'Invalid output published');account(pool,'invalid-rollback');cases.push('actual-late-invalid-full-CPU-rejection');
 for(const mode of ['silent-read','partial-read','silent-draw','silent-pack']){
  const read=gl.getBufferSubData.bind(gl),draw=gl.drawArrays.bind(gl),pack=gl.readPixels.bind(gl);
  if(mode==='silent-read'||mode==='partial-read')gl.getBufferSubData=(...a)=>{if(a[2]instanceof Uint32Array){if(mode==='partial-read')read(a[0],a[1]+4,a[2].subarray(1));return;}return read(...a);};
  if(mode==='silent-draw')gl.drawArrays=(...a)=>{if(a[0]===gl.TRIANGLES&&a[2]===3)return;return draw(...a);};
  if(mode==='silent-pack')gl.readPixels=()=>{};
  rejected=false;try{await finish(pool.beginAsyncInstancedBatch(requests(6),mode),mode);}catch{rejected=true;}finally{gl.getBufferSubData=read;gl.drawArrays=draw;gl.readPixels=pack;}
  check(rejected&&pool.report().residentUniqueOutputs===128,mode+' published');account(pool,mode);cases.push(mode+'-rejects-before-publication');
 }
 // Mixed cache/new rows must survive releasing every external old lease while pending.
 const mixed=requests(8);mixed[0]=requests(4)[0];c=pool.beginAsyncInstancedBatch(mixed,'mixed');live.forEach(l=>l.release());account(pool,'last-external-lease-pending');live=await finish(c,'mixed');check(live.every(l=>gl.isBuffer(l.influenceBuffer)&&gl.isBuffer(l.buffer)),'Pending cached row/input lost');account(pool,'mixed-ready');cases.push('mixed-cached-row-new-row-last-external-lease-retained');
 c=pool.beginAsyncInstancedBatch(requests(9),'cancel');live.forEach(l=>l.release());c.cancel();account(pool,'cancel-last-lease');check(!actual()&&!owned.size,'Cancel last lease leak');pool.dispose();cases.push('cancel-after-last-lease-zero-resources');
 const lossPool=new SelectedSkinOutputPool(gl),ext=gl.getExtension('WEBGL_lose_context');check(ext,'Loss extension');let lost=false,restored=false;canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();lost=true;});canvas.addEventListener('webglcontextrestored',()=>{restored=true;});
 c=lossPool.beginAsyncInstancedBatch(requests(10),'loss');ext.loseContext();check(reject(()=>c.poll('loss')).includes('DEVICE_LOST'),'Device failure');lossPool.dispose();check(!owned.size&&!actual(),'Pending device leak');
 let until=performance.now()+5000;while(!lost&&performance.now()<until)await new Promise(r=>setTimeout(r,10));check(lost,'Loss event');ext.restoreContext();until=performance.now()+5000;while(!restored&&performance.now()<until)await new Promise(r=>setTimeout(r,10));check(restored,'Restore event');
 const rebuilt=new SelectedSkinOutputPool(gl);ready=await finish(rebuilt.beginAsyncInstancedBatch(requests(11),'rebuilt'),'rebuilt');check(ready.length===128&&rebuilt.report().certifiedOutputs===128,'Restored output');account(rebuilt,'rebuilt-ready');ready.forEach(l=>l.release());rebuilt.dispose();check(!owned.size&&!actual()&&allocated===deleted,'Final resources');cases.push('pending-device-loss-and-actual-rebuild');
 return{status:'PASS',cases,allocationPattern:pattern,faults,accounting,allocated,deleted,ownedAfterClose:owned.size,qualification:'NOT_RUN'};
};
