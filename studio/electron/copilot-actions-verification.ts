import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { BrowserWindow } from 'electron';

/** Real preload/IPC dispatch; no account, network or sidecar is used. */
export async function verifyStaleCopilotActions(
  window: BrowserWindow,
  output: string,
) {
  const evaluate = <T>(source: string): Promise<T> =>
    window.webContents.executeJavaScript(source);
  await evaluate(
    `Array.from(document.querySelectorAll('[role="tab"]')).find(button=>button.textContent.includes('Copilot'))?.click()`,
  );
  const deadline = Date.now() + 15000;
  while (
    !(await evaluate<boolean>(
      `!!document.querySelector('.copilot-content .copilot-login')`,
    ))
  ) {
    assert(Date.now() < deadline, 'Extracted Copilot panel did not mount');
    await delay(30);
  }
  const results = await evaluate<
    { action: string; code: string | null }[]
  >(`(async()=>{
    const api=window.aiGameStudio.codex;
    const stale={projectRoot:'Z:/r9-unrelated-project',threadId:'stale-conversation'};
    const calls=[
      ['startTurn',()=>api.startTurn('agent','must not send',[],null,stale)],
      ['stopGoal',()=>api.stopGoal(stale)],
      ['resumeGoal',()=>api.setGoalStatus('active',stale)],
      ['clearGoal',()=>api.clearGoal(stale)],
      ['interruptTurn',()=>api.interruptTurn(stale)],
      ['retryTurn',()=>api.retryTurn(stale)],
      ['selectConversation',()=>api.selectConversation('target',stale)],
      ['createConversation',()=>api.createConversation(stale)],
      ['loadOlderHistory',()=>api.loadOlderHistory(stale)],
      ['decideApproval',()=>api.decideApproval('approval','accept',stale)],
      ['setModel',()=>api.setModel('must-not-select',stale)],
      ['setReasoningEffort',()=>api.setReasoningEffort('high',stale)],
      ['setPermission',()=>api.setPermission('full-access',stale)],
      ['missingBinding',()=>api.stopGoal()],
    ];
    const results=[];
    for(const [action,call] of calls){const result=await call();results.push({action,code:result.ok?null:result.error.code});}
    return results;
  })()`);
  for (const result of results)
    assert.equal(result.code, 'CODEX_CONVERSATION_STALE', result.action);
  writeFileSync(
    join(output, 'copilot.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  writeFileSync(
    join(output, 'copilot-actions-result.json'),
    JSON.stringify(
      {
        passed: true,
        results,
        limitation:
          'Unauthenticated panel and actual stale IPC rejection; authenticated UI action behavior still needs a local AI-port fixture.',
      },
      null,
      2,
    ),
  );
}
