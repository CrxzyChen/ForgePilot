import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { BrowserWindow } from 'electron';

/** Real App project close/recent-open handlers and keyed Workbench sessions. */
export async function verifyProjectSwitch(
  window: BrowserWindow,
  output: string,
  ports: { approveProject(root: string): void },
) {
  const a = process.env.AIGAME_STUDIO_R9_GATE_PROJECT!;
  const b = join(output, 'switch-project');
  ports.approveProject(b);
  const evaluate = <T>(source: string): Promise<T> =>
    window.webContents.executeJavaScript(source);
  const wait = async (source: string, label: string) => {
    const deadline = Date.now() + 15000;
    while (!(await evaluate<boolean>(source))) {
      if (Date.now() > deadline) {
        writeFileSync(
          join(output, 'switch-failure.txt'),
          await evaluate<string>('document.body.innerText'),
        );
        throw new Error(label);
      }
      await delay(30);
    }
  };
  // Register both isolated projects in the host's recent list, then mount App
  // from its normal startup path. All measured switches below use real UI.
  for (const root of [b, a]) {
    assert(
      (await evaluate<{ ok: boolean }>('window.aiGameStudio.projects.close()'))
        .ok,
    );
    const result = await evaluate<{ ok: boolean }>(
      `window.aiGameStudio.projects.open(${JSON.stringify(root)})`,
    );
    assert(
      result.ok,
      `Register isolated project ${root}: ${JSON.stringify(result)}`,
    );
  }
  window.webContents.reload();
  await new Promise<void>((resolve) =>
    window.webContents.once('did-finish-load', () => resolve()),
  );
  await wait(
    `!!document.querySelector('.ide-shell-v2')`,
    'Workbench failed to remount',
  );
  assert(
    (
      await evaluate<{ ok: boolean }>(
        `window.aiGameStudio.settings.update('project',{r9Owner:'A'})`,
      )
    ).ok,
  );
  const showAssets = async () => {
    await evaluate(
      `document.querySelector('.activity-bar [aria-label="资源"]').click()`,
    );
    await wait(
      `!!document.querySelector('.asset-workflow textarea')`,
      'Asset panel missing',
    );
  };
  await showAssets();
  await evaluate(
    `(() => { const input=document.querySelector('.asset-workflow textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,'private draft A');input.dispatchEvent(new Event('input',{bubbles:true})); })()`,
  );
  const switchTo = async (root: string) => {
    await evaluate(
      `Array.from(document.querySelectorAll('.ide-shell-v2 button')).find(x=>x.textContent.trim()==='关闭项目').click()`,
    );
    await wait(
      `!!document.querySelector('.start-shell')`,
      'Project close did not unmount Workbench',
    );
    await evaluate(
      `Array.from(document.querySelectorAll('.start-shell nav button')).find(x=>x.textContent.includes('打开与最近项目')).click()`,
    );
    await wait(
      `Array.from(document.querySelectorAll('.recent-projects button')).some(x=>x.querySelector('small')?.textContent===${JSON.stringify(root)})`,
      'Recent project missing',
    );
    await evaluate(
      `Array.from(document.querySelectorAll('.recent-projects button')).find(x=>x.querySelector('small')?.textContent===${JSON.stringify(root)}).click()`,
    );
    await wait(
      `!!document.querySelector('.ide-shell-v2')`,
      'New Workbench missing',
    );
    await wait(
      `window.aiGameStudio.projects.current().then(r=>r.ok&&r.value?.root===${JSON.stringify(root)})`,
      'Wrong active project',
    );
  };
  await switchTo(b);
  await showAssets();
  await wait(
    `document.querySelector('.asset-workflow textarea')?.value===''`,
    'Asset draft leaked into B',
  );
  assert(
    await evaluate<boolean>(
      `window.aiGameStudio.workspace.assetJobs.list().then(r=>r.ok&&r.value.length===0)`,
    ),
    'A asset history leaked into B',
  );
  assert(
    await evaluate<boolean>(
      `window.aiGameStudio.settings.get('project').then(r=>r.ok&&r.value.values.r9Owner===undefined)`,
    ),
    'A project settings leaked into B',
  );
  assert(
    await evaluate<boolean>(
      `window.aiGameStudio.settings.get('studio').then(r=>r.ok&&r.value.values.autosave==='focus')`,
    ),
    'Global preference failed to persist',
  );
  assert(
    (
      await evaluate<{ ok: boolean }>(
        `window.aiGameStudio.settings.update('project',{r9Owner:'B'})`,
      )
    ).ok,
  );
  const showDocument = async (text: string) => {
    await evaluate(
      `document.querySelector('.activity-bar [aria-label="资源管理器"]').click()`,
    );
    await wait(
      `!!document.querySelector('.tree-row[title="r9-document.txt"]')`,
      'Project file missing',
    );
    await evaluate(
      `document.querySelector('.tree-row[title="r9-document.txt"]').click()`,
    );
    await wait(
      `document.querySelector('.source-editor .view-lines')?.textContent.replaceAll('\u00a0',' ').includes(${JSON.stringify(text)})`,
      'Wrong project document text',
    );
  };
  await showDocument('project B text');
  await switchTo(a);
  await showDocument('external file text');
  await showAssets();
  await wait(
    `document.querySelector('.asset-workflow textarea')?.value===''`,
    'Disposed A draft unexpectedly survived as new UI state',
  );
  await evaluate(
    `Array.from(document.querySelectorAll('.asset-job-browser button')).find(x=>x.textContent.includes('全部')).click()`,
  );
  await wait(
    `!!document.querySelector('.asset-job-card[data-status="imported"]')`,
    'A durable imported asset did not recover',
  );
  assert(
    await evaluate<boolean>(
      `window.aiGameStudio.settings.get('project').then(r=>r.ok&&r.value.values.r9Owner==='A')`,
    ),
    'A settings did not recover',
  );
  assert(
    await evaluate<boolean>(
      `window.aiGameStudio.codex.getState().then(r=>r.ok&&r.value.projectRoot===null&&r.value.account===null)`,
    ),
    'Isolated gate unexpectedly started an external AI session',
  );
  await evaluate(
    'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',
  );
  await delay(150);
  writeFileSync(
    join(output, 'project-switch.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  writeFileSync(
    join(output, 'project-switch-result.json'),
    JSON.stringify(
      {
        passed: true,
        switches: ['A to B', 'B to A'],
        assertions: [
          'actual-App-close-and-recent-open',
          'document-content-isolated-and-reopened',
          'asset-draft-disposed',
          'durable-imported-asset-recovered',
          'project-settings-isolated',
          'global-settings-preserved',
          'external-AI-remains-disabled',
        ],
        limitation:
          'No authenticated Copilot draft editing; separate local AI fixture is required for that path',
      },
      null,
      2,
    ),
  );
}
