import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import { readRgbaCapture } from '../../scripts/fixtures/read-rgba-capture.ts';
export async function verifyPreviewSettingsUi(
  window: BrowserWindow,
  evidence: string,
  js: BrowserWindow['webContents']['executeJavaScript'],
  wait: (expression: string) => Promise<void>,
) {
  const root = process.env.AIGAME_STUDIO_P36_GATE_PROJECT!;
  const file = join(root, 'settings/model-preview.json');
  const reopen = process.env.AIGAME_STUDIO_P44_PREVIEW_REOPEN === '1';
  if (!reopen) assert(!existsSync(file), 'Use fresh isolated fixture');
  const original = readFileSync(join(root, 'models/toon.model.json'), 'utf8');
  await wait(
    `!!document.querySelector('.tree-row[title="models/toon.model.json"]')`,
  );
  await js(
    `document.querySelector('.tree-row[title="models/toon.model.json"]').click()`,
  );
  await wait(
    `document.querySelector('.model-editor')?.dataset.modelStatus==='ready'`,
  );
  const click = async (text: string) =>
    js(
      `Array.from(document.querySelectorAll('button')).find(b=>b.textContent===${JSON.stringify(text)}).click()`,
    );
  const capture = async (name: string) => {
    await wait(
      `document.querySelector('.model-editor')?.dataset.modelStatus==='ready'`,
    );
    await js(
      'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
    );
    const rect = await js(
      `(()=>{const r=document.querySelector('.model-preview-stage canvas').getBoundingClientRect();return {x:Math.ceil(r.x),y:Math.ceil(r.y),width:Math.floor(r.width),height:Math.floor(r.height)}})()`,
    );
    const output = join(evidence, name + '.png');
    writeFileSync(output, (await window.webContents.capturePage(rect)).toPNG());
    return readRgbaCapture(output).pixels;
  };
  if (reopen) {
    await wait(
      `Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='恢复配置视角')`,
    );
    await click('恢复配置视角');
    const pixels = await capture('fresh-client-preview');
    let bright = 0;
    for (let i = 0; i < pixels.length; i += 4)
      if (pixels[i] > 100 && pixels[i + 1] > 70) bright++;
    assert(bright > 1000, `Persisted lighting not restored: ${bright}`);
    assert.equal(
      JSON.parse(readFileSync(file, 'utf8')).lighting.ambientIntensity,
      1,
    );
    return {
      freshClientConfiguration: true,
      brightPixels: bright,
      modelSourceUnchanged: true,
      visualAcceptance: false,
    };
  }
  await click('预览配置');
  await wait(
    `!!document.querySelector('.model-preview-settings-dialog .monaco-source-editor[data-source-ready="true"]')`,
  );
  const enter = async (source: string) => {
    await js(
      `document.querySelector('.model-preview-settings-dialog .monaco-editor textarea').focus()`,
    );
    window.webContents.sendInputEvent({
      type: 'keyDown',
      keyCode: 'A',
      modifiers: ['control'],
    });
    window.webContents.sendInputEvent({
      type: 'keyUp',
      keyCode: 'A',
      modifiers: ['control'],
    });
    await js(
      `(()=>{const data=new DataTransfer();data.setData('text/plain',${JSON.stringify(source)});document.querySelector('.model-preview-settings-dialog .monaco-editor textarea').dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));})()`,
    );
    await js('new Promise(r=>requestAnimationFrame(r))');
  };
  await enter('invalid');
  await click('保存预览配置');
  await wait(
    `!!document.querySelector('.model-preview-settings-dialog [role="alert"]')`,
  );
  assert(!existsSync(file));
  const config = {
    schemaVersion: '1.0.0',
    displayTransform: 'srgb',
    view: 'front',
    focus: { center: [0, 0, 0], radius: 2 },
    lighting: {
      direction: [0, -1, -1],
      color: [1, 1, 1],
      intensity: 0,
      ambientIntensity: 0,
    },
  };
  await enter(JSON.stringify(config, null, 2));
  await wait(
    `document.querySelector('.model-preview-settings-dialog .monaco-source-editor footer')?.textContent.includes('0 problems')`,
  );
  await js(
    `Array.from(document.querySelectorAll('.model-preview-settings-dialog button')).find(b=>b.textContent==='预览配置').click()`,
  );
  await wait(
    `document.querySelector('.model-preview-settings-dialog output')?.textContent.includes('预览已应用')`,
  );
  assert(!existsSync(file), 'Preview must not save');
  for (const zoom of [1, 1.5]) {
    window.webContents.setZoomFactor(zoom);
    await js(
      'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
    );
    const geometry = await js(
      `(()=>{const d=document.querySelector('.model-preview-settings-dialog'),b=Array.from(d.querySelectorAll('button')).find(b=>b.textContent==='保存预览配置'),r=b.getBoundingClientRect(),s=getComputedStyle(b);return {overflow:d.scrollWidth>d.clientWidth+1,visible:r.top>=0&&r.bottom<=innerHeight+1,font:parseFloat(s.fontSize),appearance:s.appearance}})()`,
    );
    assert(
      !geometry.overflow &&
        geometry.visible &&
        geometry.font <= 12 &&
        geometry.appearance === 'none',
      JSON.stringify(geometry),
    );
    writeFileSync(
      join(evidence, `preview-settings-${zoom}.png`),
      (await window.webContents.capturePage()).toPNG(),
    );
  }
  window.webContents.setZoomFactor(1);
  await click('保存预览配置');
  await wait(
    `document.querySelector('.model-preview-settings-dialog output')?.textContent==='配置已保存'`,
  );
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), config);
  await js(
    `document.querySelector('.model-preview-settings-dialog header button').click()`,
  );
  await wait(`!document.querySelector('.model-preview-settings-dialog')`);
  await click('预览配置');
  await wait(
    `document.querySelector('.model-preview-settings-dialog output')?.textContent==='项目预览配置'`,
  );
  assert.equal(
    readFileSync(join(root, 'models/toon.model.json'), 'utf8'),
    original,
  );
  await js(
    `document.querySelector('.model-preview-settings-dialog header button').click()`,
  );
  await wait(
    `document.querySelector('.model-editor')?.dataset.modelStatus==='ready'`,
  );
  writeFileSync(
    join(evidence, 'preview-settings-model.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  const baseline = await capture('persisted-dark');
  const savedBytes = readFileSync(file, 'utf8');
  const brightConfig = {
    ...config,
    lighting: { ...config.lighting, ambientIntensity: 1 },
  };
  await click('预览配置');
  await wait(
    `!!document.querySelector('.model-preview-settings-dialog .monaco-editor textarea')`,
  );
  await enter(JSON.stringify(brightConfig, null, 2));
  await js(
    `Array.from(document.querySelectorAll('.model-preview-settings-dialog button')).find(b=>b.textContent==='预览配置').click()`,
  );
  await wait(
    `document.querySelector('.model-preview-settings-dialog output')?.textContent.includes('预览已应用')`,
  );
  assert.equal(readFileSync(file, 'utf8'), savedBytes);
  await js(
    `document.querySelector('.model-preview-settings-dialog header button').click()`,
  );
  await wait(`!document.querySelector('.model-preview-settings-dialog')`);
  // Closing starts an asynchronous disk reload. A previous geometry's ready flag
  // is not proof that this reload has finished. Require exact pixel convergence
  // within a bounded deadline, retaining the last capture on failure.
  const restoreDeadline = Date.now() + 10000;
  let restored = await capture('cancel-restored');
  while (
    !Buffer.from(restored).equals(Buffer.from(baseline)) &&
    Date.now() < restoreDeadline
  ) {
    await js('new Promise(r=>requestAnimationFrame(r))');
    restored = await capture('cancel-restored');
  }
  assert.deepEqual(
    restored,
    baseline,
    'Closing unsaved preview must restore saved image',
  );
  await click('预览配置');
  await wait(
    `document.querySelector('.model-preview-settings-dialog output')?.textContent==='项目预览配置'`,
  );
  writeFileSync(file, JSON.stringify(brightConfig, null, 2) + '\n');
  const externalBytes = readFileSync(file, 'utf8');
  await click('保存预览配置');
  await wait(
    `document.querySelector('.model-preview-settings-dialog [role="alert"]')?.textContent.includes('文件已被其他操作修改')`,
  );
  assert.equal(
    readFileSync(file, 'utf8'),
    externalBytes,
    'Stale draft overwrote external settings',
  );
  await js(
    `document.querySelector('.model-preview-settings-dialog header button').click()`,
  );
  await wait(`!document.querySelector('.model-preview-settings-dialog')`);
  await js(
    `document.querySelector('[aria-label="关闭 toon.model.json"]').click()`,
  );
  await wait(`!document.querySelector('.model-editor')`);
  await js(
    `document.querySelector('.tree-row[title="models/toon.model.json"]').click()`,
  );
  await wait(
    `Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='恢复配置视角')`,
  );
  const brightPixels = await capture('document-reopen-bright');
  let changed = 0;
  for (let i = 0; i < brightPixels.length; i += 4)
    if (brightPixels[i] > baseline[i] + 50) changed++;
  assert(changed > 1000, `Reopened lighting must visibly differ: ${changed}`);
  return {
    previewSettingsSave: true,
    invalidRejected: true,
    previewWithoutWrite: true,
    dialogReopen: true,
    cancelRestoresExactPixels: true,
    staleSaveRejected: true,
    documentReopen: true,
    changedPixels: changed,
    scaledControls: true,
    modelSourceUnchanged: true,
    visualAcceptance: false,
  };
}
