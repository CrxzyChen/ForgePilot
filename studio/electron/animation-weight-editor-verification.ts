import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
export async function verifyAnimationWeightEditor(
  window: BrowserWindow,
  evidence: string,
) {
  const js = (code: string) => window.webContents.executeJavaScript(code);
  const wait = async (code: string) => {
    for (let i = 0; i < 400; i++) {
      if (await js(code)) return;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw Error(code + ': ' + (await js('document.body.innerText')));
  };
  const path = await js(
    `(async()=>{const a=window.aiGameStudio.workspace,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;};const p=JSON.parse(u(await a.readText('project.aigame.json')).source),s=JSON.parse(u(await a.readText(p.entry.scene)).source);return s.objects.flatMap(o=>o.components).find(c=>c.data.animation).data.animation.sourcePath;})()`,
  );
  const read = () =>
    js(
      `window.aiGameStudio.workspace.readText(${JSON.stringify(path)}).then(r=>{if(!r.ok)throw Error(r.error.message);return r.value.source;})`,
    );
  const click = async (label: string) => {
    const q = `Array.from(document.querySelectorAll('.animation-weight-editor button')).find(b=>b.textContent.trim()===${JSON.stringify(label)}&&!b.disabled)`;
    await wait(`!!(${q})`);
    await js(`${q}.scrollIntoView({block:'center'});${q}.click()`);
  };
  const open = async () => {
    await wait(`!!document.querySelector('.tree-row[title^="${path}"]')`);
    await js(`document.querySelector('.tree-row[title^="${path}"]').click()`);
    await wait(`!!document.querySelector('.animation-weight-details')`);
    await js(`document.querySelector('.animation-weight-details').open=true`);
  };
  window.setBounds({ x: 80, y: 80, width: 1440, height: 1000 });
  window.webContents.setZoomFactor(1);
  const before = await read();
  await open();
  await click('开始绘制');
  const captureWeights = async (name: string) => {
    const rect = await js(
      `(()=>{const c=document.querySelector('.animation-weight-editor canvas');c.scrollIntoView({block:'center'});const r=c.getBoundingClientRect();return{x:Math.round(r.x)+4,y:Math.round(r.y)+4,width:Math.floor(r.width)-8,height:Math.floor(r.height)-8};})()`,
    );
    await js(
      'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
    );
    const image = await window.webContents.capturePage(rect);
    writeFileSync(join(evidence, name + '.png'), image.toPNG());
    return image.toBitmap();
  };
  const heatBefore = await captureWeights('weight-heat-before');
  await click('权重着色');
  const material = await captureWeights('weight-material');
  assert(
    !material.equals(heatBefore),
    'Weight heatmap must differ from material shading',
  );
  await click('权重着色');
  assert(
    (await captureWeights('weight-heat-restored')).equals(heatBefore),
    'Toggling restores exact heatmap',
  );
  await js(
    `(()=>{const e=document.querySelector('[aria-label="权重半径"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'2');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  const point = await js(
    `(()=>{const c=document.querySelector('.animation-weight-editor canvas');c.scrollIntoView({block:'center'});const r=c.getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};})()`,
  );
  await js(`document.querySelector('.animation-weight-editor canvas').focus()`);
  window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
  window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
  await wait(
    `!!Array.from(document.querySelectorAll('.animation-weight-editor button')).find(b=>b.textContent==='预览权重绘制'&&!b.disabled)`,
  );
  assert.equal(await read(), before);
  await click('清除笔触');
  // Cancel a real captured pointer stroke before pointer-up.
  await js(
    `document.querySelector('.animation-weight-editor canvas').scrollIntoView({block:'center'})`,
  );
  window.webContents.sendInputEvent({
    type: 'mouseDown',
    ...point,
    button: 'left',
    clickCount: 1,
  });
  await wait(
    `document.querySelector('.animation-weight-editor').textContent.includes('笔触 1/256')`,
  );
  window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
  window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
  window.webContents.sendInputEvent({
    type: 'mouseUp',
    ...point,
    button: 'left',
    clickCount: 1,
  });
  await wait(
    `document.querySelector('.animation-weight-editor').textContent.includes('笔触 0/256')`,
  );
  assert(
    (await captureWeights('weight-cancelled')).equals(heatBefore),
    'Cancelled stroke restores visible weights',
  );
  await click('开始绘制');
  await js(
    `document.querySelector('.animation-weight-editor canvas').scrollIntoView({block:'center'})`,
  );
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
    `!!Array.from(document.querySelectorAll('.animation-weight-editor button')).find(b=>b.textContent==='预览权重绘制'&&!b.disabled)`,
  );
  const heatDraft = await captureWeights('weight-heat-draft');
  assert(
    !heatDraft.equals(heatBefore),
    'Unsaved stroke must change rendered weights',
  );
  assert.equal(await read(), before);
  await click('预览权重绘制');
  assert.equal(await read(), before);
  await click('确认权重变更');
  await wait(
    `!!Array.from(document.querySelectorAll('.animation-weight-editor button')).find(b=>b.textContent==='预览撤销'&&!b.disabled)`,
  );
  const saved = await read(),
    edited = JSON.parse(saved),
    original = JSON.parse(before);
  assert.notDeepEqual(edited.skins[0].vertices, original.skins[0].vertices);
  assert.deepEqual(edited.clips, original.clips);
  await wait(
    `!!Array.from(document.querySelectorAll('.animation-weight-editor button')).find(b=>b.textContent==='开始绘制'&&!b.disabled)`,
  );
  await js(
    `document.querySelector('.animation-weight-editor canvas').scrollIntoView({block:'center'});new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`,
  );
  writeFileSync(
    join(evidence, 'weight-painted.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await js(
    `(async()=>{const a=window.aiGameStudio,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;};const p=u(await a.projects.current());u(await a.projects.close());u(await a.projects.open(p.root));})()`,
  );
  window.webContents.reload();
  await wait(`!!document.querySelector('.ide-workspace')`);
  await open();
  assert.equal(await read(), saved);
  await click('预览撤销');
  await click('确认历史变更');
  await wait(
    `document.querySelector('.animation-weight-editor .animation-history')?.getAttribute('aria-busy')==='false'`,
  );
  assert.equal(await read(), before);
  await wait(
    `!!Array.from(document.querySelectorAll('.animation-weight-editor button')).find(b=>b.textContent==='预览自动权重'&&!b.disabled)`,
  );
  await js(`document.querySelector('.animation-auto-weights').open=true`);
  await click('预览自动权重');
  await wait(
    `!!Array.from(document.querySelectorAll('.animation-weight-editor button')).find(b=>b.textContent==='确认权重变更'&&!b.disabled)`,
  );
  assert.equal(await read(), before);
  const automaticHeat = await captureWeights('weight-auto-candidate');
  await click('取消权重变更');
  assert.equal(await read(), before);
  assert(
    !(await captureWeights('weight-auto-cancelled')).equals(automaticHeat),
  );
  await click('预览自动权重');
  await click('确认权重变更');
  await wait(
    `!!Array.from(document.querySelectorAll('.animation-weight-editor button')).find(b=>b.textContent==='预览撤销'&&!b.disabled)`,
  );
  const autoSaved = await read(),
    autoSource = JSON.parse(autoSaved);
  assert(
    autoSource.skins[0].vertices.some(
      (v: { influences: unknown[] }) => v.influences.length > 1,
    ),
  );
  await js(
    `(()=>{const e=document.querySelector('[aria-label="权重影响数"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'1');e.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.animation-auto-weights').open=true;})()`,
  );
  await click('预览归一化');
  await click('确认权重变更');
  await wait(
    `!!Array.from(document.querySelectorAll('.animation-weight-editor button')).find(b=>b.textContent==='预览撤销'&&!b.disabled)`,
  );
  assert(
    JSON.parse(await read()).skins[0].vertices.every(
      (v: { influences: unknown[] }) => v.influences.length === 1,
    ),
  );
  for (const expected of [autoSaved, before]) {
    await click('预览撤销');
    await click('确认历史变更');
    await wait(
      `document.querySelector('.animation-weight-editor .animation-history')?.getAttribute('aria-busy')==='false'`,
    );
    assert.equal(await read(), expected);
  }
  await wait(`!!document.querySelector('.animation-weight-mirror')`);
  await js(`document.querySelector('.animation-weight-mirror').open=true`);
  await click('检查镜像配对');
  await wait(
    `document.querySelector('.animation-weight-mirror').textContent.includes('缺失 0')`,
  );
  assert(
    await js(
      `Array.from(document.querySelectorAll('.animation-weight-editor button')).find(b=>b.textContent.trim()==='预览权重镜像').disabled`,
    ),
  );
  await js(
    `Array.from(document.querySelectorAll('.animation-weight-mirror details')).find(d=>d.querySelector('summary').textContent==='骨骼对应').open=true`,
  );
  await click('全部保持原骨骼');
  // Plane edits must discard the previous geometric pairing, even with valid bone mapping.
  await js(
    `(()=>{const e=document.querySelector('[aria-label="权重镜像偏移"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'0.01');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await wait(
    `Array.from(document.querySelectorAll('.animation-weight-editor button')).find(b=>b.textContent.trim()==='预览权重镜像').disabled`,
  );
  await js(
    `(()=>{const e=document.querySelector('[aria-label="权重镜像偏移"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'0');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await click('检查镜像配对');
  await click('预览权重镜像');
  const mirrorPairs: [string, string][] = await js(
    `Array.from(document.querySelector('.animation-weight-mirror details').querySelectorAll('p')).map(p=>p.textContent.split(' → '))`,
  );
  assert(mirrorPairs.length > 0);
  await wait(
    `!!Array.from(document.querySelectorAll('.animation-weight-editor button')).find(b=>b.textContent==='确认权重变更'&&!b.disabled)`,
  );
  assert.equal(await read(), before);
  await captureWeights('weight-mirror-candidate');
  await click('确认权重变更');
  await wait(
    `!!Array.from(document.querySelectorAll('.animation-weight-editor button')).find(b=>b.textContent==='预览撤销'&&!b.disabled)`,
  );
  const mirrored = JSON.parse(await read());
  assert.notDeepEqual(mirrored.skins[0].vertices, original.skins[0].vertices);
  assert.deepEqual(mirrored.clips, original.clips);
  for (const [from, to] of mirrorPairs) {
    const weights = (source: typeof original, id: string) =>
      Object.fromEntries(
        source.skins[0].vertices
          .find((v: { vertexId: string }) => v.vertexId === id)
          .influences.map((i: { boneId: string; weight: number }) => [
            i.boneId,
            i.weight,
          ]),
      );
    assert.deepEqual(weights(mirrored, to), weights(original, from));
  }
  await click('预览撤销');
  await click('确认历史变更');
  await wait(
    `document.querySelector('.animation-weight-editor .animation-history')?.getAttribute('aria-busy')==='false'`,
  );
  assert.equal(await read(), before);
  window.setBounds({ x: 80, y: 80, width: 960, height: 640 });
  window.webContents.setZoomFactor(1.5);
  await js(
    `document.querySelector('.animation-weight-editor').scrollIntoView({block:'start'});new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`,
  );
  const geometry = await js(
    `(()=>{const e=document.querySelector('.animation-weight-editor');return{width:e.clientWidth,scrollWidth:e.scrollWidth,font:getComputedStyle(e.querySelector('button')).fontSize};})()`,
  );
  assert(geometry.width > 100 && geometry.scrollWidth <= geometry.width + 2);
  assert(parseFloat(geometry.font) <= 12);
  writeFileSync(
    join(evidence, 'weight-editor-150.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  writeFileSync(
    join(evidence, 'weight-editor.json'),
    JSON.stringify(
      {
        status: 'PASS',
        liveHeatmap: true,
        keyboardPaint: true,
        automaticWeights: autoSource,
        mirrorMappingRequired: true,
        mirrorPlaneInvalidatesPairs: true,
        mirrored,
        mirrorUndoExact: true,
        autoCancelAndNormalizeUndo: true,
        cancelRestoresDraft: true,
        geometry,
        heatmapToggleExact: true,
        edited,
        pointer: true,
        reopened: true,
        undoExact: true,
      },
      null,
      2,
    ),
  );
  console.log('[p51-weight-editor] ' + evidence);
}
