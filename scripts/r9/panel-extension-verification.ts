import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';

/** Installed only at the isolated Studio development gate. */
export async function verifyDocumentSession(
  window: BrowserWindow,
  output: string,
  _ports?: { approveProject(root: string): void },
) {
  const evaluate = <T>(code: string): Promise<T> =>
    window.webContents.executeJavaScript(code);
  if (!window.webContents.debugger.isAttached())
    window.webContents.debugger.attach('1.3');
  await window.webContents.debugger.sendCommand(
    'Emulation.setFocusEmulationEnabled',
    { enabled: true },
  );
  const wait = async (condition: string, message: string) => {
    const deadline = Date.now() + 15_000;
    while (!(await evaluate<boolean>(condition))) {
      if (Date.now() >= deadline) {
        writeFileSync(
          join(output, 'failure.txt'),
          await evaluate<string>(
            'document.body.innerText + "\\nFOCUS: " + document.activeElement?.outerHTML',
          ),
        );
        writeFileSync(
          join(output, 'failure.png'),
          (await window.webContents.capturePage()).toPNG(),
        );
        throw new Error(message);
      }
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
  };
  await wait(
    '!!document.querySelector(".activity-bar")',
    'Workbench did not mount',
  );
  await evaluate(
    `document.querySelector('.activity-bar [aria-label="设置"]').click()`,
  );
  await wait(
    '!!document.querySelector(".settings-nav")',
    'Settings navigation missing',
  );
  const click = (label: string) =>
    evaluate(
      `Array.from(document.querySelectorAll('.settings-nav button')).find(x => x.textContent === ${JSON.stringify(label)}).click()`,
    );
  const labels = await evaluate<string[]>(
    'Array.from(document.querySelectorAll(".settings-nav button")).map(x=>x.textContent)',
  );
  assert.deepEqual(labels, [
    'Studio 设置',
    '项目设置',
    'Agent 设置',
    'AI 工具',
    '设置概览演练',
  ]);
  await click('项目设置');
  await wait(
    `document.querySelector('.settings-editor h2')?.textContent === '项目设置'`,
    'Existing settings panel failed',
  );
  await evaluate(`(() => {
    const add = window.addEventListener.bind(window), remove = window.removeEventListener.bind(window);
    window.__r9PanelListeners = new Set();
    window.addEventListener = (type, listener, options) => { if(type === 'resize') window.__r9PanelListeners.add(listener); return add(type,listener,options); };
    window.removeEventListener = (type, listener, options) => { if(type === 'resize') window.__r9PanelListeners.delete(listener); return remove(type,listener,options); };
    window.__r9RestoreListeners = () => { window.addEventListener = add; window.removeEventListener = remove; };
  })()`);
  const mount = async () => {
    await click('设置概览演练');
    await wait(
      '!!document.querySelector("[data-r9-settings-inspector]")',
      'Registered document panel missing',
    );
    await wait(
      'window.__r9PanelListeners.size === 1',
      'Panel must own exactly one resize subscription',
    );
    assert.equal(
      await evaluate(
        'document.querySelector("[data-settings-scope]").textContent',
      ),
      'project',
    );
    assert.equal(
      await evaluate(
        'document.querySelector("[data-project-root]").getAttribute("data-project-root")',
      ),
      process.env.AIGAME_STUDIO_R9_GATE_PROJECT,
    );
    assert.equal(
      await evaluate(
        'document.querySelector("[data-refresh-count]").textContent',
      ),
      '0',
    );
  };
  await mount();
  const sizes = [];
  for (const zoom of [1, 1.5]) {
    window.setSize(Math.round(960 * zoom), Math.round(640 * zoom));
    window.webContents.setZoomFactor(zoom);
    await wait(
      'innerWidth === 960 && Number(document.querySelector("[data-viewport-width]").textContent) === innerWidth',
      'Resize subscription did not publish the current viewport',
    );
    await evaluate(
      'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
    );
    const geometry = await evaluate<{
      font: number;
      appearance: string;
      border: string;
      overflow: number;
      width: number;
      viewport: number;
      reported: number;
    }>(`(() => {
      const panel=document.querySelector('[data-r9-settings-inspector]');
      const button=panel.querySelector('button'); const style=getComputedStyle(button);
      button.focus();
      return {font:parseFloat(style.fontSize), appearance:style.appearance, border:style.borderTopStyle,
        overflow:panel.scrollWidth-panel.clientWidth,width:panel.getBoundingClientRect().width,
        viewport:innerWidth,reported:Number(panel.querySelector('[data-viewport-width]').textContent)};
    })()`);
    assert(geometry.font >= 9 && geometry.font <= 12);
    assert.equal(geometry.appearance, 'none');
    assert.equal(geometry.border, 'solid');
    assert(
      geometry.overflow <= 1,
      `Panel overflow at ${zoom}: ${JSON.stringify(geometry)}`,
    );
    assert(geometry.width >= 250);
    assert.equal(geometry.reported, geometry.viewport);
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
    window.webContents.sendInputEvent({ type: 'char', keyCode: '\r' });
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
    await wait(
      `document.querySelector('[data-refresh-count]').textContent === '${zoom === 1 ? 1 : 2}'`,
      'Keyboard action failed',
    );
    await evaluate(
      'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
    );
    writeFileSync(
      join(output, `panel-${zoom}.png`),
      (await window.webContents.capturePage()).toPNG(),
    );
    sizes.push({ zoom, ...geometry });
  }
  await click('项目设置');
  await wait(
    '!document.querySelector("[data-r9-settings-inspector]") && window.__r9PanelListeners.size === 0',
    'Switch did not release panel resources',
  );
  await mount();
  await evaluate(
    `document.querySelector('.document-tab-close[aria-label="关闭 设置概览演练"]').click()`,
  );
  await wait(
    '!document.querySelector("[data-r9-settings-inspector]") && window.__r9PanelListeners.size === 0',
    'Close did not release panel resources',
  );
  await mount();
  await evaluate(
    `Array.from(document.querySelectorAll('.ide-shell-v2 button')).find(x => x.textContent.trim() === '关闭项目').click()`,
  );
  await wait(
    '!!document.querySelector(".start-shell")',
    'Project close must unmount Workbench',
  );
  await wait(
    'window.__r9PanelListeners.size === 0',
    'Project close leaked panel resources',
  );
  await evaluate('window.__r9RestoreListeners()');
  writeFileSync(
    join(output, 'ui-result.json'),
    JSON.stringify(
      {
        passed: true,
        actualStudio: true,
        addedNavigationAndDocument: true,
        existingSettingsPreserved: true,
        projectBound: true,
        keyboardAction: true,
        switchCloseAndProjectCloseReleasedResources: true,
        remountLocalStateReset: true,
        sizes,
      },
      null,
      2,
    ),
  );
}
