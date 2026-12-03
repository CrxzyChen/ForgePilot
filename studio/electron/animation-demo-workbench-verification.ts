import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';

export async function verifyAnimationDemoWorkbench(
  window: BrowserWindow,
  evidence: string,
) {
  window.setBounds({ x: 80, y: 80, width: 1440, height: 1000 });
  const js = (code: string) => window.webContents.executeJavaScript(code);
  const capture = async (name: string) =>
    writeFileSync(
      join(evidence, name + '.png'),
      (await window.webContents.capturePage()).toPNG(),
    );
  const wait = async (code: string) => {
    for (let i = 0; i < 400; i++) {
      if (await js(code)) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    await capture('demo-failure');
    throw Error(
      'Demo Workbench timeout: ' +
        code +
        ': ' +
        (await js('document.body.innerText')),
    );
  };
  const fixture = await js(
    `(async()=>{const a=window.aiGameStudio.workspace,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;},manifest=JSON.parse(u(await a.readText('project.aigame.json')).source),path=manifest.entry.scene,source=u(await a.readText(path)).source;return {path,source};})()`,
  );
  const ready = async (kind: string) =>
    wait(
      `document.querySelector('[data-engine-viewport="${kind}"]')?.getAttribute('data-animation-resources-ready')==='1'&&document.querySelector('[data-engine-viewport="${kind}"]')?.getAttribute('data-model-resources-ready')==='1'`,
    );
  const open = async () => {
    const selector = `document.querySelector('.tree-row[title^="${fixture.path}"]')`;
    await wait(`!!(${selector})`);
    await js(`${selector}.click()`);
    await ready('scene');
    await wait(
      `document.querySelector('.scene-canvas')?.dataset.socketPreview==='ready'`,
    );
    const owner = `Array.from(document.querySelectorAll('.outline-object-select')).find(e=>e.textContent.includes('Workshop robot'))`;
    await wait(`!!(${owner})`);
    await js(`${owner}.click()`);
    await wait(`!!document.querySelector('[aria-label="层栈参数 aim"]')`);
  };
  const read = () =>
    js(
      `window.aiGameStudio.workspace.readText(${JSON.stringify(fixture.path)}).then(r=>r.value.source)`,
    );
  await open();
  await capture('demo-bound');
  await js(`document.querySelector('button[title="运行游戏"]').click()`);
  await wait(
    `window.aiGameStudio.workspace.snapshot().then(r=>r.ok&&r.value.runtime.tick>61)`,
  );
  await js(`document.querySelector('button[title="暂停"]').click()`);
  await wait(
    `window.aiGameStudio.workspace.snapshot().then(r=>r.ok&&r.value.runtime.status==='paused')`,
  );
  const paused = await js(
    'window.aiGameStudio.workspace.snapshot().then(r=>r.value.runtime)',
  );
  assert.deepEqual(paused.diagnostics, []);
  const snapshot = paused.renderSnapshot;
  const owner = snapshot.payload.drawables.find(
    (d: { animation?: unknown }) => d.animation,
  );
  const follower = snapshot.payload.drawables.find(
    (d: { worldMatrix?: unknown }) => d.worldMatrix,
  );
  const state = owner.animation.layerStack.state;
  assert.equal(state.tick, snapshot.tick);
  assert.equal(state.parameters.aim, 1);
  assert.equal(state.playbacks['animation-instance:lower'].playing, true);
  assert.equal(state.playbacks['animation-instance:upper'].playing, true);
  const phase = snapshot.tick % 60,
    angle =
      ((phase <= 30 ? phase / 30 : (60 - phase) / 30) * 70 * Math.PI) / 180;
  assert(
    Math.abs(follower.worldMatrix[12] - (0.58 + 0.7 * Math.sin(angle))) < 1e-6,
  );
  assert(
    Math.abs(follower.worldMatrix[13] - (1.45 - 0.7 * Math.cos(angle))) < 1e-6,
  );
  await new Promise((r) => setTimeout(r, 180));
  const held = await js(
    'window.aiGameStudio.workspace.snapshot().then(r=>r.value.runtime)',
  );
  assert.equal(held.tick, paused.tick);
  await ready('game');
  await js(
    `document.querySelector('[data-engine-viewport="game"]').scrollIntoView({block:'center'})`,
  );
  await capture('demo-paused');
  assert.equal(await read(), fixture.source, 'Runtime changed authoring scene');
  await js(`document.querySelector('button[title="继续游戏"]').click()`);
  await wait(
    `window.aiGameStudio.workspace.snapshot().then(r=>r.ok&&r.value.runtime.tick>${paused.tick})`,
  );
  await js(
    `(async()=>{const a=window.aiGameStudio,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;};u(await a.workspace.execute('runtime.stop'));const p=u(await a.projects.current());u(await a.projects.close());u(await a.projects.open(p.root));})()`,
  );
  window.webContents.reload();
  await wait(`!!document.querySelector('.ide-workspace')`);
  await open();
  assert.equal(await read(), fixture.source);
  await capture('demo-reopened');
  writeFileSync(
    join(evidence, 'demo-workbench.json'),
    JSON.stringify({ status: 'PASS', paused, held, reopened: true }, null, 2),
  );
  console.log('[p49-demo-workbench] ' + evidence);
}
