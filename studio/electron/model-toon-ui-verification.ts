import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import { verifyShaderSlotUi } from './model-shader-slot-ui-verification.ts';
import { verifyEmissionTextureUi } from './model-emission-texture-ui-verification.ts';
import { verifyNormalUi } from './model-normal-ui-verification.ts';
import { verifyPbrUi } from './model-pbr-ui-verification.ts';
import { verifyOcclusionUi } from './model-occlusion-ui-verification.ts';
import { verifyImportNormalUi } from './model-import-normal-ui-verification.ts';
import { verifyImportEmissionUi } from './model-import-emission-ui-verification.ts';
import { emissionTexturePixels } from '../../scripts/fixtures/emission-texture-pixels.ts';
import { readRgbaCapture } from '../../scripts/fixtures/read-rgba-capture.ts';
export async function verifyToonUi(
  window: BrowserWindow,
  evidence: string,
  js: BrowserWindow['webContents']['executeJavaScript'],
  wait: (expression: string) => Promise<void>,
) {
  if (process.env.AIGAME_STUDIO_P43_AO_UI)
    return verifyOcclusionUi(window, evidence, js, wait);
  if (
    process.env.AIGAME_STUDIO_P43_IMPORT_NORMAL_ONLY === '1' ||
    process.env.AIGAME_STUDIO_P44_IMPORT_PBR_ONLY === '1'
  )
    return verifyImportNormalUi(window, evidence, js, wait);
  if (process.env.AIGAME_STUDIO_P44_PBR_ONLY === '1')
    return verifyPbrUi(window, evidence, js, wait);
  if (process.env.AIGAME_STUDIO_P43_NORMAL_ONLY === '1')
    return verifyNormalUi(window, evidence, js, wait);
  if (process.env.AIGAME_STUDIO_P44_IMPORT_EMISSION_ONLY === '1')
    return verifyImportEmissionUi(window, evidence, js, wait);
  if (process.env.AIGAME_STUDIO_P44_EMISSION_TEXTURE_ONLY === '1')
    return verifyEmissionTextureUi(window, evidence, js, wait);
  if (process.env.AIGAME_STUDIO_P44_SLOT_ONLY === '1')
    return verifyShaderSlotUi(window, evidence, js, wait);
  if (process.env.AIGAME_STUDIO_P44_SCENE_ONLY === '1') {
    const mask = process.env.AIGAME_STUDIO_P44_MASK_SCENE === '1',
      resource = mask ? 'mesh:mask-depth' : 'mesh:toon';
    const root = process.env.AIGAME_STUDIO_P36_GATE_PROJECT!,
      scene = JSON.parse(
        readFileSync(join(root, 'project.aigame.json'), 'utf8'),
      ).entry.scene;
    await wait(`!!document.querySelector('.tree-row[title="${scene}"]')`);
    await js(`document.querySelector('.tree-row[title="${scene}"]').click()`);
    await wait(
      `document.querySelector('.engine-viewport[data-engine-viewport="scene"]')?.dataset.modelResourceKeys.includes('${resource}@')`,
    );
    await js(
      'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
    );
    const rect = await js(
      `(()=>{const r=document.querySelector('.engine-viewport[data-engine-viewport="scene"] canvas').getBoundingClientRect();return {x:Math.ceil(r.x),y:Math.ceil(r.y),width:Math.floor(r.width),height:Math.floor(r.height)}})()`,
    );
    const file = join(evidence, 'toon-scene.png');
    writeFileSync(file, (await window.webContents.capturePage(rect)).toPNG());
    const capture = readRgbaCapture(file);
    let purple = 0,
      warm = 0,
      red = 0,
      blue = 0;
    for (let i = 0; i < capture.pixels.length; i += 4) {
      const [r, g, b] = capture.pixels.subarray(i, i + 3);
      if (r > 60 && b > r * 1.02 && g < r * 0.85) purple++;
      if (r > 100 && r > b * 1.2 && g > b * 1.05) warm++;
      if (r > 60 && r > g * 2 && r > b * 2) red++;
      if (b > 60 && b > g * 2 && b > r * 2) blue++;
    }
    if (mask) {
      assert(
        red > 1000 && blue > 1000 && red / blue > 0.7 && red / blue < 1.4,
        JSON.stringify({ red, blue }),
      );
      return { sceneMaskPixels: true, red, blue, visualAcceptance: false };
    }
    let outlinePixels = 0;
    if (
      JSON.parse(
        readFileSync(join(root, 'assets/materials/toon.material.json'), 'utf8'),
      ).outline?.width > 0
    ) {
      for (let i = 0; i < capture.pixels.length; i += 4)
        if (
          capture.pixels[i] > 180 &&
          capture.pixels[i + 1] < 70 &&
          capture.pixels[i + 2] > 80 &&
          capture.pixels[i + 2] < 160
        )
          outlinePixels++;
      assert(outlinePixels > 100, `Scene outline missing: ${outlinePixels}`);
    }
    const emission = JSON.parse(
      readFileSync(join(root, 'assets/materials/toon.material.json'), 'utf8'),
    ).emissiveFactor;
    if (
      JSON.parse(
        readFileSync(join(root, 'assets/materials/toon.material.json'), 'utf8'),
      ).emissiveTexture
    ) {
      const count = emissionTexturePixels(capture.pixels);
      assert(count.red > 100 && count.green > 100, JSON.stringify(count));
      return { sceneEmissionTexture: true, ...count, visualAcceptance: false };
    }
    let emissionPixels = 0;
    if (emission?.some((n: number) => n > 0)) {
      for (let i = 0; i < capture.pixels.length; i += 4)
        if (
          capture.pixels[i] > 120 &&
          capture.pixels[i + 1] > 160 &&
          capture.pixels[i + 2] > 80 &&
          capture.pixels[i + 1] > capture.pixels[i + 2] * 1.2
        )
          emissionPixels++;
      assert(emissionPixels > 100, `Missing scene emission: ${emissionPixels}`);
    } else assert(purple > 100 && warm > 100, JSON.stringify({ purple, warm }));
    return {
      sceneToonPixels: true,
      purple,
      warm,
      outlinePixels,
      emissionPixels,
      visualAcceptance: false,
    };
  }
  const path = join(
    process.env.AIGAME_STUDIO_P36_GATE_PROJECT!,
    'assets/materials/toon.material.json',
  );
  const originalSource = readFileSync(path, 'utf8');
  for (const folder of ['assets', 'assets/materials'])
    if (
      !(await js(
        `!!document.querySelector('.tree-row[title="assets/materials/toon.material.json"]')`,
      ))
    )
      await js(
        `document.querySelector('.tree-row[title=${JSON.stringify(folder)}]')?.click()`,
      );
  await wait(
    `!!document.querySelector('.tree-row[title="assets/materials/toon.material.json"]')`,
  );
  await js(
    `document.querySelector('.tree-row[title="assets/materials/toon.material.json"]').click()`,
  );
  const ready =
    "document.querySelector('.material-document-preview output')?.textContent.includes('预览就绪')";
  await wait(ready);
  const outline = !!JSON.parse(readFileSync(path, 'utf8')).outline;
  const emission = !!JSON.parse(readFileSync(path, 'utf8')).emissiveFactor;
  if (emission) {
    await js(
      `(()=>{const e=document.querySelector('[aria-label="自发光颜色 R"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'0.3');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
    await js('new Promise(r=>requestAnimationFrame(r))');
    await js(
      `document.querySelector('[aria-label="自发光颜色 R"]').dispatchEvent(new FocusEvent('focusout',{bubbles:true}))`,
    );
    await wait(ready);
  }
  if (outline) {
    await js(
      `(()=>{const e=document.querySelector('[aria-label="描边宽度（模型单位）"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'0.02');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
    await js('new Promise(r=>requestAnimationFrame(r))');
    await js(
      `document.querySelector('[aria-label="描边宽度（模型单位）"]').dispatchEvent(new FocusEvent('focusout',{bubbles:true}))`,
    );
    await wait(ready);
  }
  assert.equal(
    await js(`document.querySelector('[aria-label="Toon 明暗分段"]').value`),
    String(JSON.parse(readFileSync(path, 'utf8')).toon.bands ?? 2),
  );
  await js(
    `(()=>{const e=document.querySelector('[aria-label="Toon 明暗分段"]');e.value='8';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await wait(ready);
  const field = 'Toon 过渡柔化';
  const input = async (value: string, label = field) => {
    await js(
      `(()=>{const e=document.querySelector('[aria-label="${label}"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
    await js('new Promise(r=>requestAnimationFrame(r))');
    await js(
      `document.querySelector('[aria-label="${label}"]').dispatchEvent(new FocusEvent('focusout',{bubbles:true}))`,
    );
  };
  await input('2');
  await wait(
    `document.querySelector('[aria-label="${field}"]')?.getAttribute('aria-invalid')==='true'`,
  );
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).toon.softness, 0);
  await input('0.6');
  await wait(ready);
  await input('0.7', 'Toon 明暗阈值');
  await wait(ready);
  await input('0.4', 'Toon 阴影色 G');
  await wait(
    `document.querySelector('[aria-label="Toon 阴影色 G"]').value==='0.4'`,
  );
  await js(
    `(()=>{const e=document.querySelector('[aria-label="Toon 明暗方向来源"]');e.value='local';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await wait(`!!document.querySelector('[aria-label="Toon 局部方向 X"]')`);
  await input('-1', 'Toon 局部方向 X');
  await input('0', 'Toon 局部方向 Z');
  await input('0', 'Toon 局部方向 X');
  await wait(
    `document.querySelector('[aria-label="Toon 局部方向 X"]').getAttribute('aria-invalid')==='true'`,
  );
  await input('-1', 'Toon 局部方向 X');
  assert.equal(
    readFileSync(path, 'utf8'),
    originalSource,
    'Live Toon preview must not persist before save',
  );
  await js(`document.querySelector('[aria-label="撤销材质修改"]').click()`);
  await wait(
    `document.querySelector('[aria-label="Toon 局部方向 Z"]').value==='1'`,
  );
  await js(`document.querySelector('[aria-label="重做材质修改"]').click()`);
  await wait(
    `document.querySelector('[aria-label="Toon 局部方向 Z"]').value==='0'`,
  );
  await wait(
    "document.querySelector('.material-document .model-editor-toolbar')?.textContent.includes('源文件未保存')",
  );
  await wait(ready);
  await js(
    `Array.from(document.querySelectorAll('.material-document button')).find(b=>b.textContent==='保存材质').click()`,
  );
  await wait(
    "document.querySelector('.material-document .model-editor-toolbar')?.textContent.includes('源文件已保存')",
  );
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).toon.softness, 0.6);
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).toon.bands, 8);
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).toon.threshold, 0.7);
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).toon.shadowColor[1], 0.4);
  assert.deepEqual(
    JSON.parse(readFileSync(path, 'utf8')).toon.lightDirection,
    [-1, 0, 0],
  );
  if (outline)
    assert.equal(JSON.parse(readFileSync(path, 'utf8')).outline.width, 0.02);
  if (emission)
    assert.deepEqual(
      JSON.parse(readFileSync(path, 'utf8')).emissiveFactor,
      [0.3, 0.4, 0.1],
    );
  for (const zoom of [1, 1.5]) {
    window.webContents.setZoomFactor(zoom);
    await js(
      `document.querySelector('[aria-label="Toon 明暗分段"]').scrollIntoView({block:'start'})`,
    );
    await js(
      'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
    );
    const geometry = await js(
      `(()=>{const e=document.querySelector('[aria-label="${field}"]'),d=document.querySelector('.material-document'),s=getComputedStyle(e),r=e.getBoundingClientRect();return {font:parseFloat(s.fontSize),appearance:s.appearance,overflow:d.scrollWidth>d.clientWidth+1,visible:r.bottom>0&&r.top<innerHeight}})()`,
    );
    assert(
      geometry.font <= 12 &&
        geometry.appearance === 'none' &&
        !geometry.overflow &&
        geometry.visible,
      JSON.stringify(geometry),
    );
    const select = await js(
      `(()=>{const e=document.querySelector('[aria-label="Toon 明暗分段"]'),s=getComputedStyle(e),r=e.getBoundingClientRect();return {font:parseFloat(s.fontSize),appearance:s.appearance,visible:r.top>=0&&r.bottom<=innerHeight,count:e.options.length}})()`,
    );
    assert(
      select.font <= 12 &&
        select.appearance === 'none' &&
        select.visible &&
        select.count === 7,
      JSON.stringify(select),
    );
    writeFileSync(
      join(evidence, `toon-editor-${zoom}.png`),
      (await window.webContents.capturePage()).toPNG(),
    );
    await js(
      `document.querySelector('[aria-label="Toon 局部方向 X"]').scrollIntoView({block:'center'})`,
    );
    await js(
      'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
    );
    const directionStyle = await js(
      `(()=>{const e=document.querySelector('[aria-label="Toon 局部方向 X"]'),s=getComputedStyle(e),r=e.getBoundingClientRect();return {font:parseFloat(s.fontSize),appearance:s.appearance,visible:r.top>=0&&r.bottom<=innerHeight}})()`,
    );
    assert(
      directionStyle.font <= 12 &&
        directionStyle.appearance === 'none' &&
        directionStyle.visible,
      JSON.stringify(directionStyle),
    );
    writeFileSync(
      join(evidence, `toon-direction-${zoom}.png`),
      (await window.webContents.capturePage()).toPNG(),
    );
  }
  if (emission)
    for (const zoom of [1, 1.5]) {
      window.webContents.setZoomFactor(zoom);
      await js(
        `document.querySelector('[aria-label="自发光颜色 R"]').scrollIntoView({block:'center'})`,
      );
      await js(
        'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
      );
      const style = await js(
        `(()=>{const e=document.querySelector('[aria-label="自发光颜色 R"]'),s=getComputedStyle(e),r=e.getBoundingClientRect();return {font:parseFloat(s.fontSize),appearance:s.appearance,visible:r.top>=0&&r.bottom<=innerHeight}})()`,
      );
      assert(
        style.font <= 12 && style.appearance === 'none' && style.visible,
        JSON.stringify(style),
      );
      writeFileSync(
        join(evidence, `emission-editor-${zoom}.png`),
        (await window.webContents.capturePage()).toPNG(),
      );
    }
  window.webContents.setZoomFactor(1);
  const localSource = readFileSync(path, 'utf8');
  await js(
    `(()=>{const e=document.querySelector('[aria-label="Toon 明暗方向来源"]');e.value='scene';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await wait(`!document.querySelector('[aria-label="Toon 局部方向 X"]')`);
  assert.equal(readFileSync(path, 'utf8'), localSource);
  await js(`document.querySelector('[aria-label="撤销材质修改"]').click()`);
  await wait(
    `document.querySelector('[aria-label="Toon 局部方向 X"]')?.value==='-1'`,
  );
  await js(`document.querySelector('[aria-label="重做材质修改"]').click()`);
  await wait(`!document.querySelector('[aria-label="Toon 局部方向 X"]')`);
  await wait(ready);
  await js(
    `Array.from(document.querySelectorAll('.material-document button')).find(b=>b.textContent==='保存材质').click()`,
  );
  await wait(
    "document.querySelector('.material-document .model-editor-toolbar')?.textContent.includes('源文件已保存')",
  );
  const sceneMaterial = JSON.parse(readFileSync(path, 'utf8'));
  assert(!Object.hasOwn(sceneMaterial.toon, 'lightDirection'));
  const expectedScene = JSON.parse(localSource);
  delete expectedScene.toon.lightDirection;
  assert.deepEqual(sceneMaterial, expectedScene);
  await js(`document.querySelector('[aria-label="撤销材质修改"]').click()`);
  await wait(
    `document.querySelector('[aria-label="Toon 局部方向 X"]')?.value==='-1'`,
  );
  await wait(ready);
  await js(
    `Array.from(document.querySelectorAll('.material-document button')).find(b=>b.textContent==='保存材质').click()`,
  );
  await wait(
    "document.querySelector('.material-document .model-editor-toolbar')?.textContent.includes('源文件已保存')",
  );
  assert.equal(readFileSync(path, 'utf8'), localSource);
  return {
    toonEditorSave: true,
    toonThresholdShadowControls: true,
    toonDraftUndoRedo: true,
    toonLocalDirection: true,
    toonZeroDirectionRejected: true,
    toonSceneDirectionRemoval: true,
    toonDirectionRemovalUndoRedo: true,
    emissionEditorSave: emission,
    invalidRangeRejected: true,
    scaledControls: true,
    visualAcceptance: false,
  };
}
