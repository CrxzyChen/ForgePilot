import { app, BrowserWindow } from 'electron';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
const output = process.argv[2];
app.setPath('userData', join(output, 'profile'));
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
void app.whenReady().then(async () => {
  const window = new BrowserWindow({
    width: 1050,
    height: 950,
    show: false,
    focusable: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  const evaluate = (source) => window.webContents.executeJavaScript(source);
  const until = async (source) => {
    for (let i = 0; i < 200; i++) {
      if (await evaluate(source)) return;
      await delay(30);
    }
    throw new Error('Timeout: ' + source);
  };
  const click = async (selector) => {
    await until(`!!document.querySelector(${JSON.stringify(selector)})`);
    await evaluate(
      `document.querySelector(${JSON.stringify(selector)}).click()`,
    );
  };
  const change = (selector, value) =>
    evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    const prototype = element.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLTextAreaElement.prototype;
    Object.getOwnPropertyDescriptor(prototype,'value').set.call(element,${JSON.stringify(value)});
    element.dispatchEvent(new Event(element.tagName === 'SELECT' ? 'change' : 'input',{bubbles:true}));
  })()`);
  const count = (name) =>
    until(
      `r9CopilotFixture.calls.some(call=>call.name===${JSON.stringify(name)})`,
    );
  try {
    await window.loadFile(join(output, 'dist/index.html'));
    window.showInactive();
    await until(`!!document.querySelector('.copilot-composer textarea')`);
    await change('[aria-label="Copilot 模型"]', 'fixture-b');
    await count('setModel');
    await change('[aria-label="Copilot 推理强度"]', 'high');
    await count('setReasoningEffort');
    await change('[aria-label="Codex 权限"]', 'auto-review');
    await count('setPermission');
    await change('.copilot-composer textarea', 'original request');
    await until(`!document.querySelector('.composer-submit').disabled`);
    await click('.composer-submit');
    await count('startTurn');
    await change('.copilot-composer textarea', 'new draft during send');
    await evaluate('r9CopilotFixture.releaseSend()');
    await until(
      `document.querySelector('.copilot-composer textarea').value==='new draft during send'`,
    );
    await click('.composer-submit');
    await count('interruptTurn');
    await until(`!!document.querySelector('.copilot-retry')`);
    await click('.copilot-retry');
    await count('retryTurn');
    await click('.composer-submit');
    await evaluate('r9CopilotFixture.goal()');
    await click('[data-copilot-stop-goal]');
    await count('stopGoal');
    await click('[data-copilot-resume-goal]');
    await count('setGoalStatus');
    await click('[data-copilot-stop-goal]');
    await until(`!!document.querySelector('[data-copilot-resume-goal]')`);
    await evaluate(
      `Array.from(document.querySelectorAll('.copilot-progress-card button, .copilot-content button')).find(button=>button.textContent.trim()==='移除').click()`,
    );
    await count('clearGoal');
    await evaluate('r9CopilotFixture.approvals()');
    await until(`document.querySelectorAll('[data-approval-id]').length===2`);
    assert.equal(
      await evaluate(
        `Array.from(document.querySelector('[data-approval-id$=":deny"]').querySelectorAll('button')).find(button=>button.textContent==='批准').disabled`,
      ),
      true,
    );
    await evaluate(
      `Array.from(document.querySelector('[data-approval-id$=":allow"]').querySelectorAll('button')).find(button=>button.textContent==='批准').click()`,
    );
    await until(`document.querySelectorAll('[data-approval-id]').length===1`);
    await evaluate(
      `Array.from(document.querySelector('[data-approval-id$=":deny"]').querySelectorAll('button')).find(button=>button.textContent==='拒绝').click()`,
    );
    await until(
      `document.querySelectorAll('[data-approval-id]').length===0 && document.querySelectorAll('.copilot-approval-receipt').length===2`,
    );
    await click('.copilot-history-more');
    await count('loadOlderHistory');
    await until(
      `document.querySelector('.copilot-content').textContent.includes('older fixture history')`,
    );
    await change('[aria-label="Codex 项目对话"]', 'thread-two');
    await count('selectConversation');
    await until(
      `document.querySelector('[aria-label="Codex 项目对话"]').value==='thread-two'`,
    );
    assert.equal(
      await evaluate(
        `document.querySelectorAll('.copilot-approval-receipt').length`,
      ),
      0,
    );
    await click('[title="新建项目对话"]');
    await count('createConversation');
    await until(
      `document.querySelector('[aria-label="Codex 项目对话"]').value==='thread-three'`,
    );
    await evaluate('r9CopilotFixture.failSend()');
    await change('.copilot-composer textarea', 'failed draft');
    await click('.composer-submit');
    await until(
      `document.querySelector('.copilot-send-error')?.textContent.includes('local fixture send failure')`,
    );
    assert.equal(
      await evaluate(
        `document.querySelector('.copilot-composer textarea').value`,
      ),
      'failed draft',
    );
    const calls = await evaluate('r9CopilotFixture.calls');
    for (const call of calls) {
      if (call.name === 'openPermissions') continue;
      const binding = call.args.at(-1);
      assert.equal(binding.projectRoot, 'C:/r9/copilot-fixture', call.name);
      assert(
        ['thread-one', 'thread-two', 'thread-three'].includes(binding.threadId),
        call.name,
      );
    }
    assert.equal(calls.filter((call) => call.name === 'startTurn').length, 2);
    await evaluate(
      'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',
    );
    await delay(150);
    writeFileSync(
      join(output, 'copilot-panel.png'),
      (await window.webContents.capturePage()).toPNG(),
    );
    await evaluate(`r9CopilotFixture.switchProject('C:/r9/project-b')`);
    await until(
      `document.querySelector('.copilot-composer textarea')?.value==='' && r9CopilotFixture.listeners()===1`,
    );
    await change('.copilot-composer textarea', 'project B request');
    await until(`!document.querySelector('.composer-submit').disabled`);
    await click('.composer-submit');
    await until(
      `r9CopilotFixture.calls.filter(c=>c.name==='startTurn').length===3`,
    );
    const switchedSend = await evaluate(
      `r9CopilotFixture.calls.filter(c=>c.name==='startTurn').at(-1)`,
    );
    assert.equal(switchedSend.args.at(-1).projectRoot, 'C:/r9/project-b');
    await evaluate(`r9CopilotFixture.switchProject('C:/r9/project-c')`);
    await until(
      `document.querySelector('.copilot-composer textarea')?.value==='' && r9CopilotFixture.listeners()===1`,
    );
    await change('.copilot-composer textarea', 'project C draft');
    await evaluate(
      'r9CopilotFixture.lateOldState();r9CopilotFixture.releaseSend()',
    );
    await delay(100);
    assert.equal(
      await evaluate(
        `document.querySelector('.copilot-composer textarea').value`,
      ),
      'project C draft',
    );
    assert.equal(
      await evaluate(`document.querySelector('.composer-submit').disabled`),
      false,
    );
    await evaluate(`r9CopilotFixture.switchProject('C:/r9/copilot-fixture')`);
    await until(
      `document.querySelector('.copilot-composer textarea')?.value==='' && r9CopilotFixture.listeners()===1`,
    );
    await evaluate('r9CopilotFixture.unmount()');
    await until(
      `r9CopilotFixture.listeners()===0 && !document.querySelector('.copilot-content')`,
    );
    writeFileSync(
      join(output, 'ui-result.json'),
      JSON.stringify(
        {
          passed: true,
          calls,
          projectSwitchSend: switchedSend,
          assertions: [
            'shared-model-and-permission-binding',
            'send-preserves-new-draft',
            'stop-retry',
            'goal-stop-resume-clear',
            'approval-policy-and-receipts',
            'history',
            'conversation-switch-and-create',
            'failed-send-preserves-draft',
            'subscription-release',
            'project-switch-discards-old-draft',
            'new-project-send-binding',
            'late-old-project-state-and-send-ignored',
            'project-reopen-starts-fresh-UI-session',
          ],
          environment:
            'Actual React CopilotPanel/CopilotSession in Electron; local AI transport fixture, no real login/network.',
        },
        null,
        2,
      ),
    );
    window.destroy();
    app.quit();
  } catch (error) {
    writeFileSync(
      join(output, 'failure.txt'),
      await evaluate('document.body.innerText'),
    );
    writeFileSync(
      join(output, 'failure.png'),
      (await window.webContents.capturePage()).toPNG(),
    );
    console.error(error);
    window.destroy();
    app.exit(1);
  }
});
