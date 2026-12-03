import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {build} from 'esbuild';
import {readJson,runEngineGate} from './evidence.ts';
import {validatePlayerRendererSnapshotV2,validatePlayerRendererSnapshotV3} from '../../studio/contracts/native-player-renderer.ts';
import {decodePlayerControlFrame,PLAYER_CONTROL_MAX_FRAME} from '../../studio/contracts/native-player-control.ts';
import {NativePlayerControlClient} from '../../studio/runtime-host/adapters/native-player-control-client.ts';
import {admitMcpToolEnvelope} from '../../studio/server/mcp-wire-admission.ts';
const source='artifacts/engine-functional/r17-player-frame-targets/run-r5xcuy9w/result.json',fixture=readJson(source);
const oldSource='artifacts/engine-functional/r17-controller-gpu-diagnostics/run-vipadvz4/result.json',old=readJson(oldSource);
const sample=fixture.cases[0].rendererSnapshots[0],protocol='native-player-control/7';
const envelope=data=>({protocol,requestId:'renderer:one',owner:fixture.cases[0].attached.owner,status:'RENDERER_OBSERVED',data,error:null,qualification:'NOT_EVALUATED'});
const encode=v=>Buffer.from(JSON.stringify(v)),size=v=>encode(v).length;
const failures=[
 ['old-format',d=>d.format='native-player-renderer-resources/2'],['extra-field',d=>d.extra=true],
 ['missing-targets',d=>delete d.frameTargets],['extra-target',d=>d.frameTargets.push(d.frameTargets[0])],['missing-target',d=>d.frameTargets.pop()],
 ['reordered-roles',d=>d.frameTargets.reverse()],['duplicate-role',d=>d.frameTargets[1].role=d.frameTargets[0].role],
 ['extra-target-key',d=>d.frameTargets[0].handle=1],['missing-target-key',d=>delete d.frameTargets[0].format],
 ['zero-width',d=>d.frameTargets[0].width=0],['negative-height',d=>d.frameTargets[0].height=-1],['fractional-width',d=>d.frameTargets[0].width=1.5],
 ['boolean-width',d=>d.frameTargets[0].width=true],['string-width',d=>d.frameTargets[0].width='1280'],['nan-width',d=>d.frameTargets[0].width=NaN],
 ['infinite-width',d=>d.frameTargets[0].width=Infinity],['u32-overflow',d=>d.frameTargets[0].width=4294967296],
 ['extra-layer',d=>d.frameTargets[0].layers=2],['extra-mip',d=>d.frameTargets[0].mipLevels=2],['wrong-samples',d=>d.frameTargets[0].samples=1],
 ['shadow-samples',d=>d.frameTargets[2].samples=4],['unknown-format',d=>d.frameTargets[0].format='Depth24Plus'],
 ['prototype-format',d=>d.frameTargets[0].format='__proto__'],['wrong-format-bytes',d=>d.frameTargets[0].bytesPerTexel=8],
 ['depth-color-format',d=>d.frameTargets[1].format='Bgra8UnormSrgb'],['depth-size-mismatch',d=>d.frameTargets[1].width++],
 ['non-square-shadow',d=>d.frameTargets[2].height++],['wrong-row-product',d=>d.frameTargets[0].payloadBytes++],
 ['unsafe-row',d=>d.frameTargets[0].payloadBytes=Number.MAX_SAFE_INTEGER+1],['missing-total',d=>delete d.frameTargetPayloadBytes],
 ['wrong-target-sum',d=>d.frameTargetPayloadBytes++],['wrong-combined-sum',d=>d.observedResourceAndTargetPayloadBytes++],
 ['unsafe-combined',d=>d.observedResourceAndTargetPayloadBytes=Number.MAX_SAFE_INTEGER+1],['missing-scope',d=>delete d.frameTargetScope],
 ['false-vram-scope',d=>d.frameTargetScope='physical VRAM'],['old-exclusion',d=>d.unaccountedCategories.push('frame-targets')],
 ['missing-exclusion',d=>d.unaccountedCategories.pop()],['duplicate-exclusion',d=>d.unaccountedCategories.push(d.unaccountedCategories.at(-1))],
 ['unknown-exclusion',d=>d.unaccountedCategories.push('invented')],['false-qualification',d=>d.qualification='PASS'],
 ['old-resource-total-corruption',d=>{d.ownedResourcePayloadBytes++;d.observedResourceAndTargetPayloadBytes++;}],
 ['sprite-work-corruption',d=>d.spriteWork.bufferAllocations++],['old-dynamic-key',d=>d.dynamicPayloadBytes.driverBytes=0],
];
function boundary(){
 const d=structuredClone(sample);d.records=[];d.unattributedRecords=0;let alias=0;
 const add=(length)=>{let row=d.records.at(-1);if(!row||row.sources.length===32){row={kind:'standalone-texture-payload',payloadBytes:d.records.length?0:d.staticAssetPayloadBytes,sources:[]};d.records.push(row);}const prefix='assets/'+(++alias)+'-';row.sources.push({path:prefix+'a'.repeat(length-prefix.length),sha256:'a'.repeat(64)});};
 while(524288-size(d)>1500)add(512);
 // Add a short final alias, then fill available path capacity exactly.
 add(16);
 let remaining=524288-size(d);
 if(remaining>1008){add(16);remaining=524288-size(d);}
 for(const row of [...d.records].reverse())for(const a of [...row.sources].reverse()){const count=Math.min(1024-a.path.length,remaining);a.path+='x'.repeat(count);remaining-=count;}
 assert.equal(remaining,0);assert.equal(size(d),524288);return d;
}
const cases=[
 {id:'four-native-observations-explicit-version-and-legacy-isolation',run(){for(const c of fixture.cases)for(const d of c.rendererSnapshots){validatePlayerRendererSnapshotV3(d);assert.deepEqual(decodePlayerControlFrame(encode(envelope(d)),protocol).data,d);assert.throws(()=>validatePlayerRendererSnapshotV2(d),{code:'PLAYER_CONTROL_PROTOCOL'});for(const version of ['native-player-control/5','native-player-control/6'])assert.throws(()=>decodePlayerControlFrame(encode({...envelope(d),protocol:version}),version),{code:'PLAYER_CONTROL_PROTOCOL'});}for(const c of old.cases)for(const d of c.rendererSnapshots){validatePlayerRendererSnapshotV2(d);assert.throws(()=>validatePlayerRendererSnapshotV3(d),{code:'PLAYER_CONTROL_PROTOCOL'});}return{nativeSamples:4,legacySamples:4};}},
 {id:'malformed-targets-and-original-resource-equations-rejected',run(){for(const[id,mutate]of failures){const d=structuredClone(sample);mutate(d);assert.throws(()=>validatePlayerRendererSnapshotV3(d),{code:'PLAYER_CONTROL_PROTOCOL'},id);}return{negativeCases:failures.map(([id])=>id)};}},
 {id:'supported-color-formats-and-exact-large-integer-arithmetic',run(){for(const[format,bpt]of [['Rgba8Unorm',4],['Rgba8UnormSrgb',4],['Bgra8Unorm',4],['Bgra8UnormSrgb',4],['Rgb10a2Unorm',4],['Rgba16Float',8]]){const d=structuredClone(sample),r=d.frameTargets[0],extra=r.width*r.height*r.samples*(bpt-r.bytesPerTexel);r.format=format;r.bytesPerTexel=bpt;r.payloadBytes+=extra;d.frameTargetPayloadBytes+=extra;d.observedResourceAndTargetPayloadBytes+=extra;validatePlayerRendererSnapshotV3(d);}const d=structuredClone(sample);for(const r of d.frameTargets.slice(0,2)){r.width=4294967295;r.height=4294967295;r.payloadBytes=Number(BigInt(r.width)*BigInt(r.height)*BigInt(16));}assert.throws(()=>validatePlayerRendererSnapshotV3(d),{code:'PLAYER_CONTROL_PROTOCOL'});return{formats:6,unsafeProductRejected:true};}},
 {id:'exact-renderer-data-and-native-frame-byte-boundaries',run(){const d=boundary();validatePlayerRendererSnapshotV3(d);const over=structuredClone(d);over.records[0].sources[0].path+='x';assert.equal(size(over),524289);assert.throws(()=>validatePlayerRendererSnapshotV3(over),{code:'PLAYER_CONTROL_PROTOCOL'});const wire=encode(envelope(d));const exact=Buffer.concat([wire,Buffer.alloc(PLAYER_CONTROL_MAX_FRAME-wire.length,32)]);assert.equal(exact.length,540672);decodePlayerControlFrame(exact,protocol);assert.throws(()=>decodePlayerControlFrame(Buffer.concat([exact,Buffer.from(' ')]),protocol),{code:'PLAYER_CONTROL_PROTOCOL'});return{dataBytes:size(d),frameBytes:exact.length,oneByteOverRejected:true};}},
 {id:'complete-mcp-wire-exact-boundary-and-one-byte-over',run(){const result={content:[{type:'text',text:'帧目标"\\'}],structuredContent:{value:'帧目标"\\'},isError:false,extension:''};const limit=3153920;result.extension='x'.repeat(limit-1-size({jsonrpc:'2.0',id:1,result}));assert.equal(size(admitMcpToolEnvelope('player.diagnostics.renderer',1,result))+1,limit);result.extension+='x';assert.throws(()=>admitMcpToolEnvelope('player.diagnostics.renderer',1,result),{code:'MCP_RESPONSE_ENVELOPE_LIMIT'});return{limit,oneByteOverRejected:true};}},
 {id:'fragmented-client-resource-read-busy-and-stale-owner',async run(){
  for(const stale of [false,true]){const c=new EventEmitter();c.stdout=new EventEmitter();c.stdin=new EventEmitter();c.writes=[];c.stdin.write=s=>{c.writes.push(JSON.parse(s));return true;};c.stdin.end=()=>{};
   const client=new NativePlayerControlClient(c,{protocol,timeoutMs:1000});c.stdout.emit('data',Buffer.from(JSON.stringify({...fixture.cases[0].attached,protocol})+'\n'));await client.ready;
   const pending=client.readRendererResources();const checked=stale?assert.rejects(pending,{code:'PLAYER_CONTROL_PROTOCOL'}):pending;
   await assert.rejects(client.readControllerGpu(),{code:'PLAYER_CONTROL_BUSY'});await new Promise(r=>setImmediate(r));assert.equal(c.writes[0].operation.op,'read-renderer-resources');
   const response={...envelope(sample),requestId:c.writes[0].requestId,...(stale?{owner:'session:obsolete'}:{})};const wire=Buffer.from(JSON.stringify(response)+'\n');for(let offset=0;offset<wire.length;offset+=17)c.stdout.emit('data',wire.subarray(offset,offset+17));
   const value=await checked;if(!stale)assert.deepEqual(value.data,sample);assert.equal(client.state.status,stale?'failed':'attached');assert.equal(c.writes.length,1);client.detach();
  }return{fragmentBytes:17,staleRejected:true,automaticRetries:0};}},
];
const dep=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('R17','r17-studio-ai-delivery/1','player-frame-target-host','SCOPED_SCHEMA_WIRE_AND_CLIENT',cases,[process.argv[1],source,oldSource,'docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v8.json',...Object.keys(dep.metafile.inputs)]);
