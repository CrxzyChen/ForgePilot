import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {build} from 'esbuild';
import {readJson,runEngineGate} from './evidence.ts';
import {validatePlayerUploadSnapshot} from '../../studio/contracts/native-player-uploads.ts';
import {decodePlayerControlFrame,PLAYER_CONTROL_MAX_FRAME} from '../../studio/contracts/native-player-control.ts';
import {NativePlayerControlClient} from '../../studio/runtime-host/adapters/native-player-control-client.ts';
import {admitMcpToolEnvelope} from '../../studio/server/mcp-wire-admission.ts';
const source='artifacts/engine-functional/r17-sprite-upload-events/lifecycle-fixture-VHJIlA/run-56292-1791879780847010900/result.json';
const gpuPath='artifacts/engine-functional/r17-sprite-upload-events/gpu-3332-1791878739420397600/result.json';
const fixture=readJson(source),gpu=readJson(gpuPath),sample=fixture.rows[0].upload,protocol='native-player-control/8';
const encode=v=>Buffer.from(JSON.stringify(v)),size=v=>encode(v).length;
const envelope=data=>({protocol,requestId:'uploads:one',owner:'session:upload-host-test',status:'UPLOADS_OBSERVED',data,error:null,qualification:'NOT_EVALUATED'});
const mutations=[
 ['format',d=>d.format='native-player-sprite-upload-events/2'],['extra-key',d=>d.extra=1],['missing-key',d=>delete d.context],
 ['context-extra',d=>d.context.frame=1],['unsafe-tick',d=>d.context.sourceTick=Number.MAX_SAFE_INTEGER+1],['negative-tick',d=>d.context.sourceTick=-1],['fractional-tick',d=>d.context.sourceTick=0.5],['string-tick',d=>d.context.sourceTick='1'],
 ['source-session',d=>d.context.sourceSession='renderer:1'],['source-generation',d=>d.context.sourceGeneration=-1],['device-zero',d=>d.context.deviceGeneration=0],['attempt-zero',d=>d.context.renderAttempt=0],
 ['null-bound-tick',d=>d.context.sourceTick=null],['bad-source-format',d=>d.context.source.format='native-scene-source-address/2'],['source-extra',d=>d.context.source.slot=1],['source-missing',d=>delete d.context.source.path],
 ['source-selection',d=>d.context.source.selection=1],['source-scene',d=>d.context.source.sceneId='slot:[]'],['source-hash',d=>d.context.source.sourceSha256='a'.repeat(63)],['source-revision',d=>d.context.source.sourceRevision='fixture:revision'],
 ['traversal',d=>d.context.source.path='../scene.json'],['backslash',d=>d.context.source.path='scenes\\main.json'],['absolute',d=>d.context.source.path='/scene.json'],['drive',d=>d.context.source.path='C:/scene.json'],['double-slash',d=>d.context.source.path='scenes//a.json'],['control-path',d=>d.context.source.path='scene\u0000.json'],['surrogate-path',d=>d.context.source.path='scene\ud800.json'],
 ['unknown-unavailable',d=>d.context.source={unavailable:'not a code'}],['mixed-unavailable',d=>d.context.source.unavailable='SOURCE_MISSING'],
 ['max-events',d=>d.maxEvents=257],['too-many-events',d=>d.events=Array.from({length:257},()=>structuredClone(d.events[0]))],['complete',d=>d.complete=false],['drops',d=>d.droppedEvents=-1],['unattributed-count',d=>d.unattributedEvents=1],['qualification',d=>d.qualification='PASS'],
 ['gpu-claim',d=>d.timing='GPU_COMPLETION'],['context-scope',d=>d.contextAppliesTo='all-frames'],['outcome',d=>d.outcome='PRESENTED'],['spurious-error',d=>d.error='unexpected'],['missing-failure-error',d=>d.outcome='FAILED'],['exclusions',d=>d.unaccountedCategories.pop()],
 ['extra-event',d=>d.events[0].pointer=1],['missing-event-key',d=>delete d.events[0].attribution],['operation',d=>d.events[0].operation='gpu-completed'],['category',d=>d.events[0].category='mesh-instance'],['bytes',d=>d.events[0].payloadBytes=16],['numeric-id',d=>d.events[0].objectId=1],['partial-null-identity',d=>d.events[0].renderId=null],
 ['empty-fields',d=>d.events[0].changedOutputFields=[]],['unknown-field',d=>d.events[0].changedOutputFields.push('slot')],['duplicate-field',d=>d.events[0].changedOutputFields.push('size')],['missing-init-field',d=>d.events[0].changedOutputFields.pop()],['wrong-affine-fields',d=>d.events[1].changedOutputFields=['position']],
 ['dependency-extra',d=>d.events[0].sourceDependencies[0].objectIndex=1],['dependency-type',d=>d.events[0].sourceDependencies[0].componentType='transform:2d'],['dependency-field',d=>d.events[0].sourceDependencies[0].field='position'],['dependency-missing',d=>d.events[0].sourceDependencies.pop()],['dependency-duplicate',d=>d.events[0].sourceDependencies.push(d.events[0].sourceDependencies[0])],
 ['unresolved-hidden',d=>d.events[0].unresolvedDependencies=[]],['causal-claim',d=>d.events[0].attribution='CAUSAL_PROOF'],['unavailable-not-counted',d=>d.context.source={unavailable:'SOURCE_MISSING'}],
];
const cases=[
 {id:'actual-worker-lifecycle-records-and-version-isolation',run(){
  for(const r of fixture.rows){validatePlayerUploadSnapshot(r.upload);assert.deepEqual(decodePlayerControlFrame(encode(envelope(r.upload)),protocol).data,r.upload);for(let i=1;i<=7;i++){const p=`native-player-control/${i}`;assert.throws(()=>decodePlayerControlFrame(encode({...envelope(r.upload),protocol:p}),p),{code:'PLAYER_CONTROL_PROTOCOL'});}}
  return{actualRecords:fixture.rows.length,unindexedEvents:fixture.rows.at(-1).upload.unattributedEvents,earlierVersionsRejected:7};
 }},
 {id:'malformed-semantic-source-event-counter-controls',run(){for(const[id,mutate]of mutations){const d=structuredClone(sample);mutate(d);assert.throws(()=>validatePlayerUploadSnapshot(d),{code:'PLAYER_CONTROL_PROTOCOL'},id);}return{controls:mutations.map(([id])=>id)};}},
 {id:'controlled-render-failure-deferral-overflow-and-null-attribution',run(){
  // GPU test uses a deliberately synthetic non-SHA revision. Preserve its
  // admission failure; a context substitution below is a controlled DTO only.
  for(const d of gpu.records)assert.throws(()=>validatePlayerUploadSnapshot(d),{code:'PLAYER_CONTROL_PROTOCOL'});
  const failed=structuredClone(gpu.records.find(d=>d.outcome==='FAILED'));assert(failed.events.length>0);failed.context=structuredClone(sample.context);validatePlayerUploadSnapshot(failed);
  const deferred=structuredClone(sample);deferred.outcome='DEFERRED';validatePlayerUploadSnapshot(deferred);
  const dropped=structuredClone(sample);dropped.complete=false;dropped.droppedEvents=1;validatePlayerUploadSnapshot(dropped);
  const none=structuredClone(sample);none.context={...none.context,source:{unavailable:'UPLOAD_SOURCE_UNAVAILABLE_OR_BUDGET'},sourceTick:null,sourceSession:null,sourceGeneration:null};
  for(const e of none.events){e.renderId=null;e.objectId=null;e.componentId=null;e.sourceDependencies=[];e.attribution='PARTIAL_OR_UNAVAILABLE';}none.unattributedEvents=none.events.length;validatePlayerUploadSnapshot(none);
  return{controlledDtos:4,syntheticGpuRevisionRejected:gpu.records.length,actualSurfaceDeferral:'NOT_RUN'};
 }},
 {id:'exact-data-native-frame-and-complete-mcp-wire-bounds',run(){
  const d=structuredClone(sample);d.events=[];d.outcome='FAILED';d.error='';d.error='x'.repeat(524288-size(d));assert.equal(size(d),524288);validatePlayerUploadSnapshot(d);
  d.error+='x';assert.equal(size(d),524289);assert.throws(()=>validatePlayerUploadSnapshot(d),{code:'PLAYER_CONTROL_PROTOCOL'});d.error=d.error.slice(0,-1);
  const b=encode(envelope(d)),frame=Buffer.concat([b,Buffer.alloc(PLAYER_CONTROL_MAX_FRAME-b.length,32)]);decodePlayerControlFrame(frame,protocol);assert.throws(()=>decodePlayerControlFrame(Buffer.concat([frame,Buffer.from(' ')]),protocol),{code:'PLAYER_CONTROL_PROTOCOL'});
  const result={content:[{type:'text',text:'上传"\\'}],structuredContent:{text:'上传"\\'},isError:false,extension:''};result.extension='x'.repeat(3153920-1-size({jsonrpc:'2.0',id:1,result}));assert.equal(size(admitMcpToolEnvelope('player.diagnostics.uploads',1,result))+1,3153920);result.extension+='x';assert.throws(()=>admitMcpToolEnvelope('player.diagnostics.uploads',1,result),{code:'MCP_RESPONSE_ENVELOPE_LIMIT'});
  return{data:524288,nativeFrame:540672,completeMcpWire:3153920,allOneByteOverRejected:true};
 }},
 {id:'fragmented-client-owner-correlation-busy-and-no-retry',async run(){
  for(const mode of ['success','stale-owner','wrong-request','wrong-status','timeout','detach']){
   const c=new EventEmitter();c.stdout=new EventEmitter();c.stdin=new EventEmitter();c.writes=[];c.stdin.write=s=>{c.writes.push(JSON.parse(s));return true;};c.stdin.end=()=>{};
   const client=new NativePlayerControlClient(c,{protocol,timeoutMs:mode==='timeout'?20:1000});
   c.stdout.emit('data',encode({...envelope({audio:null}),status:'ATTACHED',requestId:'control:attached'}));c.stdout.emit('data',Buffer.from('\n'));await client.ready;
   const pending=client.readRendererUploads();const code=mode==='timeout'?'PLAYER_CONTROL_TIMEOUT':mode==='detach'?'PLAYER_CONTROL_DETACHED':mode==='wrong-status'?'PLAYER_DIAGNOSTIC_PROTOCOL':'PLAYER_CONTROL_PROTOCOL';const checked=mode==='success'?pending:assert.rejects(pending,{code});
   await assert.rejects(client.readResourceDecode(),{code:'PLAYER_CONTROL_BUSY'});await new Promise(r=>setImmediate(r));assert.equal(c.writes[0].operation.op,'read-renderer-uploads');
   if(mode==='detach')client.detach();else if(mode!=='timeout'){
    const v={...envelope(sample),requestId:c.writes[0].requestId};if(mode==='stale-owner')v.owner='session:obsolete';if(mode==='wrong-request')v.requestId='control:obsolete';if(mode==='wrong-status')v.status='OBSERVED';
    const wire=Buffer.from(JSON.stringify(v)+'\n');for(let i=0;i<wire.length;i+=19)c.stdout.emit('data',wire.subarray(i,i+19));
   }
   const reply=await checked;if(mode==='success')assert.deepEqual(reply.data,sample);assert.equal(c.writes.length,1);client.detach();assert.equal(client.state.bufferedBytes,0);assert.equal(client.state.timerActive,false);
  }
  for(let i=1;i<=7;i++){const c=new EventEmitter();c.stdout=new EventEmitter();c.stdin=new EventEmitter();c.stdin.end=()=>{};const client=new NativePlayerControlClient(c,{protocol:`native-player-control/${i}`});await assert.rejects(client.readRendererUploads(),{code:'PLAYER_CONTROL_VERSION'});client.detach();}
  return{lifecycleModes:6,fragmentBytes:19,earlierVersions:7,automaticRetries:0};
 }},
];
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('R17','r17-studio-ai-delivery/1','player-upload-host','SCOPED_SCHEMA_WIRE_AND_CLIENT',cases,[process.argv[1],source,gpuPath,'docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v9.json',...Object.keys(deps.metafile.inputs)]);
