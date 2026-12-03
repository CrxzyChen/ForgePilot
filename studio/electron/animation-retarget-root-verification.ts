import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
export async function verifyAnimationRetargetRoot(
  window: BrowserWindow,
  evidence: string,
) {
  const js = (code: string) => window.webContents.executeJavaScript(code);
  const wait = async (code: string) => {
    for (let i = 0; i < 400; i++) {
      if (await js(code)) return;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw Error(code + ': ' + (await js('document.body.innerText')));
  };
  window.setBounds({ x: 80, y: 80, width: 1440, height: 1000 });
  const path = await js(
    `window.aiGameStudio.workspace.readText('project.aigame.json').then(r=>JSON.parse(r.value.source).entry.scene)`,
  );
  const read = () =>
    js(
      `window.aiGameStudio.workspace.readText(${JSON.stringify(path)}).then(r=>r.value.source)`,
    );
  const ready = () =>
    wait(
      `document.querySelector('[data-engine-viewport="scene"]')?.getAttribute('data-animation-resources-ready')==='1'`,
    );
  const open = async () => {
    await wait(`!!document.querySelector('.tree-row[title^="${path}"]')`);
    await js(`document.querySelector('.tree-row[title^="${path}"]').click()`);
    await wait(
      `!!Array.from(document.querySelectorAll('.outline-object-select')).find(e=>e.textContent.includes('Workshop robot'))`,
    );
    await js(
      `Array.from(document.querySelectorAll('.outline-object-select')).find(e=>e.textContent.includes('Workshop robot')).click()`,
    );
    await ready();
  };
  const click = async (text: string) => {
    const b = `Array.from(document.querySelectorAll('.scene-animation-editor button')).find(e=>e.textContent.trim()===${JSON.stringify(text)}&&!e.disabled)`;
    await wait(`!!${b}`);
    await js(`${b}.click()`);
  };
  const capture = async (name: string) => {
    await ready();
    await js(
      'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
    );
    const rect = await js(
      `(()=>{const r=document.querySelector('[data-engine-viewport="scene"] canvas').getBoundingClientRect();return{x:Math.round(r.x)+4,y:Math.round(r.y)+4,width:Math.floor(r.width)-8,height:Math.floor(r.height)-8};})()`,
    );
    const image = await window.webContents.capturePage(rect);
    writeFileSync(join(evidence, name + '.png'), image.toPNG());
    const pixels = image.toBitmap(),
      mask = []; // Native bitmap is BGRA. Ignore cyan editor overlays; retain the amber model.
    for (let i = 0; i < pixels.length; i += 4)
      if (
        pixels[i + 2] > 40 &&
        pixels[i + 2] > pixels[i + 1] * 1.15 &&
        pixels[i + 1] > pixels[i] * 1.3
      )
        mask.push(i / 4);
    assert(mask.length > 100, 'Model must be visible');
    return mask;
  };
  await open();
  const before = await read(),
    original = await capture('root-disabled');
  await click('预览启用根运动');
  assert.equal(await read(), before);
  await click('取消根运动设置');
  assert.equal(await read(), before);
  await click('预览启用根运动');
  await click('确认根运动设置');
  await click('继续编辑根运动设置');
  const enabled = await read();
  assert.notEqual(enabled, before);
  assert.deepEqual(
    await capture('root-enabled'),
    original,
    'Enabling extraction must preserve visible mesh world pose',
  );
  await click('预览关闭根运动');
  assert.equal(await read(), enabled);
  await click('确认根运动设置');
  assert.deepEqual(await capture('root-disabled-again'), original);
  await click('撤销根运动设置');
  assert.equal(await read(), enabled);
  await js(
    `(async()=>{const a=window.aiGameStudio,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;};const p=u(await a.projects.current());u(await a.projects.close());u(await a.projects.open(p.root));})()`,
  );
  window.webContents.reload();
  await wait(`!!document.querySelector('.ide-workspace')`);
  await open();
  assert.equal(await read(), enabled);
  assert.deepEqual(await capture('root-reopened'), original);
  writeFileSync(
    join(evidence, 'retarget-root-ui.json'),
    JSON.stringify(
      {
        status: 'passed',
        previewNoWrite: true,
        cancelNoWrite: true,
        enabledMeshMaskExact: true,
        disabledMeshMaskExact: true,
        undoSceneExact: true,
        reopenedSceneExact: true,
        reopenedMeshMaskExact: true,
        modelPixels: original.length,
      },
      null,
      2,
    ),
  );
  console.log('[p51-retarget-editor]', evidence);
}
