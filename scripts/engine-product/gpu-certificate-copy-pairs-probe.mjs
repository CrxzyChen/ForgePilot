import {SelectedSkinOutputPool as Original} from '../../studio/electron/renderer/selected-skin-output-pool.ts';
import {SelectedSkinOutputPool as ReadCertificate} from 'certificate:read';
import {SelectedSkinOutputPool as CopyCertificate} from 'certificate:copy';
const check=(v,m)=>{if(!v)throw Error(m);};
const finish=async(c,id)=>{const end=performance.now()+5000;for(;;){const r=c.poll(id);if(r.status==='ready')return r.value;check(performance.now()<end,'Deadline');await new Promise(r=>setTimeout(r,0));}};
window.run=async()=>{
 const gl=document.querySelector('canvas').getContext('webgl2',{desynchronized:false,preserveDrawingBuffer:true});check(gl,'Actual WebGL2');const owned=new Set();let allocations=0,deletions=0;
 for(const type of ['Buffer','Texture','Program','Shader','VertexArray','TransformFeedback','Sync','Framebuffer']){const name=type==='Sync'?'fenceSync':'create'+type,make=gl[name].bind(gl),remove=gl['delete'+type].bind(gl);gl[name]=(...a)=>{const v=make(...a);if(v){owned.add(v);allocations++;}return v;};gl['delete'+type]=v=>{if(v){check(owned.delete(v),'Double deletion');deletions++;}return remove(v);};}
 const vertices=new Uint8Array(384*128),view=new DataView(vertices.buffer);for(let i=0;i<384;i++)for(const[s,v]of[[0,i%3*.1],[1,i%7*.01],[3,1],[6,1],[8,1],[11,1],[14,1],[20,1]])view.setFloat32(i*128+s*4,v,true);
 const deltas=new Float32Array(384*24);for(let i=0;i<384;i++){deltas[i*24+1]=.025;deltas[i*24+12]=.05;}const morph={deltas,profileHash:'a'.repeat(64),baseHash:'b'.repeat(64),targetIds:['morph:a','morph:b'],defaultWeights:[0,0],partTransform:null,inverseTransform:null},owners=Array.from({length:4},()=>({}));
 const requests=frame=>Array.from({length:128},(_,i)=>{const actor=Math.floor(i/4),p=new Float32Array(256);for(let b=0;b<16;b++){for(const s of[0,5,10,15])p[b*16+s]=1;p[b*16+12]=actor+frame*.01;}return{owner:owners[i%4],vertices,boneCount:16,palette:new Uint8Array(p.buffer),morph:{input:morph,weights:[.25,.5]}};});
 const kinds=['original-read','certificate-read','certificate-copy'],pools=[new Original(gl),new ReadCertificate(gl),new CopyCertificate(gl)],leases=[[],[],[]],samples=Object.fromEntries(kinds.map(k=>[k,[]]));
 const read=l=>{const previous=gl.getParameter(gl.COPY_READ_BUFFER_BINDING),out=new Float32Array(l.byteLength/4);try{gl.bindBuffer(gl.COPY_READ_BUFFER,l.buffer);gl.getBufferSubData(gl.COPY_READ_BUFFER,l.byteOffset,out);check(gl.getError()===gl.NO_ERROR,'Read GL');return out;}finally{gl.bindBuffer(gl.COPY_READ_BUFFER,previous);}};
 for(let mode=0;mode<3;mode++)leases[mode]=await finish(pools[mode].beginAsyncInstancedBatch(requests(0),'parity:'+mode),'parity:'+mode);
 let fields=0,bounds=0;for(let i=0;i<128;i++){const original=read(leases[0][i]);for(let mode=1;mode<3;mode++){const value=read(leases[mode][i]);check(value.every((v,j)=>Object.is(v,original[j])),'Full output field parity');fields+=value.length;for(const key of ['min','max'])for(let axis=0;axis<3;axis++){check(Object.is(leases[mode][i].bounds[key][axis],leases[0][i].bounds[key][axis]),'Original bounds parity');bounds++;}}}
 // Rotate all three methods each triplet. Timed work includes original publication and old-lease retirement.
 for(let pair=-4;pair<12;pair++)for(let position=0;position<3;position++){
  const mode=(pair+4+position)%3,pool=pools[mode],id='pair:'+pair+':'+mode,frame=pair+10;const input=requests(frame),started=performance.now();
  const candidate=pool.beginAsyncInstancedBatch(input,id),submitted=performance.now(),next=await finish(candidate,id);leases[mode].forEach(l=>l.release());leases[mode]=next;const ended=performance.now(),report=pool.report();
  check(report.residentUniqueOutputs===128&&!report.pendingOutputs,'Whole publication');if(mode)check(report.certificateFallbacks===0&&report.certifiedOutputs>0,'Unexpected proof fallback');
  if(pair>=0)samples[kinds[mode]].push({pair,totalMs:ended-started,submitMs:submitted-started,completionMs:ended-submitted});await new Promise(requestAnimationFrame);
 }
 const reports=pools.map(p=>p.report());for(let i=0;i<3;i++){leases[i].forEach(l=>l.release());pools[i].dispose();check(!pools[i].report().residentGpuPayloadBytes,'Accounting cleanup');}
 check(!owned.size&&allocations===deletions,'Owned resources');const stats=rows=>Object.fromEntries(['totalMs','submitMs','completionMs'].map(k=>{const v=rows.map(r=>r[k]).sort((a,b)=>a-b);return[k,{p50:(v[5]+v[6])/2,p95:v[11],maximum:v[11]}];}));
 return{status:'PASS',fields,bounds,outputs:128,vertices:49152,pairs:12,warmup:4,samples,timing:Object.fromEntries(kinds.map(k=>[k,stats(samples[k])])),reports,allocations,deletions,ownedAfterClose:owned.size,qualification:'ISOLATED_ONLY_NOT_ORDINARY_INPUT'};
};
