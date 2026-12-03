import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
export async function verifyShaderSlotUi(
  window: BrowserWindow,
  evidence: string,
  js: BrowserWindow['webContents']['executeJavaScript'],
  wait: (expression: string) => Promise<void>,
) {
  const root = process.env.AIGAME_STUDIO_P36_GATE_PROJECT!,
    path = join(root, 'models/toon.model.json');
  const expected = JSON.parse(
    readFileSync(join(root, 'assets/materials/toon.material.json'), 'utf8'),
  );
  const slot = JSON.parse(readFileSync(path, 'utf8')).materials[0].id;
  if (
    !(await js(
      `!!document.querySelector('.tree-row[title="models/toon.model.json"]')`,
    ))
  )
    await js(`document.querySelector('.tree-row[title="models"]')?.click()`);
  await wait(
    `!!document.querySelector('.tree-row[title="models/toon.model.json"]')`,
  );
  await js(
    `document.querySelector('.tree-row[title="models/toon.model.json"]').click()`,
  );
  const binding = `[aria-label="材质绑定 ${slot}"]`;
  await wait(`!!document.querySelector('${binding} button')`);
  const dirty = `document.querySelector('.model-editor-toolbar')?.textContent.includes('源文件未保存')&&!document.querySelector('${binding}[aria-busy="true"]')`;
  const save = async () => {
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
  await js(
    `Array.from(document.querySelectorAll('${binding} button')).find(b=>b.textContent==='新建共享副本并绑定').click()`,
  );
  await wait(dirty);
  await save();
  const bound = JSON.parse(readFileSync(path, 'utf8')),
    id = bound.materials[0].sourceMaterialId;
  assert(id && id !== expected.materialId);
  const asset = JSON.parse(
    readFileSync(join(root, 'assets/asset-manifest.json'), 'utf8'),
  ).assets.find((a: { id: string }) => a.id === id);
  assert(asset);
  const copy = JSON.parse(readFileSync(join(root, asset.path), 'utf8'));
  const keys = [
    'baseColor',
    'baseColorTexture',
    'doubleSided',
    'alphaMode',
    'alphaCutoff',
    'toon',
    'pbr',
    'normalTexture',
    'outline',
    'emissiveFactor',
    'emissiveTexture',
  ];
  for (const key of keys)
    assert.deepEqual(copy[key], expected[key], `Copied ${key}`);
  await js(
    `(()=>{const e=document.querySelector('[aria-label="选择共享材质 ${slot}"]');e.value='';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await wait(dirty);
  await save();
  const detached = JSON.parse(readFileSync(path, 'utf8')).materials[0];
  assert.equal(detached.sourceMaterialId, undefined);
  for (const key of keys)
    assert.deepEqual(detached[key], expected[key], `Detached ${key}`);
  writeFileSync(
    join(evidence, 'shader-slot-detached.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await js(`document.querySelector('[aria-label="撤销模型修改"]').click()`);
  await wait(dirty);
  await save();
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), bound);
  return {
    shaderCopyDetachUndo: true,
    channels: keys,
    visualAcceptance: false,
  };
}
