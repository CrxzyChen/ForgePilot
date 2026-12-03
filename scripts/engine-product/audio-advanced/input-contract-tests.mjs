import assert from 'node:assert/strict';
import test from 'node:test';
import {validAudioInputState} from '../../../studio/contracts/audio-input-control.ts';
import {decodeNativeGameReply} from '../../../studio/contracts/native-game-host.ts';
import {NativePreviewService,validatePreviewArguments} from '../../../studio/workspace/native-preview-service.ts';
const input={version:'audio-input-state/1',generation:1,active:false,frames:32,channels:6,sampleRate:16000,status:'scene-exit',error:null,retirements:1};
test('input DTO admits discrete channels and rejects PCM, invalid formats and false retirement',()=>{
 assert(validAudioInputState(input));
 for(const v of [{...input,pcm:[1]},{...input,channels:9},{...input,sampleRate:7999},{...input,frames:160001},{...input,active:true,channels:0}])assert(!validAudioInputState(v));
 const state={tick:1,workerReleased:true,audioReleased:true,rendererReleased:true,windowReleased:true,audioInput:input};
 const encode=s=>Buffer.from(JSON.stringify({protocol:'native-game-host/1',owner:'preview:test',sequence:1,status:'CLOSED',state:s,error:null}));
 assert.deepEqual(decodeNativeGameReply(encode(state),'preview:test').state.audioInput,input);
 assert.throws(()=>decodeNativeGameReply(encode({...state,audioInput:{...input,active:true}}),'preview:test'));
 const legacy={...state};delete legacy.audioInput;assert.deepEqual(decodeNativeGameReply(encode(legacy),'preview:test').state,legacy);
});
test('content cannot grant microphone authority and trusted Host consent is bounded',()=>{
 for(const command of ['player.preview.start','player.preview.restart'])assert.throws(()=>validatePreviewArguments(command,{microphoneConsentMs:1000}));
 for(const ms of [0,2001,NaN,1.5])assert.throws(()=>new NativePreviewService({projectRoot:'.',executable:'unused',microphoneConsentMs:ms}));
 assert.doesNotThrow(()=>new NativePreviewService({projectRoot:'.',executable:'unused',microphoneConsentMs:1000}));
});
