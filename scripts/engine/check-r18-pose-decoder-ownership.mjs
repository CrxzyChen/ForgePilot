import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {deflateRawSync} from 'node:zlib';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
import {decodeCommittedPoseTransport} from '../../studio/runtime-host/adapters/native-animation-pose-transport.ts';
import {packNativeControllerRender} from '../../studio/presentation/native-controller-wire.ts';
import {NativeRuntimeClient} from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {createControllerProjectFixture} from './controller-project-fixture.ts';
import {walk} from '../r10/architecture-inventory.ts';

const baseline=process.argv.includes('--baseline');
const contract='docs/testing/R18-POSE-DECODER-OWNERSHIP-v1.json';
const basis='artifacts/engine-functional/R15/studio-controller-wire-reuse-before/run-AMGPUz/result.json';
const prior=readJson(basis),frames=prior.cases[0].details.frames;
const snapshots=frames.map(p=>{assert.equal(hashFile(p),prior.hashes[p]);return readJson(p);});
const root=resolve('artifacts/engine-functional/r18-pose-decoder-ownership');mkdirSync(root,{recursive:true});
const out=mkdtempSync(join(root,baseline?'baseline-':'checks-')),raw=join(out,'observations.json'),rows=[];
const outputs=[raw];
const save=()=>writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');save();
const runtime=resolve('artifacts/engine-functional/r18-current-release/prepared-kyssva/current-release-game-runtime.exe');
assert.equal(hashFile(runtime),'896746bd4f5d66241c6e7f4b64ea9819215516e7a4594fcd3a70160b980837b7');
function counted(fn){
 // eslint-disable-next-line typescript/unbound-method
 const original=Uint8Array.prototype.set;let copiedBytes=0;
 Uint8Array.prototype.set=function(input,...args){copiedBytes+=input.byteLength??input.length;return Reflect.apply(original,this,[input,...args]);};
 try{return{value:fn(),copiedBytes};}finally{Uint8Array.prototype.set=original;}
}
const world=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
function encoded(packet){
 const wire=packNativeControllerRender(packet),o=wire.observation;
 return{raw:{version:'native-animation-pose-deflate-f64/1',observation:structuredClone(o),rawBytes:wire.values.byteLength,valuesBase64:deflateRawSync(new Uint8Array(wire.values),{level:1}).toString('base64')},
  catalog:structuredClone(wire.catalog),requests:o.actors.map(a=>({instance:a.instance,sourceHash:a.sourceHash,actorWorld:[...world]})),identity:{session:o.session,revision:o.revision,tick:o.tick},wire};
}
const decode=s=>decodeCommittedPoseTransport(s.raw,s.catalog,s.requests,s.identity);
const cases=[
 {id:'six-original-full-captures-preserve-all-fields-without-second-numeric-copy',run(){
  let total=0;for(const snapshot of snapshots){
   const expected=snapshot.payload.controller,s=encoded(expected),work=counted(()=>decode(s));
   assert.equal(expected.observation.actors.length,32);assert.deepEqual(work.value,expected);
   rows.push({tick:expected.observation.tick,actors:32,numericBytes:s.wire.values.byteLength,copiedBytes:work.copiedBytes});save();
   assert.equal(work.copiedBytes,0,'PRIVATE_DECODER_MUST_NOT_COPY_ITS_OWN_NUMERIC_BUFFER');total+=s.wire.values.byteLength;
  }return{captures:snapshots.length,numericBytes:total,additionalAdmissionCopyBytes:0};
 }},
 {id:'signed-zero-untrusted-input-isolation-and-complete-stream-rejection',run(){
  const expected=structuredClone(snapshots[0].payload.controller);expected.observation.actors[31].socketWorld[12]=-0;
  const sample=encoded(expected),accepted=decode(sample),before=packNativeControllerRender(accepted);
  assert(Object.is(accepted.observation.actors[31].socketWorld[12],-0));
  sample.raw.observation.actors[31].boneIds[0]='bone:changed';sample.catalog.parts[0].firstCorner=9;sample.requests[0].actorWorld.fill(0);
  assert.deepEqual(accepted,expected);
  const mutations=[s=>s.raw.version='unknown',s=>s.raw.extra=true,s=>s.raw.rawBytes=963073,s=>s.raw.rawBytes=1,s=>s.raw.rawBytes=0,s=>s.raw.rawBytes=1.5,
   s=>s.raw.valuesBase64='!',s=>s.raw.valuesBase64=Buffer.from('invalid').toString('base64'),
   s=>s.raw.valuesBase64=Buffer.from(s.raw.valuesBase64,'base64').subarray(0,-1).toString('base64'),
   s=>s.raw.valuesBase64=Buffer.concat([Buffer.from(s.raw.valuesBase64,'base64'),Buffer.from([0])]).toString('base64'),
   s=>s.raw.observation.actors[31].sourceHash='a'.repeat(64),s=>s.raw.observation.actors[31].morphBaseHash='a'.repeat(64),
   s=>s.raw.observation.actors[31].committedTick--,s=>s.raw.observation.actors.reverse(),s=>s.raw.observation.tick++,
   s=>s.raw.observation.revision='wrong',s=>s.raw.observation.session='session:wrong',s=>s.raw.observation.actors[31].poseIds[0]='node:missing',
   s=>s.raw.observation.actors[31].boneIds.pop(),s=>s.raw.observation.actors[31].morphIds[1]=s.raw.observation.actors[31].morphIds[0],
   s=>s.requests.reverse(),s=>s.requests[31].actorWorld.fill(0)];
  for(const n of [NaN,Infinity,-Infinity,2])mutations.push(s=>{const bytes=Buffer.from(new Uint8Array(s.wire.values));bytes.writeDoubleLE(n,bytes.length-8);s.raw.valuesBase64=deflateRawSync(bytes,{level:1}).toString('base64');});
  for(const mutate of mutations){const s=encoded(expected);mutate(s);assert.throws(()=>decode(s));assert.deepEqual(packNativeControllerRender(accepted),before);}
  rows.push({negativeControls:mutations.length,previousPacketPreserved:true,signedZero:true,callerIsolation:true});save();return rows.at(-1);
 }},
 {id:'installed-release-runtime-default-decoder-and-public-reference-normal-retirement',async run(){
  const fixture=createControllerProjectFixture(out),client=new NativeRuntimeClient({projectRoot:fixture.root,executable:runtime});
  const requestDecoded=client.requestDecoded.bind(client);let latest,calls=0,copiedBytes=0;
  client.requestDecoded=(command,decoder,installed)=>{assert(installed);return requestDecoded(command,decoder,{...installed,decode:value=>{
   latest=structuredClone(installed.command.request.actors);const work=counted(()=>installed.decode(value));calls++;copiedBytes+=work.copiedBytes;return work.value;
  }});};
  let host;try{
   host=await NativeProjectSession.open(fixture.root,runtime,{render:true,client});
   for(let tick=0;tick<=16;tick++){
    const frame=host.renderSnapshot(1,tick);assert.equal(frame.tick,tick);assert.equal(frame.payload.controller.observation.actors.length,32);
    if(tick===0||tick===16){const canonical=await host.observeAnimationPosesNative(latest);assert.deepEqual(frame.payload.controller.observation,canonical);canonical.actors[31].socketWorld[12]=9876;assert.notEqual(frame.payload.controller.observation.actors[31].socketWorld[12],9876);}
    if(tick<16)assert.equal((await host.advance([[]])).failure,null);
   }
   assert.equal(calls,17);assert.equal(copiedBytes,0);
  }finally{if(host)await host.close();else await client.dispose();await client.closed;outputs.push(...walk(fixture.root));}
  assert.equal(client.residency.childProcesses,0);assert.equal(client.residency.activeRequests,0);assert.equal(client.residency.queuedRequests,0);
  rows.push({authoritativeTicks:16,decodedPackets:calls,actors:32,copiedBytes,referenceTicks:[0,16],retired:client.residency});save();return rows.at(-1);
 }}
];
await runEngineGate('R18','r18-engine-qualification/1',baseline?'pose-decoder-ownership-before':'pose-decoder-ownership',baseline?'BASELINE':'PRIVATE_DECODER_WORK_AND_SEMANTICS',baseline?cases.slice(0,1):cases,
 [process.argv[1],contract,basis,...frames,runtime,'studio/runtime-host/adapters/native-animation-pose-transport.ts','studio/runtime-host/adapters/native-runtime-client.ts','studio/resource-validation/native-controller-render.ts','studio/resource-validation/native-controller-number-admission.ts','studio/presentation/native-controller-wire.ts','studio/runtime-host/native-project-session.ts','scripts/engine/controller-project-fixture.ts','scripts/engine/controller-project-resource-fixture.ts',...walk('studio').filter(p=>/\.(?:ts|tsx|json)$/u.test(p)),...walk('schemas').filter(p=>p.endsWith('.json'))],()=>outputs);
console.log(JSON.stringify({observations:raw}));
