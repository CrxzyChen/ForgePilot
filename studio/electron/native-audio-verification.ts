import type { BrowserWindow } from 'electron';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

/** Dev-only actual Workbench journey; instrumentation observes real Web Audio calls. */
export async function verifyNativeAudio(window: BrowserWindow, output: string) {
  const result = await window.webContents.executeJavaScript(
    `(async()=>{
    const delay=()=>new Promise(r=>setTimeout(r,10));const assert=(v,m)=>{if(!v)throw Error(m);};
    const wait=async(fn)=>{for(let i=0;i<3000;i++){if(await fn())return;await delay();}throw Error('Workbench audio timeout');};
    let decodes=0,starts=0,stops=0;const decode=BaseAudioContext.prototype.decodeAudioData,start=AudioBufferSourceNode.prototype.start,stop=AudioBufferSourceNode.prototype.stop;
    BaseAudioContext.prototype.decodeAudioData=function(...args){decodes++;return decode.apply(this,args);};
    AudioBufferSourceNode.prototype.start=function(...args){starts++;return start.apply(this,args);};
    AudioBufferSourceNode.prototype.stop=function(...args){stops++;return stop.apply(this,args);};
    try {
      await wait(()=>!!document.querySelector('.status-bar'));
      const api=window.aiGameStudio.workspace;
      const command=async(name,args={})=>{const result=await api.execute(name,args);assert(result.ok,JSON.stringify(result));};
      await command('runtime.start',{ticks:1,continuous:true});await wait(()=>starts>0);
      const beforePause=starts;
      await command('runtime.pause');await wait(()=>stops>=beforePause);
      const snapshot=await api.snapshot();assert(snapshot.ok,'snapshot failed');assert(snapshot.value.runtime.nativeAudioSnapshot?.payload.voices.length===1,'default audio projection absent');
      assert(snapshot.value.runtime.status==='paused','pause status');
      await command('runtime.resume');await wait(()=>starts>beforePause);assert(decodes===1,'unchanged resource decoded again');
      const beforeStop=starts;await command('runtime.stop');await wait(()=>stops>=beforeStop);
      const stopped=await api.snapshot();assert(stopped.ok&&!stopped.value.runtime.nativeAudioSnapshot,'stop retained audio snapshot');
      return {status:'PASS',decodes,starts,stops,defaultProjection:true,realWorkbench:true,physicalSignalCaptured:false,listeningQualified:false};
    }catch(error){return {status:'FAIL',error:String(error),decodes,starts,stops};}
    finally{BaseAudioContext.prototype.decodeAudioData=decode;AudioBufferSourceNode.prototype.start=start;AudioBufferSourceNode.prototype.stop=stop;}
  })()`,
    true,
  );
  writeFileSync(
    join(output, 'workbench.json'),
    JSON.stringify(result, null, 2),
  );
  writeFileSync(
    join(output, 'workbench.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  assert.equal(result.status, 'PASS', JSON.stringify(result));
}
