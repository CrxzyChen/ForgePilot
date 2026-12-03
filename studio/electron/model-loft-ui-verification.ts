import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import { applyModelOperations } from '../model/model-commands.ts';
export async function verifyLoftUi(
  window: BrowserWindow,
  evidence: string,
  js: BrowserWindow['webContents']['executeJavaScript'],
  wait: (expression: string) => Promise<void>,
) {
  const path = join(
      process.env.AIGAME_STUDIO_P36_GATE_PROJECT!,
      'models/legacy-control.model.json',
    ),
    original = readFileSync(path, 'utf8');
  const ready =
    "document.querySelector('.model-editor')?.dataset.modelStatus==='ready'";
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
    await frames();
  };
  const set = async (label: string, value: string, input = false) => {
    await wait(`!!document.querySelector('[aria-label="${label}"]')`);
    await js(
      `(()=>{const e=document.querySelector('[aria-label="${label}"]');${input ? `Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});` : `e.value=${JSON.stringify(value)};`}e.dispatchEvent(new Event('${input ? 'input' : 'change'}',{bubbles:true}));})()`,
    );
    await frames();
  };
  const save = async () => {
    await wait(
      `${ready}&&${dirty}&&!document.querySelector('.model-inspector form[aria-busy="true"]')`,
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
  await click('.tree-row[title^="models/legacy-control.model.json"]');
  await wait(ready);
  await set('新增几何类型', 'loft');
  assert(
    (
      await js('document.querySelector(\'[aria-label="添加模型部件"]\').title')
    ).includes('升级'),
  );
  await click('[aria-label="添加模型部件"]');
  await save();
  const created = readFileSync(path, 'utf8'),
    recipe = JSON.parse(created),
    part = recipe.parts[0];
  assert.equal(recipe.schemaVersion, '1.1.0');
  assert.equal(part.geometry.kind, 'loft');
  await click(`.model-part-row[data-model-part="${part.id}"]`);
  await set('放样截面', 'section:middle');
  await set('放样控制点', 'point:right');
  await set('放样点 X', 'invalid', true);
  assert(
    await js('document.querySelector(\'[aria-label="应用放样点"]\').disabled'),
  );
  assert.equal(readFileSync(path, 'utf8'), created);
  await set('放样点 X', '0.22', true);
  await click('[aria-label="应用放样点"]');
  await save();
  const edited = applyModelOperations(created, [
    {
      kind: 'loft.point.set',
      partId: part.id,
      sectionId: 'section:middle',
      pointId: 'point:right',
      position: [0.22, 0.4, 0],
    },
  ]);
  assert.equal(readFileSync(path, 'utf8'), edited);
  await set('新放样截面 ID', 'section:detail', true);
  await click('[aria-label="插入放样截面"]');
  await save();
  const inserted = applyModelOperations(edited, [
    {
      kind: 'loft.section.insert',
      partId: part.id,
      afterSectionId: 'section:middle',
      newSectionId: 'section:detail',
      fraction: 0.5,
    },
  ]);
  assert.equal(readFileSync(path, 'utf8'), inserted);
  await set('放样截面', 'section:detail');
  await click('[aria-label="删除放样截面"]');
  await save();
  assert.equal(readFileSync(path, 'utf8'), edited);
  assert(
    await js(
      'document.querySelector(\'[aria-label="删除放样截面"]\').disabled',
    ),
  );
  await click('[aria-label="撤销模型修改"]');
  await save();
  assert.equal(readFileSync(path, 'utf8'), inserted);
  await click('[aria-label="撤销模型修改"]');
  await save();
  assert.equal(readFileSync(path, 'utf8'), edited);
  await set('放样截面', 'section:middle');
  await set('放样厚度', '0.01', true);
  assert(
    await js(
      'document.querySelector(\'[aria-label="应用放样设置"]\').disabled',
    ),
    'Caps must reject thickness',
  );
  await set('放样端盖', 'false');
  await click('[aria-label="应用放样设置"]');
  await save();
  const thick = readFileSync(path, 'utf8');
  const expectedGeometry = {
    ...JSON.parse(edited).parts[0].geometry,
    caps: false,
    thickness: 0.01,
  };
  assert.equal(
    thick,
    applyModelOperations(edited, [
      {
        kind: 'part.update',
        partId: part.id,
        patch: { geometry: expectedGeometry },
      },
    ]),
  );
  await set('放样厚度', '', true);
  await click('[aria-label="应用放样设置"]');
  await save();
  assert(
    !Object.hasOwn(
      JSON.parse(readFileSync(path, 'utf8')).parts[0].geometry,
      'thickness',
    ),
  );
  await click('[aria-label="撤销模型修改"]');
  await save();
  assert.equal(readFileSync(path, 'utf8'), thick);
  await click('[aria-label="撤销模型修改"]');
  await save();
  assert.equal(readFileSync(path, 'utf8'), edited);
  await set('放样采样数', '8', true);
  await click('[aria-label="应用放样设置"]');
  await save();
  assert.equal(
    JSON.parse(readFileSync(path, 'utf8')).parts[0].geometry.steps,
    8,
  );
  const longitudinal = readFileSync(path, 'utf8');
  await set('截面曲线', 'catmull-rom');
  await set('截面采样数', '17', true);
  assert(
    await js(
      'document.querySelector(\'[aria-label="应用放样设置"]\').disabled',
    ),
  );
  assert.equal(readFileSync(path, 'utf8'), longitudinal);
  await set('截面采样数', '8', true);
  await click('[aria-label="应用放样设置"]');
  await save();
  const roundGeometry = {
    ...JSON.parse(longitudinal).parts[0].geometry,
    profileSampling: { interpolation: 'catmull-rom', steps: 8 },
  };
  assert.equal(
    readFileSync(path, 'utf8'),
    applyModelOperations(longitudinal, [
      {
        kind: 'part.update',
        partId: part.id,
        patch: { geometry: roundGeometry },
      },
    ]),
  );
  for (const zoom of [1, 1.5]) {
    window.webContents.setZoomFactor(zoom);
    await frames();
    await js(
      "document.querySelector('[aria-label=\"应用放样设置\"]').scrollIntoView({block:'center'})",
    );
    await frames();
    const layout = await js(
      `(()=>{const p=document.querySelector('[aria-label="截面放样编辑"]'),b=p.querySelector('[aria-label="应用放样设置"]'),r=b.getBoundingClientRect();return {width:p.clientWidth,scroll:p.scrollWidth,top:r.top,bottom:r.bottom,height:innerHeight,font:parseFloat(getComputedStyle(b).fontSize)}})()`,
    );
    assert(
      layout.scroll <= layout.width + 1 &&
        layout.top >= -1 &&
        layout.bottom <= layout.height + 1 &&
        layout.font <= 12,
      JSON.stringify(layout),
    );
    writeFileSync(
      join(evidence, `loft-${zoom}.png`),
      (await window.webContents.capturePage()).toPNG(),
    );
    const viewportLayout = await js(`(()=>{
      const stage=document.querySelector('.model-preview-stage').getBoundingClientRect();
      const status=document.querySelector('.model-preview-status').getBoundingClientRect();
      const svg=document.querySelector('.model-gizmo'),box=svg.viewBox.baseVal;
      const axes=Array.from(svg.querySelectorAll('.model-gizmo-axis')).map(g=>{
        const line=g.querySelector('line'),circle=g.querySelector('circle'),r=circle.getBoundingClientRect();
        return {span:Math.hypot(line.x2.baseVal.value-line.x1.baseVal.value,line.y2.baseVal.value-line.y1.baseVal.value),radius:circle.r.baseVal.value,inside:r.left>=stage.left-1&&r.right<=stage.right+1&&r.top>=stage.top-1&&r.bottom<=stage.bottom+1};
      });
      return {stageHeight:stage.height,statusHeight:status.height,width:box.width,height:box.height,axes};
    })()`);
    assert(
      viewportLayout.statusHeight <= 60 && viewportLayout.stageHeight >= 100,
      JSON.stringify(viewportLayout),
    );
    assert.equal(viewportLayout.axes.length, 3);
    for (const axis of viewportLayout.axes) {
      assert(
        axis.span <=
          Math.min(
            58,
            Math.max(
              28,
              Math.min(viewportLayout.width, viewportLayout.height) / 5,
            ),
          ) +
            0.1,
        JSON.stringify(viewportLayout),
      );
      assert(axis.radius >= 14 && axis.inside, JSON.stringify(viewportLayout));
    }
    writeFileSync(
      join(evidence, `loft-viewport-${zoom}.json`),
      JSON.stringify(viewportLayout, null, 2),
    );
    await js(
      "document.querySelector('[aria-label=\"截面曲线\"]').scrollIntoView({block:'center'})",
    );
    await frames();
    const profileLayout = await js(
      `(()=>{const e=document.querySelector('[aria-label="截面曲线"]'),n=document.querySelector('[aria-label="截面采样数"]'),p=document.querySelector('[aria-label="截面放样编辑"]');return {top:e.getBoundingClientRect().top,bottom:n.getBoundingClientRect().bottom,height:innerHeight,font:parseFloat(getComputedStyle(e).fontSize),appearance:getComputedStyle(e).appearance,width:p.clientWidth,scroll:p.scrollWidth}})()`,
    );
    assert(
      profileLayout.top >= 0 &&
        profileLayout.bottom <= profileLayout.height &&
        profileLayout.font <= 12 &&
        profileLayout.appearance === 'none' &&
        profileLayout.scroll <= profileLayout.width + 1,
      JSON.stringify(profileLayout),
    );
    writeFileSync(
      join(evidence, `loft-profile-${zoom}.png`),
      (await window.webContents.capturePage()).toPNG(),
    );
  }
  window.webContents.setZoomFactor(1);
  await click('[aria-label="撤销模型修改"]');
  await save();
  assert.equal(readFileSync(path, 'utf8'), longitudinal);
  assert.equal(
    await js('document.querySelector(\'[aria-label="截面曲线"]\').value'),
    'polygon',
  );
  await click('[aria-label="撤销模型修改"]');
  await save();
  assert.equal(readFileSync(path, 'utf8'), edited);
  await click('[aria-label="撤销模型修改"]');
  await save();
  assert.equal(readFileSync(path, 'utf8'), created);
  await click('[aria-label="撤销模型修改"]');
  await save();
  assert.equal(readFileSync(path, 'utf8'), original);
  return {
    loftCreationMigration: true,
    semanticPointEditParity: true,
    sectionInsertRemoveUndo: true,
    thicknessEnableRemoveUndo: true,
    profileSamplingParityUndo: true,
    settingsSaveUndo: true,
    invalidInputRejected: true,
    visualAcceptance: false,
  };
}
