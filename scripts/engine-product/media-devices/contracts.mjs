import test from 'node:test';
import assert from 'node:assert/strict';
import {validMediaState} from '../../../studio/contracts/media-control.ts';
import {decodeNativeGameReply} from '../../../studio/contracts/native-game-host.ts';
import {NativePreviewService,validatePreviewArguments} from '../../../studio/workspace/native-preview-service.ts';
const state=()=>({version:'media-state/1',status:'scene-exit',generation:2,frames:3,overwritten:0,active:false,error:null,gpu:{ready:true,generation:2,sequence:0,uploads:3,draws:3,retired:1,live:false,deviceGeneration:1}});
test('media DTO excludes pixels, unknown fields and invalid terminal lifetimes',()=>{
 assert(validMediaState(state()));for(const v of [{...state(),pixels:[]},{...state(),generation:-1},{...state(),gpu:{...state().gpu,texture:42}},{...state(),capabilities:{camera:true,video:'AGMJPEG1',xr:'PASS',guest:false}}])assert(!validMediaState(v));
 const reply=media=>Buffer.from(JSON.stringify({protocol:'native-game-host/1',owner:'test',sequence:1,status:'CLOSED',error:null,state:{tick:1,workerReleased:true,audioReleased:true,rendererReleased:true,windowReleased:true,media}}));
 assert(decodeNativeGameReply(reply(state()),'test'));assert.throws(()=>decodeNativeGameReply(reply({...state(),active:true}),'test'));assert.throws(()=>decodeNativeGameReply(reply({...state(),gpu:{...state().gpu,live:true}}),'test'));
});
test('project commands cannot grant camera permission or media roots',()=>{
 assert.throws(()=>validatePreviewArguments('player.preview.start',{cameraConsentMs:2000}));assert.throws(()=>validatePreviewArguments('player.preview.start',{mediaRoot:'/private'}));
 for(const cameraConsentMs of [0,2001,NaN,1.1])assert.throws(()=>new NativePreviewService({projectRoot:'.',executable:'player',cameraConsentMs}));
});
