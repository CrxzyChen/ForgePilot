import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {build} from 'esbuild';
import {readJson,runEngineGate} from './evidence.ts';
import {validatePlayerControllerUploadSnapshotV2} from '../../studio/contracts/native-player-controller-uploads.ts';
import {decodePlayerControlFrame,PLAYER_CONTROL_MAX_FRAME} from '../../studio/contracts/native-player-control.ts';
import {NativePlayerControlClient} from '../../studio/runtime-host/adapters/native-player-control-client.ts';
import {assertJsonReturnBudget} from '../../studio/contracts/json-return-budget.ts';
import {admitMcpToolEnvelope} from '../../studio/server/mcp-wire-admission.ts';
const source='artifacts/engine-functional/r17-controller-material-upload/live-ylaxx4sq/result.json';
const materialGpuPath='artifacts/engine-functional/r17-controller-material-upload/gpu-29720-1791902013622261700/observations.json';
const materialGpu=readJson(materialGpuPath);
const gpuPath='artifacts/engine-functional/r17-controller-upload-events/gpu-60868/observations.json';
const fixture=readJson(source),gpu=Object.fromEntries(Object.entries(readJson(gpuPath)).filter(([,v])=>v?.events).map(([k,v])=>[k,{...v,format:'native-player-controller-upload-events/2',excludes:v.excludes.filter(x=>x!=='controller-material-uploads')}])),sample=structuredClone(fixture.samples.find(s=>s.events.some(e=>e.category==='controller-palette'))),protocol='native-player-control/12';
sample.events=[sample.events.find(e=>e.category==='controller-palette')];
const encode=v=>Buffer.from(JSON.stringify(v)),size=v=>encode(v).length;
const envelope=data=>({protocol,requestId:'uploads:one',owner:'session:upload-host-test',status:'CONTROLLER_UPLOADS_OBSERVED',data,error:null,qualification:'NOT_EVALUATED'});
const mutations=[
 ['format',d=>d.format+='x'],['extra',d=>d.extra=1],['missing',d=>delete d.context],['context-extra',d=>d.context.frame=1],
 ['unsafe-tick',d=>d.context.sourceTick=Number.MAX_SAFE_INTEGER+1],['negative-tick',d=>d.context.sourceTick=-1],['fractional-tick',d=>d.context.sourceTick=.5],['string-tick',d=>d.context.sourceTick='1'],
 ['wrong-session',d=>d.context.sourceSession='static:fixture'],['negative-generation',d=>d.context.sourceGeneration=-1],['device-zero',d=>d.context.deviceGeneration=0],['attempt-zero',d=>d.context.renderAttempt=0],['null-bound-tick',d=>d.context.sourceTick=null],
 ['context-resource-extra',d=>d.context.resources.slot=1],['context-resource-missing',d=>delete d.context.resources.base],['context-resource-hash',d=>d.context.resources.controller.sha256='a'.repeat(63)],['context-revision',d=>d.context.revision='fixture:revision'],['context-scene',d=>d.context.sceneId='slot:[]'],
 ['context-path-traversal',d=>d.context.resources.base.path='../x'],['context-path-surrogate',d=>d.context.resources.base.path='x\ud800'],['context-unavailable',d=>d.context.resources=null],['context-attribution',d=>d.context.attribution='CAUSAL_PROOF'],
 ['max-events',d=>d.maxEvents=257],['events-over',d=>d.events=Array.from({length:257},()=>structuredClone(d.events[0]))],['max-bytes',d=>d.maxReturnedBytes=524289],['complete',d=>d.complete=false],['dropped-negative',d=>d.droppedEvents=-1],['unavailable-count',d=>d.unattributedEvents=1],
 ['qualification',d=>d.qualification='PASS'],['timing',d=>d.timing='GPU_COMPLETION'],['context-scope',d=>d.contextAppliesTo='all-frames'],['exclusions',d=>d.excludes.pop()],['outcome',d=>d.outcome='OK'],['spurious-error',d=>d.error='unexpected'],['missing-error',d=>d.outcome='FAILED'],['spurious-truncation',d=>d.errorTruncated=true],
 ['long-error',d=>{d.outcome='FAILED';d.error='x'.repeat(1025);}],['surrogate-error',d=>{d.outcome='FAILED';d.error='\ud800';}],['short-truncation',d=>{d.outcome='FAILED';d.error='x';d.errorTruncated=true;}],
 ['event-extra',d=>d.events[0].pointer=1],['event-missing',d=>delete d.events[0].instanceId],['operation',d=>d.events[0].operation='buffer-initialize'],['category',d=>d.events[0].category='gpu-generated'],['wrong-bytes',d=>d.events[0].payloadBytes++],['unsafe-bytes',d=>d.events[0].payloadBytes=Number.MAX_SAFE_INTEGER+1],['causal',d=>d.events[0].attribution='CAUSAL_PROOF'],
 ['instance-id',d=>d.events[0].instanceId='bad id'],['instance-limit',d=>d.events[0].instanceId='r:'+'x'.repeat(4095)],['null-instance',d=>d.events[0].instanceId=null],['missing-dependencies',d=>d.events[0].resources=[]],['duplicate-dependency',d=>d.events[0].resources.push(d.events[0].resources[0])],
 ...[
  ['resource-extra',r=>r.slot=1],['resource-missing',r=>delete r.skinId],['resource-hash',r=>r.contentSha256='A'.repeat(64)],['resource-id',r=>r.resource='0'],['resource-skin',r=>r.skinId='slot:[]'],['animation-hash',r=>r.animationSha256='a'.repeat(63)],
  ['path-traversal',r=>r.animationPath='../outside'],['path-absolute',r=>r.animationPath='/outside'],['path-drive',r=>r.animationPath='C:/outside'],['path-backslash',r=>r.animationPath='a\\b'],['path-dot',r=>r.animationPath='a/.'],['path-trailing-space',r=>r.animationPath='a '],['path-control',r=>r.animationPath='a\u0080'],['path-surrogate',r=>r.animationPath='a\ud800'],['path-oversize',r=>r.animationPath='x'.repeat(4097)],
 ].map(([id,mutate])=>[id,d=>mutate(d.events[0].resources[0])]),
 ['dependency-unavailable-code',d=>d.events[0].resources=[{unavailable:'UNKNOWN'}]],['dependency-unavailable-mixed',d=>d.events[0].resources[0].unavailable='CONTROLLER_RESOURCE_METADATA_UNAVAILABLE'],
 ...Object.values(gpu).filter(v=>v?.events).flatMap(v=>v.events).filter((e,i,a)=>a.findIndex(x=>x.category===e.category)===i).map(e=>['category-bytes-'+e.category,d=>{d.events=[structuredClone(e)];d.events[0].payloadBytes++;}]),
];
const materialRecords=Object.values(materialGpu).filter(v=>v?.events).map(v=>{
 // The GPU actor deliberately uses controlled non-protocol context. Preserve its
 // exact CPU event bytes/dependencies, but make unavailable attribution explicit
 // for these composite schema controls; do not call this a raw wire admission.
 const d=structuredClone(v);d.context={...d.context,revision:null,resources:null,sourceSession:null,sourceTick:null,attribution:'CONTROLLER_METADATA_UNAVAILABLE_OR_BUDGET'};
 for(const e of d.events)e.attribution='PARTIAL_OR_UNAVAILABLE';d.unattributedEvents=d.events.length;return d;
});
const textureSample=structuredClone(materialRecords.find(v=>v.events.some(e=>e.category==='controller-material-texture')));
textureSample.events=[textureSample.events.find(e=>e.category==='controller-material-texture')];textureSample.unattributedEvents=1;
const materialMutations=[
 ['texture-missing',e=>delete e.texture],['texture-extra',e=>e.texture.imageIndex=0],['width-zero',e=>e.texture.width=0],['height-negative',e=>e.texture.height=-1],['width-fraction',e=>e.texture.width=.5],['width-string',e=>e.texture.width='4'],['unsafe-product',e=>{e.texture.width=2**52;e.texture.height=4;}],['mip-negative',e=>e.texture.mipLevel=-1],['mip-fraction',e=>e.texture.mipLevel=.5],['mip-over',e=>e.texture.mipLevel=32],['color-space',e=>e.texture.colorSpace='gamma'],['texture-byte-mismatch',e=>e.payloadBytes++],['material-instance',e=>e.instanceId='object:invented'],['private-image-index',e=>e.imageIndex=0],['material-operation',e=>e.operation='buffer-initialize'],['empty-material-dependency',e=>e.resources=[]],['shared-material-dependencies',e=>e.resources.push(structuredClone(e.resources[0]))],['texture-on-settings',e=>e.category='controller-material-settings'],['missing-category',e=>delete e.category]
];
const cases=[
 {id:'actual-texture-events-controlled-unavailable-context',run(){
  assert.throws(()=>validatePlayerControllerUploadSnapshotV2(materialGpu.cold),{code:'PLAYER_CONTROL_PROTOCOL'});
  for(const d of materialRecords)validatePlayerControllerUploadSnapshotV2(d);
  for(const[id,mutate]of materialMutations){const d=structuredClone(textureSample);mutate(d.events[0]);assert.throws(()=>validatePlayerControllerUploadSnapshotV2(d),{code:'PLAYER_CONTROL_PROTOCOL'},id);}
  const d=structuredClone(textureSample);delete d.events[0].texture;d.events[0].category='controller-material-settings';d.events[0].operation='buffer-initialize';d.events[0].payloadBytes=16;validatePlayerControllerUploadSnapshotV2(d);d.events[0].payloadBytes=17;assert.throws(()=>validatePlayerControllerUploadSnapshotV2(d),{code:'PLAYER_CONTROL_PROTOCOL'});
  return{scope:'ACTUAL_GPU_EVENT_BYTES_WITH_CONTROLLED_UNAVAILABLE_CONTEXT_NOT_RAW_PROTOCOL_ADMISSION',controls:materialMutations.map(([id])=>id),settingsByteControl:true,rawControlledContextRejected:true};
 }},
 {id:'actual-window-records-and-version-isolation',run(){
  for(const data of fixture.samples){validatePlayerControllerUploadSnapshotV2(data);assert.deepEqual(decodePlayerControlFrame(encode(envelope(data)),protocol).data,data);for(let i=1;i<=11;i++){const p=`native-player-control/${i}`;assert.throws(()=>decodePlayerControlFrame(encode({...envelope(data),protocol:p}),p),{code:'PLAYER_CONTROL_PROTOCOL'});}}
  return{actualWindowRecords:fixture.samples.length,actualEvents:fixture.samples.reduce((n,s)=>n+s.events.length,0),earlierVersionsRejected:11};
 }},
 {id:'malformed-semantic-source-event-counter-controls',run(){for(const[id,mutate]of mutations){const d=structuredClone(sample);mutate(d);assert.throws(()=>validatePlayerControllerUploadSnapshotV2(d),{code:'PLAYER_CONTROL_PROTOCOL'},id);}return{controls:mutations.map(([id])=>id)};}},
 {id:'controlled-all-categories-error-deferral-unavailable',run(){
  const records=Object.values(gpu).filter(v=>v?.events);for(const raw of records)validatePlayerControllerUploadSnapshotV2(raw);
  assert.equal(new Set(records.flatMap(r=>r.events).map(e=>e.category)).size,7);
  const deferred=structuredClone(sample);deferred.outcome='DEFERRED';validatePlayerControllerUploadSnapshotV2(deferred);
  const dropped=structuredClone(sample);dropped.complete=false;dropped.droppedEvents=1;validatePlayerControllerUploadSnapshotV2(dropped);
  for(const kind of ['instance','context','dependency','tick','session']){const d=structuredClone(sample);if(kind==='instance')d.events[0].instanceId=null;if(kind==='context'){d.context.resources=null;d.context.attribution='CONTROLLER_METADATA_UNAVAILABLE_OR_BUDGET';}if(kind==='dependency')d.events[0].resources=[{unavailable:'CONTROLLER_RESOURCE_METADATA_UNAVAILABLE'}];if(kind==='tick')d.context.sourceTick=null;if(kind==='session')d.context.sourceSession=null;d.events[0].attribution='PARTIAL_OR_UNAVAILABLE';d.unattributedEvents=1;validatePlayerControllerUploadSnapshotV2(d);}
  const error=structuredClone(sample);error.outcome='FAILED';error.error='😀'.repeat(1024);error.errorTruncated=true;validatePlayerControllerUploadSnapshotV2(error);error.error+='😀';assert.throws(()=>validatePlayerControllerUploadSnapshotV2(error),{code:'PLAYER_CONTROL_PROTOCOL'});
  return{controlledGpuContexts:records.length,categories:7,errorUnicodeScalarBoundary:1024};
 }},
 {id:'exact-data-native-frame-and-complete-mcp-wire-bounds',run(){
  const d=structuredClone(sample);const weight=fixture.samples.flatMap(s=>s.events).find(e=>e.category==='controller-weights');d.events=Array.from({length:256},()=>structuredClone(weight));
  for(const e of d.events)e.instanceId='o:a';
  const extra=524288-size(d),each=Math.floor(extra/256),rest=extra%256;
  for(let i=0;i<256;i++)d.events[i].instanceId+='x'.repeat(each+(i<rest?1:0));
  assert.equal(size(d),524288);validatePlayerControllerUploadSnapshotV2(d);
  d.events[0].instanceId+='x';assert.equal(size(d),524289);assert.throws(()=>validatePlayerControllerUploadSnapshotV2(d),{code:'PLAYER_CONTROL_PROTOCOL'});d.events[0].instanceId=d.events[0].instanceId.slice(0,-1);
  const b=encode(envelope(d)),frame=Buffer.concat([b,Buffer.alloc(PLAYER_CONTROL_MAX_FRAME-b.length,32)]);decodePlayerControlFrame(frame,protocol);assert.throws(()=>decodePlayerControlFrame(Buffer.concat([frame,Buffer.from(' ')]),protocol),{code:'PLAYER_CONTROL_PROTOCOL'});
  const result={content:[{type:'text',text:'上传"\\'}],structuredContent:{text:'上传"\\'},isError:false,extension:''};result.extension='x'.repeat(3153920-1-size({jsonrpc:'2.0',id:1,result}));assert.equal(size(admitMcpToolEnvelope('player.diagnostics.controller-uploads',1,result))+1,3153920);result.extension+='x';assert.throws(()=>admitMcpToolEnvelope('player.diagnostics.controller-uploads',1,result),{code:'MCP_RESPONSE_ENVELOPE_LIMIT'});
  const command={data:d,padding:''};command.padding='x'.repeat(1048576-size(command));assert.equal(size(command),1048576);assertJsonReturnBudget(command,1048576,{exceeded:()=>new Error('COMMAND_BYTES'),invalid:()=>new Error('COMMAND_SHAPE')});command.padding+='x';assert.throws(()=>assertJsonReturnBudget(command,1048576,{exceeded:()=>new Error('COMMAND_BYTES'),invalid:()=>new Error('COMMAND_SHAPE')}),/COMMAND_BYTES/u);
  return{command:1048576,data:524288,nativeFrame:540672,completeMcpWire:3153920,allOneByteOverRejected:true};
 }},
 {id:'fragmented-client-owner-correlation-busy-and-no-retry',async run(){
  for(const mode of ['success','stale-owner','wrong-request','wrong-status','timeout','detach']){
   const c=new EventEmitter();c.stdout=new EventEmitter();c.stdin=new EventEmitter();c.writes=[];c.stdin.write=s=>{c.writes.push(JSON.parse(s));return true;};c.stdin.end=()=>{};
   const client=new NativePlayerControlClient(c,{protocol,timeoutMs:mode==='timeout'?20:1000});
   c.stdout.emit('data',encode({...envelope({audio:null}),status:'ATTACHED',requestId:'control:attached'}));c.stdout.emit('data',Buffer.from('\n'));await client.ready;
   const pending=client.readControllerUploads();const code=mode==='timeout'?'PLAYER_CONTROL_TIMEOUT':mode==='detach'?'PLAYER_CONTROL_DETACHED':mode==='wrong-status'?'PLAYER_DIAGNOSTIC_PROTOCOL':'PLAYER_CONTROL_PROTOCOL';const checked=mode==='success'?pending:assert.rejects(pending,{code});
   await assert.rejects(client.readResourceDecode(),{code:'PLAYER_CONTROL_BUSY'});await new Promise(r=>setImmediate(r));assert.equal(c.writes[0].operation.op,'read-controller-uploads');
   if(mode==='detach')client.detach();else if(mode!=='timeout'){
    const v={...envelope(sample),requestId:c.writes[0].requestId};if(mode==='stale-owner')v.owner='session:obsolete';if(mode==='wrong-request')v.requestId='control:obsolete';if(mode==='wrong-status')v.status='OBSERVED';
    const wire=Buffer.from(JSON.stringify(v)+'\n');for(let i=0;i<wire.length;i+=19)c.stdout.emit('data',wire.subarray(i,i+19));
   }
   const reply=await checked;if(mode==='success')assert.deepEqual(reply.data,sample);assert.equal(c.writes.length,1);client.detach();assert.equal(client.state.bufferedBytes,0);assert.equal(client.state.timerActive,false);
  }
  for(let i=1;i<=10;i++){const c=new EventEmitter();c.stdout=new EventEmitter();c.stdin=new EventEmitter();c.stdin.end=()=>{};const client=new NativePlayerControlClient(c,{protocol:`native-player-control/${i}`});await assert.rejects(client.readControllerUploads(),{code:'PLAYER_CONTROL_VERSION'});client.detach();}
  return{lifecycleModes:6,fragmentBytes:19,earlierVersions:10,automaticRetries:0};
 }},
];
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('R17','r17-studio-ai-delivery/1','player-controller-material-host','SCOPED_SCHEMA_WIRE_AND_CLIENT',cases,[process.argv[1],source,gpuPath,materialGpuPath,'docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v13.json',...Object.keys(deps.metafile.inputs)]);
