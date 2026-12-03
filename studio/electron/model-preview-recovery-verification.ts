import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';

/** Actual WebGL context loss plus controlled worker fault/cancellation, isolated to the UI gate. */
export async function verifyModelPreviewRecovery(
  window: BrowserWindow,
  evidence: string,
) {
  const js = (code: string) => window.webContents.executeJavaScript(code);
  const wait = async (expression: string) => {
    const deadline = Date.now() + 10_000;
    while (!(await js(expression))) {
      assert(
        Date.now() < deadline,
        `Preview recovery timed out: ${expression}`,
      );
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
  };
  const status = (state: string) =>
    wait(
      `document.querySelector('.model-editor')?.dataset.modelStatus===${JSON.stringify(state)}`,
    );
  const retry = () =>
    js(
      `[...document.querySelectorAll('.model-editor-toolbar button')].find(b=>b.textContent==='重试').click()`,
    );
  const disk = await js(
    `window.aiGameStudio.workspace.readText('models/performance.model.json')`,
  );
  assert.equal(disk.ok, true);
  await js(`(() => {
    const canvas=document.querySelector('.model-preview-stage canvas');
    window.__p36LostCanvas=canvas;
    const extension=canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
    if(!extension) throw new Error('Real context-loss extension required');
    extension.loseContext();
  })()`);
  await status('failed');
  assert.match(
    await js(`document.querySelector('.model-editor').textContent`),
    /MODEL_VIEWPORT_CONTEXT_LOST/,
  );
  await retry();
  await status('ready');
  assert.equal(
    await js(
      `document.querySelector('.model-preview-stage canvas')!==window.__p36LostCanvas`,
    ),
    true,
  );
  assert.equal(
    await js(
      `document.querySelector('.model-preview-stage canvas').getContext('webgl2').isContextLost()`,
    ),
    false,
  );
  await js(`(() => {
    const original=Worker.prototype.postMessage;
    window.__p36RestorePreviewWorker=()=>{Worker.prototype.postMessage=original;};
    // Hold a real newly allocated worker's request before computation to expose cancellation deterministically.
    Worker.prototype.postMessage=function(message,...rest){
      if(message && typeof message.source==='string' && typeof message.revision==='number') {
        window.__p36HeldPreviewWorker=this;
        return;
      }
      return original.call(this,message,...rest);
    };
  })()`);
  try {
    await retry();
    await status('loading');
    await wait(`!!window.__p36HeldPreviewWorker`);
    await js(
      `[...document.querySelectorAll('.model-editor-toolbar button')].find(b=>b.textContent==='取消预览').click()`,
    );
    await status('cancelled');
    await js('window.__p36HeldPreviewWorker=null');
    await retry();
    await status('loading');
    await wait('!!window.__p36HeldPreviewWorker');
    await js(
      `window.__p36HeldPreviewWorker.dispatchEvent(new ErrorEvent('error',{message:'P36 controlled worker failure'}))`,
    );
    await status('failed');
    assert.match(
      await js(`document.querySelector('.model-editor').textContent`),
      /MODEL_PREVIEW_WORKER_FAILED/,
    );
  } finally {
    await js(`window.__p36RestorePreviewWorker()`);
  }
  await retry();
  await status('ready');
  const after = await js(
    `window.aiGameStudio.workspace.readText('models/performance.model.json')`,
  );
  assert.equal(after.ok, true);
  assert.equal(after.value.source, disk.value.source);
  writeFileSync(
    join(evidence, 'model-recovered.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  const report = {
    actualWebGlContextLoss: true,
    newCanvasOnRetry: true,
    controlledWorkerFailure: true,
    controlledPendingWorkerCancellation: true,
    successfulRetry: true,
    sourceUnchanged: true,
  };
  writeFileSync(
    join(evidence, 'model-preview-recovery.json'),
    JSON.stringify(report, null, 2),
  );
  return report;
}
