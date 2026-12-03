import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { nativeImage, type BrowserWindow } from 'electron';
import { applyModelOperations } from '../model/model-commands.ts';
export async function verifyUvUi(
  window: BrowserWindow,
  evidence: string,
  js: BrowserWindow['webContents']['executeJavaScript'],
  wait: (expression: string) => Promise<void>,
) {
  const path = join(
      process.env.AIGAME_STUDIO_P36_GATE_PROJECT!,
      'models/control.model.json',
    ),
    original = readFileSync(path, 'utf8');
  const click = async (s: string) => {
    await wait(
      `!!document.querySelector(${JSON.stringify(s)})&&!document.querySelector(${JSON.stringify(s)}).disabled`,
    );
    await js(`document.querySelector(${JSON.stringify(s)}).click()`);
  };
  const set = async (label: string, value: string) => {
    await js(
      `(()=>{const e=document.querySelector('[aria-label="${label}"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
    await js('new Promise(r=>requestAnimationFrame(r))');
  };
  const save = async () => {
    await wait(
      "document.querySelector('.model-editor')?.dataset.modelStatus==='ready'&&document.querySelector('.model-editor-toolbar')?.textContent.includes('源文件未保存')&&!document.querySelector('[aria-label=\"UV 编辑\"][aria-busy=\"true\"]')",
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
  };
  await click('.tree-row[title^="models/control.model.json"]');
  await wait(
    "document.querySelector('.model-editor')?.dataset.modelStatus==='ready'",
  );
  await click('.model-part-row[data-model-part="part:surface"]');
  await click('[aria-label="UV 工作区"]');
  await wait(
    `!!document.querySelector('[aria-label="中央 UV 工作区"] [aria-label="UV 编辑"]')`,
  );
  assert.equal(
    await js(`document.querySelectorAll('[aria-label="UV 编辑"]').length`),
    1,
  );
  await click('[aria-label="生成 UV 投影"]');
  await save();
  await wait(
    `!!document.querySelector('[aria-label="中央 UV 工作区"] .control-uv-canvas')`,
  );
  const projected = applyModelOperations(original, [
    {
      kind: 'mesh.uv.project',
      partId: 'part:surface',
      projectionAxes: 'xy',
      uvScale: [1, 1],
      uvOffset: [0, 0],
    },
  ]);
  assert.equal(readFileSync(path, 'utf8'), projected);
  const root = process.env.AIGAME_STUDIO_P36_GATE_PROJECT!;
  const manifestPath = join(root, 'assets/asset-manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const texture = nativeImage
    .createFromBitmap(
      Buffer.from([
        0, 0, 255, 255, 0, 255, 0, 255, 255, 0, 0, 255, 255, 255, 255, 255,
      ]),
      { width: 2, height: 2 },
    )
    .toPNG();
  writeFileSync(join(root, 'assets/uv-check.png'), texture);
  const entry = {
    id: 'image:uv-check',
    kind: 'image',
    status: 'ready',
    mime: 'image/png',
    path: 'assets/uv-check.png',
    bytes: texture.length,
    sha256: createHash('sha256').update(texture).digest('hex'),
  };
  manifest.assets.push(entry);
  writeFileSync(manifestPath, JSON.stringify(manifest));
  await wait(
    `!!document.querySelector('[aria-label="UV 背景资源"] option[value="image:uv-check"]')`,
  );
  await js(
    `(()=>{const e=document.querySelector('[aria-label="UV 背景资源"]');e.value='image:uv-check';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await wait(`!!document.querySelector('[aria-label="UV 背景贴图"]')`);
  assert.deepEqual(
    await js(
      `(()=>{const e=document.querySelector('[aria-label="UV 背景贴图"]');return {transform:e.getAttribute('transform'),y:e.getAttribute('y'),aspect:e.getAttribute('preserveAspectRatio'),href:e.getAttribute('href')};})()`,
    ),
    {
      transform: 'scale(1 -1)',
      y: '0',
      aspect: 'none',
      href: `data:image/png;base64,${texture.toString('base64')}`,
    },
  );
  assert.equal(readFileSync(path, 'utf8'), projected);
  // Version mismatch must discard the old background, not silently show stale pixels.
  entry.sha256 = '0'.repeat(64);
  writeFileSync(manifestPath, JSON.stringify(manifest));
  await wait(
    `document.querySelector('[aria-label="UV 背景状态"]')?.getAttribute('role')==='alert'`,
  );
  assert(await js(`!document.querySelector('[aria-label="UV 背景贴图"]')`));
  entry.sha256 = createHash('sha256').update(texture).digest('hex');
  writeFileSync(manifestPath, JSON.stringify(manifest));
  await wait(`!!document.querySelector('[aria-label="UV 背景贴图"]')`);
  await js(
    `document.querySelector('.control-uv-canvas').scrollIntoView({block:'center'})`,
  );
  writeFileSync(
    join(evidence, 'uv-background.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await js(
    `(()=>{const e=document.querySelector('[aria-label="UV 背景资源"]');e.value='';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await wait(`!document.querySelector('[aria-label="UV 背景贴图"]')`);
  assert.equal(readFileSync(path, 'utf8'), projected);
  // Native pointer journey: preview must not persist until release; Esc is read-only.
  const pointerOrigin = async () => {
    await js(
      `document.querySelector('[data-uv-face="face:surface"]').scrollIntoView({block:'center'})`,
    );
    await js(
      'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
    );
    return js(
      `(()=>{const p=document.querySelector('[data-uv-face="face:surface"]');const points=[...p.points];const c=new DOMPoint(points.reduce((s,p)=>s+p.x,0)/points.length,points.reduce((s,p)=>s+p.y,0)/points.length).matrixTransform(p.getScreenCTM());return {x:Math.round(c.x),y:Math.round(c.y)};})()`,
    );
  };
  for (const dragMode of ['face', 'island']) {
    await js(
      `(()=>{const e=document.querySelector('[aria-label="UV 选择范围"]');e.value=${JSON.stringify(dragMode)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
    await js('new Promise(r=>requestAnimationFrame(r))');
    const start = await pointerOrigin();
    window.webContents.sendInputEvent({
      type: 'mouseDown',
      ...start,
      button: 'left',
      clickCount: 1,
    });
    window.webContents.sendInputEvent({
      type: 'mouseMove',
      x: start.x + 20,
      y: start.y - 12,
      button: 'left',
    });
    await wait(
      `document.querySelector('.control-uv-canvas')?.dataset.uvDragging==='true'`,
    );
    assert.equal(readFileSync(path, 'utf8'), projected);
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    window.webContents.sendInputEvent({
      type: 'mouseUp',
      x: start.x + 20,
      y: start.y - 12,
      button: 'left',
      clickCount: 1,
    });
    await wait(
      `!document.querySelector('.control-uv-canvas')?.dataset.uvDragging`,
    );
    assert.equal(readFileSync(path, 'utf8'), projected);
    assert(
      await js(
        `document.querySelector('.model-editor-toolbar').textContent.includes('源文件已保存')`,
      ),
    );
    const origin = await pointerOrigin();
    const scale = await js(
      `document.querySelector('.control-uv-canvas').getScreenCTM().a`,
    );
    window.webContents.sendInputEvent({
      type: 'mouseDown',
      ...origin,
      button: 'left',
      clickCount: 1,
    });
    window.webContents.sendInputEvent({
      type: 'mouseMove',
      x: origin.x + 20,
      y: origin.y - 12,
      button: 'left',
    });
    await wait(
      `document.querySelector('.control-uv-canvas')?.dataset.uvDragging==='true'`,
    );
    const previewTransform = await js(
      `document.querySelector('[data-uv-face="face:surface"]').getAttribute('transform')`,
    );
    assert(previewTransform?.startsWith('translate('));
    assert.equal(readFileSync(path, 'utf8'), projected);
    window.webContents.sendInputEvent({
      type: 'mouseUp',
      x: origin.x + 20,
      y: origin.y - 12,
      button: 'left',
      clickCount: 1,
    });
    await save();
    const dragged = JSON.parse(readFileSync(path, 'utf8'));
    const beforeDrag = JSON.parse(projected);
    const beforeUv = beforeDrag.parts[0].geometry.uv;
    for (const face of dragged.parts[0].geometry.uv) {
      const originalFace = beforeUv.find(
        (f: { faceId: string }) => f.faceId === face.faceId,
      );
      for (const corner of face.corners) {
        const originalCorner = originalFace.corners.find(
          (c: { vertexId: string }) => c.vertexId === corner.vertexId,
        );
        const delta =
          face.faceId === 'face:surface' ||
          (dragMode === 'island' && face.faceId === 'face:neighbor')
            ? [20 / scale, 12 / scale]
            : [0, 0];
        assert(Math.abs(corner.uv[0] - originalCorner.uv[0] - delta[0]) < 1e-7);
        assert(Math.abs(corner.uv[1] - originalCorner.uv[1] - delta[1]) < 1e-7);
      }
    }
    await click('[aria-label="撤销模型修改"]');
    await save();
    assert.equal(readFileSync(path, 'utf8'), projected);
  }
  await js(
    "document.querySelector('[aria-label=\"UV 面 face:surface\"]').dispatchEvent(new MouseEvent('click',{bubbles:true}))",
  );
  await js(
    `(()=>{const e=document.querySelector('[aria-label="UV 选择范围"]');e.value='island';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await wait(
    `document.querySelectorAll('.control-uv-canvas polygon[aria-pressed="true"]').length===2`,
  );
  assert(
    await js(
      `document.querySelector('[aria-label="UV 选择摘要"]').textContent.includes('2 座 UV 岛')`,
    ),
  );
  await set('UV 移动 U', '.25');
  await click('[aria-label="应用 UV 变换"]');
  await save();
  const islandMoved = applyModelOperations(projected, [
    {
      kind: 'mesh.uv.transform',
      partId: 'part:surface',
      faceIds: ['face:neighbor', 'face:surface'],
      uvOffset: [0.25, 0],
      uvScale: [1, 1],
      uvRotationDegrees: 0,
      uvPivot: [0.5, 0.5],
    },
  ]);
  assert.equal(readFileSync(path, 'utf8'), islandMoved);
  const uvFace = (source: string) =>
    JSON.parse(source).parts[0].geometry.uv.find(
      (row: { faceId: string }) => row.faceId === 'face:separate',
    );
  assert.deepEqual(uvFace(islandMoved), uvFace(projected));
  await click('[aria-label="撤销模型修改"]');
  await save();
  assert.equal(readFileSync(path, 'utf8'), projected);
  await set('UV 移动 U', '0');
  await js(
    `(()=>{const e=document.querySelector('[aria-label="UV 选择范围"]');e.value='face';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await wait(
    `document.querySelectorAll('.control-uv-canvas polygon[aria-pressed="true"]').length===1`,
  );
  await set('UV 旋转角度', 'invalid');
  assert(
    await js(
      'document.querySelector(\'[aria-label="应用 UV 变换"]\').disabled',
    ),
  );
  await set('UV 旋转角度', '30');
  await click('[aria-label="应用 UV 变换"]');
  await save();
  const transformed = applyModelOperations(projected, [
    {
      kind: 'mesh.uv.transform',
      partId: 'part:surface',
      faceIds: ['face:surface'],
      uvOffset: [0, 0],
      uvScale: [1, 1],
      uvRotationDegrees: 30,
      uvPivot: [0.5, 0.5],
    },
  ]);
  assert.equal(readFileSync(path, 'utf8'), transformed);
  await click('[aria-label="打包 UV 岛"]');
  await save();
  assert.equal(
    readFileSync(path, 'utf8'),
    applyModelOperations(transformed, [
      { kind: 'mesh.uv.pack', partId: 'part:surface', uvPadding: 0.01 },
    ]),
  );
  for (const zoom of [1, 1.5]) {
    // Keep the documented 960x640 logical workspace at each scale.
    window.setBounds({
      width: Math.round(960 * zoom),
      height: Math.round(640 * zoom),
    });
    window.webContents.setZoomFactor(zoom);
    await js(
      "document.querySelector('.control-uv-canvas').scrollIntoView({block:'center'})",
    );
    await js(
      'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
    );
    const layout = await js(
      "(()=>{const p=document.querySelector('[aria-label=\"UV 编辑\"]'),svg=p.querySelector('svg');return {width:p.clientWidth,scroll:p.scrollWidth,svg:svg.getBoundingClientRect().width,font:parseFloat(getComputedStyle(p.querySelector('button')).fontSize)}})()",
    );
    assert(layout.scroll <= layout.width + 1 && layout.font <= 12);
    writeFileSync(
      join(evidence, `uv-${zoom}.png`),
      (await window.webContents.capturePage()).toPNG(),
    );
  }
  const canvasSize = await js(
    "(()=>{const r=document.querySelector('.control-uv-canvas').getBoundingClientRect();return {width:r.width,height:r.height}})()",
  );
  assert(
    canvasSize.width >= 150 && canvasSize.height >= 150,
    JSON.stringify(canvasSize),
  );
  window.webContents.setZoomFactor(1);
  window.setBounds({ width: 960, height: 640 });
  for (const expected of [transformed, projected, original]) {
    await click('[aria-label="撤销模型修改"]');
    await save();
    assert.equal(readFileSync(path, 'utf8'), expected);
  }
  return {
    uvProjection: true,
    uvProjectTextureBackground: true,
    uvBackgroundHashMismatchAndRecovery: true,
    uvBackgroundDoesNotBindMaterial: true,
    nativeUvDragCommitAndUndo: true,
    nativeUvIslandDrag: true,
    nativeUvDragEscapeReadOnly: true,
    uvSelectionTransform: true,
    uvIslandSelectionAndTransform: true,
    unselectedIslandPreserved: true,
    uvPacking: true,
    exactUndo: true,
    visualAcceptance: false,
  };
}
