import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {ProjectManager} from '../../studio/project/project-manager.ts';
import {NativeStudioRuntime} from '../../studio/workspace/runtime-control-service.ts';
import {runEngineGate} from '../engine/evidence.ts';
const output=mkdtempSync(resolve('artifacts/engine-product/N08/publication-audio-order-')),binary=resolve('target/debug/game-runtime.exe'),fixture=JSON.parse(readFileSync('fixtures/engine/runtime/audio-control-source.json','utf8'));
const manager=new ProjectManager({templateRoot:resolve('templates'),storageDirectory:join(output,'settings'),engineVersion:'test'}),{root}=manager.createProject({parentDirectory:output,directoryName:'project',name:'Audio publication order',preset:'empty-2d',initializeGit:false});manager.closeProject();
const put=(p,v)=>writeFileSync(join(root,p),JSON.stringify(v)),manifest=JSON.parse(readFileSync(join(root,'scripts/runtime.json'),'utf8'));
manifest.audio={version:'native-scene-audio/1',source:'assets/voices.json'};manifest.resource_catalog='assets/native-resources.json';manifest.modules=[{id:'module:audio',source:'scripts/audio.ts'}];manifest.systems=fixture.systems;put('scripts/runtime.json',manifest);
writeFileSync(join(root,'scripts/audio.ts'),`import {defineSystem} from '@aigame/sdk';export const run=defineSystem({onFixedUpdate(ctx){ctx.controlAudio({voice:'voice:a',control:ctx.tick%2===0?{op:'play',clip:'clip:tone',looping:true}:{op:'stop'}});}});`);
const scene=JSON.parse(readFileSync(join(root,manifest.scene),'utf8'));scene.objects.push({id:'actor:a',name:'Audio voice',enabled:true,parentId:null,order:scene.objects.length,components:[{id:'instance:audio',type:'audio:voice',enabled:true,data:fixture.components[0][1].value}]});put(manifest.scene,scene);
mkdirSync(join(root,'assets'),{recursive:true});put('assets/voices.json',{version:'native-audio-bindings/1',buses:fixture.audio.buses,voices:fixture.audio.voices});const wav=Buffer.alloc(2044);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(2000,40);writeFileSync(join(root,'assets/tone.wav'),wav);put('assets/native-resources.json',{version:'native-resource-catalog/2',resources:[{id:'clip:tone',kind:'audio',projectPath:'assets/tone.wav',sourceHash:createHash('sha256').update(wav).digest('hex')}]});
const resultPath=join(output,'audio-sequence.json');writeFileSync(resultPath,JSON.stringify({status:'NOT_RUN'}));
await runEngineGate('N08','engine-product-development/1','production-publication-audio','REAL_SCHEDULED_RELIABLE_AUDIO_SEQUENCE_NOT_LISTENING_ACCEPTANCE',[{id:'32-alternating-start-stop-commits-exactly-match-manual-delivery-with-immutable-payloads',async run(){
 const manual=new Map(),scheduled=new Map(),held=[],counts={};
 for(const mode of ['manual','scheduled']){
  const target=mode==='manual'?manual:scheduled;let deliveries=0;const runtime=new NativeStudioRuntime(root,binary,s=>{deliveries++;if(s.nativeAudioSnapshot){target.set(s.tick,structuredClone(s.nativeAudioSnapshot.payload));held.push({ref:s.nativeAudioSnapshot,copy:structuredClone(s.nativeAudioSnapshot)});}});
  try {await runtime.execute('runtime.start',{ticks:1,continuous:false});if(mode==='manual'){for(let i=1;i<32;i++)await runtime.execute('runtime.step_tick',{});}else{await runtime.execute('runtime.resume',{});for(let i=0;i<500&&runtime.summary().tick<34;i++){assert.equal(runtime.summary().status,'running');await delay(5);}await runtime.execute('runtime.pause',{});assert(runtime.summary().tick>=34);}await runtime.stop();const stopped=deliveries;await delay(40);assert.equal(deliveries,stopped);counts[mode]=deliveries;}
  finally {await runtime.stop();}
 }
 for(let tick=1;tick<=32;tick++){assert(manual.has(tick)&&scheduled.has(tick),'missing reliable audio Tick '+tick);assert.deepEqual(scheduled.get(tick),manual.get(tick));const voice=scheduled.get(tick).voices.find(v=>v.id==='voice:a');assert.equal(voice.state.playing,tick%2===1);assert.equal(voice.state.playSequence,Math.ceil(tick/2));}
 for(const row of held){assert.deepEqual(row.ref,row.copy);assert(Object.isFrozen(row.ref.payload));assert(Object.isFrozen(row.ref.payload.voices[0].state));}
 writeFileSync(resultPath,JSON.stringify({ticks:Array.from({length:32},(_,i)=>({tick:i+1,manual:manual.get(i+1),scheduled:scheduled.get(i+1)})),counts,immutableSnapshots:held.length}));return{comparedTicks:32,starts:16,stops:16,noMergedReliableTransitions:true,immutableSnapshots:held.length,counts};
}}],[import.meta.filename,binary,'studio/workspace/runtime-control-service.ts','studio/workspace/committed-publication-owner.ts','studio/presentation/native-audio-bridge.ts','docs/development/contracts/N08-PRODUCTION-PUBLICATION-OVERLAP.json'],()=>[resultPath]);
