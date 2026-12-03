import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { contentTracing, type BrowserWindow } from 'electron';
import { summarizeModelFrameTrace } from './model-frame-trace.ts';

export async function verifyModelBoxPerformance(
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
      if (Date.now() >= deadline) {
        const state = await js(`({
          run:window.__p36BoxRun,
          selected:document.querySelectorAll('.model-part-row[aria-selected="true"]').length,
          rectangle:!!document.querySelector('.model-selection-box'),
          events:window.__p36BoxEvents,
          active:document.activeElement?.getAttribute('aria-label'),
          visibility:document.visibilityState
        })`);
        writeFileSync(
          join(evidence, 'model-box-failure.json'),
          JSON.stringify(state, null, 2),
        );
        writeFileSync(
          join(evidence, 'model-box-failure.png'),
          (await window.webContents.capturePage()).toPNG(),
        );
        assert.fail(`${expression}: ${JSON.stringify(state)}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  };
  await js(
    `[...document.querySelectorAll('.model-editor-toolbar button')].find(b=>b.textContent==='全部').click()`,
  );
  await frame();
  const bounds = await js(
    `(() => {const b=document.querySelector('.model-preview-stage canvas').getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height};})()`,
  );
  const start = { x: Math.round(bounds.x + 3), y: Math.round(bounds.y + 3) };
  const end = {
    x: Math.round(bounds.x + bounds.width - 3),
    y: Math.round(bounds.y + bounds.height - 3),
  };
  const samples: number[] = [];
  let presentation: ReturnType<typeof summarizeModelFrameTrace> | null = null;
  for (let run = 0; run < 20; run++) {
    await js(`document.querySelector('.model-preview-stage canvas').focus()`);
    window.focus();
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    await wait(
      `document.querySelectorAll('.model-part-row[aria-selected="true"]').length===0`,
    );
    await frame();
    const target = await js(
      `(() => {const e=document.elementFromPoint(${start.x},${start.y});return {tag:e?.tagName,cls:e?.className};})()`,
    );
    assert.equal(
      target.tag,
      'CANVAS',
      `Box run ${run} start hit ${JSON.stringify(target)}`,
    );
    await js(`(() => {
      window.__p36BoxRun=${run};
      window.__p36BoxEvents=[];
      window.__p36BoxEventCleanup?.();
      const canvas=document.querySelector('.model-preview-stage canvas');
      const types=['pointerdown','pointerup','pointercancel','lostpointercapture'];
      const listener=e=>window.__p36BoxEvents.push({type:e.type,x:e.clientX,y:e.clientY,buttons:e.buttons,ctrl:e.ctrlKey});
      for(const type of types)canvas.addEventListener(type,listener,true);
      window.__p36BoxEventCleanup=()=>{for(const type of types)canvas.removeEventListener(type,listener,true)};
      window.__p36BoxReleaseLatency=null;
      document.querySelector('.model-preview-stage canvas').addEventListener('pointerup',()=>{
        const started=performance.now();
        const check=()=>{
          if(document.querySelectorAll('.model-part-row[aria-selected="true"]').length===250 && !document.querySelector('.model-selection-box'))
            requestAnimationFrame(()=>{window.__p36BoxReleaseLatency=performance.now()-started;});
          else requestAnimationFrame(check);
        };requestAnimationFrame(check);
      },{once:true,capture:true});
    })()`);
    if (run === 0) {
      await contentTracing.startRecording({
        included_categories: [
          'benchmark',
          'cc',
          'viz',
          'blink.user_timing',
          'disabled-by-default-devtools.timeline.frame',
        ],
        recording_mode: 'record-until-full',
      });
      await js(
        `performance.clearMarks('p36-group-start');performance.clearMarks('p36-group-end');performance.mark('p36-group-start')`,
      );
    }
    try {
      window.webContents.sendInputEvent({ type: 'mouseMove', ...start });
      await frame();
      window.webContents.sendInputEvent({
        type: 'mouseDown',
        button: 'left',
        clickCount: 1,
        modifiers: ['control'],
        ...start,
      });
      await frame();
      const moves = run === 0 ? 60 : 1;
      for (let index = 1; index <= moves; index++) {
        window.webContents.sendInputEvent({
          type: 'mouseMove',
          button: 'left',
          modifiers: ['control', 'leftbuttondown'],
          x: Math.round(start.x + ((end.x - start.x) * index) / moves),
          y: Math.round(start.y + ((end.y - start.y) * index) / moves),
        });
        if (run === 0) await new Promise((resolve) => setTimeout(resolve, 8));
      }
      await frame();
      assert.equal(
        await js(`!!document.querySelector('.model-selection-box')`),
        true,
        `Box run ${run} must show a drag rectangle`,
      );
      if (run === 0) await js(`performance.mark('p36-group-end')`);
    } finally {
      if (run === 0)
        await contentTracing.stopRecording(
          join(evidence, 'model-box-drag-trace.json'),
        );
    }
    window.webContents.sendInputEvent({
      type: 'mouseUp',
      button: 'left',
      clickCount: 1,
      modifiers: ['control'],
      ...end,
    });
    await wait(`typeof window.__p36BoxReleaseLatency==='number'`);
    samples.push(await js('window.__p36BoxReleaseLatency'));
    if (run === 0) {
      const trace = JSON.parse(
        readFileSync(join(evidence, 'model-box-drag-trace.json'), 'utf8'),
      );
      presentation = summarizeModelFrameTrace(
        trace.traceEvents,
        window.webContents.getOSProcessId(),
      );
    }
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const report = {
    parts: 250,
    triangles: 100000,
    runs: 20,
    releaseFeedbackP95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1],
    samples,
    presentation,
    scope:
      'Native pointer-up through 250 selected rows and next renderer frame; drag presentation from bounded Chromium trace',
  };
  writeFileSync(
    join(evidence, 'model-box-native-performance.json'),
    JSON.stringify(report, null, 2),
  );
  writeFileSync(
    join(evidence, 'model-box-native-performance.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  assert(
    report.releaseFeedbackP95Ms <= 100,
    `Box release P95 ${report.releaseFeedbackP95Ms}ms`,
  );
  assert(
    presentation &&
      presentation.draw.intervalP95Ms <= 33 &&
      presentation.display.intervalP95Ms <= 33,
    'Box drag must meet 33ms frame target',
  );
  assert.equal(
    await js(
      `document.querySelector('.model-editor-toolbar').textContent.includes('源文件已保存')`,
    ),
    true,
  );
  return report;
}
