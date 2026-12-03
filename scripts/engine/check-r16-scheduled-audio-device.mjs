import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
const methodPath=process.argv[2], method=JSON.parse(readFileSync(methodPath,'utf8')), out=dirname(methodPath);
const {webAudioBackendV2}=await import(pathToFileURL(join(out,'web-device-node.ts')).href);
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const cases=[],report={identity:'r16-scheduled-audio-device-controls/1',status:'FAIL',qualification:'NOT_RUN',cases};
class Context {
  currentTime=1;state='suspended';sinkId='';nodes=[];gains=[];stops=0;disconnects=0;
  addEventListener(){} removeEventListener(){}
  async setSinkId(id){this.sinkId=id;} async resume(){this.state='running';}
  async close(){this.state='closed';}
  createBufferSource(){
    const owner=this,row={starts:[],buffer:null,loop:false,onended:null};this.nodes.push(row);
    return Object.assign(row,{start(...args){row.starts.push(args);},stop(){owner.stops++;},connect(){},disconnect(){owner.disconnects++;}});
  }
  createGain(){const owner=this,node={gain:{value:0,setValueAtTime(){}},connect(){},disconnect(){owner.disconnects++;}};this.gains.push(node);return node;}
}
const devices={enumerateDevices:async()=>[{kind:'audiooutput',deviceId:'sink:x',groupId:'g',label:'x'}],addEventListener(){},removeEventListener(){}};
const pcm={sampleRate:48000,length:48000,numberOfChannels:2,getChannelData:()=>new Float32Array(48000)};
async function fixture(context=new Context()){
  const backend=webAudioBackendV2(devices,()=>context),device=backend.create('sink:x',()=>{});
  await device.activate();return{context,device};
}
async function test(id,fn){try{const details=await fn();cases.push({id,status:'PASS',details});}catch(error){cases.push({id,status:'FAIL',error:String(error.stack??error)});}}
try {
  assert.equal(method.identity,'r16-studio-audio-scheduled-cohort-candidate/1');
  for(const [p,h] of Object.entries({...method.productSources,...method.candidateSources}))assert.equal(sha(p),h,p);
  await test('same32voice-cohort-keeps-one-deadline-and-original-phase-gain-PCM',async()=>{
    const {context,device}=await fixture(),cohort={},cursors=[];
    for(let i=0;i<32;i++){
      cursors.push(device.start('voice:'+i,pcm,.26666666666666666,true,.025,cohort));
      context.currentTime+=.0002;
    }
    assert(context.nodes.every(n=>n.starts.length===1&&n.starts[0][0]===1.02&&n.starts[0][1]===.26666666666666666&&n.buffer===pcm&&n.loop));
    assert.equal(context.gains.length,32);assert(context.gains.every(n=>n.gain.value===.025));
    await device.close();assert.equal(context.stops,32);assert.equal(context.state,'closed');
    return{voices:32,when:1.02,offset:.26666666666666666,actualAudio:false};
  });
  await test('new-cohort-chooses-fresh-context-deadline',async()=>{
    const {context,device}=await fixture();device.start('a',pcm,0,true,.1,{});
    context.currentTime=2;device.start('b',pcm,.5,true,.1,{});
    assert.deepEqual(context.nodes.map(n=>n.starts[0]),[[1.02,0],[2.02,.5]]);await device.close();
  });
  await test('manual-no-cohort-retains-immediate-legacy-call',async()=>{
    const {context,device}=await fixture();device.start('manual',pcm,.25,true,.1);
    assert.deepEqual(context.nodes[0].starts,[[0,.25]]);await device.close();
  });
  await test('expired-cohort-rejects-before-source-start-and-cleans-nodes',async()=>{
    const {context,device}=await fixture(),cohort={};device.start('first',pcm,0,true,.1,cohort);
    context.currentTime=1.02;
    assert.throws(()=>device.start('late',pcm,0,true,.1,cohort),/NATIVE_AUDIO_SOURCE_COHORT_LATE/);
    assert.equal(context.nodes[1].starts.length,0);assert.equal(context.disconnects,2);
    await device.close();assert.equal(context.stops,1);
  });
  await test('node-preparation-crossing-deadline-also-rejects-and-cleans',async()=>{
    const {context,device}=await fixture(),original=context.createBufferSource.bind(context);
    context.createBufferSource=()=>{const source=original();context.currentTime+=.03;return source;};
    assert.throws(()=>device.start('late',pcm,0,true,.1,{}),/NATIVE_AUDIO_SOURCE_COHORT_LATE/);
    assert.equal(context.nodes[0].starts.length,0);assert.equal(context.disconnects,2);await device.close();
  });
  await test('closed-owner-cannot-start-or-reuse-old-deadline',async()=>{
    const {context,device}=await fixture(),cohort={};device.start('a',pcm,0,true,.1,cohort);await device.close();
    assert.throws(()=>device.start('b',pcm,0,true,.1,cohort),/NATIVE_AUDIO_DEVICE_UNAVAILABLE/);assert.equal(context.nodes.length,1);
  });
  await test('fresh-device-owner-does-not-inherit-cohort-time',async()=>{
    const cohort={},first=await fixture();first.device.start('a',pcm,0,true,.1,cohort);await first.device.close();
    const context=new Context();context.currentTime=4;const second=await fixture(context);
    second.device.start('a',pcm,0,true,.1,cohort);assert.equal(context.nodes[0].starts[0][0],4.02);await second.device.close();
  });
  report.status=cases.every(c=>c.status==='PASS')?'PASS':'FAIL';
}catch(error){report.error=String(error.stack??error);}
report.hashes={...method.productSources,...method.candidateSources,[methodPath]:sha(methodPath),[process.argv[1]]:sha(process.argv[1]),'studio/electron/renderer/native-audio-pcm-cache.ts':sha('studio/electron/renderer/native-audio-pcm-cache.ts')};
report.failures=cases.filter(c=>c.status==='FAIL');report.skips=[];report.changedInputs=[];
writeFileSync(join(out,'device-controls.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({status:report.status,cases:cases.length,path:join(out,'device-controls.json')}));
if(report.status!=='PASS')process.exitCode=1;
