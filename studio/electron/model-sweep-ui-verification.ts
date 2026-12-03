import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import { applyModelOperations } from '../model/model-commands.ts';

export async function verifySweepUi(
  window: BrowserWindow,
  evidence: string,
  js: BrowserWindow['webContents']['executeJavaScript'],
  wait: (expression: string) => Promise<void>,
) {
  const path = join(
      process.env.AIGAME_STUDIO_P36_GATE_PROJECT!,
      'models/sweep.model.json',
    ),
    original = readFileSync(path, 'utf8');
  const ready =
      "document.querySelector('.model-editor')?.dataset.modelStatus==='ready'",
    dirty =
      "document.querySelector('.model-editor-toolbar')?.textContent.includes('源文件未保存')",
    clean =
      "document.querySelector('.model-editor-toolbar')?.textContent.includes('源文件已保存')";
  const frames = () =>
    js(
      'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',
    );
  async function click(selector: string) {
    await wait(
      `!!document.querySelector(${JSON.stringify(selector)})&&!document.querySelector(${JSON.stringify(selector)}).disabled`,
    );
    await js(`document.querySelector(${JSON.stringify(selector)}).click()`);
    await frames();
  }
  async function input(label: string, value: string) {
    await js(
      `(()=>{const e=document.querySelector('[aria-label="${label}"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
    await frames();
  }
  async function save() {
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
  }
  async function select(label: string, value: string) {
    await js(
      `(()=>{const e=document.querySelector('[aria-label="${label}"]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
    await frames();
  }
  await click('.tree-row[title^="models/sweep.model.json"]');
  await wait(ready);
  await click('.model-part-row[data-model-part="part:vessel"]');
  await wait('!!document.querySelector(\'[aria-label="应用扫掠参数"]\')');
  await input('扫掠 每段采样', '0');
  await click('[aria-label="应用扫掠参数"]');
  await wait(
    '!!document.querySelector(\'[aria-label="路径扫掠编辑"] [role="alert"]\')',
  );
  assert.equal(
    readFileSync(path, 'utf8'),
    original,
    'Invalid input must not save',
  );
  await input('扫掠 每段采样', '4');
  await input('扫掠 截面缩放 U', '1.5');
  await click('[aria-label="应用扫掠参数"]');
  await wait(`${ready}&&${dirty}`);
  assert.equal(
    readFileSync(path, 'utf8'),
    original,
    'Draft preview must not save',
  );
  await save();
  const geometry = JSON.parse(original).parts[0].geometry;
  geometry.path[0].scale[0] = 1.5;
  const expected = applyModelOperations(original, [
    { kind: 'part.update', partId: 'part:vessel', patch: { geometry } },
  ]);
  assert.equal(
    readFileSync(path, 'utf8'),
    expected,
    'Native form and AI reducer must match',
  );
  await click('[aria-label="撤销模型修改"]');
  await wait(`${ready}&&${dirty}`);
  await save();
  assert.equal(readFileSync(path, 'utf8'), original);
  await click('[aria-label="重做模型修改"]');
  await wait(`${ready}&&${dirty}`);
  await save();
  assert.equal(readFileSync(path, 'utf8'), expected);
  await click('.document-tab.active .document-tab-close');
  await click('.tree-row[title^="models/sweep.model.json"]');
  await wait(`${ready}&&${clean}`);
  await click('.model-part-row[data-model-part="part:vessel"]');
  await wait(
    "document.querySelector('[aria-label=\"扫掠 截面缩放 U\"]')?.value==='1.5'",
  );
  // Profile topology and UV must use the same whole-geometry transaction as MCP.
  const firstPoint = geometry.profile[0];
  await input('扫掠新截面点 ID', firstPoint.id);
  assert(
    await js(
      'document.querySelector(\'[aria-label="插入扫掠截面点"]\').disabled',
    ),
  );
  await input('扫掠新截面点 ID', 'point:inserted');
  await click('[aria-label="插入扫掠截面点"]');
  await select('扫掠 UV 映射', 'true');
  await select('扫掠 UV 接缝', 'point:inserted');
  await input('扫掠 UV 缩放 U', '2');
  await input('扫掠 UV 偏移 V', '0.25');
  assert(
    await js(
      'document.querySelector(\'[aria-label="删除扫掠截面点"]\').disabled',
    ),
  );
  await click('[aria-label="应用扫掠参数"]');
  await wait(`${ready}&&${dirty}`);
  assert.equal(readFileSync(path, 'utf8'), expected);
  const expanded = structuredClone(geometry);
  expanded.profile.splice(1, 0, {
    id: 'point:inserted',
    position: firstPoint.position.map(
      (n: number, i: number) => (n + geometry.profile[1].position[i]) / 2,
    ),
  });
  expanded.uvMapping = {
    seamPointId: 'point:inserted',
    scale: [2, 1],
    offset: [0, 0.25],
  };
  const expandedSource = applyModelOperations(expected, [
    {
      kind: 'part.update',
      partId: 'part:vessel',
      patch: { geometry: expanded },
    },
  ]);
  await save();
  assert.equal(readFileSync(path, 'utf8'), expandedSource);
  await select('扫掠截面点', 'point:inserted');
  await select('扫掠 UV 接缝', firstPoint.id);
  await click('[aria-label="删除扫掠截面点"]');
  await click('[aria-label="应用扫掠参数"]');
  await wait(`${ready}&&${dirty}`);
  await save();
  const reduced = structuredClone(geometry);
  reduced.uvMapping = { ...expanded.uvMapping, seamPointId: firstPoint.id };
  const reducedSource = applyModelOperations(expandedSource, [
    {
      kind: 'part.update',
      partId: 'part:vessel',
      patch: { geometry: reduced },
    },
  ]);
  assert.equal(readFileSync(path, 'utf8'), reducedSource);
  await click('[aria-label="撤销模型修改"]');
  await wait(`${ready}&&${dirty}`);
  await save();
  assert.equal(readFileSync(path, 'utf8'), expandedSource);
  await click('.document-tab.active .document-tab-close');
  await click('.tree-row[title^="models/sweep.model.json"]');
  await wait(`${ready}&&${clean}`);
  await click('.model-part-row[data-model-part="part:vessel"]');
  await wait(
    "document.querySelector('[aria-label=\"扫掠 UV 接缝\"]')?.value==='point:inserted'",
  );
  for (const zoom of [1, 1.5]) {
    window.webContents.setZoomFactor(zoom);
    await frames();
    await js(
      `document.querySelector('[aria-label="扫掠路径节点"]').scrollIntoView({block:'center'})`,
    );
    await frames();
    const layout = await js(
      `(()=>{const p=document.querySelector('[aria-label="扫掠参数"]'),s=p.querySelector('select'),r=s.getBoundingClientRect();return {width:p.clientWidth,scroll:p.scrollWidth,top:r.top,bottom:r.bottom,height:innerHeight,font:parseFloat(getComputedStyle(s).fontSize),background:getComputedStyle(s).backgroundColor}})()`,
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
      join(evidence, `sweep-${zoom}.png`),
      (await window.webContents.capturePage()).toPNG(),
    );
    await js(
      `document.querySelector('[aria-label="扫掠 UV 接缝"]').scrollIntoView({block:'center'})`,
    );
    await frames();
    const uvLayout = await js(
      `(()=>{const e=document.querySelector('[aria-label="扫掠 UV 接缝"]'),r=e.getBoundingClientRect(),s=getComputedStyle(e);return {top:r.top,bottom:r.bottom,height:innerHeight,font:parseFloat(s.fontSize),background:s.backgroundColor}})()`,
    );
    assert(
      uvLayout.top >= -1 &&
        uvLayout.bottom <= uvLayout.height + 1 &&
        uvLayout.font <= 12 &&
        uvLayout.background !== 'rgb(255, 255, 255)',
      JSON.stringify(uvLayout),
    );
    writeFileSync(
      join(evidence, `sweep-uv-${zoom}.png`),
      (await window.webContents.capturePage()).toPNG(),
    );
    const shell = await js(
      `(()=>{const e=document.querySelector('[aria-label="扫掠 UV 接缝"]');let p=e;const ancestors=[];while(p){const r=p.getBoundingClientRect(),s=getComputedStyle(p);ancestors.push({tag:p.tagName,class:p.className,top:r.top,height:r.height,scroll:p.scrollTop,clientHeight:p.clientHeight,scrollHeight:p.scrollHeight,overflow:s.overflowY});p=p.parentElement;}return {titleTop:document.querySelector('.workbench-titlebar').getBoundingClientRect().top,ancestors}})()`,
    );
    writeFileSync(
      join(evidence, `sweep-layout-${zoom}.json`),
      JSON.stringify(shell, null, 2),
    );
    assert(
      shell.titleTop >= -1,
      'Scrolling Inspector must not move the titlebar',
    );
  }
  window.webContents.setZoomFactor(1);
  await frames();
  await js(
    "Array.from(document.querySelectorAll('.model-editor-toolbar button')).find(e=>e.textContent==='控制顶点').click()",
  );
  await wait("document.querySelectorAll('[data-path-node]').length===3");
  const nodeId = geometry.path[1].id;
  const nodeSelector = `[data-path-node="${nodeId}"]`;
  await select('扫掠路径节点', geometry.path[0].id);
  await wait(
    `document.querySelector('[data-path-node="${geometry.path[0].id}"]')?.getAttribute('aria-pressed')==='true'`,
  );
  assert.equal(
    readFileSync(path, 'utf8'),
    expandedSource,
    'Selecting an Inspector path node is not a geometry edit',
  );
  const point = await js(
    `(()=>{const r=document.querySelector(${JSON.stringify(nodeSelector)}).getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`,
  );
  const down = () => {
    window.webContents.sendInputEvent({ type: 'mouseMove', ...point });
    window.webContents.sendInputEvent({
      type: 'mouseDown',
      ...point,
      button: 'left',
      clickCount: 1,
    });
    window.webContents.sendInputEvent({
      type: 'mouseMove',
      x: point.x + 18,
      y: point.y - 9,
      modifiers: ['leftbuttondown'],
    });
  };
  const up = () =>
    window.webContents.sendInputEvent({
      type: 'mouseUp',
      x: point.x + 18,
      y: point.y - 9,
      button: 'left',
      clickCount: 1,
    });
  await js(`window.__p42PostMessage=Worker.prototype.postMessage;
    Worker.prototype.postMessage=function(message,...args){
      if(message?.operations) throw new DOMException('P42 controlled send failure','DataCloneError');
      return window.__p42PostMessage.call(this,message,...args);
    };void 0;`);
  down();
  await wait(
    "document.querySelector('.control-cage-message')?.textContent.includes('P42 controlled send failure')",
  );
  assert.equal(readFileSync(path, 'utf8'), expandedSource);
  await wait(clean);
  await js(
    'Worker.prototype.postMessage=window.__p42PostMessage;delete window.__p42PostMessage;',
  );
  window.webContents.sendInputEvent({
    type: 'mouseMove',
    x: point.x + 22,
    y: point.y - 9,
    modifiers: ['leftbuttondown'],
  });
  await wait(
    "document.querySelector('.control-cage-message')?.textContent.includes('曲面预览 · 尚未提交')",
  );
  window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
  window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
  up();
  await frames();
  await wait(clean);
  assert.equal(readFileSync(path, 'utf8'), expandedSource);
  down();
  await wait(
    `document.querySelector('[aria-label="扫掠路径节点"]')?.value===${JSON.stringify(nodeId)}`,
  );
  await wait(
    "document.querySelector('.control-cage-message')?.textContent.includes('曲面预览 · 尚未提交')",
  );
  assert.equal(readFileSync(path, 'utf8'), expandedSource);
  window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
  window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
  up();
  await frames();
  await wait(clean);
  assert.equal(readFileSync(path, 'utf8'), expandedSource);
  down();
  await wait(
    "document.querySelector('.control-cage-message')?.textContent.includes('曲面预览 · 尚未提交')",
  );
  up();
  await wait(`${ready}&&${dirty}`);
  assert.equal(readFileSync(path, 'utf8'), expandedSource);
  await save();
  const movedSource = readFileSync(path, 'utf8');
  const moved = JSON.parse(movedSource);
  assert.notDeepEqual(
    moved.parts[0].geometry.path[1].position,
    expanded.path[1].position,
  );
  moved.parts[0].geometry.path[1].position = expanded.path[1].position;
  assert.deepEqual(
    moved,
    JSON.parse(expandedSource),
    'Drag changes only the semantic path node',
  );
  await click('[aria-label="撤销模型修改"]');
  await wait(`${ready}&&${dirty}`);
  await save();
  assert.equal(readFileSync(path, 'utf8'), expandedSource);
  writeFileSync(
    join(evidence, 'sweep-path-controls.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await wait(
    `document.querySelector('[aria-label="扫掠路径节点"]')?.value===${JSON.stringify(nodeId)}`,
  );
  await wait(
    `document.querySelector(${JSON.stringify(nodeSelector)})?.getAttribute('aria-pressed')==='true'`,
  );
  await js(`document.querySelector(${JSON.stringify(nodeSelector)}).focus()`);
  window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Right' });
  window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Right' });
  await wait(`${ready}&&${dirty}`);
  await save();
  assert.notEqual(readFileSync(path, 'utf8'), expandedSource);
  await click('[aria-label="撤销模型修改"]');
  await wait(`${ready}&&${dirty}`);
  await save();
  assert.equal(readFileSync(path, 'utf8'), expandedSource);
  return {
    sweepUi: true,
    invalidRejected: true,
    previewWithoutWrites: true,
    humanAiParity: true,
    reopen: true,
    exactUndo: true,
    controls100and150: true,
    profileTopologyAndUv: true,
    seamDeletionGuard: true,
    pathPointerDrag: true,
    pathEscapeCancel: true,
    pathUndo: true,
    pathKeyboardMove: true,
    inspectorViewportSelection: true,
    selectionSurvivesSourceUndo: true,
    previewSendFailureRecovery: true,
    copilotAuthored: false,
  };
}
