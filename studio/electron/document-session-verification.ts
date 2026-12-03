import assert from 'node:assert/strict';
import { verifySettingsAssetsPanels } from './settings-assets-verification.ts';
import { verifyProjectSwitch } from './project-switch-verification.ts';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { BrowserWindow } from 'electron';
import { verifyStaleCopilotActions } from './copilot-actions-verification.ts';

/** Uses the shipped Workbench, Monaco, preload and workspace commands. */
export async function verifyDocumentSession(
  window: BrowserWindow,
  output: string,
  ports: { approveProject(root: string): void },
) {
  const evaluate = <T>(source: string): Promise<T> =>
    window.webContents.executeJavaScript(source);
  const wait = async (expression: string, label: string) => {
    const deadline = Date.now() + 15000;
    while (!(await evaluate<boolean>(expression))) {
      if (Date.now() >= deadline) {
        writeFileSync(
          join(output, 'failure.txt'),
          await evaluate<string>('document.body.innerText'),
        );
        writeFileSync(
          join(output, 'failure.png'),
          (await window.webContents.capturePage()).toPNG(),
        );
        throw new Error(label);
      }
      await delay(30);
    }
  };
  const path = 'r9-document.txt';
  const diskPath = join(process.env.AIGAME_STUDIO_R9_GATE_PROJECT!, path);
  const open = async () => {
    await wait(
      `!!document.querySelector('.tree-row[title="${path}"]')`,
      'File tree missing document',
    );
    await evaluate(
      `document.querySelector('.tree-row[title="${path}"]').click()`,
    );
    await wait(
      `!!document.querySelector('.source-editor .monaco-editor textarea')`,
      'Monaco did not mount',
    );
  };
  const edit = async (text: string) => {
    await evaluate(
      `document.querySelector('.source-editor .monaco-editor textarea').focus()`,
    );
    window.webContents.sendInputEvent({
      type: 'keyDown',
      keyCode: 'A',
      modifiers: ['control'],
    });
    window.webContents.sendInputEvent({
      type: 'keyUp',
      keyCode: 'A',
      modifiers: ['control'],
    });
    await window.webContents.insertText(text);
    await wait(
      `document.querySelector('.document-tab.active')?.textContent.includes('●')`,
      'Edit did not mark document dirty',
    );
  };
  await open();
  await edit('saved through DocumentSession');
  await evaluate(`document.querySelector('.source-actions button').click()`);
  await wait(
    `!document.querySelector('.document-tab.active')?.textContent.includes('●')`,
    'Save did not acknowledge',
  );
  assert.equal(readFileSync(diskPath, 'utf8'), 'saved through DocumentSession');
  await evaluate(
    `document.querySelector('[aria-label="关闭 ${path}"]').click()`,
  );
  await wait(
    `!document.querySelector('.document-tab-select[title="${path}"]')`,
    'Saved document did not close',
  );
  await open();
  await wait(
    `document.querySelector('.source-editor .view-lines')?.textContent.replaceAll('\u00a0',' ').includes('saved through DocumentSession')`,
    'Reopened editor did not load saved text',
  );
  await edit('dirty local text');
  writeFileSync(diskPath, 'external file text');
  await wait(
    `!!document.querySelector('.external-conflict-banner')`,
    'External edit did not surface conflict',
  );
  assert(
    await evaluate<boolean>(
      `document.querySelector('.source-editor .view-lines')?.textContent.replaceAll('\u00a0',' ').includes('dirty local text')`,
    ),
    'External watcher overwrote dirty draft',
  );
  await evaluate(
    `document.querySelector('.external-conflict-banner button').click()`,
  );
  await wait(
    `!document.querySelector('.external-conflict-banner') && !document.querySelector('.document-tab.active')?.textContent.includes('●')`,
    'Disk reload did not clear conflict',
  );
  await wait(
    `document.querySelector('.source-editor .view-lines')?.textContent.replaceAll('\u00a0',' ').includes('external file text')`,
    'Disk reload text missing',
  );
  writeFileSync(
    join(output, 'documents.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await verifyStaleCopilotActions(window, output);
  await verifySettingsAssetsPanels(window, output);
  await verifyProjectSwitch(window, output, ports);
  const closed = await evaluate<{ ok: boolean }>(
    'window.aiGameStudio.projects.close()',
  );
  assert(closed.ok);
  writeFileSync(
    join(output, 'documents-result.json'),
    JSON.stringify(
      {
        passed: true,
        assertions: [
          'native-editor-input',
          'actual-command-save',
          'clean-tab-close',
          'reopen-saved-bytes',
          'external-change-preserves-draft',
          'explicit-conflict-reload',
          'project-close',
        ],
      },
      null,
      2,
    ),
  );
}
