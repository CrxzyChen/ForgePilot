import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import { verifyBlendUi } from './model-blend-ui-verification.ts';

/** Real renderer + IPC check; only the runner's isolated synthetic project is edited. */
export async function verifyOcclusionUi(
  window: BrowserWindow,
  evidence: string,
  js: BrowserWindow['webContents']['executeJavaScript'],
  wait: (expression: string) => Promise<void>,
) {
  if (process.env.AIGAME_STUDIO_P43_BLEND_UI === '1')
    return verifyBlendUi(window, evidence, js, wait);
  const root = process.env.AIGAME_STUDIO_P36_GATE_PROJECT!,
    imported = process.env.AIGAME_STUDIO_P43_AO_UI === 'import';
  const query =
    "(async()=>{const r=await window.aiGameStudio.workspace.execute('model.import.query',{importId:'import:ao'});if(!r.ok)throw Error(r.error.message);return r.value.data})()";
  const initial = imported ? await js(query) : null,
    relative = imported
      ? initial.descriptorPath
      : 'assets/materials/ao.material.json',
    path = join(root, relative),
    original = readFileSync(path);
  const parts = relative.split('/');
  for (let i = 1; i < parts.length; i++) {
    if (await js(`!!document.querySelector('.tree-row[title="${relative}"]')`))
      break;
    await js(
      `document.querySelector('.tree-row[title="${parts.slice(0, i).join('/')}"]')?.click()`,
    );
  }
  await wait(`!!document.querySelector('.tree-row[title="${relative}"]')`);
  await js(`document.querySelector('.tree-row[title="${relative}"]').click()`);
  const field = imported ? '导入 AO 强度' : 'AO 强度',
    map = imported ? '导入材质 AO 贴图' : '共享材质 AO 贴图';
  const settle = () =>
    js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const input = async (value: string) => {
    await js(
      `(()=>{const e=document.querySelector('[aria-label="${field}"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
    await settle();
    if (!imported) {
      await js(
        `document.querySelector('[aria-label="${field}"]').dispatchEvent(new FocusEvent('focusout',{bubbles:true}))`,
      );
      await settle();
    }
  };
  const click = async (label: string) => {
    await wait(
      `!!document.querySelector('[aria-label="${label}"]')&&!document.querySelector('[aria-label="${label}"]').disabled`,
    );
    await js(`document.querySelector('[aria-label="${label}"]').click()`);
  };
  const sync = async () => {
    const q = await js(query);
    await wait(
      `document.querySelector('.model-inspector')?.dataset.importDescriptorHash===${JSON.stringify(q.descriptorHash)}`,
    );
    return q;
  };
  const save = async () => {
    await wait(
      "document.querySelector('.material-document-preview output')?.textContent.includes('预览就绪')",
    );
    await js(
      "Array.from(document.querySelectorAll('.material-document button')).find(b=>b.textContent==='保存材质').click()",
    );
    await wait(
      "document.querySelector('.material-document .model-editor-toolbar')?.textContent.includes('源文件已保存')",
    );
  };
  await wait(
    `!!document.querySelector('[aria-label="${field}"]')&&!document.querySelector('[aria-label="${field}"]').disabled`,
  );
  await input('1.1');
  if (imported) {
    await click('预览AO 强度修改');
    await wait(
      "document.body.textContent.includes('AO 强度必须在 0 到 1 之间')",
    );
  } else
    await wait(
      `document.querySelector('[aria-label="${field}"]').getAttribute('aria-invalid')==='true'`,
    );
  assert.deepEqual(
    readFileSync(path),
    original,
    'Invalid input must not write',
  );
  await input('0');
  if (imported) {
    await click('预览AO 强度修改');
    await wait('!!document.querySelector(\'[aria-label="确认AO 强度修改"]\')');
    assert.deepEqual(readFileSync(path), original);
    await click('确认AO 强度修改');
    await wait(
      `(async()=>(await ${query}).document.materials[0].occlusionTexture.strength===0)()`,
    );
    await sync();
  } else {
    assert.deepEqual(readFileSync(path), original);
    await save();
    assert.equal(
      JSON.parse(readFileSync(path, 'utf8')).occlusionTexture.strength,
      0,
    );
  }
  window.setSize(960, 640);
  for (const zoom of [1, 1.5]) {
    window.webContents.setZoomFactor(zoom);
    await js(
      `document.querySelector('[aria-label="${field}"]').scrollIntoView({block:'center'})`,
    );
    await settle();
    const style = await js(
      `(()=>{const e=document.querySelector('[aria-label="${field}"]'),s=getComputedStyle(e),r=e.getBoundingClientRect();return {font:parseFloat(s.fontSize),appearance:s.appearance,visible:r.top>=0&&r.bottom<=innerHeight}})()`,
    );
    assert(
      style.font <= 12 && style.appearance === 'none' && style.visible,
      JSON.stringify(style),
    );
    writeFileSync(
      join(evidence, `ao-${imported ? 'import' : 'shared'}-${zoom}.png`),
      (await window.webContents.capturePage()).toPNG(),
    );
  }
  window.webContents.setZoomFactor(1);
  if (imported) {
    await click('撤销AO 强度修改');
    await wait(
      `(async()=>(await ${query}).descriptorHash===${JSON.stringify(initial.descriptorHash)})()`,
    );
    await sync();
    assert.deepEqual(readFileSync(path), original);
  }
  await js(
    `(()=>{const e=document.querySelector('[aria-label="${map}"]');e.value=${JSON.stringify(imported ? 'remove' : '')};e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await settle();
  if (imported) {
    await click('预览AO 贴图修改');
    await click('确认AO 贴图修改');
    await wait(
      `(async()=>!(await ${query}).document.materials[0].occlusionTexture)()`,
    );
    await sync();
    assert.equal(
      await js(`document.querySelector('[aria-label="${field}"]').disabled`),
      true,
    );
    await click('撤销AO 贴图修改');
    await wait(
      `(async()=>(await ${query}).descriptorHash===${JSON.stringify(initial.descriptorHash)})()`,
    );
    await sync();
    assert.deepEqual(readFileSync(path), original);
  } else {
    await save();
    assert.equal(
      JSON.parse(readFileSync(path, 'utf8')).occlusionTexture,
      undefined,
    );
    const texture = JSON.parse(original.toString()).occlusionTexture;
    await js(
      `(()=>{const e=document.querySelector('[aria-label="${map}"]');e.value=${JSON.stringify(texture.resourceId)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
    await settle();
    await input(String(texture.strength ?? 1));
    await save();
    assert.deepEqual(
      JSON.parse(readFileSync(path, 'utf8')),
      JSON.parse(original.toString()),
    );
  }
  return {
    occlusionUi: imported ? 'import' : 'shared',
    zeroPreserved: true,
    invalidRejected: true,
    previewNoWrite: true,
    removeAndRestore: true,
    minimumSizeAndZoom: true,
    visualAcceptance: false,
  };
}
