import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
export async function verifyImportEmissionUi(
  window: BrowserWindow,
  evidence: string,
  js: BrowserWindow['webContents']['executeJavaScript'],
  wait: (expression: string) => Promise<void>,
) {
  const root = process.env.AIGAME_STUDIO_P36_GATE_PROJECT!,
    query = `(async()=>{const r=await window.aiGameStudio.workspace.execute('model.import.query',{importId:'import:emission'});if(!r.ok)throw Error(r.error.message);return r.value.data})()`;
  const original = await js(query),
    path = original.descriptorPath as string,
    bytes = readFileSync(join(root, path));
  const parts = path.split('/');
  for (let i = 1; i < parts.length; i++) {
    if (await js(`!!document.querySelector('.tree-row[title="${path}"]')`))
      break;
    const folder = parts.slice(0, i).join('/');
    await wait(`!!document.querySelector('.tree-row[title="${folder}"]')`);
    await js(`document.querySelector('.tree-row[title="${folder}"]').click()`);
  }
  await wait(`!!document.querySelector('.tree-row[title="${path}"]')`);
  await js(`document.querySelector('.tree-row[title="${path}"]').click()`);
  const ready =
    "document.querySelector('.model-editor')?.dataset.modelStatus==='ready'";
  await wait(ready);
  await wait(`!!document.querySelector('[aria-label="导入材质自发光贴图"]')`);
  await js(
    `(()=>{const e=document.querySelector('[aria-label="导入材质自发光贴图"]');e.value='image:base';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  const click = async (label: string) => {
    await wait(
      `!!document.querySelector('[aria-label="${label}"]')&&!document.querySelector('[aria-label="${label}"]').disabled`,
    );
    await js(`document.querySelector('[aria-label="${label}"]').click()`);
  };
  await click('预览自发光贴图修改');
  await wait(`!!document.querySelector('[aria-label="确认自发光贴图修改"]')`);
  assert.deepEqual(readFileSync(join(root, path)), bytes);
  await click('确认自发光贴图修改');
  const image = JSON.parse(
    readFileSync(join(root, 'assets/asset-manifest.json'), 'utf8'),
  ).assets.find((a: { id: string }) => a.id === 'image:base');
  await wait(
    `(async()=>((await ${query}).document.materials[0].emissiveTexture.imageHash===${JSON.stringify(image.sha256)}))()`,
  );
  await wait(ready);
  const assigned = await js(query);
  assert.deepEqual(
    assigned.document.materials[0].baseColorTexture,
    original.document.materials[0].baseColorTexture,
  );
  await wait(
    `document.querySelector('.model-inspector')?.dataset.importDescriptorHash===${JSON.stringify(assigned.descriptorHash)}`,
  );
  for (const [index, value] of [0.2, 0.4, 0.6].entries()) {
    await js(
      `(()=>{const e=document.querySelector('[aria-label="导入自发光 ${'RGB'[index]}"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'${value}');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
    await js('new Promise(r=>requestAnimationFrame(r))');
  }
  await click('预览材质自发光修改');
  await click('确认材质自发光修改');
  await wait(
    `(async()=>JSON.stringify((await ${query}).document.materials[0].emissiveFactor)==='[0.2,0.4,0.6]')()`,
  );
  await wait(ready);
  writeFileSync(
    join(evidence, 'import-emission-edited.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await click('撤销材质自发光修改');
  await wait(
    `(async()=>JSON.stringify((await ${query}).document.materials[0].emissiveFactor)==='[1,1,1]')()`,
  );
  await wait(ready);
  await click('撤销自发光贴图修改');
  await wait(
    `(async()=>(await ${query}).descriptorHash===${JSON.stringify(original.descriptorHash)})()`,
  );
  assert.deepEqual(readFileSync(join(root, path)), bytes);
  for (const zoom of [1, 1.5]) {
    window.webContents.setZoomFactor(zoom);
    await js(
      `document.querySelector('[aria-label="导入材质自发光贴图"]').scrollIntoView({block:'center'})`,
    );
    const style = await js(
      `(()=>{const e=document.querySelector('[aria-label="导入材质自发光贴图"]'),s=getComputedStyle(e),r=e.getBoundingClientRect();return {font:parseFloat(s.fontSize),appearance:s.appearance,visible:r.top>=0&&r.bottom<=innerHeight}})()`,
    );
    assert(
      style.font <= 12 && style.appearance === 'none' && style.visible,
      JSON.stringify(style),
    );
  }
  window.webContents.setZoomFactor(1);
  return {
    importEmissionTextureUi: true,
    emissionFactorUi: true,
    previewNoWrite: true,
    baseColorUnchanged: true,
    exactUiUndo: true,
    scaledSelector: true,
    visualAcceptance: false,
  };
}
