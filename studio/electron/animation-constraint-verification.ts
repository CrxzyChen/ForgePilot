import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
export async function verifyAnimationConstraints(
  window: BrowserWindow,
  evidence: string,
) {
  const js = async (code: string) => {
    try {
      return await window.webContents.executeJavaScript(code);
    } catch (error) {
      throw Error(code + ': ' + String(error));
    }
  };
  const wait = async (code: string) => {
    for (let i = 0; i < 400; i++) {
      if (await js(code)) return;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw Error(code + ': ' + (await js('document.body.innerText')));
  };
  const prefix = '.animation-constraint-editor';
  const button = (text: string) =>
    `Array.from(document.querySelectorAll('${prefix} button')).find(b=>b.textContent.trim()===${JSON.stringify(text)})`;
  const click = async (text: string) => {
    await wait(`${button(text)}&&!${button(text)}.disabled`);
    await js(`${button(text)}.click()`);
  };
  const field = async (label: string, value: string) => {
    await js(
      `(()=>{const e=document.querySelector('${prefix} [aria-label="${label}"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
  };
  const resource = 'animations/constraints/reach.constraints.json';
  const read = () =>
    js(
      `window.aiGameStudio.workspace.readText('${resource}').then(r=>r.ok?r.value.source:null)`,
    );
  const open = async () => {
    const path = 'animations/timeline-authored.animation.json';
    await wait(`!!document.querySelector('.tree-row[title^="${path}"]')`);
    await js(`document.querySelector('.tree-row[title^="${path}"]').click()`);
    await wait(`!!document.querySelector('.animation-constraint-details')`);
    await js(
      `document.querySelector('.animation-constraint-details').open=true`,
    );
    await wait(`!!document.querySelector('${prefix}')`);
  };
  window.setBounds({ x: 80, y: 80, width: 1440, height: 1000 });
  await open();
  assert.equal(await read(), null);
  await click('新建约束文件');
  await click('添加双骨链');
  await field('IK minBend', '30');
  await field('IK maxBend', '150');
  await click('预览约束编辑');
  await wait(`!!${button('确认约束编辑')}`);
  assert.equal(await read(), null);
  assert(
    await js(
      `document.querySelector('${prefix} [aria-label="target X"]').disabled`,
    ),
  );
  await click('取消约束编辑');
  await wait(`!${button('确认约束编辑')}`);
  assert.equal(await read(), null);
  await click('预览约束编辑');
  await click('确认约束编辑');
  await wait(
    `document.querySelector('${prefix}').getAttribute('aria-busy')==='false'&&!${button('确认约束编辑')}`,
  );
  const created = await read();
  assert(created);
  assert.equal(JSON.parse(created).constraints.length, 1);
  assert(
    Math.abs(JSON.parse(created).constraints[0].minBend - Math.PI / 6) < 1e-8,
  );
  await field('target X', '0.7');
  await click('预览约束编辑');
  assert.equal(await read(), created);
  await click('确认约束编辑');
  await wait(
    `document.querySelector('${prefix}').getAttribute('aria-busy')==='false'&&!${button('确认约束编辑')}`,
  );
  const edited = await read();
  assert.equal(JSON.parse(edited).constraints[0].target[0], 0.7);
  await js(
    `(async()=>{const a=window.aiGameStudio,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;};const p=u(await a.projects.current());u(await a.projects.close());u(await a.projects.open(p.root));})()`,
  );
  window.webContents.reload();
  await wait(`!!document.querySelector('.ide-workspace')`);
  await open();
  await click('读取约束');
  await wait(
    `document.querySelector('${prefix} [aria-label="target X"]')?.value==='0.7'`,
  );
  assert.equal(await read(), edited);
  await click('预览撤销');
  await click('确认历史变更');
  await wait(
    `document.querySelector('${prefix} [aria-label="target X"]')?.value==='1'`,
  );
  assert.equal(await read(), created);
  const geometry = [];
  assert.equal(
    await js(
      `getComputedStyle(document.querySelector('${prefix} input[type="checkbox"]')).appearance`,
    ),
    'none',
  );
  for (const zoom of [1, 1.5]) {
    window.setBounds({ x: 80, y: 80, width: 960, height: 640 });
    window.webContents.setZoomFactor(zoom);
    await js(
      `document.querySelector('${prefix}').scrollIntoView({block:'start'});new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`,
    );
    const state = await js(
      `(()=>{const e=document.querySelector('${prefix}'),controls=[...e.querySelectorAll('input,select,button')];return{scroll:e.scrollWidth,width:e.clientWidth,controls:controls.map(c=>({font:parseFloat(getComputedStyle(c).fontSize),appearance:getComputedStyle(c).appearance,width:c.getBoundingClientRect().width}))};})()`,
    );
    assert(state.scroll <= state.width + 2, JSON.stringify(state));
    assert(
      state.controls.every(
        (c: { font: number; width: number }) => c.font <= 12 && c.width > 0,
      ),
    );
    geometry.push({ zoom, ...state });
    writeFileSync(
      join(evidence, `constraints-${zoom}.png`),
      (await window.webContents.capturePage()).toPNG(),
    );
  }
  window.webContents.setZoomFactor(1);
  window.setBounds({ x: 80, y: 80, width: 1440, height: 1000 });
  const sceneInfo = await js(
    `(async()=>{const a=window.aiGameStudio.workspace,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;};const path=JSON.parse(u(await a.readText('project.aigame.json')).source).entry.scene;return {path,source:u(await a.readText(path)).source};})()`,
  );
  const sceneRead = () =>
    js(
      `window.aiGameStudio.workspace.readText(${JSON.stringify(sceneInfo.path)}).then(r=>r.value.source)`,
    );
  const sceneOpen = async (ready = true) => {
    await js(
      `document.querySelector('.tree-row[title^="${sceneInfo.path}"]').click()`,
    );
    if (ready)
      await wait(
        `document.querySelector('[data-engine-viewport="scene"]')?.getAttribute('data-animation-resources-ready')==='1'`,
      );
    await wait(
      `!!Array.from(document.querySelectorAll('.outline-object-select')).find(e=>e.textContent.includes('Workshop robot'))`,
    );
    await js(
      `Array.from(document.querySelectorAll('.outline-object-select')).find(e=>e.textContent.includes('Workshop robot')).click()`,
    );
    await wait(`!!document.querySelector('[aria-label="场景 IK 约束绑定"]')`);
  };
  const sceneClick = async (label: string) => {
    const b = `Array.from(document.querySelectorAll('.scene-animation-editor button')).find(b=>b.textContent.trim()===${JSON.stringify(label)}&&!b.disabled)`;
    await wait(`!!${b}`);
    await js(`${b}.click()`);
  };
  const capture = async (name: string) => {
    await js(
      'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
    );
    const rect = await js(
      `(()=>{const r=document.querySelector('[data-engine-viewport="scene"] canvas').getBoundingClientRect();return{x:Math.round(r.x)+4,y:Math.round(r.y)+4,width:Math.floor(r.width)-8,height:Math.floor(r.height)-8};})()`,
    );
    const image = await window.webContents.capturePage(rect);
    writeFileSync(join(evidence, name + '.png'), image.toPNG());
    return image.toBitmap();
  };
  await sceneOpen();
  const plain = await capture('constraint-scene-plain');
  await js(
    `(()=>{const e=document.querySelector('[aria-label="场景约束文件"]');e.value='${resource}';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await sceneClick('预览约束绑定 / 刷新修订');
  assert.equal(await sceneRead(), sceneInfo.source);
  await sceneClick('确认约束绑定');
  await wait(
    `!!Array.from(document.querySelectorAll('.scene-animation-editor button')).find(b=>b.textContent==='撤销约束绑定'&&!b.disabled)`,
  );
  await wait(
    `document.querySelector('[data-engine-viewport="scene"]')?.getAttribute('data-animation-resources-ready')==='1'`,
  );
  const bound = await sceneRead();
  assert(
    JSON.parse(bound).objects.some(
      (o: { components: { data: { constraints?: unknown } }[] }) =>
        o.components.some((c) => c.data.constraints),
    ),
  );
  const bent = await capture('constraint-scene-bound');
  assert(!plain.equals(bent), 'Binding must change actual scene mesh');
  await sceneClick('撤销约束绑定');
  await wait(
    `!document.querySelector('.scene-animation-editor')?.textContent.includes('已绑定 IK 约束')`,
  );
  assert.equal(await sceneRead(), sceneInfo.source);
  await sceneClick('预览约束绑定 / 刷新修订');
  await sceneClick('确认约束绑定');
  await wait(
    `!!Array.from(document.querySelectorAll('.scene-animation-editor button')).find(b=>b.textContent==='继续编辑约束绑定')`,
  );
  const beforeRefresh = await sceneRead();
  await open();
  await click('读取约束');
  await wait(`!!document.querySelector('${prefix} [aria-label="target X"]')`);
  await field('target X', '-0.6');
  await click('预览约束编辑');
  await click('确认约束编辑');
  await wait(
    `document.querySelector('${prefix}').getAttribute('aria-busy')==='false'&&!${button('确认约束编辑')}`,
  );
  assert.equal(
    await sceneRead(),
    beforeRefresh,
    'Definition save must not silently rewrite scene',
  );
  await sceneOpen(false);
  await sceneClick('预览约束绑定 / 刷新修订');
  await sceneClick('确认约束绑定');
  await wait(
    `document.querySelector('[data-engine-viewport="scene"]')?.getAttribute('data-animation-resources-ready')==='1'`,
  );
  const refreshed = await sceneRead();
  assert.notEqual(refreshed, beforeRefresh);
  const moved = await capture('constraint-scene-refreshed');
  assert(!moved.equals(bent));
  await js(
    `(async()=>{const a=window.aiGameStudio,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;};const p=u(await a.projects.current());u(await a.projects.close());u(await a.projects.open(p.root));})()`,
  );
  window.webContents.reload();
  await wait(`!!document.querySelector('.ide-workspace')`);
  await sceneOpen();
  assert.equal(await sceneRead(), refreshed);
  const reopened = await capture('constraint-scene-reopened');
  assert(
    moved.equals(reopened),
    'Bound scene pixels must survive project reopen',
  );
  await sceneClick('解除约束绑定');
  await sceneClick('确认约束绑定');
  await wait(
    `document.querySelector('.scene-animation-editor')?.textContent.includes('尚未绑定 IK 约束')`,
  );
  assert(
    !JSON.parse(await sceneRead()).objects.some(
      (o: { components: { data: { constraints?: unknown } }[] }) =>
        o.components.some((c) => c.data.constraints),
    ),
  );
  writeFileSync(
    join(evidence, 'constraints-result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        previewNoWrite: true,
        cancelNoWrite: true,
        reopenedExact: true,
        undoExact: true,
        sceneBinding: true,
        scenePixelsChanged: true,
        sceneUndoExact: true,
        sceneUnbind: true,
        sceneRevisionRefresh: true,
        sceneReopenedPixelsExact: true,
        geometry,
      },
      null,
      2,
    ),
  );
  console.log('[p51-constraint-editor] ' + evidence);
}
