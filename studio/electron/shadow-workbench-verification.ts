import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
export async function verifyShadowWorkbench(
  window: BrowserWindow,
  evidence: string,
  js: (
    code: string,
  ) => ReturnType<BrowserWindow['webContents']['executeJavaScript']>,
  wait: (code: string) => Promise<void>,
) {
  const scene = 'scenes/shadow-ui.scene.json';
  await js(
    `(async()=>{const api=window.aiGameStudio.workspace,ex=async(c,i)=>{const r=await api.execute(c,i);if(!r.ok)throw Error(r.error.message);return r.value};await ex('scene.create',{path:${JSON.stringify(scene)},name:'Shadow UI',space:'3d'});for(const [id,name] of [['test:key','Key light'],['test:fill','Fill light']]){await ex('scene.object.create',{scene:${JSON.stringify(scene)},id,name});await ex('scene.component.add',{scene:${JSON.stringify(scene)},objectId:id,type:'render:directional-light'});}})()`,
  );
  await wait(`!!document.querySelector('.tree-row[title^="${scene}"]')`);
  await js(`document.querySelector('.tree-row[title^="${scene}"]').click()`);
  const select = async (name: string) => {
    await wait(
      `Array.from(document.querySelectorAll('.outline-object-select')).some(b=>b.textContent.includes(${JSON.stringify(name)}))`,
    );
    await js(
      `Array.from(document.querySelectorAll('.outline-object-select')).find(b=>b.textContent.includes(${JSON.stringify(name)})).click()`,
    );
    await wait(`!!document.querySelector('[aria-label="投射阴影"]')`);
  };
  const click = async (label: string) => {
    await wait(
      `Array.from(document.querySelectorAll('.directional-shadow-editor button')).some(b=>b.textContent===${JSON.stringify(label)}&&!b.disabled)`,
    );
    await js(
      `Array.from(document.querySelectorAll('.directional-shadow-editor button')).find(b=>b.textContent===${JSON.stringify(label)}).click()`,
    );
  };
  const saved = () =>
    js(
      `(async()=>{const r=await window.aiGameStudio.workspace.readText(${JSON.stringify(scene)});if(!r.ok)throw Error(r.error.message);return JSON.parse(r.value.source).objects.find(o=>o.id==='test:key').components.find(c=>c.type==='render:directional-light').data.shadow??null})()`,
    );
  await select('Key light');
  await js(`document.querySelector('[aria-label="投射阴影"]').click()`);
  await select('Fill light');
  assert.equal(
    await js(`document.querySelector('[aria-label="投射阴影"]').checked`),
    false,
    'Draft crossed object identity',
  );
  await select('Key light');
  assert.equal(
    await js(`document.querySelector('[aria-label="投射阴影"]').checked`),
    false,
    'Detached draft unexpectedly restored',
  );
  await js(`document.querySelector('[aria-label="投射阴影"]').click()`);
  await click('预览阴影修改');
  await wait(`!!document.querySelector('.directional-shadow-editor output')`);
  assert.equal(await saved(), null);
  await click('确认阴影修改');
  await wait(
    `document.querySelector('.directional-shadow-editor output')?.textContent.includes('已保存')`,
  );
  assert.equal((await saved()).resolution, 1024);
  await select('Fill light');
  await select('Key light');
  assert.equal(
    await js(`document.querySelector('[aria-label="投射阴影"]').checked`),
    true,
    'Saved scene did not refresh Inspector',
  );
  await js(`document.querySelector('[aria-label="投射阴影"]').click()`);
  await click('预览阴影修改');
  await click('确认阴影修改');
  await wait(
    `document.querySelector('.directional-shadow-editor output')?.textContent.includes('已保存')`,
  );
  assert.equal(await saved(), null);
  await click('撤销阴影修改');
  await wait(
    `document.querySelector('[aria-label="投射阴影"]')?.checked===true`,
  );
  assert.equal((await saved()).resolution, 1024);
  const fill = async (text: string) => {
    await js(
      `(()=>{const e=document.querySelector('[aria-label="底光强度"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(text)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
  };
  const savedAmbient = () =>
    js(
      `(async()=>{const r=await window.aiGameStudio.workspace.readText(${JSON.stringify(scene)});if(!r.ok)throw Error(r.error.message);return JSON.parse(r.value.source).objects.find(o=>o.id==='test:key').components.find(c=>c.type==='render:directional-light').data.ambientIntensity??null})()`,
    );
  await fill('0');
  await select('Fill light');
  assert.equal(
    await js(`document.querySelector('[aria-label="底光强度"]').value`),
    '0.22',
  );
  await select('Key light');
  await fill('2');
  await click('预览底光修改');
  await wait(
    `!!document.querySelector('.ambient-light-editor [role="alert"]')`,
  );
  assert.equal(await savedAmbient(), null);
  await fill('0');
  await click('预览底光修改');
  await wait(`!!document.querySelector('.ambient-light-editor output')`);
  assert.equal(await savedAmbient(), null);
  assert.equal(
    await js(`document.querySelector('[aria-label="底光强度"]').disabled`),
    true,
  );
  await click('确认底光修改');
  await wait(
    `document.querySelector('.ambient-light-editor output')?.textContent.includes('已保存')`,
  );
  assert.equal(await savedAmbient(), 0);
  await select('Fill light');
  await select('Key light');
  assert.equal(
    await js(`document.querySelector('[aria-label="底光强度"]').value`),
    '0',
  );
  await js(`document.querySelector('[aria-label="底光恢复默认值"]').click()`);
  await click('预览底光修改');
  await click('确认底光修改');
  await wait(
    `document.querySelector('.ambient-light-editor output')?.textContent.includes('已保存')`,
  );
  assert.equal(await savedAmbient(), null);
  await click('撤销底光修改');
  await wait(`document.querySelector('[aria-label="底光强度"]').value==='0'`);
  assert.equal(await savedAmbient(), 0);
  for (const zoom of [1, 1.5]) {
    window.webContents.setZoomFactor(zoom);
    await new Promise((resolve) => setTimeout(resolve, 180));
    await js(
      `document.querySelector('.directional-shadow-editor').scrollIntoView({block:'end'})`,
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    const layout = await js(
      `(()=>{const s=document.querySelector('.directional-shadow-editor'),b=s.getBoundingClientRect();return {width:b.width,top:b.top,bottom:b.bottom,viewport:innerHeight,visible:b.top>=0&&b.bottom<=innerHeight,overflow:[...s.querySelectorAll('input,select,button')].some(c=>c.getBoundingClientRect().right>b.right+1),font:getComputedStyle(s.querySelector('select')).fontSize}})()`,
    );
    writeFileSync(
      join(evidence, `shadow-workbench-${zoom}.png`),
      (await window.webContents.capturePage()).toPNG(),
    );
    // innerHeight is integral CSS pixels, while zoomed DOMRects are fractional.
    // Allow at most one CSS pixel of rounding, never a clipped control row.
    console.log(
      '[shadow-layout]',
      JSON.stringify({ evidence, zoom, ...layout }),
    );
    assert(
      layout.top >= -1 && layout.bottom <= layout.viewport + 1,
      JSON.stringify(layout),
    );
    assert(!layout.overflow, JSON.stringify(layout));
    assert(parseFloat(layout.font) <= 12);
    await js(
      `document.querySelector('.ambient-light-editor').scrollIntoView({block:'end'})`,
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    const ambientLayout = await js(
      `(()=>{const s=document.querySelector('.ambient-light-editor'),b=s.getBoundingClientRect();return {top:b.top,bottom:b.bottom,viewport:innerHeight,controls:[...s.querySelectorAll('input,button')].map(c=>({font:parseFloat(getComputedStyle(c).fontSize),right:c.getBoundingClientRect().right,limit:b.right,background:getComputedStyle(c).backgroundColor}))}})()`,
    );
    assert(
      ambientLayout.top >= -1 &&
        ambientLayout.bottom <= ambientLayout.viewport + 1,
      JSON.stringify(ambientLayout),
    );
    for (const control of ambientLayout.controls)
      assert(
        control.font <= 12 &&
          control.right <= control.limit + 1 &&
          control.background !== 'rgb(255, 255, 255)',
        JSON.stringify(control),
      );
    writeFileSync(
      join(evidence, `ambient-workbench-${zoom}.png`),
      (await window.webContents.capturePage()).toPNG(),
    );
  }
  return {
    realIpc: true,
    previewNoWrite: true,
    applySceneRefresh: true,
    objectIsolation: true,
    disableRollback: true,
    ambientSaveResetRollback: true,
    ambientInvalidNoWrite: true,
  };
}
