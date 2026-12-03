import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
export async function verifyAnimationControlWorkbench(
  window: BrowserWindow,
  evidence: string,
) {
  window.setBounds({ x: 80, y: 80, width: 1440, height: 1000 });
  const js = (code: string) => window.webContents.executeJavaScript(code);
  const wait = async (code: string) => {
    for (let i = 0; i < 400; i++) {
      if (await js(code)) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    writeFileSync(
      join(evidence, 'animation-control-failure.png'),
      (await window.webContents.capturePage()).toPNG(),
    );
    throw Error(
      'Socket Workbench timeout: ' +
        code +
        ': ' +
        (await js('document.body.innerText')),
    );
  };
  const fixture = await js(
    `(async()=>{const a=window.aiGameStudio.workspace,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;},manifest=JSON.parse(u(await a.readText('project.aigame.json')).source),path=manifest.entry.scene,source=u(await a.readText(path)).source;return {path,source};})()`,
  );
  const open = async () => {
    const selector = `document.querySelector('.tree-row[title^="${fixture.path}"]')`;
    await wait(`!!(${selector})`);
    await js(`${selector}.click()`);
    await wait(
      `document.querySelector('.scene-canvas')?.dataset.socketPreview==='ready'`,
    );
    await wait(
      `document.querySelector('[data-engine-viewport="scene"]')?.getAttribute('data-animation-resources-ready')==='1' && document.querySelector('[data-engine-viewport="scene"]')?.getAttribute('data-model-resources-ready')==='1'`,
    );
  };
  await open();
  const selectOwner = async () => {
    await wait(
      `!!Array.from(document.querySelectorAll('.outline-object-select')).find(e=>e.textContent.includes('Animation owner'))`,
    );
    await js(
      `Array.from(document.querySelectorAll('.outline-object-select')).find(e=>e.textContent.includes('Animation owner')).click()`,
    );
  };
  await selectOwner();
  const scope = '[aria-label="场景动画绑定"]';
  const click = async (label: string) => {
    const selector = `Array.from(document.querySelectorAll('${scope} button')).find(e=>e.textContent.trim()===${JSON.stringify(label)}&&!e.disabled)`;
    await wait(`!!(${selector})`);
    await js(`${selector}.click()`);
  };
  const sourceText = () =>
    js(
      `window.aiGameStudio.workspace.readText(${JSON.stringify(fixture.path)}).then(r=>r.value.source)`,
    );
  await click('预览关闭根运动');
  assert.equal(await sourceText(), fixture.source);
  await click('取消根运动设置');
  await click('预览关闭根运动');
  await click('确认根运动设置');
  await click('继续编辑根运动设置');
  await click('预览启用根运动');
  await click('确认根运动设置');
  await click('继续编辑根运动设置');
  await click('预览移除事件');
  await click('确认事件绑定');
  await click('继续编辑事件绑定');
  await click('预览事件绑定');
  await click('确认事件绑定');
  await click('继续编辑事件绑定');
  fixture.source = await sourceText();
  const owner = JSON.parse(fixture.source).objects.find(
    (o: { name: string }) => o.name === 'Animation owner',
  );
  assert(
    owner.components.some(
      (c: { data: Record<string, unknown> }) =>
        c.data.rootMotion && c.data.eventBinding,
    ),
  );
  for (const zoom of [1, 1.5]) {
    window.setBounds({ width: 960, height: 640 });
    window.webContents.setZoomFactor(zoom);
    await js(
      `document.querySelector('${scope}').scrollIntoView({block:'center'})`,
    );
    const geometry = await js(
      `(()=>{const e=document.querySelector('${scope}');return [...e.querySelectorAll('input,select,button')].map(c=>({font:parseFloat(getComputedStyle(c).fontSize),width:c.getBoundingClientRect().width,panel:e.getBoundingClientRect().width}));})()`,
    );
    assert(
      geometry.every(
        (g: { font: number; width: number; panel: number }) =>
          g.font <= 12 && g.width > 0 && g.width <= g.panel + 1,
      ),
      JSON.stringify(geometry),
    );
    writeFileSync(
      join(evidence, 'animation-control-small-' + zoom + '.png'),
      (await window.webContents.capturePage()).toPNG(),
    );
  }
  window.webContents.setZoomFactor(1);
  window.setBounds({ width: 1440, height: 1000 });
  const viewport = await js(
    `(()=>{const e=document.querySelector('[data-engine-viewport="scene"]');return {text:e.innerText,canvas:e.querySelector('canvas')?.getBoundingClientRect().toJSON()};})()`,
  );
  assert(
    viewport.canvas?.width > 100 && viewport.canvas?.height > 100,
    JSON.stringify(viewport),
  );
  writeFileSync(
    join(evidence, 'animation-control-edit.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await js(`document.querySelector('button[title="运行游戏"]').click()`);
  await wait(
    `window.aiGameStudio.workspace.snapshot().then(r=>r.ok&&r.value.runtime.tick>95)`,
  );
  await js(`document.querySelector('button[title="暂停"]').click()`);
  await wait(
    `window.aiGameStudio.workspace.snapshot().then(r=>r.ok&&r.value.runtime.status==='paused')`,
  );
  const runtime = await js(
    `window.aiGameStudio.workspace.snapshot().then(r=>r.value.runtime)`,
  );
  assert.deepEqual(runtime.diagnostics, []);
  assert(
    runtime.renderSnapshot.payload.drawables.some(
      (d: { rootMotion?: unknown }) => d.rootMotion,
    ),
  );
  assert(
    runtime.renderSnapshot.payload.drawables.some(
      (d: { worldMatrix?: unknown }) => d.worldMatrix,
    ),
  );
  await wait(
    `document.querySelector('[data-engine-viewport="game"]')?.getAttribute('data-animation-resources-ready')==='1' && document.querySelector('[data-engine-viewport="game"]')?.getAttribute('data-model-resources-ready')==='1'`,
  );
  await js(
    `document.querySelector('[data-engine-viewport="game"]').scrollIntoView({block:'center'})`,
  );
  writeFileSync(
    join(evidence, 'animation-control-running.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  const read = () =>
    js(
      `window.aiGameStudio.workspace.readText(${JSON.stringify(fixture.path)}).then(r=>r.value.source)`,
    );
  assert.equal(await read(), fixture.source);
  await js(
    `(async()=>{const a=window.aiGameStudio,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;};u(await a.workspace.execute('runtime.stop'));const p=u(await a.projects.current());u(await a.projects.close());u(await a.projects.open(p.root));})()`,
  );
  window.webContents.reload();
  await wait(`!!document.querySelector('.ide-workspace')`);
  await open();
  await selectOwner();
  await wait(
    `!!Array.from(document.querySelectorAll('${scope} button')).find(e=>e.textContent==='预览关闭根运动'&&!e.disabled)`,
  );
  await wait(
    `!!Array.from(document.querySelectorAll('${scope} button')).find(e=>e.textContent==='预览移除事件'&&!e.disabled)`,
  );
  assert.equal(await read(), fixture.source);
  writeFileSync(
    join(evidence, 'animation-control-reopened.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  writeFileSync(
    join(evidence, 'animation-control-workbench.json'),
    JSON.stringify(
      { status: 'PASS', viewport, runtime, reopened: true },
      null,
      2,
    ),
  );
  console.log('[p49-animation-control-workbench] ' + evidence);
}
