import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import type { CodexStudioState } from './codex-process-manager.ts';
import { ProjectError } from '../contracts/project.ts';

/** Real renderer/preload/IPC envelope; isolated response fixture, never an owner account. */
export async function verifyGoalStopButton(
  window: BrowserWindow,
  base: CodexStudioState,
  publish: (state: CodexStudioState) => Promise<void>,
  install: (operation: () => Promise<CodexStudioState>) => () => void,
  evidence: string,
) {
  let calls = 0;
  let reject!: (error: Error) => void;
  let resolve!: (state: CodexStudioState) => void;
  const restore = install(() => {
    calls++;
    return new Promise<CodexStudioState>((yes, no) => {
      resolve = yes;
      reject = no;
    });
  });
  const check = async (expression: string) => {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await window.webContents.executeJavaScript(expression)) return;
      await new Promise((done) => setTimeout(done, 25));
    }
    assert.fail(`Goal stop interaction not observed: ${expression}`);
  };
  const selector = '[data-copilot-stop-goal]';
  const waitCalls = async (expected: number) => {
    for (let attempt = 0; calls < expected && attempt < 100; attempt++)
      await new Promise((done) => setTimeout(done, 25));
    assert.equal(calls, expected);
  };
  try {
    await publish({
      ...base,
      goal: { ...base.goal!, status: 'active' },
      completionRun: { ...base.completionRun!, status: 'running' },
    });
    await window.webContents.executeJavaScript(
      `(() => { const button = document.querySelector('${selector}'); button.click(); button.click(); })()`,
    );
    await check(`document.querySelector('${selector}')?.disabled === true`);
    await waitCalls(1);
    await publish({
      ...base,
      goal: { ...base.goal!, status: 'paused' },
      completionRun: { ...base.completionRun!, status: 'stopping' },
    });
    await check(
      `document.querySelector('.copilot-progress-summary')?.textContent.includes('正在停止')`,
    );
    assert.equal(
      await window.webContents.executeJavaScript(
        `Array.from(document.querySelectorAll('.copilot-progress-actions button')).some(button => button.textContent.trim() === '继续')`,
      ),
      false,
    );
    reject(
      new ProjectError('MODEL_GOAL_STOP_PENDING', 'fixture-stop-ack-pending'),
    );
    await check(
      `document.querySelector('${selector}')?.disabled === false && document.body.textContent.includes('fixture-stop-ack-pending')`,
    );
    await check(
      `document.querySelector('${selector}')?.textContent.includes('重试停止确认')`,
    );
    const feedback = await window.webContents.executeJavaScript(`(() => {
      const element = document.querySelector('.copilot-progress-feedback');
      const panel = document.querySelector('.copilot-content').getBoundingClientRect();
      const rect = element.getBoundingClientRect();
      return { visible: rect.height > 0, contained: rect.left >= panel.left && rect.right <= panel.right,
        font: parseFloat(getComputedStyle(element).fontSize), alert: !!element.querySelector('[role="alert"]') };
    })()`);
    assert(
      feedback.visible &&
        feedback.contained &&
        feedback.alert &&
        feedback.font <= 12,
    );
    writeFileSync(
      join(evidence, 'stop-failure.png'),
      (await window.webContents.capturePage()).toPNG(),
    );
    await window.webContents.executeJavaScript(
      `document.querySelector('${selector}').click()`,
    );
    await check(`document.querySelector('${selector}')?.disabled === true`);
    await waitCalls(2);
    resolve(base);
    await check(`document.querySelector('${selector}')?.disabled === false`);
    await publish({
      ...base,
      goal: { ...base.goal!, status: 'paused' },
      completionRun: { ...base.completionRun!, status: 'stopped' },
    });
    await check(`!document.querySelector('${selector}')`);
    return {
      actualRendererAndIpc: true,
      doubleClickSingleFlight: true,
      failureVisible: true,
      retryAcknowledged: true,
      responseFixture: true,
      providerCalls: 0,
    };
  } finally {
    restore();
  }
}
