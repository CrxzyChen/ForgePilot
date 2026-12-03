import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {build} from 'esbuild';
import {readJson,runEngineGate} from './evidence.ts';
import {validatePlayerStaticUploadSnapshot} from '../../studio/contracts/native-player-static-uploads.ts';
import {decodePlayerControlFrame,PLAYER_CONTROL_MAX_FRAME} from '../../studio/contracts/native-player-control.ts';
import {NativePlayerControlClient} from '../../studio/runtime-host/adapters/native-player-control-client.ts';
import {admitMcpToolEnvelope} from '../../studio/server/mcp-wire-admission.ts';
const source='artifacts/engine-functional/r17-static-upload-events/live-eno48hdw/result.json';
const gpuPath='artifacts/engine-functional/r17-static-upload-events/gpu-61884-1791884425254177800/result.json';
const fixture=readJson(source),gpu=readJson(gpuPath),sample=fixture.samples.find(s=>s.events.length),protocol='native-player-control/9';
const encode=v=>Buffer.from(JSON.stringify(v)),size=v=>encode(v).length;
const envelope=data=>({protocol,requestId:'uploads:one',owner:'session:upload-host-test',status:'STATIC_UPLOADS_OBSERVED',data,error:null,qualification:'NOT_EVALUATED'});
const mutations=[
 ['format',d=>d.format+='x'],['extra',d=>d.extra=1],['missing',d=>delete d.context],['context-extra',d=>d.context.frame=1],
 ['unsafe-tick',d=>d.context.sourceTick=Number.MAX_SAFE_INTEGER+1],['negative-tick',d=>d.context.sourceTick=-1],['fractional-tick',d=>d.context.sourceTick=.5],['string-tick',d=>d.context.sourceTick='1'],
 ['wrong-session',d=>d.context.sourceSession='static:fixture'],['negative-generation',d=>d.context.sourceGeneration=-1],['device-zero',d=>d.context.deviceGeneration=0],['attempt-zero',d=>d.context.renderAttempt=0],['null-bound-tick',d=>d.context.sourceTick=null],
 ['source-extra',d=>d.context.source.slot=1],['source-missing',d=>delete d.context.source.path],['source-hash',d=>d.context.source.sourceSha256='a'.repeat(63)],['source-revision',d=>d.context.source.sourceRevision='fixture:revision'],['source-selection',d=>d.context.source.selection=1],['source-scene',d=>d.context.source.sceneId='slot:[]'],
 ['source-traversal',d=>d.context.source.path='../x'],['source-surrogate',d=>d.context.source.path='x\ud800'],['source-unavailable',d=>d.context.source={unavailable:'bad code'}],['source-mixed',d=>d.context.source.unavailable='MISSING'],
 ['max-events',d=>d.maxEvents=257],['events-over',d=>d.events=Array.from({length:257},()=>structuredClone(d.events[0]))],['max-bytes',d=>d.maxReturnedBytes=524289],['complete',d=>d.complete=false],['dropped-negative',d=>d.droppedEvents=-1],['unavailable-count',d=>d.unavailableResourceEvents=1],
 ['qualification',d=>d.qualification='PASS'],['timing',d=>d.timing='GPU_COMPLETION'],['context-scope',d=>d.contextAppliesTo='all-frames'],['meaning',d=>d.contextMeaning='IMPORT_TIME'],['exclusions',d=>d.unaccountedCategories.pop()],['outcome',d=>d.outcome='OK'],['spurious-error',d=>d.error='unexpected'],['missing-error',d=>d.outcome='FAILED'],['spurious-truncation',d=>d.errorTruncated=true],
 ['long-error',d=>{d.outcome='FAILED';d.error='x'.repeat(1025);}],['surrogate-error',d=>{d.outcome='FAILED';d.error='\ud800';}],['short-truncation',d=>{d.outcome='FAILED';d.error='x';d.errorTruncated=true;}],
 ['event-extra',d=>d.events[0].pointer=1],['event-missing',d=>delete d.events[0].texture],['operation',d=>d.events[0].operation='buffer-write'],['category',d=>d.events[0].category='controller'],['wrong-bytes',d=>d.events[0].payloadBytes++],['unsafe-bytes',d=>d.events[0].payloadBytes=Number.MAX_SAFE_INTEGER+1],['causal',d=>d.events[0].attribution='CAUSAL_PROOF'],
 ['resource-extra',d=>d.events[0].resource.slot=1],['resource-missing',d=>delete d.events[0].resource.path],['resource-hash',d=>d.events[0].resource.contentSha256='A'.repeat(64)],['resource-null',d=>d.events[0].resource.path=null],['resource-unavailable',d=>d.events[0].resource.unavailable='UNKNOWN'],['resource-unavailable-mixed',d=>d.events[0].resource.unavailable='RESOURCE_PATH_UNAVAILABLE'],
 ['resource-traversal',d=>d.events[0].resource.path='../outside'],['resource-absolute',d=>d.events[0].resource.path='/outside'],['resource-drive',d=>d.events[0].resource.path='C:/outside'],['resource-backslash',d=>d.events[0].resource.path='a\\b'],['resource-dot',d=>d.events[0].resource.path='a/.'],['resource-trailing-space',d=>d.events[0].resource.path='a '],['resource-control',d=>d.events[0].resource.path='a\u0080'],['resource-surrogate',d=>d.events[0].resource.path='a\ud800'],['resource-oversize',d=>d.events[0].resource.path='x'.repeat(4097)],
 ['texture-extra',d=>d.events[0].texture.handle=1],['texture-null',d=>d.events[0].texture=null],['width-zero',d=>d.events[0].texture.width=0],['height-negative',d=>d.events[0].texture.height=-1],['dimension-fraction',d=>d.events[0].texture.width=.5],['dimension-u32',d=>d.events[0].texture.width=4294967296],['texture-mip',d=>d.events[0].texture.mipLevel=1],['texture-color',d=>d.events[0].texture.colorSpace='HDR'],
 ['vertex-layout',d=>Object.assign(d.events[0],{operation:'buffer-initialize',category:'static-mesh-vertices',texture:null,payloadBytes:59})],['material-size',d=>Object.assign(d.events[0],{operation:'buffer-initialize',category:'static-mesh-material-settings',texture:null,payloadBytes:15})],
];
const cases=[
 {id:'actual-window-records-and-version-isolation',run(){
  for(const data of fixture.samples){validatePlayerStaticUploadSnapshot(data);assert.deepEqual(decodePlayerControlFrame(encode(envelope(data)),protocol).data,data);for(let i=1;i<=8;i++){const p=`native-player-control/${i}`;assert.throws(()=>decodePlayerControlFrame(encode({...envelope(data),protocol:p}),p),{code:'PLAYER_CONTROL_PROTOCOL'});}}
  return{actualWindowRecords:fixture.samples.length,actualEvents:fixture.samples.reduce((n,s)=>n+s.events.length,0),earlierVersionsRejected:8};
 }},
 {id:'malformed-semantic-source-event-counter-controls',run(){for(const[id,mutate]of mutations){const d=structuredClone(sample);mutate(d);assert.throws(()=>validatePlayerStaticUploadSnapshot(d),{code:'PLAYER_CONTROL_PROTOCOL'},id);}return{controls:mutations.map(([id])=>id)};}},
 {id:'controlled-all-categories-error-deferral-unavailable',run(){
  for(const raw of gpu.records){assert.throws(()=>validatePlayerStaticUploadSnapshot(raw),{code:'PLAYER_CONTROL_PROTOCOL'});const adapted=structuredClone(raw);adapted.context=structuredClone(sample.context);validatePlayerStaticUploadSnapshot(adapted);}
  const deferred=structuredClone(sample);deferred.outcome='DEFERRED';validatePlayerStaticUploadSnapshot(deferred);
  const dropped=structuredClone(sample);dropped.complete=false;dropped.droppedEvents=1;validatePlayerStaticUploadSnapshot(dropped);
  for(const path of [null,'assets/unversioned.obj']){const none=structuredClone(sample);none.events[0].resource={path,contentSha256:null,unavailable:path?'RESOURCE_CONTENT_HASH_UNAVAILABLE':'RESOURCE_PATH_UNAVAILABLE'};none.unavailableResourceEvents=1;validatePlayerStaticUploadSnapshot(none);}
  const error=structuredClone(sample);error.outcome='FAILED';error.error='😀'.repeat(1024);error.errorTruncated=true;validatePlayerStaticUploadSnapshot(error);error.error+='😀';assert.throws(()=>validatePlayerStaticUploadSnapshot(error),{code:'PLAYER_CONTROL_PROTOCOL'});
  return{controlledGpuContexts:gpu.records.length,rawSyntheticSessionRejected:gpu.records.length,errorUnicodeScalarBoundary:1024};
 }},
 {id:'exact-data-native-frame-and-complete-mcp-wire-bounds',run(){
  const d=structuredClone(sample);d.events=Array.from({length:256},()=>structuredClone(d.events[0]));
  for(const e of d.events)e.resource.path='a';
  const extra=524288-size(d),each=Math.floor(extra/256),rest=extra%256;
  for(let i=0;i<256;i++)d.events[i].resource.path+='x'.repeat(each+(i<rest?1:0));
  assert.equal(size(d),524288);validatePlayerStaticUploadSnapshot(d);
  d.events[0].resource.path+='x';assert.equal(size(d),524289);assert.throws(()=>validatePlayerStaticUploadSnapshot(d),{code:'PLAYER_CONTROL_PROTOCOL'});d.events[0].resource.path=d.events[0].resource.path.slice(0,-1);
  const b=encode(envelope(d)),frame=Buffer.concat([b,Buffer.alloc(PLAYER_CONTROL_MAX_FRAME-b.length,32)]);decodePlayerControlFrame(frame,protocol);assert.throws(()=>decodePlayerControlFrame(Buffer.concat([frame,Buffer.from(' ')]),protocol),{code:'PLAYER_CONTROL_PROTOCOL'});
  const result={content:[{type:'text',text:'上传"\\'}],structuredContent:{text:'上传"\\'},isError:false,extension:''};result.extension='x'.repeat(3153920-1-size({jsonrpc:'2.0',id:1,result}));assert.equal(size(admitMcpToolEnvelope('player.diagnostics.static-uploads',1,result))+1,3153920);result.extension+='x';assert.throws(()=>admitMcpToolEnvelope('player.diagnostics.static-uploads',1,result),{code:'MCP_RESPONSE_ENVELOPE_LIMIT'});
  return{data:524288,nativeFrame:540672,completeMcpWire:3153920,allOneByteOverRejected:true};
 }},
 {id:'fragmented-client-owner-correlation-busy-and-no-retry',async run(){
  for(const mode of ['success','stale-owner','wrong-request','wrong-status','timeout','detach']){
   const c=new EventEmitter();c.stdout=new EventEmitter();c.stdin=new EventEmitter();c.writes=[];c.stdin.write=s=>{c.writes.push(JSON.parse(s));return true;};c.stdin.end=()=>{};
   const client=new NativePlayerControlClient(c,{protocol,timeoutMs:mode==='timeout'?20:1000});
   c.stdout.emit('data',encode({...envelope({audio:null}),status:'ATTACHED',requestId:'control:attached'}));c.stdout.emit('data',Buffer.from('\n'));await client.ready;
   const pending=client.readStaticUploads();const code=mode==='timeout'?'PLAYER_CONTROL_TIMEOUT':mode==='detach'?'PLAYER_CONTROL_DETACHED':mode==='wrong-status'?'PLAYER_DIAGNOSTIC_PROTOCOL':'PLAYER_CONTROL_PROTOCOL';const checked=mode==='success'?pending:assert.rejects(pending,{code});
   await assert.rejects(client.readResourceDecode(),{code:'PLAYER_CONTROL_BUSY'});await new Promise(r=>setImmediate(r));assert.equal(c.writes[0].operation.op,'read-static-uploads');
   if(mode==='detach')client.detach();else if(mode!=='timeout'){
    const v={...envelope(sample),requestId:c.writes[0].requestId};if(mode==='stale-owner')v.owner='session:obsolete';if(mode==='wrong-request')v.requestId='control:obsolete';if(mode==='wrong-status')v.status='OBSERVED';
    const wire=Buffer.from(JSON.stringify(v)+'\n');for(let i=0;i<wire.length;i+=19)c.stdout.emit('data',wire.subarray(i,i+19));
   }
   const reply=await checked;if(mode==='success')assert.deepEqual(reply.data,sample);assert.equal(c.writes.length,1);client.detach();assert.equal(client.state.bufferedBytes,0);assert.equal(client.state.timerActive,false);
  }
  for(let i=1;i<=8;i++){const c=new EventEmitter();c.stdout=new EventEmitter();c.stdin=new EventEmitter();c.stdin.end=()=>{};const client=new NativePlayerControlClient(c,{protocol:`native-player-control/${i}`});await assert.rejects(client.readStaticUploads(),{code:'PLAYER_CONTROL_VERSION'});client.detach();}
  return{lifecycleModes:6,fragmentBytes:19,earlierVersions:8,automaticRetries:0};
 }},
];
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('R17','r17-studio-ai-delivery/1','player-static-upload-host','SCOPED_SCHEMA_WIRE_AND_CLIENT',cases,[process.argv[1],source,gpuPath,'docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v10.json',...Object.keys(deps.metafile.inputs)]);
