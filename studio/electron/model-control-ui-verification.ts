import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow, KeyboardInputEvent } from 'electron';
import { buildModelGeometry } from '../model/model-geometry.ts';
import { outlineVertices } from '../model/outline-vertices.ts';
import { verifyBustUi } from './model-bust-ui-verification.ts';
import { verifyLoftUi } from './model-loft-ui-verification.ts';
import { verifySweepUi } from './model-sweep-ui-verification.ts';
import { verifyUvUi } from './model-uv-ui-verification.ts';
import { verifyMaterialUi } from './model-material-ui-verification.ts';
import { verifyAlphaUi } from './model-alpha-ui-verification.ts';
import { verifyToonUi } from './model-toon-ui-verification.ts';
import { verifyRelaxUi } from './model-relax-ui-verification.ts';
import { verifyPreviewSettingsUi } from './model-preview-settings-ui-verification.ts';
import { verifyPreviewShadowUi } from './model-preview-shadow-ui-verification.ts';

/** Native pointer -> production worker/draft -> save IPC -> disk -> reopen. */
export async function verifyControlMeshUi(
  window: BrowserWindow,
  evidence: string,
  js: BrowserWindow['webContents']['executeJavaScript'],
  wait: (expression: string) => Promise<void>,
) {
  if (process.env.AIGAME_STUDIO_P44_PREVIEW_SHADOW_ONLY === '1')
    return verifyPreviewShadowUi(window, evidence, js, wait);
  if (process.env.AIGAME_STUDIO_P44_PREVIEW_SETTINGS_ONLY === '1')
    return verifyPreviewSettingsUi(window, evidence, js, wait);
  if (process.env.AIGAME_STUDIO_P42_RELAX_ONLY === '1')
    return verifyRelaxUi(window, evidence, js, wait);
  if (process.env.AIGAME_STUDIO_P44_TOON_ONLY === '1')
    return verifyToonUi(window, evidence, js, wait);
  if (process.env.AIGAME_STUDIO_P43_ALPHA_ONLY === '1')
    return verifyAlphaUi(window, evidence, js, wait);
  if (process.env.AIGAME_STUDIO_P43_MATERIAL_ONLY === '1')
    return verifyMaterialUi(window, evidence, js, wait);
  if (process.env.AIGAME_STUDIO_P43_UV_ONLY === '1')
    return verifyUvUi(window, evidence, js, wait);
  if (process.env.AIGAME_STUDIO_P42_LOFT_ONLY === '1')
    return verifyLoftUi(window, evidence, js, wait);
  if (process.env.AIGAME_STUDIO_P42_SWEEP_ONLY === '1')
    return verifySweepUi(window, evidence, js, wait);
  if (process.env.AIGAME_STUDIO_P42_BUST_ONLY === '1')
    return verifyBustUi(window, evidence, js, wait);
  if (process.env.AIGAME_STUDIO_P42_PROP_ONLY === '1')
    return verifyBustUi(window, evidence, js, wait, {
      file: 'vessel.model.json',
      partId: 'part:vessel',
      sourceId: 'vertex:belly-right',
      targetId: 'vertex:belly-left',
      filter: 'belly',
      delta: 0.035,
    });
  const path = join(
    process.env.AIGAME_STUDIO_P36_GATE_PROJECT!,
    'models/control.model.json',
  );
  const original = readFileSync(path, 'utf8');
  const ready =
    "document.querySelector('.model-editor')?.dataset.modelStatus === 'ready'";
  const dirty =
    "document.querySelector('.model-editor-toolbar')?.textContent.includes('源文件未保存')";
  const clean =
    "document.querySelector('.model-editor-toolbar')?.textContent.includes('源文件已保存')";
  const row = '.tree-row[title^="models/control.model.json"]';
  const click = async (selector: string) => {
    await wait(
      `!!document.querySelector(${JSON.stringify(selector)}) && !document.querySelector(${JSON.stringify(selector)}).disabled`,
    );
    await js(`document.querySelector(${JSON.stringify(selector)}).click()`);
  };
  const key = (
    keyCode: string,
    modifiers: KeyboardInputEvent['modifiers'] = [],
  ) => {
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
  };
  const save = async () => {
    key('S', ['control']);
    await wait(clean);
  };
  await click(row);
  await wait(ready);
  await click('.model-part-row[data-model-part="part:surface"]');
  await js(
    "[...document.querySelectorAll('.model-editor-toolbar button')].find(b=>b.textContent==='控制顶点').click()",
  );
  const vertex = '.control-cage-vertex[data-vertex-id="vertex:a"]';
  await wait(`!!document.querySelector(${JSON.stringify(vertex)})`);
  const point = await js(
    `(()=>{const r=document.querySelector(${JSON.stringify(vertex)}).getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`,
  );
  await js(
    `window.__p42Uploads=[]; window.__p42TextureUploads=0; window.__p42TexImage=WebGL2RenderingContext.prototype.texImage2D; WebGL2RenderingContext.prototype.texImage2D=function(...args){window.__p42TextureUploads++;return window.__p42TexImage.apply(this,args)}; window.__p42BufferData=WebGL2RenderingContext.prototype.bufferData; WebGL2RenderingContext.prototype.bufferData=function(target,data,usage){if(data instanceof Float32Array)window.__p42Uploads.push(Array.from(data));return window.__p42BufferData.call(this,target,data,usage)}; void 0;`,
  );
  window.webContents.sendInputEvent({ type: 'mouseMove', ...point });
  window.webContents.sendInputEvent({
    type: 'mouseDown',
    ...point,
    button: 'left',
    clickCount: 1,
  });
  window.webContents.sendInputEvent({
    type: 'mouseMove',
    x: point.x + 22,
    y: point.y - 10,
    modifiers: ['leftbuttondown'],
  });
  await wait(
    "document.querySelector('.control-cage-message')?.textContent.includes('曲面预览 · 尚未提交')",
  );
  assert.equal(readFileSync(path, 'utf8'), original);
  await wait(clean);
  const movedUpload = await js('window.__p42Uploads.at(-1)');
  assert(
    movedUpload?.length > 0,
    'Worker geometry must reach the actual GPU buffer',
  );
  writeFileSync(
    join(evidence, 'control-live.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  key('Escape');
  await wait(
    "!document.querySelector('.control-cage-message')?.textContent.includes('曲面预览 · 尚未提交')",
  );
  const restoredUpload = await js('window.__p42Uploads.at(-1)');
  assert.notDeepEqual(
    restoredUpload,
    movedUpload,
    'Cancellation restores the original surface',
  );
  const originalMesh = buildModelGeometry(original).meshes[0];
  // Current GPU layout also carries the three outline-expansion components.
  // Compare the entire restored draw buffer, not an obsolete eight-float layout.
  const originalBuffer = outlineVertices(originalMesh);
  assert.equal(originalBuffer.length, originalMesh.indices.length * 11);
  assert.deepEqual(
    restoredUpload,
    Array.from(originalBuffer),
    'Cancelled GPU bytes exactly match source geometry',
  );
  assert.equal(readFileSync(path, 'utf8'), original);
  window.webContents.sendInputEvent({
    type: 'mouseUp',
    x: point.x + 22,
    y: point.y - 10,
    button: 'left',
    clickCount: 1,
  });
  window.webContents.sendInputEvent({ type: 'mouseMove', ...point });
  window.webContents.sendInputEvent({
    type: 'mouseDown',
    ...point,
    button: 'left',
    clickCount: 1,
  });
  window.webContents.sendInputEvent({
    type: 'mouseMove',
    x: point.x + 22,
    y: point.y - 10,
    modifiers: ['leftbuttondown'],
  });
  await wait(
    "document.querySelector('.control-cage-message')?.textContent.includes('曲面预览 · 尚未提交')",
  );
  assert.deepEqual(await js('window.__p42Uploads.at(-1)'), movedUpload);
  assert.equal(
    await js('window.__p42TextureUploads'),
    0,
    'Geometry preview must preserve resident textures',
  );
  window.webContents.sendInputEvent({
    type: 'mouseUp',
    x: point.x + 22,
    y: point.y - 10,
    button: 'left',
    clickCount: 1,
  });
  await wait(`${ready} && ${dirty}`);
  assert.equal(
    readFileSync(path, 'utf8'),
    original,
    'Viewport edit must remain an unsaved draft',
  );
  await save();
  const edited = readFileSync(path, 'utf8');
  assert.notEqual(edited, original);
  const before = JSON.parse(original),
    after = JSON.parse(edited);
  assert.notDeepEqual(
    after.parts[0].geometry.mesh.vertices[0].position,
    before.parts[0].geometry.mesh.vertices[0].position,
  );
  after.parts[0].geometry.mesh.vertices[0].position =
    before.parts[0].geometry.mesh.vertices[0].position;
  assert.deepEqual(
    after,
    before,
    'Gesture must change only the addressed vertex',
  );
  await click('[aria-label="撤销模型修改"]');
  await wait(`${ready} && ${dirty}`);
  assert.equal(
    readFileSync(path, 'utf8'),
    edited,
    'Draft undo must not silently write disk',
  );
  await save();
  assert.equal(readFileSync(path, 'utf8'), original);
  await click('[aria-label="重做模型修改"]');
  await wait(`${ready} && ${dirty}`);
  await save();
  assert.equal(readFileSync(path, 'utf8'), edited);
  await click('.document-tab.active .document-tab-close');
  await wait("!document.querySelector('.model-editor')");
  await click(row);
  await wait(`${ready} && ${clean}`);
  await click('.model-part-row[data-model-part="part:surface"]');
  await wait('!!document.querySelector(\'[aria-label="顶点 X"]\')');
  const position =
    JSON.parse(edited).parts[0].geometry.mesh.vertices[0].position;
  for (let i = 0; i < 3; i++)
    assert.equal(
      Number(
        await js(
          `document.querySelector('[aria-label="顶点 ${'XYZ'[i]}"]').value`,
        ),
      ),
      position[i],
    );
  assert.equal(readFileSync(path, 'utf8'), edited);
  await js(
    "[...document.querySelectorAll('.model-editor-toolbar button')].find(b=>b.textContent==='控制顶点').click()",
  );
  await wait(`!!document.querySelector(${JSON.stringify(vertex)})`);
  const reopenedPoint = await js(
    `(()=>{const r=document.querySelector(${JSON.stringify(vertex)}).getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`,
  );
  window.webContents.sendInputEvent({ type: 'mouseMove', ...reopenedPoint });
  window.webContents.sendInputEvent({
    type: 'mouseDown',
    ...reopenedPoint,
    button: 'left',
    clickCount: 1,
  });
  await js(
    'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
  );
  window.webContents.sendInputEvent({
    type: 'mouseMove',
    x: reopenedPoint.x + 12,
    y: reopenedPoint.y,
    modifiers: ['leftbuttondown'],
  });
  await wait(
    "document.querySelector('.control-cage-message')?.textContent.includes('曲面预览 · 尚未提交')",
  );
  window.setBounds({ width: 1080, height: 720 });
  await wait(
    "document.querySelector('.control-cage-message')?.textContent.includes('视口已改变')",
  );
  window.webContents.sendInputEvent({
    type: 'mouseUp',
    x: reopenedPoint.x + 12,
    y: reopenedPoint.y,
    button: 'left',
    clickCount: 1,
  });
  await wait(clean);
  assert.equal(
    readFileSync(path, 'utf8'),
    edited,
    'Resize cancellation must not write a model',
  );
  await js(
    "[...document.querySelectorAll('.model-editor-toolbar button')].find(b=>b.textContent.includes('源文件')).click()",
  );
  await wait("!!document.querySelector('.monaco-source-editor')");
  await js(
    "[...document.querySelectorAll('.model-editor-toolbar button')].find(b=>b.textContent==='模型').click()",
  );
  await wait(ready);
  assert.equal(readFileSync(path, 'utf8'), edited);
  const input = async (label: string, value: string) => {
    await js(
      `(()=>{const e=document.querySelector('[aria-label="${label}"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
  };
  await wait('!!document.querySelector(\'[aria-label="应用拓扑操作"]\')');
  const chooseMode = async (label: string) => {
    await js(
      `[...document.querySelectorAll('.model-editor-toolbar button')].find(b=>b.textContent===${JSON.stringify(label)}).click()`,
    );
  };
  const nativeSelect = async (selector: string, face = false) => {
    await wait(`!!document.querySelector(${JSON.stringify(selector)})`);
    const point = await js(
      `(()=>{const e=document.querySelector(${JSON.stringify(selector)}),r=e.ownerSVGElement.getBoundingClientRect(); const points=${face ? 'Array.from(e.points).map(p=>[p.x,p.y])' : '[[e.x1.baseVal.value,e.y1.baseVal.value],[e.x2.baseVal.value,e.y2.baseVal.value]]'};return {x:Math.round(r.x+points.reduce((s,p)=>s+p[0],0)/points.length),y:Math.round(r.y+points.reduce((s,p)=>s+p[1],0)/points.length)}})()`,
    );
    window.webContents.sendInputEvent({ type: 'mouseMove', ...point });
    window.webContents.sendInputEvent({
      type: 'mouseDown',
      ...point,
      button: 'left',
      clickCount: 1,
    });
    window.webContents.sendInputEvent({
      type: 'mouseUp',
      ...point,
      button: 'left',
      clickCount: 1,
    });
    await wait(
      `document.querySelector(${JSON.stringify(selector)})?.getAttribute('aria-pressed')==='true'`,
    );
  };
  await chooseMode('控制边');
  const edgeIds = JSON.parse(edited).parts[0].geometry.mesh.edges.map(
    (e: { id: string }) => e.id,
  );
  await nativeSelect(`[data-control-edge="${edgeIds[0]}"]`);
  assert.equal(
    await js(`document.querySelector('[aria-label="拓扑目标"]').value`),
    edgeIds[0],
  );
  await js(
    `(()=>{const e=document.querySelector('[aria-label="拓扑目标"]');e.value=${JSON.stringify(edgeIds[1])};e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await wait(
    `document.querySelector('[data-control-edge="${edgeIds[1]}"]')?.getAttribute('aria-pressed')==='true'`,
  );
  await js(
    `document.querySelector('[data-control-edge="${edgeIds[0]}"]').focus()`,
  );
  key('Enter');
  await wait(
    `document.querySelector('[aria-label="拓扑目标"]').value===${JSON.stringify(edgeIds[0])}`,
  );
  await wait(clean);
  assert.equal(
    readFileSync(path, 'utf8'),
    edited,
    'Selection must not modify source',
  );
  writeFileSync(
    join(evidence, 'control-edge-selection.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await input('边分割比例', '0');
  await click('[aria-label="应用拓扑操作"]');
  await wait(
    "document.querySelector('[aria-label=\"控制网格拓扑\"] [role=alert]')?.textContent.includes('比例')",
  );
  assert.equal(readFileSync(path, 'utf8'), edited);
  await wait(clean);
  await input('边分割比例', '0.5');
  await click('[aria-label="应用拓扑操作"]');
  await wait(`${ready} && ${dirty}`);
  await save();
  const split = JSON.parse(readFileSync(path, 'utf8')).parts[0].geometry.mesh;
  assert.equal(
    await js(`document.querySelectorAll('[aria-label="控制网格顶点"]').length`),
    1,
    'Topology updates must not duplicate keyed Inspector children',
  );
  await wait(
    "document.querySelector('[aria-label=\"应用拓扑操作\"]')?.disabled && document.querySelector('[aria-label=\"控制网格拓扑\"]')?.textContent.includes('原目标已失效')",
  );
  assert.equal(
    await js(`document.querySelector('[aria-label="拓扑目标"]').value`),
    '',
    'Removed edge must not silently select a replacement',
  );
  const initialMesh = JSON.parse(edited).parts[0].geometry.mesh;
  assert.equal(split.vertices.length, initialMesh.vertices.length + 1);
  assert.equal(split.edges.length, initialMesh.edges.length + 1);
  assert.equal(split.faces.length, initialMesh.faces.length);
  await click('[aria-label="撤销模型修改"]');
  await wait(`${ready} && ${dirty}`);
  await save();
  assert.equal(readFileSync(path, 'utf8'), edited);
  await chooseMode('控制面');
  await nativeSelect(`[data-control-face="${initialMesh.faces[0].id}"]`, true);
  assert.equal(
    await js(`document.querySelector('[aria-label="拓扑目标"]').value`),
    initialMesh.faces[0].id,
  );
  writeFileSync(
    join(evidence, 'control-face-selection.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await wait('!!document.querySelector(\'[aria-label="面挤出 Z"]\')');
  await click('[aria-label="应用拓扑操作"]');
  await wait(`${ready} && ${dirty}`);
  await save();
  const extruded = JSON.parse(readFileSync(path, 'utf8')).parts[0].geometry
    .mesh;
  assert.equal(extruded.vertices.length, initialMesh.vertices.length * 2);
  assert.equal(extruded.faces.length, initialMesh.faces.length + 3);
  await click('[aria-label="撤销模型修改"]');
  await wait(`${ready} && ${dirty}`);
  await save();
  assert.equal(readFileSync(path, 'utf8'), edited);
  await js(
    "document.querySelector('[aria-label=\"控制网格拓扑\"]').scrollIntoView({block:'end'})",
  );
  for (const zoom of [1, 1.5]) {
    window.webContents.setZoomFactor(zoom);
    await js(
      'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
    );
    await js(
      "(()=>{const action=document.querySelector('[aria-label=\"应用拓扑操作\"]');action.focus();action.scrollIntoView({block:'center'});})()",
    );
    await js(
      'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
    );
    const layout = await js(
      `(()=>{const p=document.querySelector('[aria-label="控制网格拓扑"]'), b=p.querySelector('button'), i=p.querySelector('input');const r=b.getBoundingClientRect();return {width:p.clientWidth,scroll:p.scrollWidth,top:r.top,bottom:r.bottom,height:innerHeight,font:parseFloat(getComputedStyle(i).fontSize),background:getComputedStyle(i).backgroundColor}})()`,
    );
    writeFileSync(
      join(evidence, `control-topology-${zoom}.png`),
      (await window.webContents.capturePage()).toPNG(),
    );
    assert(
      layout.scroll <= layout.width + 1 &&
        layout.top >= -1 &&
        layout.bottom <= layout.height + 1,
      `Topology actions must remain reachable (1px fractional-DPI tolerance): ${JSON.stringify(layout)}`,
    );
    assert(layout.font <= 12 && layout.background !== 'rgb(255, 255, 255)');
    writeFileSync(
      join(evidence, `control-topology-${zoom}.png`),
      (await window.webContents.capturePage()).toPNG(),
    );
  }
  writeFileSync(
    join(evidence, 'control-reopened.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  window.webContents.setZoomFactor(1);
  await js(
    `(()=>{const e=document.querySelector('[aria-label="控制网格顶点"]');e.value='vertex:a';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await js(
    `(()=>{const e=document.querySelector('[aria-label="镜像目标顶点"]');e.value='vertex:b';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await input('镜像平面坐标', 'invalid');
  await click('[aria-label="应用顶点镜像"]');
  await wait(
    "document.querySelector('[aria-label=\"控制网格镜像\"] [role=alert]')?.textContent.includes('有限数字')",
  );
  await wait(clean);
  assert.equal(readFileSync(path, 'utf8'), edited);
  await input('镜像平面坐标', '0');
  await click('[aria-label="应用顶点镜像"]');
  await wait(`${ready} && ${dirty}`);
  await save();
  const mirroredMesh = JSON.parse(readFileSync(path, 'utf8')).parts[0].geometry
    .mesh;
  assert.equal(
    await js(`document.querySelectorAll('[aria-label="控制网格顶点"]').length`),
    1,
  );
  const mirrorSource = mirroredMesh.vertices.find(
    (v: { id: string }) => v.id === 'vertex:a',
  ).position;
  assert.deepEqual(
    mirroredMesh.vertices.find((v: { id: string }) => v.id === 'vertex:b')
      .position,
    [-mirrorSource[0], mirrorSource[1], mirrorSource[2]],
  );
  for (const zoom of [1, 1.5]) {
    window.webContents.setZoomFactor(zoom);
    await js(
      'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',
    );
    await js(
      `document.querySelector('[aria-label="应用顶点镜像"]').scrollIntoView({block:'center'})`,
    );
    await js(
      'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',
    );
    const layout = await js(
      `(()=>{const p=document.querySelector('[aria-label="控制网格镜像"]'),b=p.querySelector('button'),r=b.getBoundingClientRect();return {width:p.clientWidth,scroll:p.scrollWidth,top:r.top,bottom:r.bottom,height:innerHeight,font:parseFloat(getComputedStyle(b).fontSize)}})()`,
    );
    assert(
      layout.scroll <= layout.width + 1 &&
        layout.top >= -1 &&
        layout.bottom <= layout.height + 1 &&
        layout.font <= 12,
      JSON.stringify(layout),
    );
    const toolbar = await js(
      `(()=>{const t=document.querySelector('.model-editor-toolbar'),b=[...t.querySelectorAll('button:not(:disabled)')].at(-1);b.focus();const r=b.getBoundingClientRect(),p=t.getBoundingClientRect();return {height:p.height,buttonLeft:r.left,buttonRight:r.right,left:p.left,right:p.right,stage:document.querySelector('.model-preview-stage').clientHeight}})()`,
    );
    assert(
      toolbar.height <= 48 &&
        toolbar.stage > 80 &&
        toolbar.buttonLeft >= toolbar.left - 1 &&
        toolbar.buttonRight <= toolbar.right + 1,
      `Single-row toolbar must preserve canvas and reveal focused action: ${JSON.stringify(toolbar)}`,
    );
    await js(
      "document.querySelector('.model-editor-toolbar').scrollLeft=0;document.activeElement.blur()",
    );
    writeFileSync(
      join(evidence, `control-mirror-${zoom}.png`),
      (await window.webContents.capturePage()).toPNG(),
    );
  }
  window.webContents.setZoomFactor(1);
  await click('[aria-label="撤销模型修改"]');
  await wait(`${ready} && ${dirty}`);
  await save();
  assert.equal(readFileSync(path, 'utf8'), edited);
  const legacyPath = join(
    process.env.AIGAME_STUDIO_P36_GATE_PROJECT!,
    'models/legacy-control.model.json',
  );
  const legacySource = readFileSync(legacyPath, 'utf8');
  await click('.tree-row[title^="models/legacy-control.model.json"]');
  await wait(ready);
  await js(
    `(()=>{const e=document.querySelector('[aria-label="新增几何类型"]');e.value='controlMesh';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await wait(
    "document.querySelector('[aria-label=\"添加模型部件\"]')?.title.includes('升级')",
  );
  await click('[aria-label="添加模型部件"]');
  await wait(`${ready} && ${dirty}`);
  await save();
  const created = JSON.parse(readFileSync(legacyPath, 'utf8'));
  assert.equal(created.schemaVersion, '1.1.0');
  assert.equal(created.parts[0].geometry.kind, 'controlMesh');
  assert.equal(created.parts[0].geometry.mesh.vertices.length, 4);
  await click('[aria-label="撤销模型修改"]');
  await wait(`${ready} && ${dirty}`);
  await save();
  assert.equal(
    readFileSync(legacyPath, 'utf8'),
    legacySource,
    'Creation and migration must undo together',
  );
  return {
    createAndUpgradeUndo: true,
    nativeDrag: true,
    liveGpuSurface: true,
    cancelRestoresSurface: true,
    resizeCancelsGesture: true,
    modeSwitchRecovered: true,
    topologySplitExtrudeUndo: true,
    nativeEdgeFaceSelection: true,
    inspectorSelectionParity: true,
    staleTopologyTargetRejected: true,
    inspectorMirrorSaveUndo: true,
    saved: true,
    draftUndoRedo: true,
    documentReopened: true,
    fullProcessRestart: false,
  };
}
