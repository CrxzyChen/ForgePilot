/** Real Chromium controls with a deterministic host fixture; no provider or project writes. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow } from 'electron';
const config = JSON.parse(readFileSync(process.argv[2], 'utf8'));
app.setPath('userData', join(config.out, 'user-data'));
const errors = [],
  cases = [];
async function run() {
  await app.whenReady();
  const win = new BrowserWindow({
    width: 1100,
    height: 850,
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  win.webContents.session.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (_details, reply) => reply({ cancel: true }),
  );
  win.webContents.on('console-message', (_event, level, message) => {
    if (level >= 3) errors.push(message);
  });
  const js = (code) => win.webContents.executeJavaScript(code);
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  async function wait(code) {
    const end = Date.now() + 10000;
    while (Date.now() < end) {
      if (await js(`Boolean(${code})`)) return;
      await pause(30);
    }
    throw Error('Timed out: ' + code);
  }
  async function click(selector) {
    await wait(`document.querySelector(${JSON.stringify(selector)})`);
    await js(`document.querySelector(${JSON.stringify(selector)}).click()`);
    await pause(30);
  }
  async function view(text) {
    await js(
      `Array.from(document.querySelectorAll('nav button')).find(e=>e.textContent===${JSON.stringify(text)}).click()`,
    );
    await pause(30);
  }
  async function setInput(label, value) {
    await js(
      `(()=>{const e=document.querySelector('input[aria-label=${JSON.stringify(label)}]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
    await pause(30);
  }
  async function check(id, fn) {
    if (config.onlyCase && config.onlyCase !== id) return;
    try {
      const detail = await fn();
      cases.push({ id, status: 'PASS', detail });
    } catch (error) {
      cases.push({ id, status: 'FAIL', error: String(error.stack ?? error) });
    }
    console.log(JSON.stringify(cases.at(-1)));
  }
  await win.loadURL(pathToFileURL(config.index).href);
  await wait(
    'window.__externalArtUI && document.querySelector(".external-art-settings")',
  );
  await check(
    'missing-configuration-explicit-and-no-tool-autostart',
    async () => {
      await wait(
        '!document.querySelector(".external-art-settings").getAttribute("aria-busy").includes("true")',
      );
      assert.equal(
        await js(
          'window.__externalArtUI.calls.some(c=>c.operation==="probe"||c.operation==="start")',
        ),
        false,
      );
      await click('[data-action="external-art-probe"]');
      await wait('document.querySelector("output[data-state=not-configured]")');
      return 'Configuration reads do not start Blender; explicit probe reports missing paths.';
    },
  );
  await check('browse-save-probe-and-draft-invalidates-result', async () => {
    for (const label of [
      '浏览Blender 可执行文件',
      '浏览MPFB2 插件目录',
      '浏览MPFB 资源目录',
    ])
      await click(`button[aria-label="${label}"]`);
    assert.equal(
      await js(
        'document.querySelector("[data-action=external-art-probe]").disabled',
      ),
      true,
    );
    await click('[data-action="external-art-save"]');
    await click('[data-action="external-art-probe"]');
    await wait('document.querySelector("output[data-state=ready]")');
    await setInput('Blender 可执行文件', 'D:/Moved/Blender/blender.exe');
    assert.equal(
      await js('!!document.querySelector("output[data-state=ready]")'),
      false,
    );
    assert.equal(
      await js(
        'document.querySelector("[data-action=external-art-probe]").disabled',
      ),
      true,
    );
    await click('[data-action="external-art-save"]');
    await click('[data-action="external-art-probe"]');
    await wait('document.querySelector("output[data-state=ready]")');
    return await js('window.__externalArtUI.config');
  });
  await check(
    'configured-unavailable-tool-keeps-generation-disabled',
    async () => {
      await js('window.__externalArtUI.failProbe=true');
      await view('项目资源');
      await click('.local-character-tool > summary');
      await wait(
        'document.querySelector("[data-action=character-probe]")&&!document.querySelector("[data-action=character-probe]").disabled',
      );
      await click('[data-action="character-probe"]');
      await wait('document.querySelector("output[data-state=unavailable]")');
      assert.equal(
        await js(
          'document.querySelector("[data-action=character-start]").disabled',
        ),
        true,
      );
      await js('window.__externalArtUI.failProbe=false');
      await click('[data-action="character-probe"]');
      await wait('document.querySelector("output[data-state=ready]")');
      return 'Unavailable tools are explicit; no fallback to a remote provider.';
    },
  );
  await check('normalized-parameters-single-start-and-cancel', async () => {
    await setInput('人物名称', 'fixture-human');
    await setInput('身高形态', '0.64');
    await js(
      '(()=>{const e=document.querySelector("[data-action=character-start]");e.click();e.click();})()',
    );
    await wait('document.querySelector("[data-action=character-cancel]")');
    const starts = await js(
      'window.__externalArtUI.calls.filter(c=>c.operation==="start")',
    );
    assert.equal(starts.length, 1);
    assert.equal(starts[0].input.spec.height, 0.64);
    assert.equal(
      await js(
        'document.querySelector("[data-action=character-start]").disabled',
      ),
      true,
    );
    await click('[data-action="character-cancel"]');
    await wait(
      'document.querySelector("[data-local-job]").textContent.includes("已取消")',
    );
    return starts[0];
  });
  await check(
    'remount-restores-host-task-and-late-result-does-not-reopen-panel',
    async () => {
      await js('window.__externalArtUI.holdStart=true');
      await click('[data-action="character-start"]');
      await wait('window.__externalArtUI.releaseStart');
      await view('离开面板');
      await js(
        'window.__externalArtUI.releaseStart();window.__externalArtUI.holdStart=false',
      );
      await pause(50);
      assert.equal(
        await js('!!document.querySelector(".local-character-tool")'),
        false,
      );
      await view('项目资源');
      await click('.local-character-tool > summary');
      await wait('document.querySelector("[data-action=character-cancel]")');
      return 'Reopening discovers persisted running job without resubmission.';
    },
  );
  await check(
    'poll-failure-is-not-job-failure-and-manual-refresh-recovers',
    async () => {
      await js('window.__externalArtUI.failList=true');
      await wait(
        'document.querySelector("[role=alert]")?.textContent.includes("状态读取失败")',
      );
      assert.equal(
        await js('window.__externalArtUI.jobs[0].status'),
        'running',
      );
      await js('window.__externalArtUI.failList=false');
      await js(
        'Array.from(document.querySelectorAll("button")).find(e=>e.textContent==="重新读取状态").click()',
      );
      await wait('!document.querySelector("[role=alert]")');
      return 'UI retains running state when status transport fails.';
    },
  );
  await check('completion-opens-existing-review-without-adoption', async () => {
    await js(
      'Object.assign(window.__externalArtUI.jobs[0],{status:"awaitingReview",message:"模型已校验，可审阅。",assetJobId:"asset-job:fixture",candidateId:"candidate:fixture"})',
    );
    await wait('document.querySelector("[data-action=character-review]")');
    await click('[data-action="character-review"]');
    assert.deepEqual(await js('window.__externalArtUI.reviewed'), [
      'asset-job:fixture/candidate:fixture',
    ]);
    assert.equal(
      await js(
        'window.__externalArtUI.calls.some(c=>/import|select|approve/.test(c.operation))',
      ),
      false,
    );
    return 'Review callback receives existing candidate IDs; UI never selects or imports.';
  });
  await check(
    'initial-task-read-failure-blocks-new-task-until-recovered',
    async () => {
      await view('离开面板');
      await js('window.__externalArtUI.failList=true');
      await view('项目资源');
      await click('.local-character-tool > summary');
      await wait('document.querySelector("[role=alert]")');
      await click('[data-action="character-probe"]');
      await wait('document.querySelector("output[data-state=ready]")');
      assert.equal(
        await js(
          'document.querySelector("[data-action=character-start]").disabled',
        ),
        true,
      );
      await js('window.__externalArtUI.failList=false');
      await js(
        'Array.from(document.querySelectorAll("button")).find(e=>e.textContent==="重新读取状态").click()',
      );
      await wait('!document.querySelector("[role=alert]")');
      assert.equal(
        await js(
          'document.querySelector("[data-action=character-start]").disabled',
        ),
        false,
      );
      return 'A ready tool cannot override unknown persisted task state.';
    },
  );
  await check('initial-config-failure-has-explicit-recovery', async () => {
    await view('离开面板');
    await js('window.__externalArtUI.failConfig=true');
    await view('工具设置');
    await wait('document.querySelector("[role=alert]")');
    assert.equal(
      await js(
        'document.querySelector("[data-action=external-art-save]").disabled',
      ),
      true,
    );
    await js('window.__externalArtUI.failConfig=false');
    await js(
      'Array.from(document.querySelectorAll("button")).find(e=>e.textContent==="重新读取配置").click()',
    );
    await wait('!document.querySelector("[role=alert]")');
    assert.equal(
      await js(
        'document.querySelector("input[aria-label=\\"Blender 可执行文件\\"]").disabled',
      ),
      false,
    );
    return 'Saved config can be reread without leaving or overwriting local settings.';
  });
  await check('character-name-matches-host-contract', async () => {
    await view('离开面板');
    await js(
      'Object.assign(window.__externalArtUI,{failConfig:false,failList:false,failProbe:false});Object.assign(window.__externalArtUI.config,{blenderExecutable:"D:/Optional/Blender/blender.exe",mpfbAddonPath:"D:/Optional/mpfb",mpfbAssetsPath:"D:/Optional/assets"})',
    );
    await view('项目资源');
    await click('.local-character-tool > summary');
    await wait(
      'document.querySelector("[data-action=character-probe]")&&!document.querySelector("[data-action=character-probe]").disabled',
    );
    await click('[data-action="character-probe"]');
    await wait('document.querySelector("output[data-state=ready]")');
    const records = [];
    for (const [name, valid] of [
      ['Human', false],
      ['7human', false],
      ['human name', false],
      ['path/model', false],
      ['', false],
      ['a'.repeat(65), false],
      ['a', true],
      ['human-01_x', true],
      ['a'.repeat(64), true],
    ]) {
      await setInput('人物名称', name);
      const state = await js(
        '({invalid:document.querySelector("input[aria-label=人物名称]").getAttribute("aria-invalid"),disabled:document.querySelector("[data-action=character-start]").disabled,hint:document.querySelector(".local-character-tool").textContent})',
      );
      assert.equal(state.invalid, String(!valid));
      assert.equal(state.disabled, !valid);
      if (!valid) assert(state.hint.includes('以小写字母开头'));
      records.push({
        name,
        valid,
        invalid: state.invalid,
        disabled: state.disabled,
      });
    }
    await setInput('人物名称', 'human-character');
    return records;
  });
  await check('compact-layout-and-explicit-controls', async () => {
    const captures = [];
    for (const screen of ['工具设置', '项目资源']) {
      await view(screen);
      if (screen === '项目资源') await click('.local-character-tool > summary');
      for (const zoom of [1, 1.5]) {
        win.setSize(960, 800);
        win.webContents.setZoomFactor(zoom);
        await pause(100);
        const result = await js(
          '(()=>{const root=document.documentElement,button=document.querySelector("main button"),style=getComputedStyle(button);return{width:innerWidth,scroll:root.scrollWidth,fontSize:style.fontSize,background:style.backgroundColor}})()',
        );
        assert(result.scroll <= result.width + 1, JSON.stringify(result));
        assert(parseFloat(result.fontSize) <= 12);
        assert.notEqual(result.background, 'rgb(239, 239, 239)');
        const name = `${screen === '工具设置' ? 'settings' : 'character'}-${zoom}.png`;
        writeFileSync(
          join(config.out, name),
          (await win.webContents.capturePage()).toPNG(),
        );
        captures.push({ screen, zoom, ...result, screenshot: name });
      }
      win.webContents.setZoomFactor(1);
    }
    return captures;
  });
  const report = {
    scope:
      'REAL_REACT_CHROMIUM_CONTROLS_WITH_CONTROLLED_HOST_NO_BLENDER_OR_PROJECT_WRITES',
    status:
      cases.length > 0 &&
      cases.every((test) => test.status === 'PASS') &&
      !errors.length
        ? 'PASS'
        : 'FAIL',
    cases,
    errors,
  };
  writeFileSync(
    join(config.out, 'ui-result.json'),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report));
  win.destroy();
  app.exit(report.status === 'PASS' ? 0 : 1);
}
void run().catch((error) => {
  const report = {
    scope:
      'REAL_REACT_CHROMIUM_CONTROLS_WITH_CONTROLLED_HOST_NO_BLENDER_OR_PROJECT_WRITES',
    status: 'FAIL',
    cases,
    errors,
    fatal: String(error.stack ?? error),
  };
  writeFileSync(
    join(config.out, 'ui-result.json'),
    JSON.stringify(report, null, 2),
  );
  console.error(report.fatal);
  app.exit(1);
});
