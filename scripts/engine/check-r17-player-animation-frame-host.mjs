import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {build} from 'esbuild';
import {readJson,runEngineGate} from './evidence.ts';
import {validatePlayerFrameUploadSnapshotV2} from '../../studio/contracts/native-player-frame-uploads.ts';
import {decodePlayerControlFrame,PLAYER_CONTROL_MAX_FRAME} from '../../studio/contracts/native-player-control.ts';
import {NativePlayerControlClient} from '../../studio/runtime-host/adapters/native-player-control-client.ts';
import {assertJsonReturnBudget} from '../../studio/contracts/json-return-budget.ts';
import {admitMcpToolEnvelope} from '../../studio/server/mcp-wire-admission.ts';
const source='artifacts/engine-functional/r17-animation-derived-upload/live-bpkz1tdx/result.json';
const gpuPath='artifacts/engine-functional/r17-animation-derived-upload/gpu-br9rhgxe/device/observations.json';
const fixture=readJson(source),gpu=readJson(gpuPath),sample=structuredClone(readJson('artifacts/engine-functional/r17-frame-upload-events/gpu-70024-1791905703195553000/observations.json').cold),protocol='native-player-control/14';
sample.format=gpu.cold.format;sample.excludes=structuredClone(gpu.cold.excludes);sample.events.push(...structuredClone(gpu.cold.events.filter(e=>e.category.startsWith('animation-'))));
const encode=v=>Buffer.from(JSON.stringify(v)),size=v=>encode(v).length;
const envelope=data=>({protocol,requestId:'uploads:one',owner:'session:frame-host-test',status:'FRAME_UPLOADS_OBSERVED',data,error:null,qualification:'NOT_EVALUATED'});
const mutations=[
 ['format',d=>d.format+='x'],['extra',d=>d.extra=1],['missing',d=>delete d.context],['context-extra',d=>d.context.slot=1],
 ['unsafe-tick',d=>d.context.sourceTick=Number.MAX_SAFE_INTEGER+1],['negative-tick',d=>d.context.sourceTick=-1],['fraction-tick',d=>d.context.sourceTick=.5],['string-tick',d=>d.context.sourceTick='1'],['wrong-session',d=>d.context.sourceSession='static:fixture'],['device-zero',d=>d.context.deviceGeneration=0],['attempt-zero',d=>d.context.renderAttempt=0],['scene',d=>d.context.sceneId='slot:[]'],
 ['max-events',d=>d.maxEvents=257],['events-over',d=>d.events=Array.from({length:257},()=>structuredClone(d.events[0]))],['max-bytes',d=>d.maxReturnedBytes++],['complete',d=>d.complete=false],['dropped-negative',d=>d.droppedEvents=-1],['qualification',d=>d.qualification='PASS'],['timing',d=>d.timing='GPU_COMPLETION'],['context-scope',d=>d.contextAppliesTo='all-frames'],['causal-context',d=>d.contextMeaning='CAUSAL_SOURCE'],['exclusions',d=>d.excludes.pop()],['outcome',d=>d.outcome='OK'],['spurious-error',d=>d.error='unexpected'],['missing-error',d=>d.outcome='FAILED'],['spurious-truncation',d=>d.errorTruncated=true],
 ['long-error',d=>{d.outcome='FAILED';d.error='x'.repeat(1025);}],['surrogate-error',d=>{d.outcome='FAILED';d.error='\ud800';}],['short-truncation',d=>{d.outcome='FAILED';d.error='x';d.errorTruncated=true;}],
 ...sample.events.filter((e,i,a)=>a.findIndex(x=>x.category===e.category)===i).flatMap(e=>[
  ['category-bytes-'+e.category,d=>{d.events=[structuredClone(e)];d.events[0].payloadBytes++;}],
  ['category-operation-'+e.category,d=>{d.events=[structuredClone(e)];d.events[0].operation='gpu-generated';}],
 ]),
 ['event-extra',d=>d.events[0].pointer=1],['event-missing',d=>delete d.events[0].resource],['engine-private',d=>d.events[0].resource.slot=0],['engine-role',d=>d.events[0].resource.id='engine:invented'],['engine-hash',d=>d.events[0].resource.contentSha256='a'.repeat(64)],['unknown-category',d=>d.events[0].category='__proto__'],['null-resource',d=>d.events[0].resource=null],['causal-event',d=>d.events[0].attribution='CAUSAL_SOURCE'],['zero-bytes',d=>d.events[0].payloadBytes=0]
];
const textureMutations=[['texture-missing',e=>delete e.texture],['texture-extra',e=>e.texture.imageIndex=0],['width-zero',e=>e.texture.width=0],['height-negative',e=>e.texture.height=-1],['width-fraction',e=>e.texture.width=.5],['unsafe-product',e=>{e.texture.width=2**32-1;e.texture.height=2**32-1;}],['mip',e=>e.texture.mipLevel=1],['color',e=>e.texture.colorSpace='linear'],['image-id',e=>e.resource.id='ui2:private:image'],['image-surrogate',e=>e.resource.id='image:\ud800'],['hash-case',e=>e.resource.contentSha256='A'.repeat(64)],['unknown-unavailable',e=>e.resource={unavailable:'UNKNOWN'}],['mixed-unavailable',e=>e.resource.unavailable='UI_IMAGE_IDENTITY_UNAVAILABLE']];
const animationMutations=[
 ['animation-extra',e=>e.resource.pointer=1],['animation-missing',e=>delete e.resource.meshSha256],['animation-hash',e=>e.resource.sourceSha256='A'.repeat(64)],
 ['animation-mesh-hash',e=>e.resource.meshSha256='bad'],['animation-kind',e=>e.resource.kind='mesh'],['animation-id',e=>e.resource.animationId='cache:[]'],
 ['animation-skin',e=>e.resource.skinId='skin:\ud800'],['animation-mesh',e=>e.resource.meshId='mesh:a:b'],['animation-long',e=>e.resource.meshId='mesh:'+ 'x'.repeat(4096)],
 ['animation-meaning',e=>e.resource.meaning='UPLOADED_BUFFER_HASH'],['animation-texture',e=>e.texture={}],['animation-operation',e=>e.operation='buffer-write'],
 ['animation-unavailable',e=>e.resource={unavailable:'UNKNOWN'}],['animation-mixed',e=>e.resource.unavailable='ANIMATION_DERIVATION_IDENTITY_UNAVAILABLE']
];
const cases=[
 {id:'derived-identity-category-strides-extents-unavailable-and-cross-version',run(){
  let controls=0;
  for(const e of gpu.cold.events.filter(e=>e.category.startsWith('animation-'))){
   for(const[id,mutate]of animationMutations){const d=structuredClone(sample);d.events=[structuredClone(e)];mutate(d.events[0]);assert.throws(()=>validatePlayerFrameUploadSnapshotV2(d),{code:'PLAYER_CONTROL_PROTOCOL'},id);controls++;}
  }
  for(const{category,stride,count}of [{category:'animation-skin-vertices',stride:128,count:1000000},{category:'animation-skin-palette',stride:64,count:16384},{category:'animation-original-attributes',stride:60,count:1000000}]){
   const d=structuredClone(gpu.cold);d.events=[structuredClone(d.events.find(e=>e.category===category))];
   for(const bytes of [stride,stride*count]){d.events[0].payloadBytes=bytes;validatePlayerFrameUploadSnapshotV2(d);}
   for(const bytes of [0,stride+1,stride*(count+1),-stride,0.5,Number.MAX_SAFE_INTEGER+1]){d.events[0].payloadBytes=bytes;assert.throws(()=>validatePlayerFrameUploadSnapshotV2(d),{code:'PLAYER_CONTROL_PROTOCOL'});controls++;}
   d.events[0].payloadBytes=stride;d.events[0].resource={unavailable:'ANIMATION_DERIVATION_IDENTITY_UNAVAILABLE'};validatePlayerFrameUploadSnapshotV2(d);
  }
  const legacy=structuredClone(gpu.legacy);assert.throws(()=>validatePlayerFrameUploadSnapshotV2(legacy),{code:'PLAYER_CONTROL_PROTOCOL'});
  assert.throws(()=>decodePlayerControlFrame(encode({...envelope(legacy),protocol:'native-player-control/14'}),'native-player-control/14'),{code:'PLAYER_CONTROL_PROTOCOL'});
  return{malformedDerivedControls:controls,categoryExtentPairs:6,explicitUnavailable:3,legacyNotSilentlyUpgraded:true};
 }},
 {id:'raw-current-native-records-and-version-isolation',run(){
  for(const data of [...fixture.samples,...Object.values(gpu).filter(v=>v?.events&&v.format==='native-player-frame-upload-events/2')]){validatePlayerFrameUploadSnapshotV2(data);assert.deepEqual(decodePlayerControlFrame(encode(envelope(data)),protocol).data,data);for(let i=1;i<=13;i++){const p=`native-player-control/${i}`;assert.throws(()=>decodePlayerControlFrame(encode({...envelope(data),protocol:p}),p),{code:'PLAYER_CONTROL_PROTOCOL'});}}
  return{actualWindowRecords:fixture.samples.length,rawGpuRecords:Object.values(gpu).filter(v=>v?.events&&v.format==='native-player-frame-upload-events/2').length,earlierVersionsRejected:13};
 }},
 {id:'malformed-context-event-texture-error-controls',run(){
  for(const[id,mutate]of mutations){const d=structuredClone(sample);mutate(d);assert.throws(()=>validatePlayerFrameUploadSnapshotV2(d),{code:'PLAYER_CONTROL_PROTOCOL'},id);}
  for(const[id,mutate]of textureMutations){const d=structuredClone(sample);d.events=[d.events.find(e=>e.category==='ui-image-texture')];mutate(d.events[0]);assert.throws(()=>validatePlayerFrameUploadSnapshotV2(d),{code:'PLAYER_CONTROL_PROTOCOL'},id);}
  const font=structuredClone(sample);font.events=[font.events.find(e=>e.category==='ui-glyph-texture')];font.events[0].resource.contentSha256='a'.repeat(64);assert.throws(()=>validatePlayerFrameUploadSnapshotV2(font),{code:'PLAYER_CONTROL_PROTOCOL'});
  return{controls:[...mutations,...textureMutations].map(([id])=>id),wrongFontHash:true};
 }},
 {id:'explicit-unavailable-empty-dropped-failed-deferred',run(){
  const semanticSource=structuredClone(sample);semanticSource.context.sceneId='fixture:neutral-ui-audio';semanticSource.events=[semanticSource.events.find(e=>e.category==='ui-image-texture')];semanticSource.events[0].resource.id='asset:authored-image';validatePlayerFrameUploadSnapshotV2(semanticSource);
  const d=structuredClone(sample);for(const k of ['sourceSession','sourceGeneration','sourceTick','sceneId'])d.context[k]=null;d.events=[d.events.find(e=>e.category==='ui-image-texture')];d.events[0].resource={unavailable:'UI_IMAGE_IDENTITY_UNAVAILABLE'};validatePlayerFrameUploadSnapshotV2(d);
  d.events=[];d.outcome='DEFERRED';validatePlayerFrameUploadSnapshotV2(d);d.complete=false;d.droppedEvents=1;validatePlayerFrameUploadSnapshotV2(d);d.outcome='FAILED';d.error='😀'.repeat(1024);d.errorTruncated=true;validatePlayerFrameUploadSnapshotV2(d);d.error+='😀';assert.throws(()=>validatePlayerFrameUploadSnapshotV2(d),{code:'PLAYER_CONTROL_PROTOCOL'});
  return{nullContextExplicit:true,emptyDeferred:true,droppedExplicit:true,errorUnicodeScalarBoundary:1024};
 }},
 {id:'exact-data-native-frame-and-complete-mcp-wire-bounds',run(){
  const d=structuredClone(sample),e=d.events.find(e=>e.category==='ui-image-texture');d.events=Array.from({length:256},()=>structuredClone(e));for(const e of d.events)e.resource.id='image:a';
  const extra=524288-size(d),each=Math.floor(extra/256),rest=extra%256;assert(extra>0);
  for(let i=0;i<256;i++)d.events[i].resource.id+='x'.repeat(each+(i<rest?1:0));assert.equal(size(d),524288);validatePlayerFrameUploadSnapshotV2(d);d.events[0].resource.id+='x';assert.throws(()=>validatePlayerFrameUploadSnapshotV2(d),{code:'PLAYER_CONTROL_PROTOCOL'});d.events[0].resource.id=d.events[0].resource.id.slice(0,-1);
  const b=encode(envelope(d)),frame=Buffer.concat([b,Buffer.alloc(PLAYER_CONTROL_MAX_FRAME-b.length,32)]);decodePlayerControlFrame(frame,protocol);assert.throws(()=>decodePlayerControlFrame(Buffer.concat([frame,Buffer.from(' ')]),protocol),{code:'PLAYER_CONTROL_PROTOCOL'});
  const result={content:[{type:'text',text:'上传"\\'}],structuredContent:{text:'上传"\\'},isError:false,extension:''};result.extension='x'.repeat(3153920-1-size({jsonrpc:'2.0',id:1,result}));assert.equal(size(admitMcpToolEnvelope('player.diagnostics.frame-uploads',1,result))+1,3153920);result.extension+='x';assert.throws(()=>admitMcpToolEnvelope('player.diagnostics.frame-uploads',1,result),{code:'MCP_RESPONSE_ENVELOPE_LIMIT'});
  const command={data:d,padding:''};command.padding='x'.repeat(1048576-size(command));assertJsonReturnBudget(command,1048576,{exceeded:()=>new Error('COMMAND_BYTES'),invalid:()=>new Error('COMMAND_SHAPE')});command.padding+='x';assert.throws(()=>assertJsonReturnBudget(command,1048576,{exceeded:()=>new Error('COMMAND_BYTES'),invalid:()=>new Error('COMMAND_SHAPE')}),/COMMAND_BYTES/u);
  return{command:1048576,data:524288,nativeFrame:540672,completeMcpWire:3153920,allOneByteOverRejected:true};
 }},
 {id:'fragmented-client-owner-correlation-busy-and-no-retry',async run(){
  for(const mode of ['success','stale-owner','wrong-request','wrong-status','timeout','detach']){
   const c=new EventEmitter();c.stdout=new EventEmitter();c.stdin=new EventEmitter();c.writes=[];c.stdin.write=s=>{c.writes.push(JSON.parse(s));return true;};c.stdin.end=()=>{};
   const client=new NativePlayerControlClient(c,{protocol,timeoutMs:mode==='timeout'?20:1000});c.stdout.emit('data',encode({...envelope({audio:null}),status:'ATTACHED',requestId:'control:attached'}));c.stdout.emit('data',Buffer.from('\n'));await client.ready;
   const pending=client.readFrameUploads();const code=mode==='timeout'?'PLAYER_CONTROL_TIMEOUT':mode==='detach'?'PLAYER_CONTROL_DETACHED':mode==='wrong-status'?'PLAYER_DIAGNOSTIC_PROTOCOL':'PLAYER_CONTROL_PROTOCOL';const checked=mode==='success'?pending:assert.rejects(pending,{code});
   await assert.rejects(client.readResourceDecode(),{code:'PLAYER_CONTROL_BUSY'});await new Promise(r=>setImmediate(r));assert.equal(c.writes[0].operation.op,'read-frame-uploads');
   if(mode==='detach')client.detach();else if(mode!=='timeout'){const v={...envelope(sample),requestId:c.writes[0].requestId};if(mode==='stale-owner')v.owner='session:obsolete';if(mode==='wrong-request')v.requestId='control:obsolete';if(mode==='wrong-status')v.status='OBSERVED';const wire=Buffer.from(JSON.stringify(v)+'\n');for(let i=0;i<wire.length;i+=19)c.stdout.emit('data',wire.subarray(i,i+19));}
   const reply=await checked;if(mode==='success')assert.deepEqual(reply.data,sample);assert.equal(c.writes.length,1);client.detach();assert.equal(client.state.bufferedBytes,0);assert.equal(client.state.timerActive,false);
  }
  for(let i=1;i<=12;i++){const c=new EventEmitter();c.stdout=new EventEmitter();c.stdin=new EventEmitter();c.stdin.end=()=>{};const client=new NativePlayerControlClient(c,{protocol:`native-player-control/${i}`});await assert.rejects(client.readFrameUploads(),{code:'PLAYER_CONTROL_VERSION'});client.detach();}
  return{lifecycleModes:6,fragmentBytes:19,earlierVersions:12,automaticRetries:0};
 }},
];
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('R17','r17-studio-ai-delivery/1','player-animation-frame-host','SCOPED_SCHEMA_WIRE_AND_CLIENT',cases,[process.argv[1],source,gpuPath,'docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v15.json','artifacts/engine-functional/r17-frame-upload-events/gpu-70024-1791905703195553000/observations.json',...Object.keys(deps.metafile.inputs)]);
