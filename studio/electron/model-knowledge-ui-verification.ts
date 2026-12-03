import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';

export async function verifyModelKnowledgeUi(
  window: BrowserWindow,
  evidence: string,
) {
  const js = (code: string) => window.webContents.executeJavaScript(code);
  const wait = async (expression: string) => {
    const deadline = Date.now() + 10000;
    while (!(await js(expression))) {
      if (Date.now() > deadline)
        throw new Error(`Knowledge UI timed out: ${expression}`);
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
  };
  await js(
    `[...document.querySelectorAll('.activity-bar button')].find(b=>b.title.includes('设置')).click()`,
  );
  await wait(`!!document.querySelector('.settings-nav')`);
  await js(
    `[...document.querySelectorAll('.settings-nav button')].find(b=>b.textContent.includes('AI 工具')).click()`,
  );
  await wait(`!!document.querySelector('[data-model-knowledge-preview]')`);
  await js(
    `document.querySelector('[data-model-knowledge-preview]').scrollIntoView({block:'center',inline:'nearest'})`,
  );
  await js(`document.querySelector('[data-model-knowledge-preview]').click()`);
  await wait(`document.querySelectorAll('[data-knowledge-path]').length === 6`);
  const metrics = await js(
    `(() => { const panel=document.querySelector('.model-knowledge-settings'); const button=panel.querySelector('button'); const rows=[...panel.querySelectorAll('[data-knowledge-path]')]; button.focus(); return { font:parseFloat(getComputedStyle(button).fontSize),focused:document.activeElement===button, overflow:panel.scrollWidth > panel.clientWidth + 1, rows:rows.map(r=>({path:r.dataset.knowledgePath,status:r.dataset.knowledgeStatus})) }; })()`,
  );
  const visibility = await js(
    `(() => { const button=document.querySelector('[data-model-knowledge-propose]');button.scrollIntoView({block:'center',inline:'nearest'});const host=document.querySelector('.settings-editor');host.scrollLeft=0; const b=button.getBoundingClientRect(),h=host.getBoundingClientRect();return {visible:b.left>=h.left&&b.right<=h.right&&b.top>=h.top&&b.bottom<=h.bottom, hostOverflow:host.scrollWidth>host.clientWidth+1};})()`,
  );
  assert(
    visibility.visible,
    'Knowledge proposal control must be inside the visible settings pane',
  );
  assert.equal(
    visibility.hostOverflow,
    false,
    'Settings must adapt to the actual document pane width',
  );
  assert(metrics.font <= 12 && metrics.font >= 9);
  assert(metrics.focused);
  assert.equal(metrics.overflow, false);
  assert(
    metrics.rows.some((row: { status: string }) => row.status === 'missing'),
  );
  writeFileSync(
    join(evidence, 'knowledge-preview.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  let before = await js(`window.aiGameStudio.workspace.readText('AGENTS.md')`);
  const edit = await js(
    `window.aiGameStudio.workspace.execute('project.file.write', ${JSON.stringify({ path: 'AGENTS.md', baseHash: before.value.hash, content: before.value.source + '\nHuman edit after knowledge preview\n' })})`,
  );
  assert.equal(edit.ok, true);
  await js(`document.querySelector('[data-model-knowledge-propose]').click()`);
  await wait(`!!document.querySelector('.model-knowledge-error')`);
  assert.equal(
    (await js(`window.aiGameStudio.workspace.changeSets.list()`)).value.length,
    0,
  );
  await js(`document.querySelector('[data-model-knowledge-preview]').click()`);
  await wait(`document.querySelectorAll('[data-knowledge-path]').length === 6`);
  before = await js(`window.aiGameStudio.workspace.readText('AGENTS.md')`);
  await js(`document.querySelector('[data-model-knowledge-propose]').click()`);
  await wait(`!!document.querySelector('.changeset-card')`);
  const proposal = await js(`window.aiGameStudio.workspace.changeSets.list()`);
  assert.equal(proposal.ok, true);
  const change = proposal.value.find(
    (item: { operations: { command: string }[] }) =>
      item.operations.some(
        (op) => op.command === 'project.model_knowledge.install',
      ),
  );
  assert(change);
  assert.equal(change.status, 'awaitingApproval');
  assert(
    change.files.some(
      (file: { path: string }) => file.path === 'models/AGENTS.md',
    ),
  );
  const after = await js(`window.aiGameStudio.workspace.readText('AGENTS.md')`);
  assert.deepEqual(after, before);
  const absent = await js(
    `window.aiGameStudio.workspace.readText('models/AGENTS.md')`,
  );
  assert.equal(absent.ok, false, 'Proposal must not install files');
  writeFileSync(
    join(evidence, 'knowledge-proposal.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  return {
    metrics,
    visibility,
    stalePreviewRecovery: true,
    preview: true,
    proposed: true,
    proposalReadOnly: true,
    providerCalls: 0,
    independentHuman: false,
  };
}
