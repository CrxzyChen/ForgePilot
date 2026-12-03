import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';

export async function verifyMaterialHistoryUi(
  window: BrowserWindow,
  root: string,
  js: BrowserWindow['webContents']['executeJavaScript'],
  wait: (expression: string) => Promise<void>,
) {
  const path = join(root, 'assets/materials/shared.material.json');
  const before = readFileSync(path, 'utf8');
  const modelPath = join(root, 'models/control.model.json');
  const modelBefore = readFileSync(modelPath, 'utf8');
  await js(
    `(()=>{const e=document.querySelector('[aria-label="材质预览项目模型"]');e.value='models/control.model.json';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await wait(
    `document.querySelector('.material-document-preview output')?.textContent.includes('磁盘模型')`,
  );
  assert.equal(readFileSync(modelPath, 'utf8'), modelBefore);
  assert.equal(readFileSync(path, 'utf8'), before);
  try {
    writeFileSync(modelPath, '{invalid');
    await js(
      `document.querySelector('[aria-label="刷新材质项目模型预览"]').click()`,
    );
    await wait(
      `document.querySelector('.material-document-preview output')?.textContent.includes('预览失败')`,
    );
    assert.equal(readFileSync(path, 'utf8'), before);
  } finally {
    writeFileSync(modelPath, modelBefore);
  }
  await js(
    `document.querySelector('[aria-label="刷新材质项目模型预览"]').click()`,
  );
  await wait(
    `document.querySelector('.material-document-preview output')?.textContent.includes('磁盘模型')`,
  );
  const previews = new Set<string>();
  for (const shape of ['平面', '方盒', '球体']) {
    await js(
      `document.querySelector('[aria-label="材质预览${shape}"]').click()`,
    );
    await js(
      'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
    );
    await wait(
      `document.querySelector('.material-document-preview output')?.textContent.includes('预览就绪')`,
    );
    const crop = await js(
      `(()=>{const r=document.querySelector('[aria-label="材质预览"]').getBoundingClientRect();return {x:Math.round(r.x),y:Math.round(r.y),width:Math.floor(r.width),height:Math.floor(r.height)};})()`,
    );
    previews.add(
      (await window.webContents.capturePage(crop)).toPNG().toString('base64'),
    );
    assert.equal(readFileSync(path, 'utf8'), before);
  }
  assert.equal(
    previews.size,
    3,
    'Each preview shape must render a different image without editing source.',
  );
  const click = async (label: string) => {
    await wait(
      `!!document.querySelector('[aria-label="${label}"]')&&!document.querySelector('[aria-label="${label}"]').disabled`,
    );
    await js(`document.querySelector('[aria-label="${label}"]').click()`);
  };
  const save = async () => {
    await wait(
      `document.querySelector('.material-document .model-editor-toolbar').textContent.includes('源文件未保存')`,
    );
    await js(
      `Array.from(document.querySelectorAll('.material-document button')).find(b=>b.textContent==='保存材质').click()`,
    );
    await wait(
      `document.querySelector('.material-document .model-editor-toolbar').textContent.includes('源文件已保存')`,
    );
  };
  await js(
    `(()=>{const e=document.querySelector('[aria-label="共享材质名称"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'History tested');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await js('new Promise(r=>requestAnimationFrame(r))');
  await js(
    `document.querySelector('[aria-label="共享材质名称"]').dispatchEvent(new FocusEvent('focusout',{bubbles:true}))`,
  );
  await save();
  const edited = readFileSync(path, 'utf8');
  assert.equal(JSON.parse(edited).name, 'History tested');
  await click('撤销材质修改');
  await save();
  assert.equal(readFileSync(path, 'utf8'), before);
  await click('重做材质修改');
  await save();
  assert.equal(readFileSync(path, 'utf8'), edited);
  await click('撤销材质修改');
  await save();
  assert.equal(readFileSync(path, 'utf8'), before);
  // The source editor uses the same history at the document boundary.
  await js(
    `Array.from(document.querySelectorAll('.material-document button')).find(b=>b.textContent==='源文件').click()`,
  );
  await wait(
    `!!document.querySelector('.monaco-source-editor[data-source-ready="true"]')`,
  );
  await js(`document.querySelector('.monaco-editor textarea').focus()`);
  window.webContents.sendInputEvent({
    type: 'keyDown',
    keyCode: 'End',
    modifiers: ['control'],
  });
  window.webContents.sendInputEvent({
    type: 'keyUp',
    keyCode: 'End',
    modifiers: ['control'],
  });
  await window.webContents.insertText('\n');
  await wait(
    `document.querySelector('.material-document .model-editor-toolbar').textContent.includes('源文件未保存')`,
  );
  window.webContents.sendInputEvent({
    type: 'keyDown',
    keyCode: 'Z',
    modifiers: ['control'],
  });
  window.webContents.sendInputEvent({
    type: 'keyUp',
    keyCode: 'Z',
    modifiers: ['control'],
  });
  await wait(
    `document.querySelector('.material-document .model-editor-toolbar').textContent.includes('源文件已保存')`,
  );
  assert.equal(readFileSync(path, 'utf8'), before);
  await js(
    `Array.from(document.querySelectorAll('.material-document button')).find(b=>b.textContent==='材质').click()`,
  );
  await wait(
    `document.querySelector('.material-document-preview output')?.textContent.includes('预览就绪')`,
  );
  return {
    materialSavedUndoRedo: true,
    materialSourceKeyboardUndo: true,
    materialPreviewShapes: true,
    materialProjectModelPreviewAndRecovery: true,
  };
}
