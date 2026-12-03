import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import { emissionTexturePixels } from '../../scripts/fixtures/emission-texture-pixels.ts';
import { readRgbaCapture } from '../../scripts/fixtures/read-rgba-capture.ts';
export async function verifyEmissionTextureUi(
  window: BrowserWindow,
  evidence: string,
  js: BrowserWindow['webContents']['executeJavaScript'],
  wait: (expression: string) => Promise<void>,
) {
  const root = process.env.AIGAME_STUDIO_P36_GATE_PROJECT!,
    relative = 'assets/materials/toon.material.json',
    path = join(root, relative),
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
    selector = '[aria-label="共享材质自发光贴图"]';
  await wait(ready);
  assert.equal(
    await js(`document.querySelector('${selector}').value`),
    'image:emission',
  );
  const capture = async (name: string) => {
    await js(
      `document.querySelector('.material-document-preview canvas').scrollIntoView({block:'center'})`,
    );
    await js(
      'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
    );
    const rect = await js(
      `(()=>{const r=document.querySelector('.material-document-preview canvas').getBoundingClientRect();return {x:Math.ceil(r.x),y:Math.ceil(r.y),width:Math.floor(r.width),height:Math.floor(r.height)}})()`,
    );
    const file = join(evidence, `${name}.png`);
    writeFileSync(file, (await window.webContents.capturePage(rect)).toPNG());
    return readRgbaCapture(file);
  };
  const before = emissionTexturePixels(
    (await capture('emission-ui-before')).pixels,
  );
  assert(before.red > 100 && before.green > 100, JSON.stringify(before));
  const change = async (id: string) => {
    await js(
      `(()=>{const e=document.querySelector('${selector}');e.value=${JSON.stringify(id)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
    await js('new Promise(r=>requestAnimationFrame(r))');
    await wait(ready);
    await js(
      `Array.from(document.querySelectorAll('.material-document button')).find(b=>b.textContent==='保存材质').click()`,
    );
    await wait(
      "document.querySelector('.material-document .model-editor-toolbar')?.textContent.includes('源文件已保存')",
    );
  };
  await change('image:base');
  assert.equal(
    JSON.parse(readFileSync(path, 'utf8')).emissiveTexture.resourceId,
    'image:base',
  );
  const swapped = (await capture('emission-ui-swapped')).pixels;
  let blue = 0;
  for (let i = 0; i < swapped.length; i += 4)
    if (swapped[i] < 3 && swapped[i + 1] < 3 && swapped[i + 2] > 250) blue++;
  assert(blue > 100);
  assert.equal(emissionTexturePixels(swapped).red, 0);
  await change('image:emission');
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), original);
  const restored = emissionTexturePixels(
    (await capture('emission-ui-restored')).pixels,
  );
  assert.deepEqual(restored, before);
  for (const zoom of [1, 1.5]) {
    window.webContents.setZoomFactor(zoom);
    await js(
      `document.querySelector('${selector}').scrollIntoView({block:'center'})`,
    );
    const style = await js(
      `(()=>{const e=document.querySelector('${selector}'),s=getComputedStyle(e),r=e.getBoundingClientRect();return {font:parseFloat(s.fontSize),appearance:s.appearance,visible:r.top>=0&&r.bottom<=innerHeight,count:e.options.length}})()`,
    );
    assert(
      style.font <= 12 &&
        style.appearance === 'none' &&
        style.visible &&
        style.count === 3,
      JSON.stringify(style),
    );
  }
  window.webContents.setZoomFactor(1);
  return {
    emissionTextureUiSave: true,
    swappedBluePixels: blue,
    restored,
    scaledSelector: true,
    visualAcceptance: false,
  };
}
