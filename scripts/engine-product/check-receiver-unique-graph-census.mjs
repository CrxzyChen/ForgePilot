import assert from 'node:assert/strict';
import {MessageChannel} from 'node:worker_threads';
import {isDeepStrictEqual} from 'node:util';
import {readFileSync,writeFileSync,mkdtempSync,cpSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {build} from 'esbuild';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {RuntimePublicationEncoder,applyRuntimePublication,createRuntimeRenderPayloadOwner} from '../../studio/workspace/native-runtime-publication.ts';
import {packRuntimeControllerPublication} from '../../studio/workspace/native-runtime-controller-transport.ts';
import {ControllerPortLayoutEncoder,ControllerPortLayoutDecoder} from '../../studio/electron/runtime-controller-port-layout.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const contractPath=resolve('docs/development/contracts/N08-RECEIVER-UNIQUE-GRAPH-CENSUS.json'),contract=JSON.parse(readFileSync(contractPath,'utf8'));
for(const[path,h]of Object.entries(contract.sourceHashes))assert.equal(hashFile(path),h,path);assert.equal(hashFile(contract.prepared),contract.preparedSha256);
const preparedPath=contract.prepared,p=JSON.parse(readFileSync(preparedPath,'utf8'));
for(const[path,h]of Object.entries(p.projectHashes))assert.equal(hashFile(path),h,path);
const executable=resolve('target/release/game-runtime.exe'),receipt=resolve('artifacts/engine-product/N08/studio-commit-clock-build-l5QO0r/result.json');assert.equal(hashFile(executable),JSON.parse(readFileSync(receipt,'utf8')).binaries[executable]);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/receiver-unique-graph-census-')),files=[],project=join(out,'project');cpSync(p.project,project,{recursive:true});
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('N08','engine-product-development/1','receiver-unique-graph-census','ACTUAL_WARM_ORDINARY_PORT_DRAWABLE_FIELD_CENSUS_NOT_PERFORMANCE',[
 {id:'600warmup120ticks-ordinary-layout-port-full-value-equality-and-field-census',async run(){
  const session=await NativeProjectSession.open(project,executable,{render:true,seed:1801,componentObservation:'presentation-audio2-components/1'});
  const encoder=new RuntimePublicationEncoder('immutable-transport'),layouts=new ControllerPortLayoutEncoder(),decoder=new ControllerPortLayoutDecoder(),own=createRuntimeRenderPayloadOwner('message-port-transfer/1');
  const {port1,port2}=new MessageChannel();const transmit=v=>new Promise(resolve=>{port2.once('message',resolve);port1.postMessage(v);});
  let previous;const fields={},rows=[],samples=[],receivedFields={},receivedRows=[];
  const graph=(value,seen=new WeakSet())=>{
   let nodes=0,slots=0,arrays=0;const visit=v=>{if(!v||typeof v!=='object'||seen.has(v))return;seen.add(v);nodes++;if(Array.isArray(v))arrays++;const values=Object.values(v);slots+=values.length;for(const child of values)visit(child);};visit(value);return{nodes,slots,arrays};
  };
  const census=received=>{
   if(!previous)return;const render=received.version==='runtime-controller-layout-reuse/1'?received.publication.render:received.render;if(render.kind!=='delta')return;
   const counts={tick:previous.tick+1,changed:0,nodes:0,slots:0,arrays:0,roles:{}},seen=new WeakSet(),topology=new Map();
   const mark=(value,label)=>{
    if(!value||typeof value!=='object')return;let node=topology.get(value);if(!node){node={labels:new Set(),children:Object.values(value),array:Array.isArray(value)};topology.set(value,node);}if(node.labels.has(label))return;node.labels.add(label);for(const child of node.children)mark(child,label);
   };
   for(const kind of ['cameras','drawables','lights','resources']){
    const old=new Map(previous.renderSnapshot.payload[kind].map(v=>[v.id,v]));
    for(const entry of render.patch[kind].changed){
     counts.changed++;const total=graph(entry,seen);for(const k of ['nodes','slots','arrays'])counts[k]+=total[k];const before=old.get(entry.id);
     topology.set(entry,{labels:new Set(['root']),children:Object.values(entry),array:false});
     for(const[key,value]of Object.entries(entry)){
      if(!value||typeof value!=='object')continue;
      const name=kind+'.'+key,row=receivedFields[name]??={occurrences:0,equal:0,unequal:0,nodes:0,slots:0,arrays:0,equalNodes:0,equalSlots:0};row.occurrences++;
      const equal=!!before&&Object.hasOwn(before,key)&&isDeepStrictEqual(before[key],value),g=graph(value);mark(value,name+(equal?':equal':':changed'));if(equal)row.equal++;else row.unequal++;
      for(const k of ['nodes','slots','arrays'])row[k]+=g[k];if(equal){row.equalNodes+=g.nodes;row.equalSlots+=g.slots;}
     }
    }
   }
   const uniqueFields={};for(const node of topology.values()){
    const labels=[...node.labels],equal=labels.some(v=>v.endsWith(':equal')),changed=labels.some(v=>v.endsWith(':changed'));
    const role=node.labels.has('root')?'root':equal&&changed?'mixed':equal?'equalOnly':'changedOnly',t=counts.roles[role]??={nodes:0,slots:0,arrays:0};t.nodes++;t.slots+=node.children.length;t.arrays+=Number(node.array);
    for(const label of new Set(labels.filter(v=>v!=='root').map(v=>v.replace(/:(equal|changed)$/,'')))){const f=uniqueFields[label]??={nodes:0,slots:0,arrays:0};f.nodes++;f.slots+=node.children.length;f.arrays+=Number(node.array);}
   }
   for(const key of ['nodes','slots','arrays'])assert.equal(Object.values(counts.roles).reduce((n,r)=>n+r[key],0),counts[key]);counts.uniqueFields=uniqueFields;
   receivedRows.push(counts);
  };
  try{for(let tick=0;tick<=720;tick++){
   if(tick){const {summary}=await session.advanceForHost([[]]);assert.equal(summary.failure,null);assert.equal(summary.committedTicks,1);}if(tick<600)continue;
   const snapshot=session.renderSnapshot(1,tick+1),runtime={status:'running',sessionId:snapshot.sessionId,executionRevision:snapshot.payload.controller.observation.revision,generation:1,sequence:tick+1,tick,seed:1801,durationMs:null,stateHash:null,renderSnapshot:snapshot,nativeAudioSnapshot:session.audioSnapshot()};
   const delivery=packRuntimeControllerPublication(encoder.encode(runtime)),wire=layouts.encode(delivery,tick+1),received=await transmit(wire),inspected=(census(received),received),expanded=decoder.expand(inspected,tick+1),next=applyRuntimePublication(previous,expanded,'message-port-transfer/1');next.renderSnapshot={...next.renderSnapshot,payload:own(next.renderSnapshot.payload)};decoder.commit(received,tick+1,next);
   assert.deepEqual(structuredClone(next),structuredClone(runtime));
   if(previous){
    const a=previous.renderSnapshot.payload,b=next.renderSnapshot.payload;assert.equal(a.drawables.length,b.drawables.length);let changed=0,valueChanged=0;
    for(let i=0;i<b.drawables.length;i++){
     const old=a.drawables[i],entry=b.drawables[i];assert.equal(old.id,entry.id);if(old===entry)continue;changed++;const changes=[];
     for(const key of new Set([...Object.keys(old),...Object.keys(entry)])){
      assert(Object.getOwnPropertyDescriptor(old,key)?.get===undefined&&Object.getOwnPropertyDescriptor(entry,key)?.get===undefined);
      if(Object.is(old[key],entry[key])&&Object.hasOwn(old,key)===Object.hasOwn(entry,key))continue;
      const row=fields[key]??={referenceChanges:0,valueChanges:0,added:0,removed:0};row.referenceChanges++;if(!Object.hasOwn(old,key))row.added++;if(!Object.hasOwn(entry,key))row.removed++;
      if(!isDeepStrictEqual(old[key],entry[key])||Object.hasOwn(old,key)!==Object.hasOwn(entry,key)){row.valueChanges++;changes.push(key);}
     }
     if(changes.length){valueChanged++;if(samples.length<16)samples.push({tick,id:entry.id,primitive:entry.primitive,keys:changes});}
    }
    assert(Object.keys(fields).length<=128);rows.push({tick,drawables:b.drawables.length,changed,valueChanged,catalog:a.controller.catalog===b.controller.catalog,cameras:a.cameras===b.cameras,lights:a.lights===b.lights,resources:a.resources===b.resources});
   }previous=next;
  }}finally{port1.close();port2.close();await session.close();}
  assert.equal(rows.length,120);assert(Object.values(session.transportResidency).every(v=>v===0));
  assert(!isDeepStrictEqual({n:-0},{n:0}));assert(!isDeepStrictEqual({x:undefined},{}));assert(!isDeepStrictEqual([,1],[undefined,1]));
  assert.equal(receivedRows.length,120);
  const roleTotals={},uniqueFieldTotals={};for(const r of receivedRows)for(const[target,source]of [[roleTotals,r.roles],[uniqueFieldTotals,r.uniqueFields]])for(const[name,row]of Object.entries(source)){const t=target[name]??={nodes:0,slots:0,arrays:0};for(const k of ['nodes','slots','arrays'])t[k]+=row[k];}
  const result={warmup:600,rows,fields,samples,receivedRows,receivedFields,roleTotals,uniqueFieldTotals,graphScope:'Each field deduplicates within its subtree; perpatch totals independently deduplicate across all fields and entries. Field sums must not be assumed globalunique.',comparison:'node:isDeepStrictEqual; signedzero/undefined-membership/sparseholes controls',fullStatesEqual:121,portsClosed:true,transportResidency:session.transportResidency};const file=join(out,'census.json');writeFileSync(file,JSON.stringify(result,null,2));files.push(file);return{file,fields,receivedFields,roleTotals,uniqueFieldTotals,receivedGraphTotals:receivedRows.reduce((a,r)=>({changed:a.changed+r.changed,nodes:a.nodes+r.nodes,slots:a.slots+r.slots,arrays:a.arrays+r.arrays}),{changed:0,nodes:0,slots:0,arrays:0}),samples,rows:rows.length,changedEntries:rows.reduce((n,r)=>n+r.changed,0),valueChangedEntries:rows.reduce((n,r)=>n+r.valueChanged,0),comparison:result.comparison,fullStatesEqual:121,portsClosed:true,transportResidency:session.transportResidency};
 }},
],[...Object.keys(deps.metafile.inputs),preparedPath,receipt,executable,...Object.keys(p.projectHashes),'docs/development/contracts/N08-RECEIVER-UNIQUE-GRAPH-CENSUS.json'],()=>files);
