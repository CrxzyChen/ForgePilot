import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import { applyModelOperations } from '../model/model-commands.ts';

/** Production Inspector -> draft worker -> save -> semantic command parity. */
export async function verifyBustUi(
  window: BrowserWindow,
  evidence: string,
  rawJs: BrowserWindow['webContents']['executeJavaScript'],
  wait: (expression: string) => Promise<void>,
  fixture = {
    file: 'bust.model.json',
    partId: 'part:bust',
    sourceId: 'vertex:cheek-front-r2',
    targetId: 'vertex:cheek-front-l2',
    filter: 'cheek',
    delta: 0.015,
  },
) {
  const js: BrowserWindow['webContents']['executeJavaScript'] = async (
    expression,
    userGesture,
  ) => {
    try {
      return await rawJs(expression, userGesture);
    } catch (error) {
      throw new Error(`Bust UI expression failed: ${expression}`, {
        cause: error,
      });
    }
  };
  const { file, partId, sourceId, targetId, filter, delta } = fixture;
  const path = join(
    process.env.AIGAME_STUDIO_P36_GATE_PROJECT!,
    `models/${file}`,
  );
  const original = readFileSync(path, 'utf8'),
    recipe = JSON.parse(original);

  const initial = recipe.parts[0].geometry.mesh.vertices.find(
    (v: { id: string }) => v.id === sourceId,
  ).position;
  const position = [initial[0] + delta, initial[1], initial[2]];
  const ready =
    "document.querySelector('.model-editor')?.dataset.modelStatus==='ready'";
  const clean =
    "document.querySelector('.model-editor-toolbar')?.textContent.includes('源文件已保存')";
  const dirty =
    "document.querySelector('.model-editor-toolbar')?.textContent.includes('源文件未保存')";
  const frames = () =>
    js(
      'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',
    );
  const click = async (selector: string) => {
    await wait(
      `!!document.querySelector(${JSON.stringify(selector)})&&!document.querySelector(${JSON.stringify(selector)}).disabled`,
    );
    await js(`document.querySelector(${JSON.stringify(selector)}).click()`);
  };
  const select = async (label: string, value: string) => {
    await wait(
      `!!document.querySelector('[aria-label="${label}"]')&&!document.querySelector('[aria-label="${label}"]').disabled`,
    );
    await js(
      `(()=>{const e=document.querySelector('[aria-label="${label}"]');e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
    await frames();
  };
  const input = async (label: string, value: string) => {
    await wait(`!!document.querySelector('[aria-label="${label}"]')`);
    await js(
      `(()=>{const e=document.querySelector('[aria-label="${label}"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
    await frames();
  };
  const save = async () => {
    await frames();
    await wait(
      `${ready}&&!document.querySelector('.model-inspector form[aria-busy="true"]')`,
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
    await wait(clean);
  };
  await click(`.tree-row[title^="models/${file}"]`);
  await wait(ready);
  await click(`.model-part-row[data-model-part="${partId}"]`);
  await input('查找控制网格顶点', filter);
  await select('控制网格顶点', sourceId);
  await js(
    `(()=>{const e=document.querySelector('[aria-label="顶点 X"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(String(position[0]))});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await js(
    "[...document.querySelectorAll('.control-mesh-vertices button')].find(b=>b.textContent==='应用顶点坐标').click()",
  );
  await wait(`${ready}&&${dirty}`);
  assert.equal(readFileSync(path, 'utf8'), original);
  await input('查找镜像目标', filter);
  await select('镜像目标顶点', targetId);
  // Hold one real worker request, not a mocked result, to make the save race deterministic.
  await js(
    `window.__bustPost=Worker.prototype.postMessage;Worker.prototype.postMessage=function(...args){if(args[0]?.request?.operations?.[0]?.kind==='mesh.vertices.mirror'){window.__releaseBust=()=>window.__bustPost.apply(this,args);return;}return window.__bustPost.apply(this,args)};void 0`,
  );
  await click('[aria-label="应用顶点镜像"]');
  await wait("typeof window.__releaseBust==='function'");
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
  await wait("document.body.textContent.includes('已排队保存')");
  assert.equal(
    readFileSync(path, 'utf8'),
    original,
    'Queued save must not write the pre-mirror draft',
  );
  await click('.tree-row[title^="models/legacy-control.model.json"]');
  await wait(ready);
  await js(
    'Worker.prototype.postMessage=window.__bustPost;window.__releaseBust();delete window.__releaseBust;void 0',
  );
  await wait(
    `!document.querySelector('.document-tab[title="models/${file}"] .document-tab-dirty')`,
  );
  await click(`.tree-row[title^="models/${file}"]`);
  await wait(`${ready}&&${clean}`);
  await click(`.model-part-row[data-model-part="${partId}"]`);
  const expected = applyModelOperations(original, [
    {
      kind: 'mesh.vertices.set',
      partId,
      vertices: [{ id: sourceId, position }],
    },
    {
      kind: 'mesh.vertices.mirror',
      partId,
      axis: 'x',
      plane: 0,
      pairs: [{ sourceId, targetId }],
    },
  ]);
  assert.equal(
    readFileSync(path, 'utf8'),
    expected,
    'Human coordinate/mirror edits must equal the AI semantic batch',
  );
  await input('查找控制网格顶点', filter);
  await select('控制网格顶点', sourceId);
  await input('查找镜像目标', filter);
  await select('镜像目标顶点', targetId);
  await js(
    `Worker.prototype.postMessage=function(...args){if(args[0]?.request?.operations?.[0]?.kind==='mesh.vertices.mirror'){window.__releaseBust=()=>window.__bustPost.apply(this,args);return;}return window.__bustPost.apply(this,args)};void 0`,
  );
  await click('[aria-label="应用顶点镜像"]');
  await wait("typeof window.__releaseBust==='function'");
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
  await frames();
  await js(
    "[...document.querySelectorAll('.model-editor-toolbar button')].find(b=>b.textContent==='正在校验修改 · 取消').click()",
  );
  await wait("document.body.textContent.includes('已取消排队保存')");
  await js(
    'Worker.prototype.postMessage=window.__bustPost;delete window.__releaseBust;void 0',
  );
  assert.equal(
    readFileSync(path, 'utf8'),
    expected,
    'Cancelling validation must also cancel queued save',
  );
  await select('控制网格细分层数', '0');
  await js(
    'document.querySelector(\'[aria-label="控制网格曲面设置"] button\').click()',
  );
  await wait(`${ready}&&${dirty}`);
  await save();
  const coarse = JSON.parse(readFileSync(path, 'utf8'));
  assert.deepEqual(
    coarse.parts[0].geometry.mesh,
    JSON.parse(expected).parts[0].geometry.mesh,
    'Changing subdivision must preserve the authoring cage',
  );
  assert.equal(coarse.parts[0].geometry.subdivision, 0);
  await click('[aria-label="撤销模型修改"]');
  await wait(`${ready}&&${dirty}`);
  await save();
  assert.equal(readFileSync(path, 'utf8'), expected);
  await select('控制网格着色', 'flat');
  await click('[aria-label="控制网格曲面设置"] button');
  await wait(`${ready}&&${dirty}`);
  await save();
  const flat = JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(flat.parts[0].geometry.shading, 'flat');
  assert.deepEqual(
    flat.parts[0].geometry.mesh,
    JSON.parse(expected).parts[0].geometry.mesh,
    'Shading must not rewrite the editable cage',
  );
  await click('[aria-label="撤销模型修改"]');
  await wait(`${ready}&&${dirty}`);
  await save();
  assert.equal(readFileSync(path, 'utf8'), expected);
  for (const zoom of [1, 1.5]) {
    window.webContents.setZoomFactor(zoom);
    await frames();
    await js(
      `document.querySelector('[aria-label="控制网格曲面设置"]').scrollIntoView({block:'center'})`,
    );
    await frames();
    const layout = await js(
      `(()=>{const p=document.querySelector('[aria-label="控制网格曲面设置"]'),s=p.querySelector('select'),r=s.getBoundingClientRect();return {width:p.clientWidth,scroll:p.scrollWidth,top:r.top,bottom:r.bottom,height:innerHeight,font:parseFloat(getComputedStyle(s).fontSize),background:getComputedStyle(s).backgroundColor}})()`,
    );
    assert(
      layout.scroll <= layout.width + 1 &&
        layout.top >= -1 &&
        layout.bottom <= layout.height + 1 &&
        layout.font <= 12 &&
        layout.background !== 'rgb(255, 255, 255)',
      JSON.stringify(layout),
    );
    writeFileSync(
      join(evidence, `${file}-surface-${zoom}.png`),
      (await window.webContents.capturePage()).toPNG(),
    );
  }
  window.webContents.setZoomFactor(1);
  await frames();
  await click('.document-tab.active .document-tab-close');
  await wait(
    `!document.querySelector('.document-tab.active')?.textContent.includes(${JSON.stringify(file)})`,
  );
  await click(`.tree-row[title^="models/${file}"]`);
  await wait(`${ready}&&${clean}`);
  await click(`.model-part-row[data-model-part="${partId}"]`);
  await input('查找控制网格顶点', filter);
  await select('控制网格顶点', targetId);
  assert.equal(
    Number(await js('document.querySelector(\'[aria-label="顶点 X"]\').value')),
    -position[0],
  );
  await frames();
  writeFileSync(
    join(evidence, `${file}-oblique.png`),
    (await window.webContents.capturePage()).toPNG(),
  );
  for (const axis of ['Z', 'X']) {
    await click(`[aria-label="沿 ${axis} 轴观察"]`);
    await frames();
    writeFileSync(
      join(evidence, `${file}-axis-${axis}.png`),
      (await window.webContents.capturePage()).toPNG(),
    );
  }
  return {
    continuousBustUi: file === 'bust.model.json',
    continuousPropUi: file === 'vessel.model.json',
    humanAiByteParity: true,
    queuedSaveAfterValidation: true,
    queuedSaveSurvivesTabSwitch: true,
    cancelledValidationCancelsSave: true,
    mirrorSaveReopen: true,
    subdivisionPreservesCage: true,
    subdivisionUndo: true,
    shadingPreservesCage: true,
    shadingUndo: true,
    surfaceControls100and150: true,
    copilotAuthored: false,
    visualAcceptance: false,
  };
}
