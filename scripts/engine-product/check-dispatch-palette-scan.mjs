/** Current actual 128-output submission, isolated finite-scan candidate. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-DISPATCH-PALETTE-SCAN.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
for(const row of spec.sources){assert.equal(hashFile(row.path),row.sha256);assert.equal(hashFile(row.snapshot),row.sha256);}
const out=mkdtempSync(resolve('artifacts/engine-product/N08/dispatch-palette-scan-')),files=[];
const inputs=new Set([contract,import.meta.filename,electron,...spec.sources.flatMap(r=>[r.path,r.snapshot])]);
const save=(name,data)=>{const p=join(out,name);writeFileSync(p,data);files.push(p);return p;};
const original=readFileSync(spec.sources[0].snapshot,'utf8');
const before="if(values.some(v=>!Number.isFinite(v)))throw Error('Nonfinite animation palette');";
assert.equal(original.split(before).length,2);
const helper=`
function dispatchPaletteHasNonfinite(values:Float32Array):boolean{
  if(Object.getPrototypeOf(values)!==Float32Array.prototype||Object.hasOwn(values,'some'))
    return values.some(v=>!Number.isFinite(v));
  // At most16384bones*16 Float32 lanes: every finite sum fits binary64.
  // Any NaN/infinity makes the sum nonfinite, including opposite infinities.
  let sum=0;for(let lane=0;lane<values.length;lane++)sum+=values[lane]!;
  return !Number.isFinite(sum);
}
`;
const candidate=save('webgl-animation-skinner.ts',original.replace(before,
  "if(dispatchPaletteHasNonfinite(values))throw Error('Nonfinite animation palette');")+helper);
for(const arm of ['Original','Candidate']){
  const bundle=join(out,arm+'.js');
  const r=await build({stdin:{contents:`export{WebGlSkinner,dispatchPaletteHasNonfinite}from'./studio/electron/renderer/webgl-animation-skinner.ts';export{ControllerGpuCandidate}from'./studio/electron/renderer/controller-gpu-candidate.ts';`,
    resolveDir:process.cwd(),loader:'ts'},outfile:bundle,bundle:true,platform:'browser',format:'iife',globalName:arm,metafile:true,logLevel:'silent',
    plugins:[{name:'isolated-palette-scan',setup(b){b.onLoad({filter:/webgl-animation-skinner\.ts$/},a=>({
      contents:readFileSync(arm==='Original'?spec.sources[0].snapshot:candidate,'utf8')+
        (arm==='Candidate'?'\nexport{dispatchPaletteHasNonfinite};':'\nexport const dispatchPaletteHasNonfinite=(values:Float32Array)=>values.some(v=>!Number.isFinite(v));'),
      loader:'ts',resolveDir:dirname(a.path)}));}}]});
  files.push(bundle);save(arm+'-meta.json',JSON.stringify(r.metafile));
  for(const p of Object.keys(r.metafile.inputs))if(p!=='<stdin>')inputs.add(resolve(p));
}
function browserProbe(){
  const check=(v,m)=>{if(!v)throw Error(m)},same=(a,b,m)=>check(JSON.stringify(a)===JSON.stringify(b),m);
  window.run=async()=>{
    const gl=document.querySelector('canvas').getContext('webgl2',{preserveDrawingBuffer:true,desynchronized:false});
    check(gl,'Actual WebGL2 required');
    const owned=new Set();let allocations=0,deletions=0,blocking=0;
    for(const kind of ['Buffer','Texture','Program','Shader','VertexArray','TransformFeedback','Sync']){
      const name=kind==='Sync'?'fenceSync':'create'+kind,make=gl[name].bind(gl),remove=gl['delete'+kind].bind(gl);
      gl[name]=(...args)=>{const v=make(...args);if(v){check(!owned.has(v),'duplicate');owned.add(v);allocations++;}return v;};
      gl['delete'+kind]=v=>{if(v){check(owned.delete(v),'foreign/double deletion');deletions++;}return remove(v);};
    }
    const wait=gl.clientWaitSync.bind(gl);gl.clientWaitSync=(s,f,t)=>{if(f!==0||t!==0)blocking++;return wait(s,f,t);};
    const vertices=new Uint8Array(384*128),view=new DataView(vertices.buffer);
    for(let i=0;i<384;i++)for(const[s,v]of [[0,i%3*.1],[1,i%7*.01],[3,1],[6,1],[8,1],[11,1],[14,1],[20,1]])view.setFloat32(i*128+s*4,v,true);
    const deltas=new Float32Array(384*24);
    for(let i=0;i<384;i++){deltas[i*24+1]=.025;deltas[i*24+12]=.05;}
    const morph={deltas,targetIds:['morph:a','morph:b'],defaultWeights:[0,0],partTransform:null,inverseTransform:null};
    const arms=[Original,Candidate].map(api=>({api,kernels:Array.from({length:4},()=>{
      const k=new api.WebGlSkinner(gl,vertices,16,morph);k.prepareInstancing();return k;
    }),arena:undefined}));
    const jobs=(arm,frame)=>arm.kernels.flatMap((kernel,part)=>Array.from({length:32},(_,actor)=>{
      const p=new Float32Array(256);for(let b=0;b<16;b++){for(const lane of [0,5,10,15])p[b*16+lane]=1;p[b*16+12]=actor+frame*.01;}
      return{kernel,palette:new Uint8Array(p.buffer),weights:[.25+part*.01,.5]};
    }));
    const finish=async(c,id)=>{const deadline=performance.now()+5000;for(;;){
      const r=c.poll(id);if(r.status==='ready')return r.value;
      check(performance.now()<deadline,'completion timeout');await new Promise(r=>setTimeout(r,0));
    }};
    let finiteCases=0;
    const compare=a=>{check(Original.dispatchPaletteHasNonfinite(a)===Candidate.dispatchPaletteHasNonfinite(a),'finite differential');finiteCases++;};
    const f=new Float32Array(4096);
    for(const v of [0,-0,1,-1,3.4028234663852886e38,-3.4028234663852886e38,1.401298464324817e-45]){
      f.fill(v);compare(f);
    }
    for(let lane=0;lane<4096;lane++)for(const v of [NaN,Infinity,-Infinity]){
      f.fill(1);f[lane]=v;compare(f);
    }
    f[0]=Infinity;f[1]=-Infinity;compare(f);
    const maximum=new Float32Array(16384*16);
    maximum.fill(3.4028234663852886e38);compare(maximum);
    maximum.fill(-3.4028234663852886e38);compare(maximum);
    maximum[maximum.length-1]=NaN;compare(maximum);
    let customCalls=0;const custom=new Float32Array(16);custom.some=()=>{customCalls++;return true;};compare(custom);
    class Values extends Float32Array{some(fn){customCalls++;return super.some(fn);}}compare(new Values([1,NaN]));
    check(customCalls===4,'custom dispatch');
    const badCases=[];
    for(const name of ['late-nonfinite','nonfinite-before-affine','affine','length','weights']){
      const outcomes=arms.map(arm=>{
        const work=jobs(arm,0),p=new Float32Array(work.at(-1).palette.buffer);
        if(name==='late-nonfinite')p[254]=Infinity;
        if(name==='nonfinite-before-affine'){p[3]=1;p[254]=NaN;}
        if(name==='affine')p[3]=1;
        if(name==='length')work.at(-1).palette=new Uint8Array(1023);
        if(name==='weights')work.at(-1).weights=[NaN,0];
        try{arm.api.WebGlSkinner.submitUnpublishedInstancedBatch(work);return'ACCEPTED';}catch(e){return e.message;}
      });
      same(outcomes[0],outcomes[1],name);check(outcomes[0]!=='ACCEPTED','bad accepted');badCases.push({name,error:outcomes[0]});
    }
    let sequence=0;
    const submit=async(index,frame)=>{
      const arm=arms[index],work=jobs(arm,frame),start=performance.now();
      arm.arena=arm.api.WebGlSkinner.submitUnpublishedInstancedBatch(work,undefined,undefined,undefined,arm.arena,undefined,'copy');
      const submitted=performance.now(),id='palette-scan:'+sequence++;
      await finish(new arm.api.ControllerGpuCandidate(gl,id,{validateAndPublish:()=>true,cancel:()=>{}}),id);
      return{submitMs:submitted-start,totalMs:performance.now()-start};
    };
    const read=arm=>{const old=gl.getParameter(gl.COPY_READ_BUFFER_BINDING),v=new Uint32Array(49152*16);
      try{gl.bindBuffer(gl.COPY_READ_BUFFER,arm.arena.buffer);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,v);return v;}
      finally{gl.bindBuffer(gl.COPY_READ_BUFFER,old);}
    };
    let fields=0;const pairs=[];
    for(let round=-8;round<31;round++){
      const pair={round};for(const index of round%2?[1,0]:[0,1])pair[index]=await submit(index,round+10);
      // Outside timed brackets: actual complete output, never sampled fields.
      const a=read(arms[0]),b=read(arms[1]);for(let i=0;i<a.length;i++){check(a[i]===b[i],'GPU field mismatch');fields++;}
      if(round>=0)pairs.push(pair);
    }
    for(const arm of arms){gl.deleteBuffer(arm.arena.buffer);for(const k of arm.kernels)k.dispose();}
    check(gl.getError()===gl.NO_ERROR,'GL error');check(!owned.size&&allocations===deletions,'resources');check(!blocking,'blocking wait');
    return{status:'PASS',finiteCases,customCalls,badCases,pairs,fields,allocations,deletions,ownedAfterClose:owned.size,blocking};
  };
}
save('probe.js','('+browserProbe.toString()+')();');
const html=save('index.html','<canvas width="32" height="32"></canvas><script src="Original.js"></script><script src="Candidate.js"></script><script src="probe.js"></script>');
const result=join(out,'result.json');files.push(result);
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'profile'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const r=await w.webContents.executeJavaScript('window.run().catch(e=>({status:"FAIL",error:String(e),stack:e.stack}))');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({...r,versions:process.versions}));w.close();app.exit(r.status==='PASS'?0:1);}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e.stack)}));w?.close();app.exit(1);}});`);
await runEngineGate('N08','engine-product-development/1','dispatch-palette-scan','FULL128OUTPUT_SUBMISSION_NUMERIC_GPU_AND_LOCAL_TIMING',[
  {id:'all-lanes-errors-full-gpu-pairs-and-zero-resource-retention',run(){
    const p=spawnSync(electron,[main],{windowsHide:true,encoding:'utf8',timeout:90000,maxBuffer:4*1024*1024});
    save('process.json',JSON.stringify({exit:p.status,error:p.error?.message,stdout:p.stdout,stderr:p.stderr}));
    assert(!p.error);const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(p.status,0,r.error+' '+r.stack);
    assert.equal(r.finiteCases,12301);assert.equal(r.badCases.length,5);assert.equal(r.fields,39*49152*16);
    assert.equal(r.pairs.length,31);assert.equal(r.ownedAfterClose,0);
    const median=v=>v.toSorted((a,b)=>a-b)[15],metrics={};
    for(const key of ['submitMs','totalMs']){const before=median(r.pairs.map(p=>p[0][key])),after=median(r.pairs.map(p=>p[1][key]));metrics[key]={before,after,reduction:1-after/before};}
    const analysis={metrics,finiteCases:r.finiteCases,errors:r.badCases,fields:r.fields,allocations:r.allocations,deletions:r.deletions,
      candidate,candidateSha256:hashFile(candidate),productionChanged:false,qualification:'NOT_RUN',
      decision:metrics.submitMs.reduction>=.10&&metrics.totalMs.reduction>=-.05?'ELIGIBLE_FOR_ORDINARY_TRIAL':'REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED'};
    save('analysis.json',JSON.stringify(analysis,null,2));return analysis;
  }}
],[...inputs],()=>files);
