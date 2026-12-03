import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';

/** Real Workbench handlers; Chromium keyboard injection is not OS input. */
export async function verifyNativeCanvasRelease(
  window: BrowserWindow,
  output: string,
) {
  const js = (source: string) => window.webContents.executeJavaScript(source);
  const rows: unknown[] = [];
  const report = { status: 'FAIL', rows, error: '' };
  try {
    await js(`window.releaseGate={
      api:window.aiGameStudio.workspace,
      async snapshot(){const r=await this.api.snapshot();if(!r.ok)throw Error(JSON.stringify(r));return r.value},
      async command(name,args={}){const r=await this.api.execute(name,args);if(!r.ok)throw Error(JSON.stringify(r))},
      async wait(test){for(let i=0;i<1000;i++){if(await test())return;await new Promise(r=>setTimeout(r,10))}throw Error('canvas gate timeout')},
      canvas(){return document.querySelector('canvas[aria-label="实时 Game 视口"]')},
      async focus(){this.canvas().focus();if(document.activeElement!==this.canvas())throw Error('canvas focus failed')}
    };void 0;`);
    // Open the Game document through the production control before resetting ticks.
    await js(`(async()=>{const g=window.releaseGate;
      await g.wait(()=>document.querySelector('button[title="运行游戏"]'));
      document.querySelector('button[title="运行游戏"]').click();
      await g.wait(()=>g.canvas());await g.command('runtime.pause');
    })()`);
    for (let repetition = 0; repetition < 3; repetition++) {
      window.setSize(
        repetition === 1 ? 960 : 1440,
        repetition === 1 ? 640 : 912,
      );
      await js(`(async()=>{const g=window.releaseGate;
        await g.command('runtime.restart',{ticks:1,continuous:false});
        await g.wait(()=>document.querySelector('.status-bar').textContent.includes('paused · Tick 1'));
        if(document.querySelector('[data-runtime-input-error]'))throw Error('previous session error survived restart');
        await g.focus();
      })()`);
      window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Right' });
      await js(`(async()=>{const g=window.releaseGate;
        await g.wait(async()=>(await g.snapshot()).runtime.nativeInput.accepted===1);
        await g.command('runtime.step_tick');
        const s=await g.snapshot();const expected={projectRoot:s.root,sessionId:s.runtime.sessionId,generation:s.runtime.generation};
        for(let i=0;i<256;i++){const r=await g.api.runtimeInput({action:'input:move',value:1,source:'automation'},expected);if(!r.ok)throw Error(JSON.stringify(r))}
        document.querySelector('button[title="暂停"]').focus();
        await g.wait(async()=>(await g.snapshot()).runtime.nativeReleaseControl.pending===1);
        await g.wait(()=>document.querySelector('.bottom-dock button.active')?.textContent.includes('问题'));
        await g.wait(()=>document.querySelector('[data-runtime-input-error]')?.textContent.includes('NATIVE_INPUT_QUEUE_LIMIT'));
      })()`);
      const errorUi = await js(
        `({text:document.body.innerText,activePanel:document.querySelector('.bottom-dock button.active')?.textContent})`,
      );
      assert(
        errorUi.text.includes('NATIVE_INPUT_QUEUE_LIMIT'),
        'Workbench did not display rejection',
      );
      await js(
        `new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`,
      );
      const geometry = await js(
        `(()=>{const e=document.querySelector('[data-runtime-input-error]');const r=e.getBoundingClientRect();return {text:e.textContent,x:r.x,y:r.y,width:r.width,height:r.height,viewportWidth:innerWidth,viewportHeight:innerHeight}})()`,
      );
      assert(
        geometry.width > 0 &&
          geometry.height > 0 &&
          geometry.x >= 0 &&
          geometry.x + geometry.width <= geometry.viewportWidth &&
          geometry.y >= 0 &&
          geometry.y + geometry.height <= geometry.viewportHeight,
        'input error is not visible',
      );
      writeFileSync(
        join(output, `canvas-rejection-${repetition}.png`),
        (await window.webContents.capturePage()).toPNG(),
      );
      const drained =
        await js(`(async()=>{const g=window.releaseGate;const positions=[];
        for(let i=0;i<3;i++){await g.command('runtime.step_tick');const s=await g.snapshot();positions.push(s.runtime.renderSnapshot.payload.drawables.find(d=>d.objectId==='fixture:actor').transform2d.position[0])}
        const runtime=(await g.snapshot()).runtime;return {positions,audit:runtime.nativeInput,control:runtime.nativeReleaseControl};
      })()`);
      assert.deepEqual(drained.positions, [2, 2, 2]);
      assert.equal(drained.audit.accepted, 258);
      assert.equal(drained.audit.applied, 258);
      assert.equal(drained.audit.rejected, 1);
      assert.equal(drained.control.pending, 0);
      assert.equal(drained.control.deferred, 1);
      assert.equal(drained.control.queued, 1);
      await js(`window.releaseGate.focus()`);
      window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Right' });
      // IPC snapshot is issued after Chromium dispatch and the renderer event queue.
      const late = await js(
        `window.releaseGate.snapshot().then(s=>s.runtime.nativeInput)`,
      );
      assert.equal(late.accepted, 258);
      assert.equal(late.rejected, 1);
      window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Right' });
      await js(
        `(async()=>{const g=window.releaseGate;await g.wait(async()=>(await g.snapshot()).runtime.nativeInput.accepted===259);await g.command('runtime.step_tick')})()`,
      );
      window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Right' });
      const recovered = await js(
        `(async()=>{const g=window.releaseGate;await g.wait(async()=>(await g.snapshot()).runtime.nativeInput.accepted===260);await g.command('runtime.step_tick');const s=await g.snapshot();return {audit:s.runtime.nativeInput,x:s.runtime.renderSnapshot.payload.drawables.find(d=>d.objectId==='fixture:actor').transform2d.position[0]}})()`,
      );
      assert.equal(recovered.x, 3);
      assert.equal(recovered.audit.applied, 260);
      assert.equal(recovered.audit.rejected, 1);
      if (repetition === 2) {
        await js(
          `(async()=>{const g=window.releaseGate;document.querySelector('[data-runtime-input-error]').click();await g.wait(()=>!document.querySelector('[data-runtime-input-error]'))})()`,
        );
      }
      rows.push({ repetition, errorUi, geometry, drained, late, recovered });
      await js(`window.releaseGate.command('runtime.stop')`);
    }
    report.status = 'PASS';
  } catch (error) {
    report.error = String(error);
  }
  writeFileSync(
    join(output, 'workbench.json'),
    JSON.stringify(report, null, 2),
  );
  assert.equal(report.status, 'PASS', report.error);
}
