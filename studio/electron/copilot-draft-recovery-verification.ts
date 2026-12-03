import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import type { CodexStudioState } from './codex-process-manager.ts';
import { ProjectError } from '../contracts/project.ts';

/** Workbench/preload/IPC recovery only. Capability rejection is a fixture, not a provider call. */
export async function verifyCopilotDraftRecovery(
  window: BrowserWindow,
  base: CodexStudioState,
  publish: (state: CodexStudioState) => Promise<void>,
  install: (
    operation: (
      mode: string,
      prompt: string,
      attachments: unknown[],
    ) => Promise<CodexStudioState>,
  ) => () => void,
  evidence: string,
) {
  const requests: Array<{ prompt: string; attachments: unknown[] }> = [];
  const idle = { ...base, goal: null, completionRun: null, activeTurn: null };
  const restore = install(async (_mode, prompt, attachments) => {
    requests.push({ prompt, attachments: structuredClone(attachments) });
    if (requests.length === 1)
      throw new ProjectError(
        'CODEX_INPUT_UNSUPPORTED',
        '当前 Codex 模型不支持 image 输入，请切换模型或移除不兼容附件。',
      );
    return idle;
  });
  const evaluate = (code: string) => window.webContents.executeJavaScript(code);
  const waitFor = async (code: string) => {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await evaluate(code)) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.fail(`Copilot draft recovery not observed: ${code}`);
  };
  try {
    await publish({
      ...idle,
      status: 'error',
      error:
        'MCP connection failed: token=fixture-private-value ' +
        'diagnostic '.repeat(600),
    });
    await waitFor(
      `document.querySelector('[data-copilot-connection-error][role="alert"]')?.textContent.includes('MCP connection failed')`,
    );
    const connectionError = await evaluate(`(() => {
      const element = document.querySelector('[data-copilot-connection-error]');
      const box = element.getBoundingClientRect();
      const composer = document.querySelector('.copilot-composer').getBoundingClientRect();
      const style = getComputedStyle(element);
      return { text: element.textContent, height: box.height, font: parseFloat(style.fontSize),
        contained: box.left >= composer.left && box.right <= composer.right + 1,
        overflow: style.overflowY };
    })()`);
    assert(!connectionError.text.includes('fixture-private-value'));
    assert(connectionError.text.includes('[redacted]'));
    assert(connectionError.contained);
    assert(connectionError.height <= 73);
    assert.equal(connectionError.font, 10);
    assert.equal(connectionError.overflow, 'auto');
    await publish(idle);
    await waitFor(`!document.querySelector('[data-copilot-connection-error]')`);
    await evaluate(`(() => {
      const input = document.querySelector('.copilot-composer textarea');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, 'fixture retained draft');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('button[title="附加当前上下文"]').click();
    })()`);
    await waitFor(
      `document.querySelector('.attachment-chips button') && document.querySelector('.copilot-composer textarea').value === 'fixture retained draft'`,
    );
    const chipsBefore = await evaluate(
      `Array.from(document.querySelectorAll('.attachment-chips button')).map(button => button.textContent)`,
    );
    const send = `document.querySelector('.copilot-composer button[aria-label="发送"]').click()`;
    await evaluate(send);
    await waitFor(
      `document.querySelector('.copilot-send-error[role="alert"]')?.textContent.includes('不支持 image')`,
    );
    assert.equal(
      await evaluate(
        `document.querySelector('.copilot-composer textarea').value`,
      ),
      'fixture retained draft',
    );
    assert.deepEqual(
      await evaluate(
        `Array.from(document.querySelectorAll('.attachment-chips button')).map(button => button.textContent)`,
      ),
      chipsBefore,
    );
    assert.equal(requests.length, 1);
    assert(requests[0]!.attachments.length > 0);
    await evaluate(send);
    await waitFor(
      `document.querySelector('.copilot-composer textarea').value === '' && !document.querySelector('.copilot-send-error')`,
    );
    assert.equal(requests.length, 2);
    assert.deepEqual(
      requests[1],
      requests[0],
      'retry preserves draft and attachment payload',
    );
    const result = {
      passed: true,
      rejectedDraftRetained: true,
      attachmentsRetained: true,
      retryPayloadIdentical: true,
      successfulSendClearsPrompt: true,
      connectionError,
      externalCalls: 0,
      capabilityRejection: 'IPC fixture; actual manager covered separately',
    };
    writeFileSync(
      join(evidence, 'copilot-draft-recovery.json'),
      JSON.stringify(result, null, 2),
    );
    return result;
  } finally {
    restore();
  }
}
