import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import { readRgbaCapture } from '../../scripts/fixtures/read-rgba-capture.ts';
export async function verifyNormalUi(
  window: BrowserWindow,
  evidence: string,
  js: BrowserWindow['webContents']['executeJavaScript'],
  wait: (expression: string) => Promise<void>,
) {
  const relative = 'assets/materials/normal.material.json',
    path = join(process.env.AIGAME_STUDIO_P36_GATE_PROJECT!, relative),
    original = JSON.parse(readFileSync(path, 'utf8'));
  for (const folder of ['assets', 'assets/materials'])
    if (
      !(await js(`!!document.querySelector('.tree-row[title="${relative}"]')`))
    )
      await js(
        `document.querySelector('.tree-row[title="${folder}"]')?.click()`,
      );
  await wait(`!!document.querySelector('.tree-row[title="${relative}"]')`);
  await js(`document.querySelector('.tree-row[title="${relative}"]').click()`);
  const ready =
      "document.querySelector('.material-document-preview output')?.textContent.includes('预览就绪')",
    field = '[aria-label="法线强度"]',
    selector = '[aria-label="共享材质法线贴图"]';
  await wait(ready);
  const settle = () =>
    js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const save = async () => {
    await settle();
    await wait(ready);
    await js(
      `Array.from(document.querySelectorAll('.material-document button')).find(b=>b.textContent==='保存材质').click()`,
    );
    await wait(
      "document.querySelector('.material-document .model-editor-toolbar')?.textContent.includes('源文件已保存')",
    );
  };
  const input = async (value: string) => {
    await js(
      `(()=>{const e=document.querySelector('${field}');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
    await settle();
    await js(
      `document.querySelector('${field}').dispatchEvent(new FocusEvent('focusout',{bubbles:true}))`,
    );
  };
  const capture = async (name: string) => {
    await js(
      `document.querySelector('.material-document-preview canvas').scrollIntoView({block:'center'})`,
    );
    await settle();
    const rect = await js(
      `(()=>{const r=document.querySelector('.material-document-preview canvas').getBoundingClientRect();return {x:Math.ceil(r.x),y:Math.ceil(r.y),width:Math.floor(r.width),height:Math.floor(r.height)}})()`,
    );
    const file = join(evidence, `${name}.png`);
    writeFileSync(file, (await window.webContents.capturePage(rect)).toPNG());
    return readRgbaCapture(file).pixels;
  };
  assert.equal(
    await js(`document.querySelector('${selector}').value`),
    original.normalTexture.resourceId,
  );
  const before = await capture('normal-material-before');
  await input('4.1');
  await wait(
    `document.querySelector('${field}').getAttribute('aria-invalid')==='true'`,
  );
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), original);
  await input('0');
  await save();
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).normalTexture.scale, 0);
  const zero = await capture('normal-material-zero');
  assert.equal(zero.length, before.length);
  let changed = 0;
  for (let i = 0; i < zero.length; i += 4)
    if (
      Math.abs(zero[i] - before[i]) +
        Math.abs(zero[i + 1] - before[i + 1]) +
        Math.abs(zero[i + 2] - before[i + 2]) >
      6
    )
      changed++;
  assert(changed > 100, `Normal sphere did not change: ${changed}`);
  await input('4');
  await save();
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).normalTexture.scale, 4);
  await js(
    `(()=>{const e=document.querySelector('${selector}');e.value='';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await save();
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).normalTexture, undefined);
  assert.equal(await js(`document.querySelector('${field}').disabled`), true);
  await js(
    `(()=>{const e=document.querySelector('${selector}');e.value=${JSON.stringify(original.normalTexture.resourceId)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await save();
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), original);
  assert.deepEqual(await capture('normal-material-restored'), before);
  window.setSize(960, 640);
  for (const zoom of [1, 1.5]) {
    window.webContents.setZoomFactor(zoom);
    await js(
      `document.querySelector('${field}').scrollIntoView({block:'center'})`,
    );
    await settle();
    const style = await js(
      `(()=>{const e=document.querySelector('${field}'),s=getComputedStyle(e),r=e.getBoundingClientRect(),d=document.querySelector('.material-document');return {font:parseFloat(s.fontSize),appearance:s.appearance,visible:r.top>=0&&r.bottom<=innerHeight,overflow:d.scrollWidth>d.clientWidth+1}})()`,
    );
    assert(
      style.font <= 12 &&
        style.appearance === 'none' &&
        style.visible &&
        !style.overflow,
      JSON.stringify(style),
    );
    writeFileSync(
      join(evidence, `normal-material-${zoom}.png`),
      (await window.webContents.capturePage()).toPNG(),
    );
  }
  window.webContents.setZoomFactor(1);
  return {
    normalMaterialUi: true,
    changedPixels: changed,
    invalidRejected: true,
    removeDisablesStrength: true,
    restoreExact: true,
    minimumSizeAndZoom: true,
    visualAcceptance: false,
  };
}
