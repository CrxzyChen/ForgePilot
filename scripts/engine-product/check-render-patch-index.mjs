import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {NativeRenderDecoder,NativeRenderEncoder} from '../../studio/presentation/native-render-bridge.ts';
import {NativeWorkerRenderFieldEncoder} from '../../studio/presentation/native-worker-render-fields.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const recordPath=resolve('artifacts/engine-product/N08/render-patch-index-candidate-lztfh8cu/candidate.json'),record=JSON.parse(readFileSync(recordPath,'utf8'));
assert.equal(hashFile(record.source),record.sourceSha256);assert.equal(hashFile(record.candidate),record.candidateSha256);
const Candidate=(await import(pathToFileURL(record.candidate).href)).NativeRenderDecoder;
const identity={session:'session:index-bench',revision:'revision',tick:0};
const empty=()=>({changed:[]});
const patch=(changed,order)=>({activeSceneId:'scene:index',cameras:empty(),drawables:{changed,...(order?{order}: {})},lights:empty(),resources:empty()});
const arms=()=>[new NativeRenderDecoder('native-worker-transfer/1'),new Candidate('native-worker-transfer/1')];
const stats=v=>{v=[...v].sort((a,b)=>a-b);return{samples:v.length,p50:v[Math.ceil(v.length*.5)-1],p95:v[Math.ceil(v.length*.95)-1],maximum:v.at(-1)};};
const out=mkdtempSync(resolve('artifacts/engine-product/N08/render-patch-index-check-'));const artifacts=[];
await runEngineGate('N08','engine-product-development/1','render-patch-index','PRIVATE_INDEX_LOCAL_TRIAL_NOT_ORDINARY_QUALIFICATION',[
 {id:'exact-values-duplicates-sparse-membership-failure-and-clear',run(){
  const [original,candidate]=arms();let cases=0;
  const apply=value=>{original.apply(structuredClone(value),identity);candidate.apply(structuredClone(value),identity);assert.deepEqual(candidate.payload,original.payload);cases++;};
  apply(patch([{id:'a',x:0,leaf:{value:'retained'}},{id:'b',x:0}],['a','b','a']));
  const initial=candidate.payload;
  apply(patch([{id:'a',x:1},{id:'unknown',x:1},{id:'a',x:2}]));assert.equal(candidate.payload.drawables[0],candidate.payload.drawables[2]);assert.equal(candidate.payload.drawables[1],initial.drawables[1]);assert.equal(candidate.payload.drawables[0].x,2);
  const before=candidate.payload;const cyclic={id:'unknown'};cyclic.loop=cyclic;
  for(const invalid of [patch([cyclic]),{...patch([{id:'a',x:4}]),resources:{changed:[],order:['missing']}}]){
   let a,b;try{original.apply(structuredClone(invalid),identity);}catch(e){a=e.message;}try{candidate.apply(structuredClone(invalid),identity);}catch(e){b=e.message;}
   assert(a&&a===b);assert.equal(candidate.payload,before);cases++;
  }
  apply(patch([{id:'a',x:3}]));apply(patch([{id:'c',x:9}],['c','a']));apply(patch([],['a']));
// oxlint-disable-next-line eslint/no-sparse-arrays -- Intentional regression input: preserve the baseline sparse-array behavior.
  const sparse=['a',,'a'];apply(patch([],sparse));apply(patch([{id:'a',x:6}]));assert(!(1 in candidate.payload.drawables));
  apply(undefined);apply(null);assert.equal(candidate.payload,undefined);apply(patch([{id:'a',x:10}],['a']));
  const generic=new Candidate();generic.apply(patch([{id:'a',x:0}],['a']));generic.apply(patch([{id:'a',x:1}]));assert.equal(generic.payload.drawables[0].x,1);
  return{cases,genericUnchanged:true,duplicatesLastWins:true,sparseRetained:true,unknownCycleRejected:true,lateFailureAtomic:true,clear:true};
 }},
 {id:'complete-private-decoder-1024static128changing-24frames96warm21alternating',run(){
  const freeze=v=>{if(v&&typeof v==='object'&&!Object.isFrozen(v)){for(const x of Object.values(v))freeze(x);Object.freeze(v);}return v;};
  const leaf=freeze({mesh:{path:'assets/neutral.glb',hash:'a'.repeat(64)},material:{color:'#e7b85d',roughness:.7},bounds:{min:[-1,-1,-1],max:[1,1,1]}});
  let rows=Array.from({length:1152},(_,i)=>freeze({id:'drawable:'+i,objectId:'object:'+i,visible:true,space:'3d',leaf,transform3d:{position:{x:i%32,y:0,z:Math.floor(i/32)},rotation:{x:0,y:0,z:0},scale:{x:1,y:1,z:1}},worldMatrix:[1,0,0,0,0,1,0,0,0,0,1,0,i%32,0,Math.floor(i/32),1]}));
  const payload=()=>freeze({activeSceneId:'scene:index',cameras:[],drawables:rows,lights:[],resources:[]});
  const encoder=new NativeRenderEncoder(),fields=new NativeWorkerRenderFieldEncoder(),deliveries=[fields.encode(encoder.encode(payload()),identity)],expected=[];
  for(let tick=1;tick<=120;tick++){
   rows=rows.map((row,i)=>i<1024?row:freeze({...row,transform3d:{...row.transform3d,position:{...row.transform3d.position,y:tick/60}},worldMatrix:[...row.worldMatrix.slice(0,13),tick/60,...row.worldMatrix.slice(14)]}));
   deliveries.push(fields.encode(encoder.encode(payload()),identity));expected.push(payload());
  }
  const verify=arms();let equality=0;for(let i=0;i<deliveries.length;i++){for(const decoder of verify)decoder.apply(structuredClone(deliveries[i]),identity);assert.deepEqual(verify[0].payload,verify[1].payload);if(i)assert.deepEqual(verify[1].payload,expected[i-1]);equality++;}
  const samples={original:[],candidate:[]};
  for(let round=0;round<21;round++)for(const label of round%2?['candidate','original']:['original','candidate']){
   const decoder=new(label==='original'?NativeRenderDecoder:Candidate)('native-worker-transfer/1');let total=0;
   for(let i=0;i<deliveries.length;i++){const delivery=structuredClone(deliveries[i]);const start=performance.now();decoder.apply(delivery,identity);if(i>96)total+=performance.now()-start;}
   samples[label].push(total/24);decoder.apply(null);
  }
  const baseline=stats(samples.original),candidate=stats(samples.candidate),reduction=(baseline.p50-candidate.p50)/baseline.p50;
  const result={fullFrameEquality:equality,staticEntries:1024,changedEntries:128,warmup:96,measured:24,rounds:21,samples,baseline,candidate,reduction,decision:reduction>=.10&&candidate.p95<=baseline.p95?'ELIGIBLE_FOR_ORDINARY_TRIAL':'REJECT_LOCAL_GAIN_OR_TAIL_NOT_ESTABLISHED',scope:'Synthetic full private decoder with retained resource fields and changing transform/matrix fields. Includes field reconstruction, ownership, patch application and commit. No controller numeric payload; numeric admission remains separately measured in ordinary diagnostic.'};
  const path=join(out,'analysis.json');writeFileSync(path,JSON.stringify(result,null,2));artifacts.push(path);return result;
 }},
],[import.meta.filename,recordPath,record.source,record.candidate,record.snapshot,record.contract,'studio/presentation/native-worker-render-fields.ts'],()=>artifacts);
