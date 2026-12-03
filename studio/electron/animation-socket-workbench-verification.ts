import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
export async function verifyAnimationSocketWorkbench(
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
      join(evidence, 'socket-failure.png'),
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
      `document.querySelector('[data-engine-viewport="scene"]')?.getAttribute('data-animation-resources-ready')==='1'`,
    );
  };
  await open();
  await js(
    `Array.from(document.querySelectorAll('.outline-object-select')).find(e=>e.textContent.includes('Socket follower')).click()`,
  );
  const scope = '[aria-label="骨骼挂点绑定"]';
  const click = async (label: string) => {
    const selector = `Array.from(document.querySelectorAll('${scope} button')).find(e=>e.textContent.trim()===${JSON.stringify(label)}&&!e.disabled)`;
    await wait(`!!(${selector})`);
    await js(`${selector}.click()`);
  };
  const sourceText = () =>
    js(
      `window.aiGameStudio.workspace.readText(${JSON.stringify(fixture.path)}).then(r=>r.value.source)`,
    );
  await click('读取骨骼挂点');
  await wait(`!!document.querySelector('[aria-label="骨骼挂点"]')`);
  await js(
    `(()=>{const e=document.querySelector('[aria-label="挂点局部位置 X"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'1.2');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await click('预览挂点绑定');
  assert.equal(await sourceText(), fixture.source);
  await click('确认挂点变更');
  await wait(
    `!!Array.from(document.querySelectorAll('${scope} button')).find(e=>e.textContent==='撤销挂点变更'&&!e.disabled)`,
  );
  assert.notEqual(await sourceText(), fixture.source);
  await wait(
    `document.querySelector('.scene-canvas')?.dataset.socketPreview==='ready' && document.querySelector('[data-engine-viewport="scene"]')?.getAttribute('data-animation-resources-ready')==='1'`,
  );
  await js(
    `document.querySelector('${scope}').scrollIntoView({block:'center'})`,
  );
  writeFileSync(
    join(evidence, 'socket-inspector-applied.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await click('撤销挂点变更');
  await wait(
    `document.querySelector('.scene-canvas')?.dataset.socketPreview==='ready'`,
  );
  assert.equal(await sourceText(), fixture.source);
  await click('预览解除挂点');
  assert.equal(await sourceText(), fixture.source);
  await click('确认挂点变更');
  await wait(
    `document.querySelector('.scene-canvas')?.dataset.socketPreview==='idle'`,
  );
  assert(
    !JSON.parse(await sourceText()).objects.some(
      (o: { components: { data: { socketBinding?: unknown } }[] }) =>
        o.components.some((c) => c.data.socketBinding),
    ),
  );
  const detached = await sourceText();
  const originalBinding = JSON.parse(fixture.source)
    .objects.find((o: { name: string }) => o.name === 'Socket follower')
    .components.find(
      (c: { data: { socketBinding?: unknown } }) => c.data.socketBinding,
    ).data.socketBinding;
  // Remount the inspector to prove a genuinely empty initial form.
  await js(
    `Array.from(document.querySelectorAll('.outline-object-select')).find(e=>e.textContent.includes('Machine binding')).click()`,
  );
  await js(
    `Array.from(document.querySelectorAll('.outline-object-select')).find(e=>e.textContent.includes('Socket follower')).click()`,
  );
  await wait(
    `document.querySelector('[aria-label="挂点挂载对象"]')?.value===''`,
  );
  const select = async (label: string, value: string) =>
    js(
      `(()=>{const e=document.querySelector('[aria-label="${label}"]');e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
  await select(
    '挂点挂载对象',
    JSON.stringify([
      originalBinding.ownerObjectId,
      originalBinding.ownerComponentId,
    ]),
  );
  await select('挂点资源', originalBinding.socketPath);
  await click('读取骨骼挂点');
  await wait(`!!document.querySelector('[aria-label="骨骼挂点"]')`);
  await select('骨骼挂点', originalBinding.socketId);
  await click('预览挂点绑定');
  assert.equal(await sourceText(), detached);
  await click('确认挂点变更');
  await wait(
    `document.querySelector('.scene-canvas')?.dataset.socketPreview==='ready'`,
  );
  fixture.source = await sourceText();
  const createdBinding = JSON.parse(fixture.source)
    .objects.find((o: { name: string }) => o.name === 'Socket follower')
    .components.find(
      (c: { data: { socketBinding?: unknown } }) => c.data.socketBinding,
    ).data.socketBinding;
  assert.equal(createdBinding.socketId, originalBinding.socketId);
  assert.equal(createdBinding.ownerObjectId, originalBinding.ownerObjectId);
  assert.deepEqual(
    createdBinding.localMatrix,
    [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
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
      join(evidence, 'socket-small-' + zoom + '.png'),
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
    join(evidence, 'socket-edit.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await js(`document.querySelector('button[title="运行游戏"]').click()`);
  await wait(
    `window.aiGameStudio.workspace.snapshot().then(r=>r.ok&&r.value.runtime.tick>10)`,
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
      (d: { worldMatrix?: unknown }) => d.worldMatrix,
    ),
  );
  await wait(
    `document.querySelector('[data-engine-viewport="game"]')?.getAttribute('data-animation-resources-ready')==='1'`,
  );
  await js(
    `document.querySelector('[data-engine-viewport="game"]').scrollIntoView({block:'center'})`,
  );
  writeFileSync(
    join(evidence, 'socket-running.png'),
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
  assert.equal(await read(), fixture.source);
  writeFileSync(
    join(evidence, 'socket-reopened.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  writeFileSync(
    join(evidence, 'socket-workbench.json'),
    JSON.stringify(
      { status: 'PASS', viewport, runtime, reopened: true },
      null,
      2,
    ),
  );
  console.log('[p49-socket-workbench] ' + evidence);
}
