import assert from 'node:assert/strict';
import {cpSync, readFileSync, writeFileSync, mkdtempSync} from 'node:fs';
import {resolve, join} from 'node:path';
import {Worker} from 'node:worker_threads';
import {build} from 'esbuild';
import {NativeRenderEncoder, NativeRenderDecoder} from '../../studio/presentation/native-render-bridge.ts';
import {NativeWorkerRenderFieldEncoder} from '../../studio/presentation/native-worker-render-fields.ts';
import {hashFile, runEngineGate} from '../engine/evidence.ts';
const out = mkdtempSync(resolve('artifacts/engine-product/N08/worker-render-fields-check-')), artifacts = [];
const preparedPath = 'artifacts/engine-product/N08/studio-engine-profile-prepared-OumiAu/prepared.json';
const prepared = JSON.parse(readFileSync(preparedPath, 'utf8'));
for (const [p, hash] of Object.entries(prepared.projectHashes)) assert.equal(hashFile(p), hash);
const root = join(out, 'fixture');
cpSync(resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-OumiAu/fixture/mixed'), root, {recursive:true});
const deps = await build({entryPoints:[import.meta.filename,'studio/workspace/runtime-session-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
function freeze(v) {if (v && typeof v === 'object') {for (const child of Object.values(v)) freeze(child);Object.freeze(v);}return v;}
const identity = {session:'session:fields', revision:'revision', tick:0};
const payload = rows => freeze({activeSceneId:'scene:fields',cameras:[],drawables:rows,lights:[],resources:[]});
const leaf = freeze({path:'assets/retained',numbers:[1,2,3]});
const a = payload([{id:'drawable:a',x:0,leaf,removed:true}]);
const b = payload([{id:'drawable:a',x:1,leaf}]);
function seed() {
  const encoder = new NativeRenderEncoder(), fields = new NativeWorkerRenderFieldEncoder(), decoder = new NativeRenderDecoder('native-worker-transfer/1');
  const first = fields.encode(encoder.encode(a),identity); decoder.apply(structuredClone(first),identity);
  return {encoder,fields,decoder,second:fields.encode(encoder.encode(b),identity)};
}
await runEngineGate('N08','engine-product-development/1','worker-render-fields','PRIVATE_FIELD_REUSE_NOT_PERFORMANCE_QUALIFICATION',[
  {id:'actual-node-worker-136ticks32actors-exact-canonical-transfer-and-immutable-reuse',async run() {
    const entry = join(out,'worker.ts'), script = join(out,'worker.mjs');
    const path = p => JSON.stringify(resolve(p).replaceAll('\\','/'));
    writeFileSync(entry,`import assert from 'node:assert/strict';import {parentPort,workerData} from 'node:worker_threads';
import {NativeProjectSession} from ${path('studio/workspace/project-session-service.ts')};
import {NativeRenderEncoder} from ${path('studio/presentation/native-render-bridge.ts')};
import {NativeWorkerRenderFieldEncoder} from ${path('studio/presentation/native-worker-render-fields.ts')};
import {NativeWorkerControllerLayoutEncoder,nativeWorkerRenderBuffer} from ${path('studio/presentation/native-worker-controller-layout.ts')};
import {packNativeControllerRenderPatch} from ${path('studio/presentation/native-controller-render-transport.ts')};
const session=await NativeProjectSession.open(workerData.root,workerData.executable,{render:true,seed:1801,componentObservation:'presentation-audio2-components/1',compilerBackend:workerData.compilerBackend});
const encoder=new NativeRenderEncoder(),layout=new NativeWorkerControllerLayoutEncoder(),fields=new NativeWorkerRenderFieldEncoder();
let detached=0;
parentPort.on('message',async op=>{try{if(op==='close'){await session.close();parentPort.postMessage({closed:true});parentPort.close();return;}
if(op==='step'){const reply=await session.advanceForHost([[]]);assert.equal(reply.summary.failure,null);}
const payload=session.renderSnapshot(0,0).payload,identity=session.observe([]),expected=structuredClone(payload);
const full=layout.encode(packNativeControllerRenderPatch(encoder.encode(payload))),fullBytes=Buffer.byteLength(JSON.stringify(full));
const delivery=fields.encode(full,identity),buffer=nativeWorkerRenderBuffer(delivery),wireBytes=Buffer.byteLength(JSON.stringify(delivery));
parentPort.postMessage({delivery,identity,expected,fullBytes,wireBytes,detachedBefore:detached,work:fields.work},buffer?[buffer]:[]);
if(buffer){assert.equal(buffer.byteLength,0);detached++;}
}catch(error){await session.close();parentPort.postMessage({error:String(error.stack)});parentPort.close();}});`);
    await build({entryPoints:[entry],outfile:script,bundle:true,platform:'node',format:'esm',packages:'external',logLevel:'silent'}); artifacts.push(entry,script);
    const worker = new Worker(script,{workerData:{root,executable:resolve('target/debug/game-runtime.exe'),compilerBackend:{imageInspectorExecutable:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}}});
    let ended=false, failure;worker.once('exit',()=>{ended=true;});
    const request = op => new Promise((done,reject)=>{
      const timer=setTimeout(()=>{cleanup();reject(Error('FIELDS_WORKER_TIMEOUT'));},30000);
      const cleanup=()=>{clearTimeout(timer);worker.off('message',receive);worker.off('error',error);};
      const receive=row=>{cleanup();if(row.error)reject(Error(row.error));else done(row);};
      const error=e=>{cleanup();reject(e);};worker.once('message',receive);worker.once('error',error);worker.postMessage(op);
    });
    const decoder=new NativeRenderDecoder('native-worker-transfer/1'),rows=[];let reused=0;
    try {
      for(let tick=0;tick<=136;tick++) {
        const row=await request(tick?'step':'initial'),before=decoder.payload;
        const old=new Map(before?.drawables.map(v=>[v.id,v])??[]);
        const reusedFields=row.delivery.updates.drawables.flatMap(u=>u.keys.filter(k=>!Object.hasOwn(u.values,k)).map(k=>({id:u.id,key:k})));
        assert.equal(row.identity.tick,tick);assert.equal(row.detachedBefore,tick);assert.equal(row.expected.controller.observation.actors.length,32);
        decoder.apply(row.delivery,row.identity);assert.deepEqual(decoder.payload,row.expected);
        const current=new Map(decoder.payload.drawables.map(v=>[v.id,v]));
        for(const {id,key} of reusedFields){assert.equal(current.get(id)[key],old.get(id)[key]);if(current.get(id)[key]&&typeof current.get(id)[key]==='object'){assert(Object.isFrozen(current.get(id)[key]));reused++;}}
        rows.push({tick,fullBytes:row.fullBytes,wireBytes:row.wireBytes,updates:row.delivery.updates.drawables.length,retainedEntries:row.work.entries});
      }
    } catch(error) {failure=error;}
    finally {try{if(!ended){try{assert.deepEqual(await request('close'),{closed:true});}catch(error){failure??=error;}}}finally{await worker.terminate();}}
    if(failure)throw failure;
    assert(rows.slice(122).every(r=>r.updates===128&&r.wireBytes<r.fullBytes));assert(reused>0);
    const work=join(out,'work.json');writeFileSync(work,JSON.stringify(rows,null,2));artifacts.push(work);
    const after=rows.slice(122);
    return {ticks:136,actors:32,fullFramesEqual:137,buffersTransferredAndDetached:137,immutableObjectReuses:reused,
      recurringFullBytes:after.reduce((n,r)=>n+r.fullBytes,0),recurringWireBytes:after.reduce((n,r)=>n+r.wireBytes,0),work};
  }},
  {id:'membership-field-removal-owner-change-null-and-bounded-current-baseline',run() {
    const {encoder,fields,decoder,second}=seed();const old=decoder.payload.drawables[0];
    decoder.apply(structuredClone(second),identity);assert.deepEqual(decoder.payload,b);assert.equal(decoder.payload.drawables[0].leaf,old.leaf);assert(!Object.hasOwn(decoder.payload.drawables[0],'removed'));
    const fresh=payload([{id:'drawable:b',leaf},{id:'drawable:a',x:2,leaf:structuredClone(leaf)}]);
    const third=fields.encode(encoder.encode(fresh),identity);assert(third.delivery.drawables.changed.some(r=>r.id==='drawable:a'&&r.leaf===fresh.drawables[1].leaf));decoder.apply(structuredClone(third),identity);assert.deepEqual(decoder.payload,fresh);
    const remaining=payload([fresh.drawables[0]]);decoder.apply(structuredClone(fields.encode(encoder.encode(remaining),identity)),identity);assert.deepEqual(decoder.payload,remaining);assert.equal(fields.work.entries,1);
    const changedOwner={...identity,revision:'revision2'};const reset=fields.encode(new NativeRenderEncoder().encode(fresh),changedOwner);assert(reset.updates.drawables.length===0);decoder.apply(structuredClone(reset),changedOwner);assert.deepEqual(decoder.payload,fresh);
    decoder.apply(undefined);assert(decoder.payload);decoder.apply(null);fields.encode(null,identity);assert.equal(fields.work.entries,0);assert.equal(fields.work.serial,0);
    assert.throws(()=>decoder.apply(structuredClone(second),identity));assert.equal(decoder.payload,undefined);
    const wide=payload([{id:'drawable:wide',...Object.fromEntries(Array.from({length:256},(_,i)=>['key'+i,i]))}]);
    const wideEncoder=new NativeRenderEncoder();fields.encode(wideEncoder.encode(wide),identity);const full=fields.encode(wideEncoder.encode(payload([{...wide.drawables[0],key0:2}])),identity);assert.equal(full.updates.drawables.length,0);assert.equal(full.delivery.drawables.changed.length,1);
    return {removedEntriesReleased:true,removedFieldsAbsent:true,changedObjectNotReused:true,ownerRefresh:true,nullReset:true,over256KeysFull:true};
  }},
  {id:'malformed-fields-replay-and-late-render-failure-preserve-payload-and-serial',run() {
    const mutations=[p=>p.serial++,p=>p.baseSerial++,p=>p.owner='wrong',p=>p.extra=1,p=>p.updates.extra=[],
      p=>p.updates.drawables.push(p.updates.drawables[0]),p=>p.updates.drawables[0].id='drawable:unknown',
      p=>p.updates.drawables[0].keys.push('leaf'),p=>p.updates.drawables[0].keys.push('missing'),
      p=>p.updates.drawables[0].values.extra=true,p=>p.updates.drawables[0].values.id='drawable:wrong',
      p=>delete p.updates.drawables[0].values.id,p=>p.updates.drawables[0].keys=['leaf','x'],
      p=>p.updates.drawables[0].extra=true,p=>p.delivery.drawables.changed=[{id:'drawable:a'}],
      p=>p.delivery.cameras.order=['camera:missing']];
    for(const mutate of mutations){const {decoder,second}=seed(),before=decoder.payload,bad=structuredClone(second);mutate(bad);assert.throws(()=>decoder.apply(bad,identity));assert.equal(decoder.payload,before);decoder.apply(structuredClone(second),identity);assert.deepEqual(decoder.payload,b);assert.throws(()=>decoder.apply(structuredClone(second),identity));}
    const {second}=seed();assert.throws(()=>new NativeRenderDecoder().apply(structuredClone(second),identity));assert.throws(()=>new NativeRenderDecoder('native-worker-transfer/1').apply(structuredClone(second),identity));
    return {mutations:mutations.length,replaysRejected:mutations.length,lateFailureAtomic:true,genericAndMissingBaseRejected:true};
  }},
], [...Object.keys(deps.metafile.inputs),preparedPath,...Object.keys(prepared.projectHashes),'target/debug/game-runtime.exe','target/debug/ai-game-player.exe','third-party/ai-game-sans-sc/AIGameSansSC.ttf','docs/development/contracts/N08-WORKER-RENDER-FIELDS.json','artifacts/engine-product/N08/worker-render-fields-before-qr3c8mzt/result.json'],()=>artifacts);
