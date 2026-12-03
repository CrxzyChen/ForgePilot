import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
export async function verifyPbrUi(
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
    "document.querySelector('.material-document-preview output')?.textContent.includes('预览就绪')";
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
  const mode = async (value: string) => {
    await js(
      `(()=>{const e=document.querySelector('[aria-label="材质着色方式"]');e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
    await settle();
  };
  const input = async (label: string, value: string) => {
    await js(
      `(()=>{const e=document.querySelector('[aria-label="${label}"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
    await settle();
    await js(
      `document.querySelector('[aria-label="${label}"]').dispatchEvent(new FocusEvent('focusout',{bubbles:true}))`,
    );
    await settle();
  };
  await wait(ready);
  await mode('pbr');
  await wait(ready);
  assert.deepEqual(
    JSON.parse(readFileSync(path, 'utf8')),
    original,
    'Preview must not save automatically',
  );
  await input('金属度', '1.1');
  await wait(
    `document.querySelector('[aria-label="金属度"]').getAttribute('aria-invalid')==='true'`,
  );
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), original);
  await input('金属度', '1');
  await input('粗糙度', '0.2');
  await save();
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')).pbr, {
    metallic: 1,
    roughness: 0.2,
  });
  const textureSelector = '[aria-label="共享材质金属粗糙度贴图"]';
  await wait(`!!document.querySelector('${textureSelector}')`);
  const textureId = await js(
    `(()=>{const e=document.querySelector('${textureSelector}');return Array.from(e.options).find(o=>o.value)?.value})()`,
  );
  assert(textureId, 'Fixture needs a registered image');
  await js(
    `(()=>{const e=document.querySelector('${textureSelector}');e.value=${JSON.stringify(textureId)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await save();
  assert.equal(
    JSON.parse(readFileSync(path, 'utf8')).metallicRoughnessTexture.resourceId,
    textureId,
  );
  window.setSize(960, 640);
  for (const zoom of [1, 1.5]) {
    window.webContents.setZoomFactor(zoom);
    await js(
      `document.querySelector('[aria-label="粗糙度"]').scrollIntoView({block:'center'})`,
    );
    await settle();
    const style = await js(
      `(()=>{const e=document.querySelector('[aria-label="粗糙度"]'),s=getComputedStyle(e),r=e.getBoundingClientRect(),d=document.querySelector('.material-document');return {font:parseFloat(s.fontSize),appearance:s.appearance,visible:r.top>=0&&r.bottom<=innerHeight,overflow:d.scrollWidth>d.clientWidth+1}})()`,
    );
    assert(
      style.font <= 12 &&
        style.appearance === 'none' &&
        style.visible &&
        !style.overflow,
      JSON.stringify(style),
    );
    writeFileSync(
      join(evidence, `pbr-material-${zoom}.png`),
      (await window.webContents.capturePage()).toPNG(),
    );
  }
  window.webContents.setZoomFactor(1);
  await mode('toon');
  await save();
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).pbr, undefined);
  assert.equal(
    JSON.parse(readFileSync(path, 'utf8')).metallicRoughnessTexture,
    undefined,
  );
  assert(JSON.parse(readFileSync(path, 'utf8')).toon);
  await mode('diffuse');
  await save();
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), original);
  return {
    pbrMaterialUi: true,
    invalidRejected: true,
    previewNotSaved: true,
    modeExclusive: true,
    restoreExact: true,
    minimumSizeAndZoom: true,
    visualAcceptance: false,
  };
}
