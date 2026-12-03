import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import { readRgbaCapture } from '../../scripts/fixtures/read-rgba-capture.ts';
import { callImportMcp } from '../../scripts/fixtures/check-import-mcp-preview.ts';

export async function verifyPreviewShadowUi(
  window: BrowserWindow,
  evidence: string,
  js: BrowserWindow['webContents']['executeJavaScript'],
  wait: (expression: string) => Promise<void>,
) {
  const root = process.env.AIGAME_STUDIO_P36_GATE_PROJECT!;
  const materialPreview =
    process.env.AIGAME_STUDIO_P44_MATERIAL_PREVIEW === '1';
  window.webContents.setZoomFactor(1);
  const path = 'models/shadow.model.json';
  const original = readFileSync(join(root, path));
  const click = (label: string) =>
    js(
      `Array.from(document.querySelectorAll('button')).find(b=>b.textContent===${JSON.stringify(label)}).click()`,
    );
  const frames = () =>
    js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  await wait(`!!document.querySelector('.tree-row[title="${path}"]')`);
  await js(`document.querySelector('.tree-row[title="${path}"]').click()`);
  await wait(
    `document.querySelector('.model-editor')?.dataset.modelStatus==='ready'`,
  );
  const rect = () =>
    js(
      `(()=>{const r=document.querySelector('.model-preview-stage canvas').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}})()`,
    );
  // First make sufficient room through the real window; pin only the test's
  // viewport box to integer pixels (Workbench split ratios can yield half pixels).
  for (let n = 0; n < 5; n++) {
    const r = await rect();
    if (Math.abs(r.width - 512) < 0.1 && Math.abs(r.height - 512) < 0.1) break;
    const [w, h] = window.getSize();
    window.setSize(
      Math.round(w + 512 - r.width),
      Math.round(h + 512 - r.height),
    );
    await frames();
  }
  await js(
    `(()=>{const s=document.querySelector('.model-preview-stage');s.style.width='512px';s.style.height='512px';s.style.flex='0 0 512px';})()`,
  );
  await frames();
  const r = await rect();
  assert(
    Math.abs(r.width - 512) < 0.1 && Math.abs(r.height - 512) < 0.1,
    JSON.stringify(r),
  );
  const captures: Record<string, Buffer> = {};
  const comparisons = [];
  for (const shadow of [false, true]) {
    if (materialPreview) {
      await js(`document.querySelector('.tree-row[title="${path}"]').click()`);
      await wait(
        `document.querySelector('.model-editor')?.dataset.modelStatus==='ready'`,
      );
    }
    const name = shadow ? 'on' : 'off';
    const config = {
      schemaVersion: '1.0.0',
      displayTransform: 'srgb',
      view: 'front',
      focus: { center: [0, 0, 0], radius: 2 },
      lighting: {
        direction: [1, 0, -1],
        color: [1, 1, 1],
        intensity: 1,
        ambientIntensity: 0.1,
        ...(shadow
          ? {
              shadow: {
                version: 1,
                center: [0, 0, 0],
                radius: 2,
                resolution: 512,
                bias: 0.002,
              },
            }
          : {}),
      },
    };
    await click('预览配置');
    await wait(
      `!!document.querySelector('.model-preview-settings-dialog .monaco-source-editor[data-source-ready="true"]')`,
    );
    await js(
      `document.querySelector('.model-preview-settings-dialog .monaco-editor textarea').focus()`,
    );
    for (const type of ['keyDown', 'keyUp'] as const)
      window.webContents.sendInputEvent({
        type,
        keyCode: 'A',
        modifiers: ['control'],
      });
    await js(
      `(()=>{const data=new DataTransfer();data.setData('text/plain',${JSON.stringify(JSON.stringify(config, null, 2))});document.querySelector('.model-preview-settings-dialog .monaco-editor textarea').dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));})()`,
    );
    await frames();
    await click('保存预览配置');
    await wait(
      `document.querySelector('.model-preview-settings-dialog output')?.textContent==='配置已保存'`,
    );
    const saved = readFileSync(join(root, 'settings/model-preview.json'));
    assert.deepEqual(JSON.parse(saved.toString()), config);
    await js(
      `document.querySelector('.model-preview-settings-dialog header button').click()`,
    );
    await wait(`!document.querySelector('.model-preview-settings-dialog')`);
    await click('恢复配置视角');
    await wait(
      `document.querySelector('.model-editor')?.dataset.modelStatus==='ready'`,
    );
    await frames();
    const capturePath = join(evidence, `shadow-${name}-ui.png`);
    let captureRect = r;
    if (materialPreview) {
      window.setSize(1800, 1100);
      await frames();
      await js(
        `document.querySelector('.tree-row[title="assets/materials/shadow.material.json"]').click()`,
      );
      await wait(`!!document.querySelector('[aria-label="材质预览项目模型"]')`);
      await js(
        `(()=>{const e=document.querySelector('[aria-label="材质预览项目模型"]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(e,${JSON.stringify(path)});e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
      );
      await wait(
        `document.querySelector('.material-document-preview output')?.textContent.includes('磁盘模型')`,
      );
      await js(
        `(()=>{const c=document.querySelector('.material-document-preview canvas');c.style.width='512px';c.style.height='512px';c.style.flex='0 0 512px';c.scrollIntoView({block:'center'});})()`,
      );
      await frames();
      captureRect = await js(
        `(()=>{const r=document.querySelector('.material-document-preview canvas').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}})()`,
      );
      assert.equal(captureRect.width, 512);
      assert.equal(captureRect.height, 512);
    }
    writeFileSync(
      capturePath,
      (
        await window.webContents.capturePage({
          x: Math.round(captureRect.x),
          y: Math.round(captureRect.y),
          width: 512,
          height: 512,
        })
      ).toPNG(),
    );
    const ui = readRgbaCapture(capturePath);
    assert.equal(ui.width, 512);
    assert.equal(ui.height, 512);
    const input = {
      path,
      expectedSourceHash: createHash('sha256').update(original).digest('hex'),
      previewSettingsHash: createHash('sha256').update(saved).digest('hex'),
    };
    type Observation = {
      images: Array<{ data: string; sha256: string; lighting: unknown }>;
    };
    const source = callImportMcp<Observation>(root, 'model.observe', input, {
      bundled: false,
      executable: process.env.AIGAME_TEST_NODE,
      includeObservationImages: true,
    });
    const bundled = callImportMcp<Observation>(root, 'model.observe', input, {
      bundled: true,
      executable: process.env.AIGAME_TEST_NODE,
      includeObservationImages: true,
    });
    assert.equal(source.images[0].sha256, bundled.images[0].sha256);
    assert.deepEqual(source.images[0].lighting, config.lighting);
    const nativePath = join(evidence, `shadow-${name}-native.png`);
    writeFileSync(nativePath, Buffer.from(source.images[0].data, 'base64'));
    const native = readRgbaCapture(nativePath);
    // Fully covered receiver region, including the entire cast-shadow area.
    // UI chrome/background are deliberately outside this fixed ROI.
    let total = 0,
      bad = 0,
      count = 0;
    for (let y = 150; y < 362; y++)
      for (let x = 150; x < 362; x++)
        for (let c = 0; c < 3; c++) {
          const i = (y * 512 + x) * 4 + c,
            delta = Math.abs(ui.pixels[i] - native.pixels[i]);
          total += delta;
          count++;
          if (delta > 3) bad++;
        }
    const row = {
      name,
      meanError: total / count,
      badRatio: bad / count,
      samples: count,
    };
    assert(row.meanError < 1.5 && row.badRatio < 0.02, JSON.stringify(row));
    comparisons.push(row);
    captures[`${name}-ui`] = ui.pixels;
    captures[`${name}-native`] = native.pixels;
  }
  const shadowPixels = {} as Record<string, number>;
  for (const consumer of ['ui', 'native']) {
    let count = 0;
    for (let i = 0; i < captures[`off-${consumer}`].length; i += 4)
      if (captures[`off-${consumer}`][i] - captures[`on-${consumer}`][i] > 20)
        count++;
    assert(count > 1000, `${consumer}: no visible cast shadow (${count})`);
    shadowPixels[consumer] = count;
  }
  assert.deepEqual(readFileSync(join(root, path)), original);
  if (materialPreview) {
    const settingsPath = join(root, 'settings/model-preview.json');
    const saved = readFileSync(settingsPath);
    const materialPath = join(root, 'assets/materials/shadow.material.json');
    const originalMaterial = readFileSync(materialPath);
    writeFileSync(settingsPath, '{}');
    await wait(
      `!document.querySelector('[aria-label="重载材质预览配置"]').disabled`,
    );
    await js(
      `document.querySelector('[aria-label="重载材质预览配置"]').click()`,
    );
    await wait(
      `document.querySelector('.material-preview-settings-state[role="alert"]')?.textContent.includes('未同步')`,
    );
    writeFileSync(
      join(evidence, 'material-preview-config-error.png'),
      (await window.webContents.capturePage()).toPNG(),
    );
    writeFileSync(settingsPath, saved);
    await wait(
      `!document.querySelector('[aria-label="重载材质预览配置"]').disabled`,
    );
    await js(
      `document.querySelector('[aria-label="重载材质预览配置"]').click()`,
    );
    await wait(
      `document.querySelector('.material-preview-settings-state[role="status"]')?.textContent.includes('项目灯光与相机')`,
    );
    assert.deepEqual(readFileSync(materialPath), originalMaterial);
    await js(
      `(()=>{const c=document.querySelector('.material-document-preview canvas');for(const p of ['width','height','flex'])c.style.removeProperty(p);})()`,
    );
    window.setSize(960, 640);
    for (const zoom of [1, 1.5]) {
      window.webContents.setZoomFactor(zoom);
      await frames();
      await js(
        `document.querySelector('[aria-label="重载材质预览配置"]').scrollIntoView({block:'center'})`,
      );
      await frames();
      const layout = await js(
        `(()=>{const c=document.querySelector('.material-document-preview canvas').getBoundingClientRect(),p=document.querySelector('.material-document-preview').getBoundingClientRect(),f=document.querySelector('.material-document-fields').getBoundingClientRect(),b=document.querySelector('[aria-label="重载材质预览配置"]'),r=b.getBoundingClientRect(),s=getComputedStyle(b);return {height:c.height,overlap:c.bottom>f.top+1,buttonVisible:r.top>=0&&r.bottom<=innerHeight,font:parseFloat(s.fontSize),appearance:s.appearance,previewBottom:p.bottom,fieldsTop:f.top}})()`,
      );
      writeFileSync(
        join(evidence, `material-preview-config-${zoom}.png`),
        (await window.webContents.capturePage()).toPNG(),
      );
      assert(
        layout.height >= 145 &&
          !layout.overlap &&
          layout.buttonVisible &&
          layout.font <= 12 &&
          layout.appearance === 'none',
        JSON.stringify(layout),
      );
    }
  }
  const result = {
    materialPreview,
    configurationErrorRecovery: materialPreview,
    scaledConfigurationControls: materialPreview,
    comparisons,
    shadowPixels,
    uiSavedConfiguration: true,
    sourceAndBundledMcp: true,
    modelSourceUnchanged: true,
    providerCalls: 0,
  };
  writeFileSync(
    join(evidence, 'preview-shadow-result.json'),
    JSON.stringify(result, null, 2),
  );
  return result;
}
