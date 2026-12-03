import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';

export async function verifyAnimationLayerWorkbench(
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
      join(evidence, 'layer-failure.png'),
      (await window.webContents.capturePage()).toPNG(),
    );
    throw Error(
      'Layer Workbench timeout: ' +
        code +
        ': ' +
        (await js('document.body.innerText')),
    );
  };
  const scope = '[aria-label="场景动画绑定"]';
  const click = async (label: string) => {
    const selector = `Array.from(document.querySelectorAll('${scope} button')).find(b=>b.textContent.trim()===${JSON.stringify(label)}&&!b.disabled)`;
    await wait(`!!(${selector})`);
    await js(`${selector}.click()`);
  };
  const select = (label: string, value: string) =>
    js(
      `(()=>{const e=document.querySelector('[aria-label="${label}"]');e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
  const fixture = await js(
    `(async()=>{const api=window.aiGameStudio.workspace,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;};const project=JSON.parse(u(await api.readText('project.aigame.json')).source),scene=project.entry.scene,doc=JSON.parse(u(await api.readText(scene)).source);const object=doc.objects.find(o=>o.components.some(c=>c.type==='render:mesh3d'));const binding=object.components.find(c=>c.type==='render:mesh3d').data.animation;return {scene,name:object.name,objectId:object.id,sourcePath:binding.sourcePath,machinePath:binding.layerStack.path};})()`,
  );
  const openTarget = async () => {
    await wait(
      `!!document.querySelector('.tree-row[title^="${fixture.scene}"]')`,
    );
    await js(
      `document.querySelector('.tree-row[title^="${fixture.scene}"]').click()`,
    );
    const target = `Array.from(document.querySelectorAll('.outline-object-select')).find(e=>e.textContent.includes(${JSON.stringify(fixture.name)}))`;
    await wait(`!!(${target})`);
    await js(`${target}.click()`);
    await wait(`!!document.querySelector('${scope}')`);
  };
  const read = () =>
    js(
      `window.aiGameStudio.workspace.readText(${JSON.stringify(fixture.scene)}).then(r=>{if(!r.ok)throw Error(r.error.message);return r.value.source})`,
    );
  await openTarget();
  await select('绑定动画源', fixture.sourcePath);
  await click('读取可绑定片段');
  await wait(`!!document.querySelector('[aria-label="绑定动画状态机"]')`);
  await select('绑定动画状态机', fixture.machinePath);
  const before = await read();
  await click('预览动画绑定');
  await wait(
    `!!Array.from(document.querySelectorAll('${scope} button')).find(b=>b.textContent==='确认动画绑定')`,
  );
  assert.equal(await read(), before);
  await click('确认动画绑定');
  await click('继续编辑动画绑定');
  await wait(`!!document.querySelector('[aria-label="层栈参数 upper"]')`);
  await js(
    `(()=>{const e=document.querySelector('[aria-label="层栈参数 upper"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'0.5');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await click('预览层栈参数');
  await click('确认动画绑定');
  await click('继续编辑动画绑定');
  const saved = await read();
  assert.equal(
    JSON.parse(saved)
      .objects.find((o: { id: string }) => o.id === fixture.objectId)
      .components.find((c: { type: string }) => c.type === 'render:mesh3d').data
      .animation.layerStack.state.parameters.upper,
    0.5,
  );
  await wait(
    `document.querySelector('[data-engine-viewport="scene"]')?.getAttribute('data-animation-resources-ready')==='1'`,
  );
  writeFileSync(
    join(evidence, 'layer-bound.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  const play = `document.querySelector('button[title="运行游戏"]')`;
  await wait(`!!(${play})`);
  await js(`${play}.click()`);
  await wait(
    `window.aiGameStudio.workspace.snapshot().then(r=>r.ok&&r.value.runtime.tick>10)`,
  );
  await js(`document.querySelector('button[title="暂停"]').click()`);
  await wait(
    `window.aiGameStudio.workspace.snapshot().then(r=>r.ok&&r.value.runtime.status==='paused')`,
  );
  const paused = await js(
    'window.aiGameStudio.workspace.snapshot().then(r=>r.value.runtime)',
  );
  await new Promise((r) => setTimeout(r, 180));
  const held = await js(
    'window.aiGameStudio.workspace.snapshot().then(r=>r.value.runtime)',
  );
  assert.equal(held.tick, paused.tick);
  assert.deepEqual(paused.diagnostics, []);
  const drawables = paused.renderSnapshot.payload.drawables;
  const controlled = drawables.find(
    (d: { objectId: string }) => d.objectId === fixture.objectId,
  );
  assert.equal(controlled.animation.layerStack.state.parameters.upper, 1);
  assert(
    Object.values(
      controlled.animation.layerStack.state.playbacks as Record<
        string,
        { speed: { numerator: number; denominator: number } }
      >,
    ).some((p) => p.speed.numerator === 1 && p.speed.denominator === 2),
    'Live script must control one leaf speed',
  );
  const independent = drawables.find(
    (d: { objectId: string; animation?: unknown }) =>
      d.objectId !== fixture.objectId && d.animation,
  );
  assert.equal(independent.animation.layerStack.state.parameters.upper, 0);
  for (const drawable of drawables)
    assert.equal(
      drawable.animation.layerStack.state.tick,
      paused.renderSnapshot.tick,
    );
  await wait(
    `document.querySelector('[data-engine-viewport="game"]')?.getAttribute('data-animation-resources-ready')==='1'`,
  );
  await js(
    `document.querySelector('[data-engine-viewport="game"]').scrollIntoView({block:'center'})`,
  );
  const viewport = await js(
    `(()=>{const e=document.querySelector('[data-engine-viewport="game"]'),c=e.querySelector('canvas');return {viewport:e.getBoundingClientRect().toJSON(),canvas:c?.getBoundingClientRect().toJSON(),width:c?.width,height:c?.height,text:e.innerText};})()`,
  );
  assert(
    viewport.canvas?.width > 100 && viewport.canvas?.height > 100,
    JSON.stringify(viewport),
  );
  writeFileSync(
    join(evidence, 'layer-viewport.json'),
    JSON.stringify(viewport, null, 2),
  );
  writeFileSync(
    join(evidence, 'layer-running-paused.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  assert.equal(await read(), saved, 'Runtime edited authoring scene');
  await js(`document.querySelector('button[title="继续游戏"]').click()`);
  await wait(
    `window.aiGameStudio.workspace.snapshot().then(r=>r.ok&&r.value.runtime.tick>${paused.tick})`,
  );
  await js(
    `(async()=>{const api=window.aiGameStudio,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;};u(await api.workspace.execute('runtime.stop'));const p=u(await api.projects.current());u(await api.projects.close());u(await api.projects.open(p.root));})()`,
  );
  window.webContents.reload();
  await wait(`!!document.querySelector('.ide-workspace')`);
  await openTarget();
  await wait(
    `document.querySelector('[aria-label="层栈参数 upper"]')?.value==='0.5'`,
  );
  assert.equal(await read(), saved);
  writeFileSync(
    join(evidence, 'layer-reopened.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  writeFileSync(
    join(evidence, 'layer-workbench.json'),
    JSON.stringify(
      { status: 'PASS', fixture, paused, held, reopened: true },
      null,
      2,
    ),
  );
  console.log('[p49-layer-workbench] ' + evidence);
}
