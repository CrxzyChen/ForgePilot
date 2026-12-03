import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import type { BrowserWindow } from 'electron';
import { verifyMaterialGenerationUi } from './material-generation-ui-verification.ts';
import { verifyMaterialHistoryUi } from './material-history-ui-verification.ts';
export async function verifyMaterialUi(
  window: BrowserWindow,
  evidence: string,
  js: BrowserWindow['webContents']['executeJavaScript'],
  wait: (expression: string) => Promise<void>,
) {
  const root = process.env.AIGAME_STUDIO_P36_GATE_PROJECT!,
    path = join(root, 'assets/materials/shared.material.json'),
    original = readFileSync(path, 'utf8'),
    manifestPath = join(root, 'assets/asset-manifest.json'),
    originalManifest = readFileSync(manifestPath, 'utf8');
  await js(
    `window.__materialColors=[];const original=WebGL2RenderingContext.prototype.uniform4fv;WebGL2RenderingContext.prototype.uniform4fv=function(location,data,...rest){window.__materialColors.push(Array.from(data));return original.call(this,location,data,...rest)};void 0;`,
  );
  await wait(
    `!!document.querySelector('.tree-row[title^="models/control.model.json"]')`,
  );
  await js(
    `document.querySelector('.tree-row[title^="models/control.model.json"]').click()`,
  );
  const ready =
    "document.querySelector('.model-editor')?.dataset.modelStatus==='ready'";
  await wait(ready);
  await wait(
    'window.__materialColors.some(c=>Math.abs(c[2]-.9)<.001&&Math.abs(c[0]-.1)<.001)',
  );
  const modelPath = join(root, 'models/control.model.json'),
    modelOriginal = readFileSync(modelPath, 'utf8');
  await js(
    `(()=>{const e=document.querySelector('[aria-label="模型名称"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'Shared edited');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await js('new Promise(r=>requestAnimationFrame(r))');
  await js(
    `document.querySelector('[aria-label="模型名称"]').dispatchEvent(new FocusEvent('focusout',{bubbles:true}))`,
  );
  await wait(
    "document.querySelector('.model-editor-toolbar')?.textContent.includes('源文件未保存')",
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
  assert.equal(
    JSON.parse(readFileSync(modelPath, 'utf8')).name,
    'Shared edited',
  );
  await js(`document.querySelector('[aria-label="撤销模型修改"]').click()`);
  await wait(
    "document.querySelector('.model-editor-toolbar')?.textContent.includes('源文件未保存')",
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
  assert.equal(readFileSync(modelPath, 'utf8'), modelOriginal);
  assert(
    await js(
      `document.querySelector('[aria-label="共享材质来源 material:clay"]')?.textContent.includes('material:shared')`,
    ),
  );
  assert.equal(
    await js(
      `!!document.querySelector('[aria-label="底色贴图 material:clay"]')`,
    ),
    false,
  );
  writeFileSync(
    join(evidence, 'material-blue.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  const red = JSON.stringify({
    ...JSON.parse(original),
    baseColor: [0.9, 0.1, 0.2, 1],
  });
  writeFileSync(path, red);
  await wait(
    "document.querySelector('.model-editor')?.dataset.modelStatus==='failed'",
  );
  assert(
    (await js("document.querySelector('.model-editor').textContent")).includes(
      '材质',
    ),
  );
  const manifest = JSON.parse(originalManifest),
    asset = manifest.assets.find(
      (a: { id: string }) => a.id === 'material:shared',
    );
  asset.bytes = Buffer.byteLength(red);
  asset.sha256 = createHash('sha256').update(red).digest('hex');
  writeFileSync(manifestPath, JSON.stringify(manifest));
  await wait(ready);
  await wait(
    'window.__materialColors.some(c=>Math.abs(c[0]-.9)<.001&&Math.abs(c[2]-.2)<.001)',
  );
  writeFileSync(
    join(evidence, 'material-red.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await js('window.__materialColors=[]');
  writeFileSync(path, original);
  writeFileSync(manifestPath, originalManifest);
  await wait(ready);
  await wait(
    'window.__materialColors.some(c=>Math.abs(c[2]-.9)<.001&&Math.abs(c[0]-.1)<.001)',
  );
  for (const folder of ['assets', 'assets/materials']) {
    if (
      !(await js(
        `!!document.querySelector('.tree-row[title="assets/materials/shared.material.json"]')`,
      ))
    )
      await js(
        `document.querySelector('.tree-row[title=${JSON.stringify(folder)}]')?.click()`,
      );
  }
  await wait(
    `!!document.querySelector('.tree-row[title="assets/materials/shared.material.json"]')`,
  );
  await js(
    `document.querySelector('.tree-row[title="assets/materials/shared.material.json"]').click()`,
  );
  try {
    await wait(
      "document.querySelector('.material-document-preview output')?.textContent.includes('预览就绪')",
    );
  } catch (error) {
    console.log(
      '[material-editor-state]',
      await js(
        "document.querySelector('.document-area')?.textContent??document.body.textContent",
      ),
    );
    throw error;
  }
  const previewGeometry = await js(`(()=>{
    const body=document.querySelector('.material-document-body').getBoundingClientRect();
    const canvas=document.querySelector('.material-document-preview canvas').getBoundingClientRect();
    const fields=document.querySelector('.material-document-fields');
    return {width:body.width,top:body.top,bottom:body.bottom,canvasTop:canvas.top,canvasBottom:canvas.bottom,canvasHeight:canvas.height,fieldsOverflow:getComputedStyle(fields).overflowY};
  })()`);
  if (previewGeometry.width > 600) {
    assert(previewGeometry.canvasHeight >= 145);
    assert(previewGeometry.canvasTop >= previewGeometry.top - 1);
    assert(
      previewGeometry.canvasBottom <= previewGeometry.bottom + 1,
      'Material canvas must stay inside the work area',
    );
    assert.equal(previewGeometry.fieldsOverflow, 'auto');
  }
  await js(
    `(()=>{const e=document.querySelector('[aria-label="材质通道 R"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'0.7');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await js('new Promise(r=>requestAnimationFrame(r))');
  await js(
    `document.querySelector('[aria-label="材质通道 R"]').dispatchEvent(new FocusEvent('focusout',{bubbles:true}))`,
  );
  await js('new Promise(r=>requestAnimationFrame(r))');
  await js(
    `(()=>{const e=document.querySelector('[aria-label="材质双面设置"]');e.value='double';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await js('new Promise(r=>requestAnimationFrame(r))');
  await js(
    `(()=>{const e=document.querySelector('[aria-label="材质透明模式"]');e.value='MASK';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await wait(
    "document.querySelector('.material-document .model-editor-toolbar')?.textContent.includes('源文件未保存')",
  );
  await js(
    `Array.from(document.querySelectorAll('.material-document button')).find(b=>b.textContent==='保存材质').click()`,
  );
  await wait(
    "document.querySelector('.material-document .model-editor-toolbar')?.textContent.includes('源文件已保存')",
  );
  const savedMaterial = readFileSync(path, 'utf8');
  const renderingLimits = await js(
    `document.querySelector('[aria-label="材质渲染边界"]')?.textContent`,
  );
  assert(renderingLimits?.includes('半透明按部件深度排序'));
  assert(!renderingLimits.includes('半透明混合尚未实现'));
  assert.equal(JSON.parse(savedMaterial).baseColor[0], 0.7);
  assert.equal(JSON.parse(savedMaterial).doubleSided, true);
  assert.equal(JSON.parse(savedMaterial).alphaMode, 'MASK');
  assert.equal(JSON.parse(savedMaterial).alphaCutoff, 0.5);
  const savedAsset = JSON.parse(readFileSync(manifestPath, 'utf8')).assets.find(
    (a: { id: string }) => a.id === 'material:shared',
  );
  assert.equal(
    savedAsset.sha256,
    createHash('sha256').update(savedMaterial).digest('hex'),
  );
  for (const zoom of [1, 1.5]) {
    window.webContents.setZoomFactor(zoom);
    await js(
      'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
    );
    const geometry = await js(
      "(()=>{const e=document.querySelector('.material-document');return {width:e.clientWidth,scroll:e.scrollWidth,font:parseFloat(getComputedStyle(e.querySelector('input')).fontSize)}})()",
    );
    assert(
      geometry.scroll <= geometry.width + 1 && geometry.font <= 12,
      JSON.stringify(geometry),
    );
    writeFileSync(
      join(evidence, `material-editor-${zoom}.png`),
      (await window.webContents.capturePage()).toPNG(),
    );
  }
  window.webContents.setZoomFactor(1);
  const history = await verifyMaterialHistoryUi(window, root, js, wait);
  const generation = await verifyMaterialGenerationUi(window, root, js, wait);
  await js(
    `document.querySelector('.tree-row[title="models/control.model.json"]').click()`,
  );
  await wait(ready);
  await js(
    `Array.from(document.querySelectorAll('[aria-label="材质绑定 material:clay"] button')).find(b=>b.textContent==='新建共享副本并绑定').click()`,
  );
  await wait(
    "document.querySelector('.model-editor-toolbar')?.textContent.includes('源文件未保存')&&!document.querySelector('[aria-label=\"材质绑定 material:clay\"][aria-busy=\"true\"]')",
  );
  const saveModel = async () => {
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
  await saveModel();
  const bound = JSON.parse(readFileSync(modelPath, 'utf8')),
    boundId = bound.materials[0].sourceMaterialId;
  assert(boundId && boundId !== 'material:shared');
  const createdAsset = JSON.parse(
    readFileSync(manifestPath, 'utf8'),
  ).assets.find((a: { id: string }) => a.id === boundId);
  assert(createdAsset);
  assert.equal(
    JSON.parse(readFileSync(join(root, createdAsset.path), 'utf8'))
      .baseColor[0],
    0.7,
  );
  await js(
    `(()=>{const e=document.querySelector('[aria-label="选择共享材质 material:clay"]');e.value='';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await wait(
    "document.querySelector('.model-editor-toolbar')?.textContent.includes('源文件未保存')&&!document.querySelector('[aria-label=\"材质绑定 material:clay\"][aria-busy=\"true\"]')",
  );
  await saveModel();
  const detached = JSON.parse(readFileSync(modelPath, 'utf8'));
  assert.equal(detached.materials[0].sourceMaterialId, undefined);
  assert.equal(detached.materials[0].baseColor[0], 0.7);
  assert.equal(detached.materials[0].doubleSided, true);
  assert.equal(detached.materials[0].alphaMode, 'MASK');
  assert.equal(detached.materials[0].alphaCutoff, 0.5);
  await js(`document.querySelector('[aria-label="撤销模型修改"]').click()`);
  await wait(
    "document.querySelector('.model-editor-toolbar')?.textContent.includes('源文件未保存')",
  );
  await saveModel();
  assert.deepEqual(JSON.parse(readFileSync(modelPath, 'utf8')), bound);
  return {
    ...history,
    ...generation,
    sharedMaterialGpuPreview: true,
    draftEditSaveExactUndo: true,
    materialEditorSave: true,
    createAndBind: true,
    detachPreservesAppearance: true,
    bindingUndo: true,
    unregisteredMutationRejected: true,
    manifestRefresh: true,
    restoredPreview: true,
    visualAcceptance: false,
  };
}
