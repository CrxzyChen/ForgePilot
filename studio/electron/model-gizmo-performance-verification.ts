import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cpus, totalmem } from 'node:os';
import { contentTracing, type BrowserWindow } from 'electron';
import { summarizeModelFrameTrace } from './model-frame-trace.ts';

/** Reference-asset group gestures. Capture Chromium tracing separately from renderer submission. */
export async function verifyModelGizmoPerformance(
  window: BrowserWindow,
  evidence: string,
) {
  const js = (code: string) => window.webContents.executeJavaScript(code);
  const frame = () =>
    js(
      'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',
    );
  const wait = async (expression: string) => {
    const deadline = Date.now() + 10_000;
    while (!(await js(expression))) {
      assert(Date.now() < deadline, expression);
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
  };
  await js(
    `document.querySelector('.model-part-row').click();document.querySelector('.model-part-row').focus()`,
  );
  window.focus();
  window.webContents.sendInputEvent({
    type: 'keyDown',
    keyCode: 'A',
    modifiers: ['control'],
  });
  window.webContents.sendInputEvent({
    type: 'keyUp',
    keyCode: 'A',
    modifiers: ['control'],
  });
  await wait(
    `document.querySelectorAll('.model-part-row[aria-selected="true"]').length===250`,
  );
  const results = [];
  const presentationResults = [];
  const p95 = (samples: number[]) =>
    [...samples].sort((a, b) => a - b)[Math.ceil(samples.length * 0.95) - 1];
  for (const [mode, label] of [
    ['move', '移动'],
    ['rotate', '旋转'],
    ['scale', '缩放'],
  ]) {
    await js(
      `[...document.querySelectorAll('.model-editor-toolbar button')].find(b=>b.textContent===${JSON.stringify(label)}).click()`,
    );
    await wait(
      `document.querySelector('[data-model-axis="x"]')?.getAttribute('aria-label')===${JSON.stringify(mode + ' X 轴')}`,
    );
    await js(`document.querySelector('[data-model-axis="x"]').focus()`);
    await frame();
    const handle = await js(`(() => {
      const circle=document.querySelector('[data-model-axis="x"] circle').getBoundingClientRect();
      const stage=document.querySelector('.model-preview-stage');
      const canvas=stage.querySelector('canvas');
      const original=WebGL2RenderingContext.prototype.drawArrays;
      const probe={pending:[],latencies:[],frames:[],events:0,queued:false,canvasSizeWrites:0,uniformLookups:0};
      const getUniform=WebGL2RenderingContext.prototype.getUniformLocation;
      WebGL2RenderingContext.prototype.getUniformLocation=function(...args){if(this.canvas===canvas)probe.uniformLookups++;return getUniform.apply(this,args)};
      for(const name of ['width','height']){
        const descriptor=Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype,name);
        Object.defineProperty(canvas,name,{configurable:true,get(){return descriptor.get.call(this)},set(value){probe.canvasSizeWrites++;descriptor.set.call(this,value)}});
      }
      const listener=e=>{if(e.buttons===1){probe.events++;probe.pending.push(performance.now());}};
      stage.addEventListener('pointermove',listener,true);
      WebGL2RenderingContext.prototype.drawArrays=function(...args){
        const value=original.apply(this,args);
        if(this.canvas===canvas && !probe.queued && probe.pending.length){probe.queued=true;queueMicrotask(()=>{
          const finish=performance.now();probe.frames.push(finish);for(const started of probe.pending.splice(0))probe.latencies.push(finish-started);probe.queued=false;
        });}return value;
      };
      window.__p36GroupPerformance=probe;
      window.__p36GroupPerformanceCleanup=()=>{stage.removeEventListener('pointermove',listener,true);WebGL2RenderingContext.prototype.drawArrays=original;WebGL2RenderingContext.prototype.getUniformLocation=getUniform;delete canvas.width;delete canvas.height;};
      const bounds=canvas.getBoundingClientRect();
      return {x:circle.x+circle.width/2,y:circle.y+circle.height/2,canvas:{x:Math.round(bounds.x),y:Math.round(bounds.y),width:Math.floor(bounds.width),height:Math.floor(bounds.height)}};
    })()`);
    const x = Math.round(handle.x),
      y = Math.round(handle.y);
    const before = await window.webContents.capturePage(handle.canvas);
    await contentTracing.startRecording({
      included_categories: [
        'benchmark',
        'cc',
        'viz',
        'gpu',
        'blink.user_timing',
        'disabled-by-default-devtools.timeline.frame',
      ],
      recording_mode: 'record-until-full',
    });
    try {
      await js(
        `performance.clearMarks('p36-group-start');performance.clearMarks('p36-group-end');performance.mark('p36-group-start')`,
      );
      window.webContents.sendInputEvent({
        type: 'mouseDown',
        button: 'left',
        clickCount: 1,
        x,
        y,
      });
      for (let index = 0; index < 60; index++) {
        window.webContents.sendInputEvent({
          type: 'mouseMove',
          button: 'left',
          modifiers: ['leftbuttondown'],
          x: x + Math.round(Math.sin((index + 1) / 15) * 18),
          y: y + Math.round(Math.cos((index + 1) / 15) * 12),
        });
        await new Promise((resolve) => setTimeout(resolve, 8));
      }
      await frame();
      await js(`performance.mark('p36-group-end')`);
      const after = await window.webContents.capturePage(handle.canvas);
      const raw = await js('window.__p36GroupPerformance');
      const intervals = raw.frames
        .slice(1)
        .map((value: number, index: number) => value - raw.frames[index]);
      const result = {
        mode,
        selectedParts: 250,
        events: raw.events,
        feedbackP95Ms: p95(raw.latencies),
        submittedFrames: raw.frames.length,
        submissionIntervalP95Ms: p95(intervals),
        presentationTimingStatus: 'see model-group-presentation.json',
        raw,
      };
      results.push(result);
      writeFileSync(
        join(evidence, `model-group-performance-${mode}.json`),
        JSON.stringify(result, null, 2),
      );
      writeFileSync(
        join(evidence, `model-group-performance-${mode}.png`),
        after.toPNG(),
      );
      assert.notDeepEqual(
        before.toPNG(),
        after.toPNG(),
        'Group gesture must change the viewport',
      );
      assert(
        raw.events >= 30 && raw.latencies.length === raw.events,
        'Every native gesture event reaches rendering',
      );
      assert(raw.frames.length >= 20, 'Enough actual renderer submissions');
      assert.equal(
        raw.canvasSizeWrites,
        0,
        'A stable viewport must not reset its drawing buffer during a gesture',
      );
      assert.equal(
        raw.uniformLookups,
        0,
        'Linked shader locations are cached before the gesture',
      );
      assert(
        result.feedbackP95Ms <= 100,
        `${mode}: input/submission P95 ${result.feedbackP95Ms}ms`,
      );
      assert(
        result.submissionIntervalP95Ms <= 33,
        `${mode}: submission interval P95 ${result.submissionIntervalP95Ms}ms`,
      );
    } finally {
      await contentTracing.stopRecording(
        join(evidence, `model-group-trace-${mode}.json`),
      );
      window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
      window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
      window.webContents.sendInputEvent({
        type: 'mouseUp',
        button: 'left',
        clickCount: 1,
        x,
        y,
      });
      await js('window.__p36GroupPerformanceCleanup?.()');
      await frame();
    }
    const trace = JSON.parse(
      readFileSync(join(evidence, `model-group-trace-${mode}.json`), 'utf8'),
    );
    const presentation = summarizeModelFrameTrace(
      trace.traceEvents,
      window.webContents.getOSProcessId(),
    );
    presentationResults.push({ mode, ...presentation });
    writeFileSync(
      join(evidence, 'model-group-presentation.json'),
      JSON.stringify(presentationResults, null, 2),
    );
    assert(
      presentation.draw.intervalP95Ms <= 33,
      `${mode}: renderer draw P95 ${presentation.draw.intervalP95Ms}ms`,
    );
    assert(
      presentation.display.intervalP95Ms <= 33,
      `${mode}: displayed frame P95 ${presentation.display.intervalP95Ms}ms`,
    );
    assert.equal(
      await js(
        `document.querySelector('.model-editor-toolbar').textContent.includes('源文件已保存')`,
      ),
      true,
      'Cancelled performance gesture must not write source',
    );
  }
  const report = {
    scope:
      'Renderer input to WebGL submission plus bounded Chromium DrawFrame and Display::FrameDisplayed intervals; excludes physical input/display latency. FrameSubscriber is capped at 30fps and is not used for the 33ms target.',
    machine: {
      cpu: cpus()[0]?.model,
      logicalProcessors: cpus().length,
      memoryBytes: totalmem(),
      electron: process.versions.electron,
      chrome: process.versions.chrome,
    },
    results,
    presentationResults,
  };
  writeFileSync(
    join(evidence, 'model-group-performance.json'),
    JSON.stringify(report, null, 2),
  );
  return report;
}
