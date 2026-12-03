import type { BrowserWindow } from 'electron';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

/** Dev-only full Studio journey. Commands, preload, Workbench and native host stay real. */
export async function verifyNativePublication(
  window: BrowserWindow,
  output: string,
) {
  const report = await window.webContents.executeJavaScript(`(async()=>{
    const delay=()=>new Promise(r=>setTimeout(r,10));
    const assert=(v,m)=>{if(!v)throw Error(m)};
    const wait=async(test)=>{for(let i=0;i<3000;i++){if(test())return;await delay();}throw Error('Workbench state timeout: '+document.querySelector('.status-bar')?.textContent)};
    const rows=[];let unsubscribe;
    try {
      await wait(()=>!!document.querySelector('.status-bar'));
      const api=window.aiGameStudio.workspace;
      const command=async(name,args={})=>{const r=await api.execute(name,args);assert(r.ok,JSON.stringify(r));};
      const ui=()=>document.querySelector('.status-bar').textContent;
      let counting=false,messages=0;
      unsubscribe=api.onRuntimePublication(update=>{if(counting){assert(update.render.kind==='reuse','full payload on input');assert(!('payload' in update.render.snapshot),'payload on input');messages++;}});
      for(let repetition=0;repetition<3;repetition++){
        await command('runtime.start',{ticks:1,continuous:false});await wait(()=>ui().includes('paused · Tick 1'));
        messages=0;counting=true;
        for(let i=0;i<128;i++){const r=await api.runtimeInput({action:'input:move',value:1,source:'keyboard'});assert(r.ok,'input failed');assert(r.value.inputSequence===i+1,'receipt order');assert(!('snapshot' in r.value),'snapshot in input reply');}
        await wait(()=>messages===128);counting=false;
        await command('runtime.step_tick');await wait(()=>ui().includes('paused · Tick 2'));
        const state=await api.snapshot();assert(state.ok,'snapshot failed');
        assert(state.value.runtime.nativeInput.applied===128,'inputs not committed');
        assert(state.value.runtime.renderSnapshot.payload.drawables.length===512,'world missing');
        await command('runtime.restart',{ticks:1,continuous:false});await wait(()=>ui().includes('paused · Tick 1'));
        await command('runtime.stop');await wait(()=>ui().includes('stopped · Tick 0'));
        rows.push({repetition,messages,applied:128,statusText:ui()});
      }
      unsubscribe();return {status:'PASS',rows};
    }catch(e){unsubscribe?.();return {status:'FAIL',rows,error:String(e),stack:e.stack};}
  })()`);
  writeFileSync(
    join(output, 'workbench.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  writeFileSync(
    join(output, 'workbench.json'),
    JSON.stringify(report, null, 2),
  );
  assert.equal(report.status, 'PASS', JSON.stringify(report));
}
