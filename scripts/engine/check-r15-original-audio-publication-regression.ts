import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { nativeBuiltinComponents } from '../../studio/compiler/native-project-contract.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { runEngineGate } from './evidence.ts';

mkdirSync('artifacts/engine-functional/r15-original-audio-publication-regression',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-original-audio-publication-regression/run-')),files:string[]=[];
await runEngineGate('R15','r15-render-animation/1','original-audio-publication-regression','ORIGINAL_UNCHANGED_ASSERTIONS_FRESH_CURRENT_CONTRACT_FIXTURES',[
 {id:'original-six-preset-lease-audio-publication-and-refresh-assertions-current-sdk2-project9',run(){
  const fixture=JSON.parse(readFileSync('fixtures/engine/runtime/audio-control-source.json','utf8'));
  const manager=new ProjectManager({templateRoot:resolve('templates'),storageDirectory:join(out,'settings'),engineVersion:'test'});
  const wav=Buffer.alloc(2044);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(2000,40);
  for(const preset of ['empty-2d','empty-3d','empty'] as const){
   const {root}=manager.createProject({parentDirectory:out,directoryName:preset,name:'Current audio publication regression',preset,initializeGit:false});manager.closeProject();
   const put=(path:string,value:unknown)=>writeFileSync(join(root,path),typeof value==='string'||Buffer.isBuffer(value)?value:JSON.stringify(value));
   const manifest=JSON.parse(readFileSync(join(root,'scripts/runtime.json'),'utf8'));manifest.version='game-project/9';manifest.rendering={version:'native-scene-render/1'};
   manifest.audio={version:'native-scene-audio/1',source:'assets/voices.json'};manifest.resource_catalog='assets/native-resources.json';manifest.modules=[{id:'module:audio',source:'scripts/audio.ts'}];manifest.systems=fixture.systems;
   put('scripts/runtime.json',manifest);put('scripts/audio.ts',`import {defineSystem} from '@aigame/sdk';export const run=defineSystem({onFixedUpdate(ctx){if(ctx.tick===0)ctx.controlAudio!({voice:'voice:a',control:{op:'play',clip:'clip:tone',looping:true}});if(ctx.tick===4)ctx.controlAudio!({voice:'voice:a',control:{op:'pause'}});if(ctx.tick===10)ctx.controlAudio!({voice:'voice:a',control:{op:'resume'}});ctx.setState({audio:ctx.readAudio!('voice:a'),tick:ctx.tick});}});`);
   const scene=JSON.parse(readFileSync(join(root,manifest.scene),'utf8'));
   const types=scene.space==='2d'?['render:camera2d']:['core:transform3d','render:camera3d'];
   manifest.builtin_components=[...new Set([...manifest.builtin_components,...types])];
   const descriptors=nativeBuiltinComponents(types,'game-project/9');
   const components=descriptors.map(d=>({id:'instance:'+d.type.split(':')[1],type:d.type,enabled:true,data:Object.fromEntries(d.fields.map(f=>[f.name,structuredClone(f.default)]))}));
   scene.objects.push({id:'fixture:camera',name:'Current admitted camera',enabled:true,parentId:null,order:scene.objects.length,components});
   scene.objects.push({id:'actor:a',name:'Audio voice',enabled:true,parentId:null,order:scene.objects.length,components:[{id:'instance:audio',type:'audio:voice',enabled:true,data:fixture.components[0][1].value}]});put(manifest.scene,scene);put('scripts/runtime.json',manifest);
   put('assets/voices.json',{version:'native-audio-bindings/1',buses:fixture.audio.buses,voices:fixture.audio.voices});put('assets/tone.wav',wav);
   put('assets/native-resources.json',{version:'native-resource-catalog/2',resources:[{id:'clip:tone',kind:'audio',projectPath:'assets/tone.wav',sourceHash:createHash('sha256').update(wav).digest('hex')}]});
   files.push(...readdirSync(root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  }
  const result=spawnSync(process.execPath,['scripts/check-r10-native-audio-bridge.ts',out],{encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024});
  const log=join(out,'original-process.json');writeFileSync(log,JSON.stringify({exit:result.status,stdout:result.stdout,stderr:result.stderr,error:result.error?.message}));files.push(log);
  assert.equal(result.status,0,result.stdout+result.stderr);const report=JSON.parse(result.stdout.trim());
  const original=join(report.output,'result.json');const r=JSON.parse(readFileSync(original,'utf8'));assert.equal(r.result,'PASS');assert.equal(r.cases.length,6);files.push(original,join(report.output,'inputs.json'));
  return {original,originalCases:r.cases,assertions:'UNCHANGED_ORIGINAL_SCRIPT',freshFixtureContract:'game-project/9/sdk2',audibleOutput:'NOT_RUN'};
 }}],['scripts/engine/check-r15-original-audio-publication-regression.ts','scripts/check-r10-native-audio-bridge.ts',...nativeRuntimeEvidenceSources(),'studio/workspace/native-runtime-publication.ts','studio/presentation/native-render-bridge.ts','studio/workspace/runtime-publication-subscription.ts','target/debug/game-runtime.exe','fixtures/engine/runtime/audio-control-source.json'],()=>files);
