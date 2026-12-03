import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {audioAdvancedFixture} from './fixture.mjs';
import {prepareNativeProjectDefinition} from '../../../studio/compiler/native-project-loader.ts';
import {describeRuntimeSdk,validateRuntimeSdkDescription} from '../../../studio/capabilities/game-sdk-description.ts';
import {copyAudioSourceV2,indexAudioV2} from '../../../studio/resource-validation/native-audio-delivery-v2.ts';
mkdirSync('work',{recursive:true});
test('audio4 exact compiler, sole SDK discovery and delivery preserve selected profile',()=>{
 const f=audioAdvancedFixture(mkdtempSync(resolve('work/audio-advanced-')));const d=prepareNativeProjectDefinition(f.root);
 assert.equal(d.command.audio.version,'native-audio-controls/4');assert.equal(d.command.audio.voices.length,32);
 const sdk=describeRuntimeSdk(f.root);validateRuntimeSdkDescription(sdk);for(const name of ['ctx.controlAudio','ctx.readAudio']){const op=sdk.operations.find(x=>x.name===name);assert.equal(op.requiredCapability,'native-scene-audio/4');assert.equal(op.state,'available');}
 assert.equal(indexAudioV2(copyAudioSourceV2(d.command.audio)).graph,true);
 for(const version of ['native-audio-controls/5','native-audio-controls/1'])assert.throws(()=>copyAudioSourceV2({...d.command.audio,version}));
 assert.throws(()=>copyAudioSourceV2({...d.command.audio,microphone:true}));
 const sourcePath=join(f.root,f.manifest.audio.source),source=JSON.parse(readFileSync(sourcePath));source.version='native-audio-bindings/3';writeFileSync(sourcePath,JSON.stringify(source));assert.throws(()=>prepareNativeProjectDefinition(f.root),/bindings\/4/);
});
test('audio4 cannot silently widen audio3 or select unsupported HRTF parameters',()=>{
 const f=audioAdvancedFixture(mkdtempSync(resolve('work/audio-advanced-reject-')));f.manifest.audio.version='native-scene-audio/3';writeFileSync(join(f.root,'scripts/runtime.json'),JSON.stringify(f.manifest));assert.throws(()=>prepareNativeProjectDefinition(f.root),/bindings\/3/);
 f.manifest.audio.version='native-scene-audio/4';writeFileSync(join(f.root,'scripts/runtime.json'),JSON.stringify(f.manifest));f.source.hrtf=true;writeFileSync(join(f.root,f.manifest.audio.source),JSON.stringify(f.source));assert.throws(()=>prepareNativeProjectDefinition(f.root),/bindings\/4/);
});
