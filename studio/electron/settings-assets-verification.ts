import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { BrowserWindow } from 'electron';

/** Isolated Studio UI and actual local settings IPC. No provider execution. */
export async function verifySettingsAssetsPanels(
  window: BrowserWindow,
  output: string,
) {
  const evaluate = <T>(source: string): Promise<T> =>
    window.webContents.executeJavaScript(source);
  const wait = async (source: string, message: string) => {
    const deadline = Date.now() + 15000;
    while (!(await evaluate<boolean>(source))) {
      assert(Date.now() < deadline, message);
      await delay(30);
    }
  };
  await evaluate(
    `document.querySelector('.activity-bar [aria-label="设置"]').click()`,
  );
  await wait(
    `!!document.querySelector('.settings-nav')`,
    'Settings navigation missing',
  );
  await evaluate(`document.querySelector('.settings-nav button').click()`);
  await wait(
    `document.querySelector('.settings-editor h2')?.textContent === 'Studio 设置'`,
    'Settings panel did not mount',
  );
  await evaluate(`(() => {
    const label = [...document.querySelectorAll('.settings-editor label')].find(x => x.textContent.includes('自动保存'));
    const select = label.querySelector('select');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, 'focus');
    select.dispatchEvent(new Event('change', {bubbles:true}));
  })()`);
  await wait(
    `window.aiGameStudio.settings.get('studio').then(r => r.ok && r.value.values.autosave === 'focus')`,
    'Settings panel did not persist autosave through host',
  );
  for (const label of ['项目设置', 'Agent 设置', 'AI 工具', 'Studio 设置']) {
    await evaluate(
      `Array.from(document.querySelectorAll('.settings-nav button')).find(x => x.textContent === ${JSON.stringify(label)}).click()`,
    );
    await wait(
      `document.querySelector('.settings-editor h2')?.textContent === ${JSON.stringify(label)}`,
      `Scope did not render: ${label}`,
    );
    if (label === 'AI 工具') {
      await wait(
        `document.querySelectorAll('.generation-tool-row').length === 6`,
        'Six generation routes missing',
      );
      writeFileSync(
        join(output, 'settings-assets-settings.png'),
        (await window.webContents.capturePage()).toPNG(),
      );
    }
  }
  await wait(
    `Array.from(document.querySelectorAll('.settings-editor label')).find(x => x.textContent.includes('自动保存'))?.querySelector('select')?.value === 'focus'`,
    'Scope re-entry lost saved preference',
  );
  await evaluate(
    `document.querySelector('.activity-bar [aria-label="资源"]').click()`,
  );
  await wait(
    `!!document.querySelector('.asset-workflow .asset-generation-form')`,
    'Asset panel did not mount',
  );
  await wait(
    `!!document.querySelector('.asset-workflow textarea')`,
    'Asset prompt missing',
  );
  await evaluate(
    `(() => { const textarea = document.querySelector('.asset-workflow textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(textarea, 'R9 local draft, do not submit'); textarea.dispatchEvent(new Event('input', {bubbles:true})); })()`,
  );
  await evaluate(
    `document.querySelector('.activity-bar [aria-label="资源管理器"]').click()`,
  );
  await wait(
    `!document.querySelector('.asset-workflow')`,
    'Asset panel did not unmount',
  );
  await evaluate(
    `document.querySelector('.activity-bar [aria-label="资源"]').click()`,
  );
  await wait(
    `document.querySelector('.asset-workflow textarea')?.value === 'R9 local draft, do not submit'`,
    'Asset draft lost on panel re-entry',
  );
  writeFileSync(
    join(output, 'settings-assets-panel.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  // Exercise the actual local generator and single import confirmation, never remote providers.
  await wait(
    `document.querySelector('.asset-generation-form select')?.value === 'local-placeholder'`,
    'Local test provider not selected',
  );
  await evaluate(
    `Array.from(document.querySelectorAll('.asset-generation-form button')).find(x => x.textContent.includes('创建生成任务')).click()`,
  );
  await wait(
    `window.aiGameStudio.workspace.assetJobs.list().then(r => r.ok && r.value.length === 1)`,
    'Asset submit did not reach the broker',
  );
  await evaluate(
    `Array.from(document.querySelectorAll('.asset-job-browser button')).find(x => x.textContent.includes('全部')).click()`,
  );
  await wait(
    `!!document.querySelector('.asset-job-card[data-status="queued"]')`,
    'Queued asset not displayed',
  );
  await evaluate(
    `Array.from(document.querySelectorAll('.asset-job-card button')).find(x => x.textContent.includes('运行生成')).click()`,
  );
  await wait(
    `!!document.querySelector('.asset-job-card[data-status="awaitingReview"]')`,
    'Local generation did not produce reviewable candidates',
  );
  await wait(
    `!!document.querySelector('.asset-job-card img[src^="data:"]')`,
    'Candidate preview missing',
  );
  await evaluate(
    `document.querySelector('.asset-job-card [data-action="open-candidate-review"]').click()`,
  );
  await wait(
    `!!document.querySelector('.asset-candidate-review .asset-import-scope li[data-import-action]') && document.querySelector('.asset-candidate-review [data-action="confirm-candidate-import"]')?.disabled === false`,
    'Exact import scope and confirmation did not become ready',
  );
  await evaluate(
    `document.querySelector('.asset-candidate-review [data-action="confirm-candidate-import"]').click()`,
  );
  await wait(
    `window.aiGameStudio.workspace.assetJobs.list().then(r => r.ok && r.value[0]?.status === 'imported')`,
    'Single confirmation did not apply the candidate import',
  );
  const imported = await evaluate<{
    ok: boolean;
    stage: string;
    detail?: unknown;
  }>(`(async () => {
    const api = window.aiGameStudio.workspace;
    const jobs = await api.assetJobs.list();
    if (!jobs.ok) return {ok:false,stage:'jobs',detail:jobs};
    const job = jobs.value[0];
    const changes = await api.changeSets.list();
    if (!changes.ok) return {ok:false,stage:'changes',detail:changes};
    const change = changes.value.find(x => x.id === job.importChangeSetId);
    if (!change) return {ok:false,stage:'proposal-missing'};
    if (change.status !== 'applied' || !change.approval) return {ok:false,stage:'transaction-not-applied',detail:change};
    const final = await api.assetJobs.list();
    return {ok:final.ok && final.value[0].status === 'imported',stage:'imported',detail:final};
  })()`);
  assert(imported.ok, JSON.stringify(imported));
  await evaluate(
    `document.querySelector('.asset-candidate-review [data-action="close-candidate-review"]').click()`,
  );
  await wait(
    `!!document.querySelector('.asset-job-card[data-status="imported"]')`,
    'Imported state did not reach the asset panel',
  );
  writeFileSync(
    join(output, 'asset-import-result.json'),
    JSON.stringify(
      {
        passed: true,
        stage: imported.stage,
        approvalSurface: 'single native candidate dialog confirmation',
        generator: 'local-placeholder',
      },
      null,
      2,
    ),
  );
  writeFileSync(
    join(output, 'settings-assets-result.json'),
    JSON.stringify(
      {
        passed: true,
        assertions: [
          'settings-panel-mount',
          'actual-settings-write',
          'four-settings-scopes',
          'six-generation-routes',
          'settings-reentry',
          'asset-panel-mount',
          'asset-draft-reentry',
          'asset-submit-and-local-generation',
          'candidate-preview-and-complete-import-scope',
          'single-ui-confirmation-retains-approved-applied-changeset',
        ],
        limitation:
          'Local test provider only; ordinary candidate dialog and actual native IPC, no remote generation',
      },
      null,
      2,
    ),
  );
}
