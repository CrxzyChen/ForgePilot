import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import type { CodexStudioState } from './codex-process-manager.ts';
import type { NativePermissionMode } from './development-execution-policy.ts';
export type DevelopmentPolicyRequest = NativePermissionMode;

/** Actual renderer/preload/IPC, with delayed responses and isolated native permission state. */
export async function verifyComposerPermission(
  window: BrowserWindow,
  base: CodexStudioState,
  publish: (state: CodexStudioState) => Promise<void>,
  install: (
    operation: (input: DevelopmentPolicyRequest) => Promise<CodexStudioState>,
  ) => () => void,
  evidence: string,
) {
  let permission: NativePermissionMode = 'on-request';
  const idle = {
    ...base,
    goal: null,
    goalPlan: [],
    activeTurn: null,
    completionRun: null,
  };
  const calls: DevelopmentPolicyRequest[] = [];
  let release!: () => void;
  let reject!: (error: Error) => void;
  const restore = install(async (input) => {
    calls.push(input);
    await new Promise<void>((yes, no) => {
      release = yes;
      reject = no;
    });
    permission = input;
    const state = { ...idle, permission, permissionPending: true };
    await publish(state);
    return state;
  });
  const selector = '.copilot-composer [data-copilot-permission] select';
  const control = '.copilot-composer [data-copilot-permission]';
  const evaluate = (code: string) => window.webContents.executeJavaScript(code);
  const check = async (code: string) => {
    for (let i = 0; i < 100; i++) {
      if (await evaluate(code)) return;
      await new Promise((done) => setTimeout(done, 25));
    }
    assert.fail(`Composer permission did not settle: ${code}`);
  };
  const change = (mode: NativePermissionMode, duplicate = false) =>
    evaluate(`(() => {
    const select = document.querySelector('${selector}');
    select.value = ${JSON.stringify(mode)};
    select.dispatchEvent(new Event('change', { bubbles: true }));
    ${duplicate ? `select.value = ${JSON.stringify(mode)}; select.dispatchEvent(new Event('change', { bubbles: true }));` : ''}
  })()`);
  try {
    await publish({ ...idle, permission });
    await check(
      `!!document.querySelector('${selector}') && !document.querySelector('${selector}').disabled`,
    );
    assert.equal(
      await evaluate(`document.querySelector('${selector}').value`),
      'on-request',
    );
    await change('auto-review', true);
    await check(
      `document.querySelector('${selector}').disabled && document.querySelector('${control}').getAttribute('aria-busy') === 'true'`,
    );
    assert.equal(
      calls.length,
      1,
      'same-frame changes must send only one request',
    );
    assert.equal(calls[0], 'auto-review');
    reject(new Error('fixture-permission-save-failed'));
    await check(
      `document.querySelector('${control} [role="alert"]')?.textContent.includes('fixture-permission-save-failed') && !document.querySelector('${selector}').disabled`,
    );
    assert.equal(
      await evaluate(`document.querySelector('${selector}').value`),
      'on-request',
    );
    writeFileSync(
      join(evidence, 'composer-permission-error.png'),
      (await window.webContents.capturePage()).toPNG(),
    );

    for (const mode of ['auto-review', 'full-access', 'on-request'] as const) {
      await change(mode);
      await check(
        `document.querySelector('${control}').getAttribute('aria-busy') === 'true'`,
      );
      release();
      await check(
        `document.querySelector('${selector}').value === '${mode}' && !document.querySelector('${selector}').disabled && !document.querySelector('${control} [role="alert"]')`,
      );
      assert.equal(permission, mode);
      const settingsValue = await evaluate(
        `document.querySelector('.settings-editor [data-development-permission-controls] select')?.value`,
      );
      if (settingsValue)
        assert.equal(
          settingsValue,
          mode,
          'both editors must show the same host policy',
        );
    }
    for (const state of [
      { ...idle, goal: { ...base.goal!, status: 'active' as const } },
      {
        ...idle,
        activeTurn: { ...base.activeTurn!, status: 'inProgress' as const },
      },
    ]) {
      await publish({ ...state, permission });
      await check(
        `document.querySelector('${selector}').disabled && document.querySelector('${selector}').title.includes('停止')`,
      );
      const before: number = calls.length;
      await change('auto-review');
      assert.equal(
        calls.length,
        before,
        'running work must not dispatch a permission change',
      );
    }
    await publish({ ...idle, permission });
    await evaluate(`document.querySelector('${selector}').focus()`);
    const geometry = await evaluate(`(() => {
      const select = document.querySelector('${selector}');
      const rect = select.getBoundingClientRect();
      const composer = document.querySelector('.copilot-composer');
      const bounds = composer.getBoundingClientRect();
      const css = getComputedStyle(select);
      return { scale: devicePixelRatio, viewport: innerWidth, width: rect.width, height: rect.height,
        iconVisible: getComputedStyle(select.parentElement.querySelector('svg')).display !== 'none',
        font: parseFloat(css.fontSize), appearance: css.appearance, focused: document.activeElement === select,
        contained: rect.left >= bounds.left && rect.right <= bounds.right && rect.top >= bounds.top && rect.bottom <= bounds.bottom,
        noHorizontalOverflow: composer.scrollWidth <= composer.clientWidth + 1,
        options: Array.from(select.options).map(option => option.text), background: css.backgroundColor };
    })()`);
    assert(geometry.scale >= 1.5 && geometry.viewport === 960);
    assert(
      geometry.contained && geometry.noHorizontalOverflow && geometry.focused,
      JSON.stringify(geometry),
    );
    assert(
      geometry.height >= 24 &&
        ((geometry.font === 0 && geometry.iconVisible) ||
          (geometry.font >= 9 && geometry.font <= 10)),
    );
    assert.equal(geometry.appearance, 'none');
    assert.deepEqual(geometry.options, ['请求批准', '自动审批', '完全访问']);
    writeFileSync(
      join(evidence, 'composer-permission.png'),
      (await window.webContents.capturePage()).toPNG(),
    );
    const summary = {
      ok: true,
      geometry,
      calls,
      nativePermission: permission,
      ownerPolicyUntouched: true,
    };
    writeFileSync(
      join(evidence, 'composer-permission.json'),
      JSON.stringify(summary, null, 2),
    );
    return summary;
  } finally {
    restore();
  }
}
