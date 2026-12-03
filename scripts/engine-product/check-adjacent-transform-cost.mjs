import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cpSync,readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {runEngineGate,hashFile} from '../engine/evidence.ts';
const candidatePath=resolve('artifacts/engine-product/N08/adjacent-transform-candidate-rzjh9_rp/candidate.json'),candidate=JSON.parse(readFileSync(candidatePath,'utf8'));
assert.equal(hashFile(candidate.source),candidate.sourceSha256);assert.equal(hashFile(candidate.candidate),candidate.candidateSha256);
const preparedPath=resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-QhJiBu/prepared.json'),prepared=JSON.parse(readFileSync(preparedPath,'utf8'));
for(const[p,h]of Object.entries(prepared.projectHashes))assert.equal(hashFile(p),h,p);assert.equal(hashFile(prepared.runtime.path),prepared.runtime.sha256);
const player=Object.keys(prepared.artifactHashes).find(p=>p.endsWith('ai-game-player.exe'));assert.equal(hashFile(player),prepared.artifactHashes[player]);const font=resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/adjacent-transform-cost-')),artifacts=[];
const stats=v=>{v=[...v].sort((a,b)=>a-b);return{samples:v.length,p50:v[Math.ceil(v.length*.5)-1],p95:v[Math.ceil(v.length*.95)-1],maximum:v.at(-1)};};
const digest=p=>{const c=structuredClone(p);c.controller.observation.session='session:canonical-cost';return createHash('sha256').update(JSON.stringify(c)).digest('hex');};
await runEngineGate('N08','engine-product-development/1','adjacent-transform-cost','ACTUAL_PAYLOAD_LOCAL_HANDOFF_NOT_ORDINARY_PERFORMANCE',[
 {id:'two624tick-captures-25canonicalframes-96warm21alternating24update-handoffs',async run(){
  const arms=[];
  for(const label of ['original','candidate']){
   const paths=[['NativeProjectSession','studio/workspace/project-session-service.ts'],['NativeRenderEncoder,NativeRenderDecoder','studio/presentation/native-render-bridge.ts'],['NativeWorkerRenderFieldEncoder','studio/presentation/native-worker-render-fields.ts'],['NativeWorkerControllerLayoutEncoder,nativeWorkerRenderBuffer','studio/presentation/native-worker-controller-layout.ts'],['packNativeControllerRenderPatch','studio/presentation/native-controller-render-transport.ts']];
   const entry=join(out,label+'-entry.mjs'),bundle=join(out,label+'-module.mjs');writeFileSync(entry,paths.map(([names,path])=>'export {'+names+'} from '+JSON.stringify(resolve(path).replaceAll('\\','/'))+';').join('\n'));
   const built=await build({entryPoints:[entry],outfile:bundle,bundle:true,platform:'node',format:'esm',packages:'external',metafile:true,logLevel:'silent',plugins:label==='candidate'?[{name:'isolated-adjacent-transform',setup(b){b.onLoad({filter:/native-render-projection\.ts$/},args=>resolve(args.path)===resolve(candidate.source)?{contents:readFileSync(candidate.candidate,'utf8'),loader:'ts',resolveDir:dirname(candidate.source)}:undefined);}}]:[]});
   const meta=join(out,label+'-build.json');writeFileSync(meta,JSON.stringify({metafile:built.metafile,candidate:label==='candidate'?candidate:null,entrySha256:hashFile(entry),bundleSha256:hashFile(bundle)}));artifacts.push(entry,bundle,meta);
   const api=await import(pathToFileURL(bundle).href),root=join(out,label+'-fixture');cpSync(prepared.project,root,{recursive:true});
   const session=await api.NativeProjectSession.open(root,prepared.runtime.path,{render:true,seed:1801,componentObservation:'presentation-audio2-components/1',compilerBackend:{imageInspectorExecutable:player,uiFontPath:font}}),frames=[];let closed=false;
   try{for(let tick=1;tick<=624;tick++){const r=await session.advanceForHost([[]]);assert.equal(r.summary.failure,null);if(tick>=600)frames.push({payload:session.renderSnapshot(0,0).payload,identity:session.observe([])});}}finally{await session.close();closed=true;}
   assert(closed);assert.equal(frames.length,25);arms.push({label,api,frames,hashes:frames.map(f=>digest(f.payload)),samples:[],closed});
  }
  assert.deepEqual(arms[0].hashes,arms[1].hashes);
  let detached=0,exact=0;
  const cycle=arm=>{
   const a=arm.api,encoder=new a.NativeRenderEncoder(),layout=new a.NativeWorkerControllerLayoutEncoder(),fields=new a.NativeWorkerRenderFieldEncoder(),decoder=new a.NativeRenderDecoder('native-worker-transfer/1');let total=0;
   for(let i=0;i<arm.frames.length;i++){
    const f=arm.frames[i],start=performance.now();
    const packed=layout.encode(a.packNativeControllerRenderPatch(encoder.encode(f.payload))),delivery=fields.encode(packed,f.identity),buffer=a.nativeWorkerRenderBuffer(delivery);
    assert(buffer);const received=structuredClone(delivery,{transfer:[buffer]});assert.equal(buffer.byteLength,0);detached++;
    decoder.apply(received,f.identity);if(i)total+=performance.now()-start;
   }
   assert.deepEqual(decoder.payload,arm.frames.at(-1).payload);exact++;decoder.apply(null);assert.equal(decoder.payload,undefined);return total/24;
  };
  for(let warm=0;warm<4;warm++)for(const arm of arms)cycle(arm);
  for(let round=0;round<21;round++)for(const arm of round%2?[arms[1],arms[0]]:arms)arm.samples.push(cycle(arm));
  const original=stats(arms[0].samples),next=stats(arms[1].samples),reduction=(original.p50-next.p50)/original.p50;
  const result={canonicalFrames:25,sourceTicksPerArm:624,warmupNative:600,costWarmup:96,measuredPerRound:24,rounds:21,exactDecodedFinalFrames:exact,detachedBuffers:detached,allSessionsClosed:arms.every(a=>a.closed),original,candidate:next,reduction,samples:Object.fromEntries(arms.map(a=>[a.label,a.samples])),canonicalHashes:arms[0].hashes,decision:reduction>=.1&&next.p95<=original.p95?'ELIGIBLE_FOR_ORDINARY_TRIAL':'REJECT_LOCAL_GAIN_OR_TAIL_NOT_ESTABLISHED',qualification:'NOT_RUN',percentileScope:'21rounds ofmeanmilliseconds per24updates; notordinary per-frameP95'};
  const path=join(out,'analysis.json');writeFileSync(path,JSON.stringify(result,null,2));artifacts.push(path);return result;
 }},
],[import.meta.filename,candidatePath,candidate.source,candidate.candidate,candidate.snapshot,candidate.contract,'docs/development/contracts/N08-ADJACENT-TRANSFORM-COST.json',preparedPath,...Object.keys(prepared.projectHashes),prepared.runtime.path,player,font],()=>artifacts);
