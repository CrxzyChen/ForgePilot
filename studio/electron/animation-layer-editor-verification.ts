import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
export async function verifyAnimationLayerEditor(
  window: BrowserWindow,
  evidence: string,
) {
  const path = 'animations/layers/robot.layers.json';
  const js = (code: string) => window.webContents.executeJavaScript(code);
  const capture = async (name: string) => {
    await js(
      'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
    );
    writeFileSync(
      join(evidence, name + '.png'),
      (await window.webContents.capturePage()).toPNG(),
    );
  };
  const wait = async (code: string) => {
    for (let i = 0; i < 400; i++) {
      if (await js(code)) return;
      await new Promise((r) => setTimeout(r, 25));
    }
    await capture('layer-failure');
    throw Error(code + ': ' + (await js('document.body.innerText')));
  };
  const read = () =>
    js(
      `window.aiGameStudio.workspace.readText('${path}').then(r=>{if(!r.ok)throw Error(r.error.message);return r.value.source;})`,
    );
  const click = async (text: string) => {
    const target = `Array.from(document.querySelectorAll('.animation-layer-editor button')).find(b=>b.textContent.trim()===${JSON.stringify(text)}&&!b.disabled)`;
    await wait(`!!(${target})`);
    await js(`${target}.scrollIntoView({block:'center'});${target}.click()`);
  };
  const open = async () => {
    const row = `document.querySelector('.tree-row[title^="${path}"]')`;
    await wait(`!!(${row})`);
    await js(`${row}.click()`);
    await wait(`!!document.querySelector('.animation-layer-editor')`);
    await click('读取动画分层');
    await wait(`!!document.querySelector('.animation-machine-fields')`);
  };
  window.setBounds({ x: 80, y: 80, width: 1440, height: 1000 });
  const before = await read();
  await open();
  const select = async (label: string, value: string) => {
    await js(
      `(()=>{const e=document.querySelector('[aria-label='+${JSON.stringify(JSON.stringify(label))}+']');e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
  };
  const input = async (label: string, value: string) => {
    await js(
      `(()=>{const e=document.querySelector('[aria-label='+${JSON.stringify(JSON.stringify(label))}+']');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
  };
  await js(
    `document.querySelector('[aria-label="层遮罩范围 layer:upper"]').closest('details').open=true`,
  );
  await select('层遮罩范围 layer:upper', 'all');
  await select('层遮罩范围 layer:upper', 'selected');
  const maskTargets = JSON.parse(before).layers[0].mask;
  for (const target of maskTargets) {
    await select('新增遮罩目标 layer:upper', target.id);
    await click('添加遮罩目标');
    await input('遮罩权重 layer:upper ' + target.id, '0.5');
  }
  assert.equal(
    await js(
      `Array.from(document.querySelectorAll('.animation-layer-editor button')).find(b=>b.textContent.trim()==='添加遮罩目标').disabled`,
    ),
    true,
  );
  await click('添加动画层');
  await js(
    `(()=>{const e=document.querySelector('[aria-label="层权重来源 layer:upper"]');e.value='constant';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await wait(`!!document.querySelector('[aria-label="层权重 layer:upper"]')`);
  await js(
    `(()=>{const e=document.querySelector('[aria-label="层权重 layer:upper"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'0.25');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await js(
    `(()=>{const e=document.querySelector('[aria-label="层混合方式 layer:upper"]');e.value='additive';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await click('下移 layer:upper');
  await js(`document.querySelector('.animation-blend-trees').open=true`);
  await click('添加片段节点 tree:lower');
  await click('添加混合节点 tree:lower');
  const blendId = await js(
    `document.querySelector('[data-tree-id="tree:lower"] input[aria-label^="混合参数 "]').getAttribute('aria-label').slice('混合参数 '.length)`,
  );
  await js(
    `(()=>{const e=document.querySelector('[aria-label="混合树根节点 tree:lower"]');e.value=${JSON.stringify(blendId)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await js(
    `(()=>{const e=document.querySelector('[aria-label="混合阈值 ${blendId} 1"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'2');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await input(`混合阈值 ${blendId} 1`, '0');
  await click('预览动画分层编辑');
  await wait(
    `!!document.querySelector('.animation-layer-editor [role="alert"]') && document.querySelector('.animation-layer-editor').getAttribute('aria-busy')==='false'`,
  );
  assert.equal(await read(), before);
  await input(`混合阈值 ${blendId} 1`, '2');
  await js(
    `document.querySelector('[data-node-id="${blendId}"]').scrollIntoView({block:'center'})`,
  );
  await capture('blend-tree-edited');
  await click('预览动画分层编辑');
  await wait(
    `document.querySelector('.animation-layer-editor').textContent.includes('动画分层变更已预览')`,
  );
  assert.equal(await read(), before);
  await js(
    `Array.from(document.querySelectorAll('.animation-layer-editor button')).find(b=>b.textContent==='确认动画分层编辑').scrollIntoView({block:'center'})`,
  );
  await capture('layer-preview');
  await click('确认动画分层编辑');
  await wait(
    `!!Array.from(document.querySelectorAll('.animation-layer-editor button')).find(b=>b.textContent==='预览撤销'&&!b.disabled)`,
  );
  const edited = JSON.parse(await read());
  assert.equal(edited.layers.length, 2);
  assert.equal(edited.layers[1].id, 'layer:upper');
  assert.equal(edited.layers[1].weight, 0.25);
  assert.equal(edited.layers[1].mode, 'additive');
  assert.equal(edited.layers[1].referenceTreeId, null);
  assert.deepEqual(
    edited.layers[1].mask,
    maskTargets.map((t: { id: string; kind: string }) => ({
      ...t,
      weight: 0.5,
    })),
  );
  const tree = edited.trees.find((t: { id: string }) => t.id === 'tree:lower');
  assert.equal(tree.rootId, blendId);
  assert.equal(tree.nodes.length, 3);
  assert.equal(
    tree.nodes.find((n: { id: string }) => n.id === blendId).children[1]
      .threshold,
    2,
  );
  assert.equal(
    new Set(
      tree.nodes
        .filter((n: { kind: string }) => n.kind === 'clip')
        .map(
          (n: { playback: { instanceId: string } }) => n.playback.instanceId,
        ),
    ).size,
    2,
  );

  await click('预览撤销');
  await click('确认历史变更');
  await wait(
    `document.querySelector('.animation-history')?.getAttribute('aria-busy')==='false'`,
  );
  await wait(
    `document.querySelector('.animation-layer-editor').getAttribute('aria-busy')==='false'`,
  );
  assert.equal(await read(), before);
  await js(
    `(async()=>{const a=window.aiGameStudio,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;};const p=u(await a.projects.current());u(await a.projects.close());u(await a.projects.open(p.root));})()`,
  );
  window.webContents.reload();
  await wait(`!!document.querySelector('.ide-workspace')`);
  await open();
  assert.equal(await read(), before);
  window.setBounds({ x: 80, y: 80, width: 960, height: 640 });
  window.webContents.setZoomFactor(1.5);
  await js(
    `document.querySelector('.animation-layer-editor').scrollIntoView({block:'start'})`,
  );
  await capture('layer-reopened-150');
  const geometry = await js(
    `(()=>{const e=document.querySelector('.animation-layer-editor'),r=e.getBoundingClientRect();return {width:r.width,height:r.height,font:getComputedStyle(e.querySelector('button')).fontSize,scrollWidth:e.scrollWidth,clientWidth:e.clientWidth};})()`,
  );
  assert(geometry.width > 100 && geometry.height > 60);
  assert(parseFloat(geometry.font) <= 12);
  assert(
    geometry.scrollWidth <= geometry.clientWidth + 2,
    JSON.stringify(geometry),
  );
  writeFileSync(
    join(evidence, 'layer-editor.json'),
    JSON.stringify(
      { status: 'PASS', edited, geometry, reopened: true, undoExact: true },
      null,
      2,
    ),
  );
  console.log('[p50-layer-editor] ' + evidence);
}
