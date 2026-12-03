import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { createUiAudioTargetFixture } from './ui-audio-target-fixture.ts';
import { compileNativeAudioV2 } from '../../studio/compiler/native-audio-v2.ts';
import { NativeWorldProjection } from '../../studio/presentation/native-world-projection.ts';
import { NativeAudioProjectionV2 } from '../../studio/presentation/native-audio-projection-v2.ts';
import { decodeNativeAudioWave } from '../../studio/compiler/native-audio-wave.ts';
import { readNativeAudioResource } from '../../studio/electron/native-audio-resource.ts';

const methodPath=process.argv[2],out=dirname(resolve(methodPath)),method=JSON.parse(readFileSync(methodPath,'utf8'));
const {NativeStudioAudioOutputV2}=await import(pathToFileURL(join(out,'off/audio-output-node.ts')).href);
const {webAudioBackendV2}=await import(pathToFileURL(join(out,'web-device-node.ts')).href);
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
for(const [p,h] of Object.entries({...method.productSources,...method.candidateSources}))assert.equal(sha(p),h,p);
const run=mkdtempSync(join(out,'output-failure-')),fixture=createUiAudioTargetFixture(join(run,'project'));
const components=fixture.scene.objects.flatMap(o=>o.components.map(c=>[{object:o.id,component:c.id},{component_type:c.type,enabled:c.enabled,value:c.data}]));
const controls=compileNativeAudioV2(fixture.audio,components,fixture.resources,p=>readFileSync(join(fixture.root,p)));
const world=new NativeWorldProjection({tick:0,objects:fixture.scene.objects.map(o=>o.id),components});
const payload=structuredClone(new NativeAudioProjectionV2(world,controls,fixture.resources).payload);
for(const v of payload.voices)v.state.playing=true;
const snapshot=tick=>({session:'session:candidate-failure',revision:'revision:candidate-failure',tick,payload});
const decode=async bytes=>{
  const w=decodeNativeAudioWave(Buffer.from(bytes));
  const channels=Array.from({length:w.channels},(_,c)=>Float32Array.from({length:w.frames},(_,i)=>w.samples[i*w.channels+c]));
  return{sampleRate:w.sampleRate,length:w.frames,numberOfChannels:w.channels,getChannelData:c=>channels[c]};
};
class Context{
  currentTime=1;state='suspended';sinkId='';nodes=[];stops=0;disconnects=0;lateAt=null;
  addEventListener(){}removeEventListener(){}async setSinkId(id){this.sinkId=id;}async resume(){this.state='running';}async close(){this.state='closed';}
  createBufferSource(){
    const owner=this,row={starts:[],stopped:false,loop:false,buffer:null};this.nodes.push(row);
    if(this.nodes.length===this.lateAt)this.currentTime+=.03;
    return Object.assign(row,{connect(){},disconnect(){owner.disconnects++;},start(...args){row.starts.push(args);},stop(){assert(!row.stopped);row.stopped=true;owner.stops++;}});
  }
  createGain(){const owner=this;return{gain:{value:0,setValueAtTime(v){this.value=v;}},connect(){},disconnect(){owner.disconnects++;}};}
}
const media={enumerateDevices:async()=>[{kind:'audiooutput',deviceId:'sink:candidate',groupId:'g',label:'candidate'}],addEventListener(){},removeEventListener(){}};
async function device(context){const b=webAudioBackendV2(media,()=>context),d=b.create('sink:candidate',()=>{});await d.activate();return d;}
async function until(fn){for(let i=0;i<1000;i++){if(fn())return;await new Promise(r=>setTimeout(r,5));}assert.fail('candidate output timeout');}
const cases=[];
async function test(id,fn){try{cases.push({id,status:'PASS',details:await fn()});}catch(e){cases.push({id,status:'FAIL',error:String(e.stack??e)});}}
await test('late-warm-cohort-retires-partial-scheduled-cursors-and-explicit-recovery',async()=>{
  const diagnostics=[],context=new Context();
  const output=new NativeStudioAudioOutputV2(r=>readNativeAudioResource(fixture.root,r.projectPath,r.derivedHash??r.sourceHash,()=>true),decode,d=>diagnostics.push(d));
  try{
    await output.replaceDevice(()=>device(context));output.update(snapshot(25),'running');await until(()=>output.work.activeVoices===32);
    assert.equal(output.work.decodes,4);assert.equal(output.work.loads,4);
    output.update(snapshot(480),'paused');assert.equal(output.work.activeVoices,0);assert.equal(context.stops,32);
    context.currentTime=2;context.lateAt=context.nodes.length+3;
    output.update(snapshot(511),'running');
    assert.equal(output.work.available,false);assert.equal(output.work.activeVoices,0);
    assert.deepEqual(diagnostics.map(d=>d.code),['NATIVE_AUDIO_DEVICE_OUTPUT_FAILED']);
    const failed=context.nodes.slice(32);assert.equal(failed.length,3);
    assert.equal(failed[0].starts[0][0],2.02);assert.equal(failed[1].starts[0][0],2.02);
    assert(failed[0].stopped&&failed[1].stopped);assert.equal(failed[2].starts.length,0);
    assert(payload.voices.every(v=>v.state.playing));
    output.update(snapshot(512),'running');assert.equal(context.nodes.length,35);assert.equal(output.work.activeVoices,0);
    const replacement=new Context();replacement.currentTime=4;
    await output.replaceDevice(()=>device(replacement));await until(()=>output.work.activeVoices===32);
    assert.equal(context.state,'closed');assert.equal(context.stops,34);
    assert.equal(replacement.nodes.length,32);assert(replacement.nodes.every(n=>n.starts[0][0]===4.02));
    assert.equal(output.work.decodes,4);assert.equal(output.work.loads,4);
    await output.dispose();assert.equal(replacement.stops,32);assert.equal(replacement.state,'closed');
    assert.equal(output.work.activeVoices,0);assert.equal(output.work.residentBytes,0);
    return{lateSourceNotStarted:true,partialSourcesStopped:2,declaredDiagnostic:'NATIVE_AUDIO_DEVICE_OUTPUT_FAILED',authoritativePlayingUnchanged:true,recoveredVoices:32,decodes:4,actualAudio:false};
  }finally{await output.dispose();}
});
await test('closing-before-deadline-cancels-all32-scheduled-sources',async()=>{
  const diagnostics=[],context=new Context();
  const output=new NativeStudioAudioOutputV2(r=>readNativeAudioResource(fixture.root,r.projectPath,r.derivedHash??r.sourceHash,()=>true),decode,d=>diagnostics.push(d));
  try{
    await output.replaceDevice(()=>device(context));output.update(snapshot(25),'running');await until(()=>output.work.activeVoices===32);
    assert(context.nodes.every(n=>n.starts[0][0]>context.currentTime));
    await output.dispose();assert.equal(context.stops,32);assert.equal(context.state,'closed');assert.deepEqual(diagnostics,[]);
    assert.equal(output.work.activeVoices,0);assert.equal(output.work.residentBytes,0);
    return{scheduledSources:32,stoppedBeforeDeadline:32,actualAudio:false};
  }finally{await output.dispose();}
});
const paths=[methodPath,process.argv[1],join(out,'off/audio-output-node.ts'),join(out,'web-device-node.ts'),...fixture.files,
  'scripts/engine/ui-audio-target-fixture.ts','studio/compiler/native-audio-v2.ts','studio/compiler/native-audio-wave.ts',
  'studio/presentation/native-audio-projection-v2.ts','studio/presentation/native-world-projection.ts','studio/electron/native-audio-resource.ts'];
const report={identity:'r16-scheduled-audio-output-failure-controls/1',status:cases.every(c=>c.status==='PASS')?'PASS':'FAIL',cases,
  qualification:'NOT_RUN',rootProductChanged:false,scope:'Actual candidate output and backend with synthetic context, current compiler and real fixture WAV decoding. No physical device/acoustic proof.',
  failures:cases.filter(c=>c.status==='FAIL'),skips:[],changedInputs:[],hashes:{...method.productSources,...method.candidateSources,...Object.fromEntries(paths.map(p=>[resolve(p),sha(p)]))}};
const path=join(run,'result.json');writeFileSync(path,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({status:report.status,cases:cases.map(c=>[c.id,c.status]),path}));
if(report.status!=='PASS')process.exitCode=1;
