import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
export async function verifyImportNormalUi(
  window: BrowserWindow,
  evidence: string,
  js: BrowserWindow['webContents']['executeJavaScript'],
  wait: (expression: string) => Promise<void>,
) {
  const pbr = process.env.AIGAME_STUDIO_P44_IMPORT_PBR_ONLY === '1';
  const root = process.env.AIGAME_STUDIO_P36_GATE_PROJECT!,
    query = `(async()=>{const r=await window.aiGameStudio.workspace.execute('model.import.query',{importId:'${pbr ? 'import:pbr' : 'import:authored'}'});if(!r.ok)throw Error(r.error.message);return r.value.data})()`;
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
      "document.querySelector('.model-editor')?.dataset.modelStatus==='ready'",
    field = pbr ? '[aria-label="导入粗糙度"]' : '[aria-label="导入法线强度"]',
    selector = '[aria-label="导入材质法线贴图"]';
  await wait(ready);
  await wait(`!!document.querySelector('${field}')`);
  const click = async (label: string) => {
    await wait(
      `!!document.querySelector('[aria-label="${label}"]')&&!document.querySelector('[aria-label="${label}"]').disabled`,
    );
    await js(`document.querySelector('[aria-label="${label}"]').click()`);
  };
  const settle = () =>
    js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const input = async (value: string) => {
    await js(
      `(()=>{const e=document.querySelector('${field}');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
    await settle();
  };
  const synced = async () => {
    const q = await js(query);
    await wait(
      `document.querySelector('.model-inspector')?.dataset.importDescriptorHash===${JSON.stringify(q.descriptorHash)}`,
    );
    await wait(ready);
    return q;
  };
  if (pbr) {
    const mapSelector = '[aria-label="导入材质金属粗糙度贴图"]';
    await wait(`!!document.querySelector('${mapSelector}')`);
    await js(
      `(()=>{const e=document.querySelector('${mapSelector}');e.value='image:normal';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
    await settle();
    await click('预览金属粗糙度贴图修改');
    await wait(
      `!!document.querySelector('[aria-label="确认金属粗糙度贴图修改"]')`,
    );
    assert.deepEqual(readFileSync(join(root, path)), bytes);
    await click('确认金属粗糙度贴图修改');
    await wait(
      `(async()=>(await ${query}).descriptorHash!==${JSON.stringify(original.descriptorHash)})()`,
    );
    await synced();
    assert((await js(query)).document.materials[0].metallicRoughnessTexture);
    await click('撤销金属粗糙度贴图修改');
    await wait(
      `(async()=>(await ${query}).descriptorHash===${JSON.stringify(original.descriptorHash)})()`,
    );
    await synced();
    assert.deepEqual(readFileSync(join(root, path)), bytes);
    await input('1.1');
    await click('预览PBR 材质修改');
    await wait(
      "document.body.textContent.includes('Expected metallic and roughness')",
    );
    assert.deepEqual(readFileSync(join(root, path)), bytes);
    await input('0.8');
    await click('预览PBR 材质修改');
    await wait(`!!document.querySelector('[aria-label="确认PBR 材质修改"]')`);
    assert.deepEqual(readFileSync(join(root, path)), bytes);
    await click('确认PBR 材质修改');
    await wait(
      `(async()=>(await ${query}).document.materials[0].pbr.roughness===0.8)()`,
    );
    await synced();
    await click('撤销PBR 材质修改');
    await wait(
      `(async()=>(await ${query}).descriptorHash===${JSON.stringify(original.descriptorHash)})()`,
    );
    await synced();
    assert.deepEqual(readFileSync(join(root, path)), bytes);
    await js(
      `(()=>{const e=document.querySelector('[aria-label="导入 PBR 着色"]');e.value='off';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
    await settle();
    assert.equal(await js(`document.querySelector('${field}').disabled`), true);
    await click('预览PBR 材质修改');
    await click('确认PBR 材质修改');
    await wait(`(async()=>!(await ${query}).document.materials[0].pbr)()`);
    await synced();
    await click('撤销PBR 材质修改');
    await wait(
      `(async()=>(await ${query}).descriptorHash===${JSON.stringify(original.descriptorHash)})()`,
    );
    await synced();
  } else {
    await input('4.1');
    await click('预览法线强度修改');
    await wait(
      "document.body.textContent.includes('法线强度必须在 0 到 4 之间')",
    );
    assert.deepEqual(readFileSync(join(root, path)), bytes);
    await input('0');
    await click('预览法线强度修改');
    await wait(`!!document.querySelector('[aria-label="确认法线强度修改"]')`);
    assert.deepEqual(readFileSync(join(root, path)), bytes);
    await click('确认法线强度修改');
    await wait(
      `(async()=>(await ${query}).document.materials[0].normalTexture.scale===0)()`,
    );
    await synced();
    await click('撤销法线强度修改');
    await wait(
      `(async()=>(await ${query}).descriptorHash===${JSON.stringify(original.descriptorHash)})()`,
    );
    await synced();
    assert.deepEqual(readFileSync(join(root, path)), bytes);
    await js(
      `(()=>{const e=document.querySelector('${selector}');e.value='remove';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
    await click('预览法线贴图修改');
    await click('确认法线贴图修改');
    await wait(
      `(async()=>!(await ${query}).document.materials[0].normalTexture)()`,
    );
    await synced();
    assert.equal(await js(`document.querySelector('${field}').disabled`), true);
    await click('撤销法线贴图修改');
    await wait(
      `(async()=>(await ${query}).descriptorHash===${JSON.stringify(original.descriptorHash)})()`,
    );
    await synced();
    assert.deepEqual(readFileSync(join(root, path)), bytes);
  }
  window.setSize(960, 640);
  for (const zoom of [1, 1.5]) {
    window.webContents.setZoomFactor(zoom);
    await js(
      `document.querySelector('${field}').scrollIntoView({block:'center'})`,
    );
    await settle();
    const style = await js(
      `(()=>{const e=document.querySelector('${field}'),s=getComputedStyle(e),r=e.getBoundingClientRect();return {font:parseFloat(s.fontSize),appearance:s.appearance,visible:r.top>=0&&r.bottom<=innerHeight}})()`,
    );
    assert(
      style.font <= 12 && style.appearance === 'none' && style.visible,
      JSON.stringify(style),
    );
    writeFileSync(
      join(evidence, `import-normal-${zoom}.png`),
      (await window.webContents.capturePage()).toPNG(),
    );
  }
  window.webContents.setZoomFactor(1);
  return {
    importNormalUi: !pbr,
    importPbrUi: pbr,
    invalidRangeRejected: true,
    previewNoWrite: true,
    removeDisablesStrength: true,
    exactUiUndo: true,
    minimumSizeAndZoom: true,
    visualAcceptance: false,
  };
}
