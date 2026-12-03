import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import type { CodexStudioState } from './codex-process-manager.ts';
import { ProjectError } from '../contracts/project.ts';

export async function verifyGoalResumeButton(
  window: BrowserWindow,
  base: CodexStudioState,
  publish: (state: CodexStudioState) => Promise<void>,
  install: (operation: () => Promise<CodexStudioState>) => () => void,
  evidence: string,
) {
  let calls = 0;
  let resolve!: (state: CodexStudioState) => void;
  let reject!: (error: Error) => void;
  const restore = install(() => {
    calls++;
    return new Promise((yes, no) => {
      resolve = yes;
      reject = no;
    });
  });
  const evaluate = (code: string) => window.webContents.executeJavaScript(code);
  const check = async (code: string) => {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await evaluate(code)) return;
      await new Promise((done) => setTimeout(done, 25));
    }
    assert.fail(`Goal resume UI not observed: ${code}`);
  };
  const selector = '[data-copilot-resume-goal]';
  const idle: CodexStudioState = {
    ...base,
    goal: { ...base.goal!, status: 'paused' },
    completionRun: null,
    activeTurn: null,
  };
  try {
    await publish(idle);
    await evaluate(
      `document.querySelector('${selector}').click(); document.querySelector('${selector}').click()`,
    );
    await check(
      `document.querySelector('${selector}').disabled && document.querySelector('${selector}').getAttribute('aria-busy') === 'true'`,
    );
    assert.equal(calls, 1);
    await publish({
      ...idle,
      status: 'recovering',
      modelCatalog: {
        ...idle.modelCatalog!,
        epoch: (idle.modelCatalog?.epoch ?? 0) + 1,
      },
    });
    await check(
      `document.querySelector('${selector}').disabled && document.querySelector('${selector}').getAttribute('aria-busy') === 'true'`,
    );
    await publish({
      ...idle,
      modelCatalog: {
        ...idle.modelCatalog!,
        epoch: (idle.modelCatalog?.epoch ?? 0) + 1,
      },
    });
    await check(
      `document.querySelector('${selector}').getAttribute('aria-busy') === 'true'`,
    );
    reject(
      new ProjectError('GOAL_RESUME_FIXTURE', 'fixture activation unavailable'),
    );
    await check(
      `document.querySelector('.copilot-progress-feedback [role="alert"]')?.textContent.includes('Goal 尚未确认恢复')`,
    );
    const feedback = await evaluate(`(() => {
      const element = document.querySelector('.copilot-progress-feedback');
      const rect = element.getBoundingClientRect();
      const panel = document.querySelector('.copilot-content').getBoundingClientRect();
      return { font: parseFloat(getComputedStyle(element).fontSize), contained: rect.left >= panel.left && rect.right <= panel.right, visible: rect.height > 0 };
    })()`);
    assert(feedback.font <= 12 && feedback.contained && feedback.visible);
    await publish({
      ...idle,
      activeTurn: { ...base.activeTurn!, status: 'inProgress' },
    });
    await check(
      `document.querySelector('${selector}').disabled && document.querySelector('${selector}').textContent.includes('等待当前轮次')`,
    );
    await publish(idle);
    await evaluate(`document.querySelector('${selector}').click()`);
    await check(
      `document.querySelector('${selector}').getAttribute('aria-busy') === 'true'`,
    );
    assert.equal(calls, 2);
    resolve(idle);
    await check(
      `!document.querySelector('${selector}').disabled && !document.querySelector('.copilot-progress-feedback [role="alert"]')`,
    );
    await evaluate(`document.querySelector('${selector}').click()`);
    await check(
      `document.querySelector('${selector}').getAttribute('aria-busy') === 'true'`,
    );
    await publish({
      ...idle,
      goal: {
        ...idle.goal!,
        createdAt: idle.goal!.createdAt + 1,
        objective: 'replacement fixture goal',
      },
    });
    reject(new ProjectError('OLD_GOAL_ERROR', 'late old Goal error'));
    await new Promise((done) => setTimeout(done, 100));
    assert.equal(
      await evaluate(
        `document.body.textContent.includes('late old Goal error')`,
      ),
      false,
    );
    assert.equal(
      await evaluate(`document.querySelector('${selector}').disabled`),
      false,
    );
    const result = {
      passed: true,
      doubleClickSingleFlight: true,
      reconnectCatalogEpochPreservesPending: true,
      failureVisible: true,
      runningTurnBlocksRetry: true,
      retryClearsError: true,
      oldGoalResponseIsolated: true,
      feedback,
      providerCalls: 0,
      responseFixture: true,
    };
    writeFileSync(
      join(evidence, 'goal-resume.json'),
      JSON.stringify(result, null, 2),
    );
    return result;
  } finally {
    restore();
  }
}
