import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {audioRoutingFixture} from './fixture.mjs';
import {prepareNativeProjectDefinition} from '../../../studio/compiler/native-project-loader.ts';
import {describeRuntimeSdk,validateRuntimeSdkDescription} from '../../../studio/capabilities/game-sdk-description.ts';
import {copyAudioSourceV2,indexAudioV2,copyAudioBusRowV2,copyAudioListenerRowV2} from '../../../studio/resource-validation/native-audio-delivery-v2.ts';
import {validateAudioRouting} from '../../../studio/resource-validation/native-audio-v3.ts';
mkdirSync(resolve('work'),{recursive:true});
test('audio3 actual compiler, sole SDK, capability discovery and exact delivery',()=>{
 const f=audioRoutingFixture(mkdtempSync(resolve('work/audio-routing-')));
 const typed=spawnSync(process.execPath,[resolve('node_modules/typescript/bin/tsc'),'--noEmit','--strict','--skipLibCheck','--target','es2022','--module','commonjs',join(f.root,'scripts/game-sdk.d.ts'),f.script],{encoding:'utf8',windowsHide:true});assert.equal(typed.status,0,typed.stdout+typed.stderr);
 const definition=prepareNativeProjectDefinition(f.root);assert.equal(definition.command.audio.version,'native-audio-controls/3');assert.equal(definition.command.audio.voices.length,32);
 const description=describeRuntimeSdk(f.root);validateRuntimeSdkDescription(description);for(const name of ['ctx.controlAudio','ctx.readAudio']){const op=description.operations.find(x=>x.name===name);assert.equal(op.requiredCapability,'native-scene-audio/3');assert.equal(op.state,'available');}
 const source=copyAudioSourceV2(definition.command.audio),index=indexAudioV2(source);assert.equal(source.version,'native-audio-controls/3');
 const values=definition.command.components.map(([,c])=>c);
 const buses=values.filter(c=>c.component_type==='audio:bus').map(c=>c.value);validateAudioRouting(buses);
 for(const b of buses){const row=copyAudioBusRowV2({id:b.busId,active:true,state:b},index);assert.deepEqual(row.state,b);assert.throws(()=>copyAudioBusRowV2({id:b.busId,active:true,state:b},{...index,graph:false}));}
 const listener=values.find(c=>c.component_type==='audio:listener').value;assert.deepEqual(copyAudioListenerRowV2({key:source.listener,active:true,state:listener},index).state,listener);
 const scenePath=join(f.root,f.manifest.scene),scene=JSON.parse(readFileSync(scenePath));const effect=scene.objects.find(o=>o.id==='fixture:effects').components.find(c=>c.type==='audio:bus');effect.data.send='bus:missing';writeFileSync(scenePath,JSON.stringify(scene));assert.throws(()=>prepareNativeProjectDefinition(f.root),/bus|route|target/i);
});
test('audio3 standalone graph and spatial admission preserve old rejection',()=>{
 const bus=(id,send)=>({schemaVersion:'native-audio-bus/2',busId:id,volume:1,muted:false,solo:false,bypass:false,send,sendGain:1,filterEnabled:false,cutoffHz:1000});
 const rows=[bus('bus:master',''),bus('bus:a','bus:b'),bus('bus:b','bus:master')];validateAudioRouting(rows);
 for(const mutation of [r=>r[2].send='bus:a',r=>r[1].send='bus:none',r=>r[1].cutoffHz=NaN,r=>r[0].sendGain=0.5,r=>r[1].send='bus:a',r=>r[1].volume=2]){const bad=structuredClone(rows);mutation(bad);assert.throws(()=>validateAudioRouting(bad));}
});
