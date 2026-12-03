import type { BrowserWindow } from 'electron';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

/** Development gate using production preload, IPC and Workbench subscriptions. */
export async function verifyNativeRelease(
  window: BrowserWindow,
  output: string,
) {
  const report = await window.webContents.executeJavaScript(`(async()=>{
    const delay=()=>new Promise(r=>setTimeout(r,10));
    const assert=(v,m)=>{if(!v)throw Error(m)};
    const wait=async(test)=>{for(let i=0;i<3000;i++){if(test())return;await delay()}throw Error('Workbench timeout: '+document.querySelector('.status-bar')?.textContent)};
    const rows=[];let unsubscribe;
    try{
      await wait(()=>!!document.querySelector('.status-bar'));
      const api=window.aiGameStudio.workspace;
      const command=async(name,args={})=>{const r=await api.execute(name,args);assert(r.ok,JSON.stringify(r));};
      const snapshot=async()=>{const r=await api.snapshot();assert(r.ok,JSON.stringify(r));return r.value};
      const ui=()=>document.querySelector('.status-bar').textContent;
      let observing=false;let deferredPublication;
      unsubscribe=api.onRuntimePublication(update=>{if(observing&&update.runtime.nativeReleaseControl?.pending===1)deferredPublication=update;});
      for(let repetition=0;repetition<3;repetition++){
        await command('runtime.start',{ticks:1,continuous:false});await wait(()=>ui().includes('paused · Tick 1'));
        const owner=await snapshot();const expected={projectRoot:owner.root,sessionId:owner.runtime.sessionId,generation:owner.runtime.generation};
        const input=async(value,source='keyboard')=>api.runtimeInput({action:'input:move',value,source},expected);
        assert((await input(1)).ok,'held input rejected');await command('runtime.step_tick');await wait(()=>ui().includes('paused · Tick 2'));
        for(let i=0;i<256;i++){const r=await input(1,'automation');assert(r.ok,JSON.stringify(r));assert(r.value.inputSequence===i+2,'input order changed');assert(!('snapshot' in r.value),'full workspace in receipt');}
        deferredPublication=undefined;observing=true;
        const rejection=await input(0);assert(!rejection.ok&&rejection.error.code==='NATIVE_INPUT_QUEUE_LIMIT',JSON.stringify(rejection));
        await wait(()=>!!deferredPublication);observing=false;
        assert(deferredPublication.render.kind==='reuse','release resent world');assert(!('payload' in deferredPublication.render.snapshot),'release carried payload');
        assert(deferredPublication.runtime.nativeReleaseControl.deferred===1,'missing deferred control');
        const positions=[];
        for(let i=0;i<3;i++){
          await command('runtime.step_tick');await wait(()=>ui().includes('paused · Tick '+(i+3)));
          const state=(await snapshot()).runtime;assert(state.renderSnapshot.payload.drawables.length===512,'fixture changed');
          positions.push(state.renderSnapshot.payload.drawables.find(d=>d.objectId==='fixture:actor').transform2d.position[0]);
        }
        assert(JSON.stringify(positions)==='[2,2,2]','held input survived release '+JSON.stringify(positions));
        const final=(await snapshot()).runtime;const audit=final.nativeInput,control=final.nativeReleaseControl;
        assert(audit.accepted===258&&audit.applied===258&&audit.rejected===1&&audit.queuePeak===256,'input accounting');
        assert(control.pending===0&&control.deferred===1&&control.queued===1,'control accounting');
        await command('runtime.restart',{ticks:1,continuous:false});await wait(()=>ui().includes('paused · Tick 1'));
        const fresh=(await snapshot()).runtime;assert(fresh.sessionId!==expected.sessionId,'restart identity');
        const stale=await input(1);assert(!stale.ok&&stale.error.code==='WORKSPACE_RUNTIME_INPUT_STALE','stale input admitted');
        await command('runtime.stop');await wait(()=>ui().includes('stopped · Tick 0'));
        rows.push({repetition,rejection,publication:{renderKind:deferredPublication.render.kind,control:deferredPublication.runtime.nativeReleaseControl},positions,audit,control,stale,statusText:ui()});
      }
      unsubscribe();return {status:'PASS',rows};
    }catch(e){unsubscribe?.();return {status:'FAIL',rows,error:String(e),stack:e.stack};}
  })()`);
  await window.webContents.executeJavaScript(
    `new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))`,
  );
  const paintedStatus = await window.webContents.executeJavaScript(
    `document.querySelector('.status-bar')?.textContent`,
  );
  if (report.status === 'PASS')
    assert(paintedStatus.includes('stopped · Tick 0'), paintedStatus);
  report.paintedStatus = paintedStatus;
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
