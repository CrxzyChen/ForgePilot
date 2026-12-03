import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import { applyModelOperations } from '../model/model-commands.ts';
export async function verifyRelaxUi(
  window: BrowserWindow,
  evidence: string,
  js: BrowserWindow['webContents']['executeJavaScript'],
  wait: (expression: string) => Promise<void>,
) {
  const path = join(
      process.env.AIGAME_STUDIO_P36_GATE_PROJECT!,
      'models/bust.model.json',
    ),
    original = readFileSync(path, 'utf8');
  const ready =
    "document.querySelector('.model-editor')?.dataset.modelStatus==='ready'";
  const frame = () =>
    js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const click = async (selector: string) => {
    await wait(
      `!!document.querySelector(${JSON.stringify(selector)})&&!document.querySelector(${JSON.stringify(selector)}).disabled`,
    );
    await js(`document.querySelector(${JSON.stringify(selector)}).click()`);
    await frame();
  };
  const set = async (label: string, value: string) => {
    await wait(`!!document.querySelector('[aria-label="${label}"]')`);
    await js(
      `(()=>{const e=document.querySelector('[aria-label="${label}"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
    await frame();
  };
  const save = async () => {
    await wait(
      `${ready}&&document.querySelector('.model-editor-toolbar')?.textContent.includes('源文件未保存')&&!document.querySelector('form[aria-busy="true"]')`,
    );
    window.webContents.sendInputEvent({
      type: 'keyDown',
      keyCode: 'S',
      modifiers: ['control'],
    });
    window.webContents.sendInputEvent({
      type: 'keyUp',
      keyCode: 'S',
      modifiers: ['control'],
    });
    await wait(
      "document.querySelector('.model-editor-toolbar')?.textContent.includes('源文件已保存')",
    );
  };
  await click('.tree-row[title^="models/bust.model.json"]');
  await wait(ready);
  await click('.model-part-row[data-model-part="part:bust"]');
  await set(
    '平滑顶点 ID',
    'vertex:cheek-front, vertex:cheek-front-r1, vertex:cheek-front-l1',
  );
  await set('局部平滑次数', '21');
  await click('[aria-label="应用局部平滑"]');
  await wait(
    '!!document.querySelector(\'[aria-label="控制网格局部平滑"] [role="alert"]\')',
  );
  assert.equal(readFileSync(path, 'utf8'), original);
  await set('局部平滑次数', '2');
  await click('[aria-label="应用局部平滑"]');
  await wait(ready);
  assert.equal(readFileSync(path, 'utf8'), original);
  await save();
  assert.equal(
    readFileSync(path, 'utf8'),
    applyModelOperations(original, [
      {
        kind: 'mesh.vertices.relax',
        partId: 'part:bust',
        vertexIds: [
          'vertex:cheek-front',
          'vertex:cheek-front-r1',
          'vertex:cheek-front-l1',
        ],
        strength: 0.25,
        iterations: 2,
      },
    ]),
  );
  for (const zoom of [1, 1.5]) {
    window.setSize(960, 640);
    window.webContents.setZoomFactor(zoom);
    await frame();
    await js(
      "document.querySelector('[aria-label=\"应用局部平滑\"]').scrollIntoView({block:'center'})",
    );
    await frame();
    const style = await js(
      `(()=>{const e=document.querySelector('[aria-label="应用局部平滑"]'),f=e.closest('form'),s=getComputedStyle(e),r=e.getBoundingClientRect();return {font:parseFloat(s.fontSize),visible:r.top>=0&&r.bottom<=innerHeight,overflow:f.scrollWidth>f.clientWidth+1}})()`,
    );
    assert(
      style.font <= 12 && style.visible && !style.overflow,
      JSON.stringify(style),
    );
    const tabs = await js(
      `(()=>{const nav=document.querySelector('.bottom-dock > nav'),items=[...nav.querySelectorAll('button:not(.bottom-close)')];const nowrap=items.every(e=>getComputedStyle(e).whiteSpace==='nowrap'&&getComputedStyle(e).flexShrink==='0');nav.scrollLeft=nav.scrollWidth;const last=items.at(-1);last.click();const close=nav.querySelector('.bottom-close').getBoundingClientRect(),bounds=nav.getBoundingClientRect();return {nowrap,scrollable:nav.scrollWidth<=nav.clientWidth||nav.scrollLeft>0,closeVisible:close.left>=bounds.left&&close.right<=bounds.right+1}})()`,
    );
    assert(
      tabs.nowrap && tabs.scrollable && tabs.closeVisible,
      JSON.stringify(tabs),
    );
    await frame();
    assert(
      await js(
        "document.querySelector('.bottom-dock > nav button.active')?.textContent.includes('事件时间线')",
      ),
    );
    await js(
      "(()=>{const nav=document.querySelector('.bottom-dock > nav');nav.querySelector('button').click();nav.scrollLeft=0;})()",
    );
    await frame();
    writeFileSync(
      join(evidence, `relax-${zoom}.png`),
      (await window.webContents.capturePage()).toPNG(),
    );
  }
  window.webContents.setZoomFactor(1);
  await click('[aria-label="撤销模型修改"]');
  await save();
  assert.equal(readFileSync(path, 'utf8'), original);
  return {
    relaxUiParity: true,
    saveUndo: true,
    invalidRejected: true,
    scaledControls: true,
    bottomTabsSingleLineScrollable: true,
    visualAcceptance: false,
  };
}
