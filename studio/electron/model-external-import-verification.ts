import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { BrowserWindow } from 'electron';
import { lanternFixtures } from '../../scripts/fixtures/p37-external-lantern.ts';
import { verifyExternalReimportUi } from './model-external-reimport-verification.ts';

/** Real editor controls with pinned external assets, not independent human acceptance. */
export async function verifyExternalImportUi(input: {
  window: BrowserWindow;
  repository: string;
  evidence: string;
  format: 'glb' | 'gltf' | 'obj';
  js: (code: string) => Promise<unknown>;
  wait: (expression: string) => Promise<void>;
  verifyContext?: (path: string) => Promise<unknown>;
}) {
  const { window, repository, evidence, format, js, wait } = input;
  const root = await js(
    '(async()=>{const r=await window.aiGameStudio.workspace.snapshot();if(!r.ok)throw Error(r.error.message);return r.value.root})()',
  );
  assert.equal(typeof root, 'string');
  assert(typeof root === 'string');
  const fixture = lanternFixtures[format];
  const paths: string[] = [];
  for (const [name, expected] of Object.entries(fixture.hashes)) {
    const bytes = readFileSync(join(repository, fixture.directory, name));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), expected);
    const path = `incoming/external/${name}`;
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), bytes);
    paths.push(path);
  }
  const sourcePath = `incoming/external/${fixture.entry}`;
  const click = async (label: string) => {
    const selector = `[aria-label=${JSON.stringify(label)}]`;
    await wait(
      `!!document.querySelector(${JSON.stringify(selector + ':not(:disabled)')})`,
    );
    await js(`document.querySelector(${JSON.stringify(selector)}).click()`);
  };
  const select = async (label: string, value: string) => {
    await js(
      `(()=>{const e=document.querySelector('[aria-label=${JSON.stringify(label)}]');e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
  };
  await click('导入模型');
  await wait(
    `!!document.querySelector('[aria-label="导入模型文件"] option[value=${JSON.stringify(sourcePath)}]')`,
  );
  await select('导入模型文件', sourcePath);
  await js(
    `(()=>{const e=document.querySelector('[aria-label="模型导入依赖"]');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,${JSON.stringify(paths.join('\n'))});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await select('材质兼容性', 'base-color-only');
  if (format === 'obj') {
    await select('OBJ 单位', '1');
    await select('OBJ 向上轴', 'Y');
  }
  await js(
    `(()=>{const e=document.querySelector('[aria-label="模型来源与许可"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'CC0-1.0');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await click('检查导入模型');
  await wait(
    `document.querySelector('.model-import-dialog .model-editor')?.dataset.modelStatus==='ready'`,
  );
  const state = (await js(
    `(()=>{const d=document.querySelector('.model-import-dialog'),c=d.querySelector('canvas'),r=c.getBoundingClientRect(),s=getComputedStyle(d.querySelector('select'));return {importId:d.dataset.importId,font:parseFloat(s.fontSize),appearance:s.appearance,overflow:d.scrollWidth>d.clientWidth,width:r.width,height:r.height,triangles:Number(d.querySelector('.model-editor').dataset.modelTriangles)}})()`,
  )) as {
    importId: string;
    font: number;
    appearance: string;
    overflow: boolean;
    width: number;
    height: number;
    triangles: number;
  };
  assert.equal(state.font, 10);
  assert.equal(state.appearance, 'none');
  assert.equal(state.overflow, false);
  assert(state.width >= 250 && state.height >= 120);
  assert.equal(state.triangles, 5394);
  const descriptorPath = `models/imports/${createHash('sha256').update(state.importId).digest('hex')}/model.import.json`;
  const file = join(root, descriptorPath);
  assert(!existsSync(file));
  writeFileSync(
    join(evidence, `external-${format}-inspection.png`),
    (await window.webContents.capturePage()).toPNG(),
  );
  await click('预览模型导入变更');
  await wait(
    `!!document.querySelector('[aria-label="确认导入模型"]:not(:disabled)')`,
  );
  assert(!existsSync(file));
  await click('确认导入模型');
  await click('打开已导入模型');
  await wait(
    `!document.querySelector('.model-import-dialog') && document.querySelector('.model-editor')?.dataset.modelStatus==='ready'`,
  );
  await wait(
    `!!document.querySelector('[aria-label="导入模型部件"] [data-model-part]')`,
  );
  const copilotContext = await input.verifyContext?.(descriptorPath);
  if (input.verifyContext) {
    await js(
      "[...document.querySelectorAll('.right-switcher button')].find(b => b.textContent.includes('Inspector')).click()",
    );
  }
  await js(
    `document.querySelector('[aria-label="导入模型部件"] [data-model-part]').click()`,
  );
  await wait(`!!document.querySelector('[aria-label="导入部件名称"]')`);
  const selected = await js(
    `document.querySelector('[aria-label="导入模型部件"] [aria-selected="true"]').dataset.modelPart`,
  );
  const before = readFileSync(file);
  await js(
    `(()=>{const e=document.querySelector('[aria-label="导入部件名称"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'External human edit');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await click('预览部件名称修改');
  await wait(
    `!!document.querySelector('[aria-label="确认部件名称修改"]:not(:disabled)')`,
  );
  assert.deepEqual(readFileSync(file), before);
  await click('确认部件名称修改');
  await wait(
    `document.querySelector('[aria-label="导入部件名称"]')?.value==='External human edit'`,
  );
  const query = (await js(
    `(async()=>{const r=await window.aiGameStudio.workspace.execute('model.import.query',{importId:${JSON.stringify(state.importId)}});if(!r.ok)throw Error(r.error.message);return r.value.data})()`,
  )) as {
    document: { nodes: { id: string; name: string }[] };
    report: { format: string; triangleCount: number };
  };
  assert.equal(
    query.document.nodes.find((node) => node.id === selected)?.name,
    'External human edit',
  );
  assert.equal(query.report.format, format);
  assert.equal(query.report.triangleCount, 5394);
  const savedHash = createHash('sha256')
    .update(readFileSync(file))
    .digest('hex');
  await wait(
    `document.querySelector('.model-editor')?.dataset.modelStatus==='ready' && document.querySelector('.model-inspector')?.dataset.importDescriptorHash===${JSON.stringify(savedHash)} && document.querySelector('[aria-label="导入部件名称"]')?.value==='External human edit'`,
  );
  writeFileSync(
    join(evidence, `external-${format}-edited.png`),
    (await window.webContents.capturePage()).toPNG(),
  );
  await click('撤销部件名称修改');
  await wait(`!!document.querySelector('[aria-label="预览部件名称修改"]')`);
  assert.deepEqual(readFileSync(file), before);
  await wait(
    `document.querySelector('.model-editor')?.dataset.modelStatus==='ready' && document.querySelector('.model-inspector')?.dataset.importDescriptorHash===${JSON.stringify(createHash('sha256').update(before).digest('hex'))}`,
  );
  for (const [name, expected] of Object.entries(fixture.hashes))
    assert.equal(
      createHash('sha256')
        .update(readFileSync(join(root, `incoming/external/${name}`)))
        .digest('hex'),
      expected,
    );
  const reimport = await verifyExternalReimportUi({
    window,
    root,
    evidence,
    format,
    importId: state.importId,
    descriptorPath,
    sourcePath,
    files: paths,
    js,
    wait,
    click,
  });
  return {
    format,
    triangles: 5394,
    sourceHashes: fixture.hashes,
    uiImport: true,
    semanticEdit: selected,
    copilotContext,
    exactUndo: true,
    reimport,
    independentHuman: false,
  };
}
