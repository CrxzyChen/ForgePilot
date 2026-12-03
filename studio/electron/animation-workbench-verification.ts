import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
export async function verifyAnimationWorkbench(
  window: BrowserWindow,
  evidence: string,
) {
  const js = (code: string) => window.webContents.executeJavaScript(code);
  const wait = async (code: string) => {
    for (let index = 0; index < 200; index++) {
      if (await js(code)) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(`Animation workbench condition timed out: ${code}`);
  };
  await wait('!!document.querySelector(".ide-workspace")');
  await wait(
    '!!document.querySelector(\'.tree-row[title^="animations/check.animation.json"]\')',
  );
  await js(
    'document.querySelector(\'.tree-row[title^="animations/check.animation.json"]\').click()',
  );
  await wait('!!document.querySelector(".animation-source-inspector")');
  const click = async (text: string) => {
    const selector = `Array.from(document.querySelectorAll('.animation-source-inspector button')).find(b=>b.textContent.trim()===${JSON.stringify(text)}&&!b.disabled)`;
    await wait(`!!(${selector})`);
    await js(`${selector}.click()`);
  };
  await click('读取动画');
  await wait(
    'document.querySelector(".animation-source-inspector").innerText.includes("已读取 1 个片段")',
  );
  await js(
    `(()=>{const input=document.querySelector('[aria-label="动画采样 tick"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'30');input.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await click('读取姿态');
  await wait(
    'document.querySelector(".animation-pose-list")?.innerText.includes("位置 1, 0, 0")',
  );
  await wait(
    'document.querySelector(".animation-source-inspector").getAttribute("aria-busy")==="false"',
  );
  await js(
    'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
  );
  assert(await js('document.documentElement.scrollWidth<=innerWidth+1'));
  writeFileSync(
    join(evidence, 'animation-workbench.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await click('校验依赖');
  await wait(
    'document.querySelector(".animation-source-inspector").innerText.includes("依赖通过")',
  );
  writeFileSync(
    join(evidence, 'animation-workbench.json'),
    JSON.stringify(
      {
        status: 'PASS',
        scope:
          'Full Workbench tree/document/inspector through production IPC; CPU source baseline, no GPU playback',
      },
      null,
      2,
    ),
  );
  console.log(`[p47-workbench] ${evidence}`);
}
