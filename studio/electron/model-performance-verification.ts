import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';

/** Native Electron input, instrumented renderer submission; NOT hardware presentation timing. */
export async function verifyModelPerformance(
  window: BrowserWindow,
  evidence: string,
) {
  const js = (code: string) => window.webContents.executeJavaScript(code);
  await js(
    `document.querySelector('.tree-row[title^="models/performance.model.json"]').click()`,
  );
  const deadline = Date.now() + 20_000;
  while (
    !(await js(
      `document.querySelector('.model-editor')?.dataset.modelTriangles === '100000' && document.querySelector('.model-editor')?.dataset.modelStatus === 'ready'`,
    ))
  ) {
    assert(Date.now() < deadline, 'Reference mesh must be ready');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  await js(
    'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
  );
  const bounds = await js(`(() => {
    const canvas = document.querySelector('.model-preview-stage canvas');
    const bounds = canvas.getBoundingClientRect();
    const original = WebGL2RenderingContext.prototype.drawArrays;
    const probe = {pending: [], latencies: [], frames: [], eventCount: 0, queued: false};
    const listener = event => {
      if (event.buttons !== 1) return;
      probe.eventCount++;
      probe.pending.push(performance.now());
    };
    canvas.addEventListener('pointermove', listener, true);
    WebGL2RenderingContext.prototype.drawArrays = function(...args) {
      const result = original.apply(this, args);
      if (this.canvas === canvas && !probe.queued && probe.pending.length) {
        probe.queued = true;
        // Microtask runs after the complete synchronous draw loop, not after its first mesh.
        queueMicrotask(() => {
          const finished = performance.now();
          probe.frames.push(finished);
          for (const started of probe.pending.splice(0)) probe.latencies.push(finished - started);
          probe.queued = false;
        });
      }
      return result;
    };
    window.__p36Performance = probe;
    window.__p36PerformanceCleanup = () => {
      canvas.removeEventListener('pointermove', listener, true);
      WebGL2RenderingContext.prototype.drawArrays = original;
    };
    return {x:bounds.x, y:bounds.y, width:bounds.width, height:bounds.height};
  })()`);
  const x = Math.round(bounds.x + bounds.width / 2);
  const y = Math.round(bounds.y + bounds.height / 2);
  window.focus();
  try {
    window.webContents.sendInputEvent({
      type: 'mouseDown',
      button: 'left',
      clickCount: 1,
      x,
      y,
    });
    for (let index = 0; index < 100; index++) {
      window.webContents.sendInputEvent({
        type: 'mouseMove',
        button: 'left',
        modifiers: ['leftbuttondown'],
        x: x + Math.round(Math.sin(index / 18) * 45),
        y: y + Math.round(Math.cos(index / 18) * 25),
      });
      await new Promise((resolve) => setTimeout(resolve, 8));
    }
    window.webContents.sendInputEvent({
      type: 'mouseUp',
      button: 'left',
      clickCount: 1,
      x,
      y,
    });
    await js(
      'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
    );
    const raw = await js('window.__p36Performance');
    const p95 = (values: number[]) =>
      [...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1];
    const intervals = raw.frames
      .slice(1)
      .map((value: number, index: number) => value - raw.frames[index]);
    const report = {
      scope:
        'Native orbit input handler to full WebGL command submission; excludes GPU/compositor/display latency',
      parts: 250,
      triangles: 100000,
      materials: 16,
      eventCount: raw.eventCount,
      frameCount: raw.frames.length,
      feedbackP95Ms: p95(raw.latencies),
      dragSubmissionIntervalP95Ms: p95(intervals),
      samples: raw,
    };
    writeFileSync(
      join(evidence, 'model-native-performance.json'),
      JSON.stringify(report, null, 2),
    );
    writeFileSync(
      join(evidence, 'model-performance.png'),
      (await window.webContents.capturePage()).toPNG(),
    );
    assert(
      raw.eventCount >= 40 && raw.frames.length >= 20,
      'Enough real input and render samples',
    );
    assert.equal(
      raw.latencies.length,
      raw.eventCount,
      'Every observed drag event reaches a submission',
    );
    assert(
      report.feedbackP95Ms <= 100,
      `Feedback P95 ${report.feedbackP95Ms}ms exceeds 100ms`,
    );
    assert(
      report.dragSubmissionIntervalP95Ms <= 33,
      `Drag submission interval P95 ${report.dragSubmissionIntervalP95Ms}ms exceeds 33ms`,
    );
    return report;
  } finally {
    window.webContents.sendInputEvent({
      type: 'mouseUp',
      button: 'left',
      clickCount: 1,
      x,
      y,
    });
    await js('window.__p36PerformanceCleanup?.()');
  }
}
