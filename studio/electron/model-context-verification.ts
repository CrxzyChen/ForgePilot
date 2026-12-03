import assert from 'node:assert/strict';
import type { BrowserWindow } from 'electron';
import type { CodexProcessManager } from './codex-process-manager.ts';
import { IPC_CHANNELS } from './contracts.ts';
import { StudioCommandRegistry } from '../workspace/studio-command-registry.ts';

/** Isolated native transport fixture: never sends a request to a model provider. */
export async function verifyModelContext(
  window: BrowserWindow,
  manager: CodexProcessManager,
  options: {
    path: string;
    unsaved?: boolean;
    externalConflict?: boolean;
    baseHash?: string;
  } = { path: 'models/new-model.model.json' },
) {
  const js = async (code: string) => {
    try {
      return await window.webContents.executeJavaScript(code);
    } catch (error) {
      throw new Error(`Model context fixture script failed: ${code}`, {
        cause: error,
      });
    }
  };
  const wait = async (expression: string) => {
    const deadline = Date.now() + 8000;
    while (!(await js(expression))) {
      if (Date.now() > deadline)
        throw new Error(`Model context timeout: ${expression}`);
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
  };
  const state = {
    ...manager.getState(),
    status: 'ready' as const,
    account: { type: 'apiKey' as const },
    activeTurn: null,
    goal: null,
  };
  const calls: { mode: string; prompt: string }[] = [];
  const previousPanel = await js(
    "document.querySelector('.right-switcher button.active')?.textContent ?? ''",
  );
  const descriptor = Object.getOwnPropertyDescriptor(manager, 'startTurn');
  Object.defineProperty(manager, 'startTurn', {
    configurable: true,
    value: async (mode: string, prompt: string) => {
      calls.push({ mode, prompt });
      return state;
    },
  });
  try {
    const disk = await js(
      `window.aiGameStudio.workspace.readText(${JSON.stringify(options.path)})`,
    );
    assert.equal(disk.ok, true);
    const recipe = JSON.parse(disk.value.source);
    const selected = await js(
      `(() => { const row = document.querySelector('.model-part-row'); row.click(); return row.dataset.modelPart; })()`,
    );
    await js(
      "[...document.querySelectorAll('.right-switcher button')].find(b => b.textContent.includes('Copilot')).click()",
    );
    window.webContents.send(IPC_CHANNELS.codexState, state);
    await wait("!!document.querySelector('.copilot-composer textarea')");
    await js(`(() => {
      const input = document.querySelector('.copilot-composer textarea');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, '检查当前选中的模型部件');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const mode = [...document.querySelectorAll('.copilot-composer select')].find(select => select.querySelector('option[value="ask"]'));
      mode.value = 'ask'; mode.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await wait(
      "[...document.querySelectorAll('.copilot-composer button')].some(b => b.textContent.includes('发送') && !b.disabled)",
    );
    await js(
      "[...document.querySelectorAll('.copilot-composer button')].find(b => b.textContent.includes('发送')).click()",
    );
    await wait(
      "document.querySelector('.copilot-composer textarea').value === ''",
    );
    assert.equal(calls.length, 1);
    assert.equal(calls[0].mode, 'ask');
    const line = calls[0].prompt
      .split('\n')
      .find((entry) => entry.startsWith('- model-context-data: '));
    assert.ok(line, calls[0].prompt);
    const context = JSON.parse(line.slice('- model-context-data: '.length));
    assert.equal(context.path, options.path);
    assert.equal(context.modelId, recipe.modelId);
    assert.deepEqual(context.selectedPartIds, [selected]);
    if (options.unsaved) assert.notEqual(context.sourceHash, disk.value.hash);
    else assert.equal(context.sourceHash, disk.value.hash);
    assert.equal(
      context.lastKnownDiskHash,
      options.baseHash ?? disk.value.hash,
    );
    assert.equal(context.unsaved, options.unsaved === true);
    assert.equal(context.externalConflict, options.externalConflict === true);
    assert.equal(context.valid, true);
    assert.equal(context.selectionStatus, 'current');
    if (options.externalConflict) {
      assert.equal(context.referencingScenes.complete, false);
      assert(context.referencingScenes.diagnostics.length > 0);
    } else {
      assert.equal(context.referencingScenes.complete, true);
      assert.equal(context.referencingScenes.sourceHash, disk.value.hash);
      assert(Array.isArray(context.referencingScenes.references));
    }
    const after = await js(
      `window.aiGameStudio.workspace.readText(${JSON.stringify(options.path)})`,
    );
    assert.equal(after.ok, true);
    assert.equal(
      after.value.source,
      disk.value.source,
      'Sending must not save a draft or overwrite an external edit',
    );
    assert.equal(
      context.documentType,
      options.path.endsWith('.import.json') ? 'imported-mesh' : 'recipe',
    );
    assert.ok(!calls[0].prompt.includes('selected-object:'));
    let staleSendRejected = false;
    if (!options.unsaved && context.documentType === 'recipe') {
      const originalExecute = Object.getOwnPropertyDescriptor(
        StudioCommandRegistry.prototype,
        'executeAsync',
      )!.value as StudioCommandRegistry['executeAsync'];
      let releaseQuery = () => {};
      let queryStarted = false;
      const barrier = new Promise<void>((resolve) => {
        releaseQuery = resolve;
      });
      StudioCommandRegistry.prototype.executeAsync = async function (
        command,
        input,
      ) {
        const result = await originalExecute.call(this, command, input);
        if (command === 'model.context.references') {
          queryStarted = true;
          await barrier;
        }
        return result;
      };
      try {
        await js(`(() => {
          const input = document.querySelector('.copilot-composer textarea');
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, '保留这条发送草稿');
          input.dispatchEvent(new Event('input', { bubbles: true }));
        })()`);
        await wait(
          "[...document.querySelectorAll('.copilot-composer button')].some(b => b.textContent.includes('发送') && !b.disabled)",
        );
        await js(
          "[...document.querySelectorAll('.copilot-composer button')].find(b => b.textContent.includes('发送')).click()",
        );
        const deadline = Date.now() + 8000;
        while (!queryStarted && Date.now() < deadline)
          await new Promise((resolve) => setTimeout(resolve, 40));
        assert(
          queryStarted,
          'Reference request must reach the actual IPC handler',
        );
        await js(
          "[...document.querySelectorAll('.right-switcher button')].find(b => b.textContent.includes('Inspector')).click()",
        );
        await wait('!!document.querySelector(\'[aria-label="模型名称"]\')');
        assert.equal(
          await js(
            `document.querySelector('[aria-label="模型名称"]').disabled`,
          ),
          true,
        );
        await js(
          "document.querySelector('.document-tab.active .document-tab-close').click()",
        );
        await wait(
          `![...document.querySelectorAll('.document-tab-select')].some(tab => tab.title === ${JSON.stringify(options.path)})`,
        );
        releaseQuery();
        await js(
          "[...document.querySelectorAll('.right-switcher button')].find(b => b.textContent.includes('Copilot')).click()",
        );
        await wait("!!document.querySelector('.copilot-composer textarea')");
        await wait(
          "document.querySelector('.copilot-send-error')?.textContent.includes('模型文档已变化，请重新发送以更新上下文。')",
        );
        const errorGeometry = await js(`(() => {
          const error = document.querySelector('.copilot-send-error');
          const bounds = error.getBoundingClientRect();
          const composer = error.parentElement.getBoundingClientRect();
          return { font: getComputedStyle(error).fontSize, contained: bounds.left >= composer.left && bounds.right <= composer.right, overflow: error.scrollWidth > error.clientWidth };
        })()`);
        assert.equal(errorGeometry.font, '10px');
        assert.equal(errorGeometry.contained, true);
        assert.equal(errorGeometry.overflow, false);
        assert.equal(
          calls.length,
          1,
          'Stale second submission must never reach Codex',
        );
        assert.equal(
          await js(
            "document.querySelector('.copilot-composer textarea').value",
          ),
          '保留这条发送草稿',
        );
        const unchanged = await js(
          `window.aiGameStudio.workspace.readText(${JSON.stringify(options.path)})`,
        );
        assert.equal(unchanged.value.source, disk.value.source);
        staleSendRejected = true;
        await js(
          `document.querySelector('.tree-row[title^='+JSON.stringify(${JSON.stringify(options.path)})+']').click()`,
        );
        await wait(
          "document.querySelector('.model-editor-toolbar').textContent.includes('源文件已保存')",
        );
      } finally {
        releaseQuery();
        StudioCommandRegistry.prototype.executeAsync = originalExecute;
      }
    }
    return {
      realComposerToIpc: true,
      semanticSelection: true,
      diskRevisionMatches: true,
      unsaved: context.unsaved,
      externalConflict: context.externalConflict,
      staleSendRejected,
      providerCalls: 0,
    };
  } finally {
    if (descriptor) Object.defineProperty(manager, 'startTurn', descriptor);
    else Reflect.deleteProperty(manager, 'startTurn');
    window.webContents.send(IPC_CHANNELS.codexState, manager.getState());
    if (previousPanel.includes('Inspector')) {
      await js(
        "[...document.querySelectorAll('.right-switcher button')].find(b => b.textContent.includes('Inspector')).click()",
      );
      await wait("!!document.querySelector('.model-inspector')");
    }
  }
}
