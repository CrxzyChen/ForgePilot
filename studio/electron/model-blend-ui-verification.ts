import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
export async function verifyBlendUi(
  window: BrowserWindow,
  evidence: string,
  js: BrowserWindow['webContents']['executeJavaScript'],
  wait: (expression: string) => Promise<void>,
) {
  const imported = process.env.AIGAME_STUDIO_P43_AO_UI === 'import',
    root = process.env.AIGAME_STUDIO_P36_GATE_PROJECT!;
  const query =
      "(async()=>{const r=await window.aiGameStudio.workspace.execute('model.import.query',{importId:'import:ao'});if(!r.ok)throw Error(r.error.message);return r.value.data})()",
    initial = imported ? await js(query) : null;
  const relative = imported
      ? initial.descriptorPath
      : 'assets/materials/ao.material.json',
    path = join(root, relative),
    original = readFileSync(path),
    parts = relative.split('/');
  for (let i = 1; i < parts.length; i++) {
    if (await js(`!!document.querySelector('.tree-row[title="${relative}"]')`))
      break;
    await js(
      `document.querySelector('.tree-row[title="${parts.slice(0, i).join('/')}"]')?.click()`,
    );
  }
  await wait(`!!document.querySelector('.tree-row[title="${relative}"]')`);
  await js(`document.querySelector('.tree-row[title="${relative}"]').click()`);
  const mode = imported ? '导入材质透明模式' : '材质透明模式',
    alpha = imported ? '导入底色 A' : '材质通道 A',
    cutoff = imported ? '导入透明裁切阈值' : '透明裁切阈值';
  const settle = () =>
    js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const click = async (label: string) => {
    await wait(
      `!!document.querySelector('[aria-label="${label}"]')&&!document.querySelector('[aria-label="${label}"]').disabled`,
    );
    await js(`document.querySelector('[aria-label="${label}"]').click()`);
  };
  const select = async (value: string) => {
    await wait(
      `!!document.querySelector('[aria-label="${mode}"]')&&!document.querySelector('[aria-label="${mode}"]').disabled`,
    );
    await js(
      `(()=>{const e=document.querySelector('[aria-label="${mode}"]');e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
    await settle();
  };
  const input = async (label: string, value: string) => {
    await wait(
      `!!document.querySelector('[aria-label="${label}"]')&&!document.querySelector('[aria-label="${label}"]').disabled`,
    );
    await js(
      `(()=>{const e=document.querySelector('[aria-label="${label}"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
    await settle();
    if (!imported) {
      await js(
        `document.querySelector('[aria-label="${label}"]').dispatchEvent(new FocusEvent('focusout',{bubbles:true}))`,
      );
      await settle();
    }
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
  const apply = async (label: string) => {
    await click(`预览${label}修改`);
    await click(`确认${label}修改`);
    await sync();
  };
  await select('BLEND');
  assert.deepEqual(readFileSync(path), original);
  if (imported) {
    await click('预览透明模式修改');
    await wait('!!document.querySelector(\'[aria-label="确认透明模式修改"]\')');
    assert.deepEqual(readFileSync(path), original);
    await click('确认透明模式修改');
    await wait(
      `(async()=>(await ${query}).document.materials[0].alphaMode==='BLEND')()`,
    );
    await sync();
  } else await save();
  await input(alpha, '0');
  if (imported) {
    await apply('材质底色');
    assert.equal((await js(query)).document.materials[0].baseColor[3], 0);
  } else {
    await save();
    assert.equal(JSON.parse(readFileSync(path, 'utf8')).baseColor[3], 0);
  }
  window.setSize(960, 640);
  for (const zoom of [1, 1.5]) {
    window.webContents.setZoomFactor(zoom);
    await js(
      `document.querySelector('[aria-label="${mode}"]').scrollIntoView({block:'center'})`,
    );
    await settle();
    const style = await js(
      `(()=>{const e=document.querySelector('[aria-label="${mode}"]'),s=getComputedStyle(e),r=e.getBoundingClientRect();return {font:parseFloat(s.fontSize),appearance:s.appearance,visible:r.top>=0&&r.bottom<=innerHeight}})()`,
    );
    assert(
      style.font <= 12 && style.appearance === 'none' && style.visible,
      JSON.stringify(style),
    );
    writeFileSync(
      join(evidence, `blend-${imported ? 'import' : 'shared'}-${zoom}.png`),
      (await window.webContents.capturePage()).toPNG(),
    );
  }
  window.webContents.setZoomFactor(1);
  if (imported) {
    await click('撤销材质底色修改');
    await sync();
    await click('撤销透明模式修改');
    await wait(
      `(async()=>(await ${query}).descriptorHash===${JSON.stringify(initial.descriptorHash)})()`,
    );
    await sync();
    assert.deepEqual(readFileSync(path), original);
    assert.equal(
      await js(`document.querySelector('[aria-label="${alpha}"]').disabled`),
      true,
    );
  }
  await select('MASK');
  await input(cutoff, '1.1');
  if (imported) {
    await click('预览透明模式修改');
    await wait(
      "document.body.textContent.includes('裁切阈值必须在 0 到 1 之间')",
    );
    assert.deepEqual(readFileSync(path), original);
  } else
    await wait(
      `document.querySelector('[aria-label="${cutoff}"]').getAttribute('aria-invalid')==='true'`,
    );
  await input(cutoff, '0');
  if (imported) {
    await apply('透明模式');
    assert.equal((await js(query)).document.materials[0].alphaCutoff, 0);
    await click('撤销透明模式修改');
    await sync();
    assert.deepEqual(readFileSync(path), original);
  } else {
    await save();
    assert.equal(JSON.parse(readFileSync(path, 'utf8')).alphaCutoff, 0);
    await select('OPAQUE');
    await save();
    assert.equal(JSON.parse(readFileSync(path, 'utf8')).alphaCutoff, undefined);
  }
  return {
    blendUi: imported ? 'import' : 'shared',
    zeroAlpha: true,
    zeroCutoff: true,
    invalidCutoff: true,
    previewNoWrite: true,
    importExactUndo: imported,
    minimumSizeAndZoom: true,
    visualAcceptance: false,
  };
}
