// Exact authoritative replay through the existing ordinary native session API.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {buildSync} from 'esbuild';
const [label,bindingArg,decoderBindingArg]=process.argv.slice(2);
assert(/^[a-z0-9-]+$/u.test(label??''));assert(bindingArg&&decoderBindingArg);
const root=resolve('artifacts/c11-frontier-dust-20261107/candidate-01/project');
const out=resolve('artifacts/engine-product/N11','simulation-replay-'+label);
mkdirSync(out);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const bindingPath=resolve(bindingArg),binding=JSON.parse(readFileSync(bindingPath));
const exe=resolve(bindingPath,'..',binding.executable);
assert.equal(sha(readFileSync(exe)),binding.sha256);
const decoderBindingPath=resolve(decoderBindingArg),decoderBinding=JSON.parse(readFileSync(decoderBindingPath));
const decoder=resolve(decoderBindingPath,'..',decoderBinding.executable);
assert.equal(sha(readFileSync(decoder)),decoderBinding.sha256);
const bundle=buildSync({stdin:{contents:"export {NativeProjectSession} from './studio/workspace/project-session-service.ts';export {PlayerSaveStore} from './studio/runtime-host/player-save-store.ts';export {encodeNativeCheckpoint} from './studio/runtime-host/native-persistent-save.ts';",resolveDir:process.cwd(),sourcefile:'n11-simulation-replay.ts'},bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const entry=join(out,'session.mjs');writeFileSync(entry,bundle.outputFiles[0].contents);
const {NativeProjectSession,PlayerSaveStore,encodeNativeCheckpoint}=await import(pathToFileURL(entry).href);
const write=(name,value)=>writeFileSync(join(out,name+'.json'),JSON.stringify(value,null,2)+'\n');
const inputs=Object.fromEntries(Object.keys(bundle.metafile.inputs).filter(p=>p!=='n11-simulation-replay.ts').map(p=>[p,sha(readFileSync(p))]));
const options={observe:true,seed:1337,compilerBackend:{imageInspectorExecutable:decoder,uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}};
write('method',{binding:bindingPath,bindingSha256:sha(readFileSync(bindingPath)),exeSha256:binding.sha256,decoderBinding:decoderBindingPath,decoderSha256:decoderBinding.sha256,root,options,hostInputs:inputs,bundleSha256:sha(readFileSync(entry)),scriptSha256:sha(readFileSync(import.meta.filename)),scope:'180 explicit authoritative ticks; full physics save/restore at 120 plus 60 replay ticks. Not a timing or window qualification.'});
const store=new PlayerSaveStore(join(out,'saves'),'fixture:n11-simulation');
const a=await NativeProjectSession.open(root,exe,options);
const b=await NativeProjectSession.open(root,exe,options);
const hashes=[],continued=[],replayed=[];
const input=tick=>tick===1||tick===13?[{action:'game-7f6be94fca:act/route-6',phase:'value',value:tick===1?1:0}]:[];
let result;
try {
 assert.notEqual(a.pid,b.pid);
 for(let tick=1;tick<=120;tick++) {
  const value=await a.advance([input(tick)]);assert.equal(value.failure,null);assert.equal(value.ticks.length,1);
  hashes.push(sha(encodeNativeCheckpoint(value.ticks)));
 }
 const saved=await a.savePersistent(store,'checkpoint');assert.equal(saved.tick,120);
 const full=store.read('checkpoint');assert.equal(full.status,'loaded');
 write('saved',full);
 await assert.rejects(a.checkpoint(),{code:'SDK_PHYSICS_SAVE_UNAVAILABLE'});
 const checkpoint=full.data;write('checkpoint120',checkpoint);
 for(let tick=121;tick<=180;tick++) {
  const value=await a.advance([input(tick)]);assert.equal(value.failure,null);assert.equal(value.ticks.length,1);
  continued.push(sha(encodeNativeCheckpoint(value.ticks)));
 }
 const loaded=await b.loadPersistent(store,'checkpoint');assert.equal(loaded.status,'loaded');assert.equal(loaded.tick,120);
 await b.savePersistent(store,'restored120');
 const restored=store.read('restored120');assert.equal(restored.status,'loaded');
 assert.deepEqual(restored.data,checkpoint);
 for(let tick=121;tick<=180;tick++) {
  const value=await b.advance([input(tick)]);assert.equal(value.failure,null);assert.equal(value.ticks.length,1);
  replayed.push(sha(encodeNativeCheckpoint(value.ticks)));
 }
 assert.deepEqual(replayed,continued);
 await a.savePersistent(store,'original180');await b.savePersistent(store,'restored180');
 const original180=store.read('original180'),restored180=store.read('restored180');
 assert.equal(original180.status,'loaded');assert.equal(restored180.status,'loaded');
 const terminal=original180.data;assert.deepEqual(restored180.data,terminal);write('checkpoint180',terminal);
 result={status:'PASS',seed:1337,ticks:180,restoredTicks:60,initial:hashes,continued,replayed,checkpoint120:sha(encodeNativeCheckpoint(checkpoint)),checkpoint180:sha(encodeNativeCheckpoint(terminal)),fullSaveData:sha(encodeNativeCheckpoint(full.data)),componentOnlyPhysicsSave:'SDK_PHYSICS_SAVE_UNAVAILABLE',processes:[a.pid,b.pid],scope:'Exact full Tick receipts and ordinary full physics save continuation. Component-only physics export explicitly rejects. Rust assertions separately cover phase order and fail-closed behavior.'};
} catch(error) {result={status:'FAIL',error:String(error?.stack??error)};process.exitCode=1;}
finally {await a.close();await b.close();}
const changed=Object.entries(inputs).filter(([p,h])=>sha(readFileSync(p))!==h);assert.equal(changed.length,0);
write('result',result);console.log(JSON.stringify({out,status:result.status,error:result.error}));
