import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { dialog, type BrowserWindow } from 'electron';

/** Real dialog -> preload -> worker -> ChangeSet; generated fixture, not external matrix. */
export async function verifyModelReimportDialog(input: {
  window: BrowserWindow;
  root: string;
  evidence: string;
  descriptorPath: string;
  js: (code: string) => Promise<unknown>;
  wait: (expression: string) => Promise<void>;
}) {
  const { window, root, evidence, descriptorPath, js, wait } = input;
  const descriptorFile = join(root, descriptorPath);
  const before = readFileSync(descriptorFile);
  const original = JSON.parse(before.toString('utf8'));
  const click = (label: string) =>
    js(
      `document.querySelector('[aria-label=${JSON.stringify(label)}]').click()`,
    );
  await wait(
    `!!document.querySelector('[aria-label="重导入模型"]:not(:disabled)')`,
  );
  await click('重导入模型');
  await wait(`!!document.querySelector('.model-import-dialog[open]')`);
  assert.equal(
    await js(`document.querySelector('#model-import-title').textContent`),
    '重导入模型',
  );
  assert.equal(
    await js(`!!document.querySelector('[aria-label="模型来源与许可"]')`),
    false,
  );
  await click('关闭模型导入');
  await wait(`!document.querySelector('.model-import-dialog')`);
  assert.deepEqual(readFileSync(descriptorFile), before);
  await click('重导入模型');
  await wait(`!!document.querySelector('.model-import-dialog[open]')`);
  await js(
    `(()=>{const e=document.querySelector('[aria-label="导入模型文件"]');e.value='incoming/reimport-conflict.glb';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await wait(
    `!!document.querySelector('[aria-label="检查导入模型"]:not(:disabled)')`,
  );
  await click('检查导入模型');
  await wait(
    `document.querySelector('[data-import-status]')?.dataset.importStatus==='conflict'`,
  );
  assert.equal(
    await js(
      `document.querySelector('[aria-label="预览模型导入变更"]').disabled`,
    ),
    true,
  );
  assert.equal(
    await js(`!!document.querySelector('.model-import-dialog canvas')`),
    false,
  );
  assert.deepEqual(readFileSync(descriptorFile), before);
  const conflictStyle = (await js(
    `(async()=>{const s=document.querySelector('[aria-label^="重导入匹配 "]');s.scrollIntoView({block:'center',behavior:'instant'});s.focus({preventScroll:true});await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));const c=getComputedStyle(s),d=document.querySelector('.model-import-dialog'),p=d.querySelector('.model-import-settings'),r=s.getBoundingClientRect(),b=p.getBoundingClientRect();return {font:parseFloat(c.fontSize),appearance:c.appearance,overflow:d.scrollWidth>d.clientWidth,panelOverflow:p.scrollWidth>p.clientWidth,visible:r.left>=b.left&&r.right<=b.right&&r.top>=b.top&&r.bottom<=b.bottom,choices:s.options.length,semantic:s.getAttribute('aria-label'),focused:document.activeElement===s}})()`,
  )) as {
    font: number;
    appearance: string;
    overflow: boolean;
    panelOverflow: boolean;
    visible: boolean;
    choices: number;
    semantic: string;
    focused: boolean;
  };
  assert.equal(conflictStyle.font, 10);
  assert.equal(conflictStyle.appearance, 'none');
  assert.equal(conflictStyle.overflow, false);
  assert.equal(conflictStyle.panelOverflow, false);
  assert.equal(conflictStyle.visible, true);
  assert.equal(conflictStyle.focused, true);
  assert(conflictStyle.choices >= 3);
  assert.match(conflictStyle.semantic, /part:/u);
  writeFileSync(
    join(evidence, 'model-reimport-conflict.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await js(
    `(()=>{const e=document.querySelector('[aria-label^="重导入匹配 "]');e.value=e.options[1].value;e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await wait(
    `document.querySelector('.model-import-dialog').textContent.includes('匹配选择已修改')`,
  );
  assert.equal(
    await js(
      `document.querySelector('[aria-label="预览模型导入变更"]').disabled`,
    ),
    true,
  );
  await click('检查导入模型');
  await wait(
    `document.querySelector('.model-import-dialog .model-editor')?.dataset.modelStatus==='ready'`,
  );
  assert.equal(
    await js(
      `document.querySelector('[data-import-status]').dataset.importStatus`,
    ),
    'ready-to-reimport',
  );
  assert.deepEqual(readFileSync(descriptorFile), before);
  await click('关闭模型导入');
  await wait(`!document.querySelector('.model-import-dialog')`);
  await click('重导入模型');
  await wait(`!!document.querySelector('.model-import-dialog[open]')`);
  await js(
    `(()=>{const e=document.querySelector('[aria-label="导入模型文件"]');e.value='incoming/reimport-ui.glb';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await wait(
    `!!document.querySelector('[aria-label="检查导入模型"]:not(:disabled)')`,
  );
  await click('检查导入模型');
  await wait(
    `document.querySelector('.model-import-dialog .model-editor')?.dataset.modelStatus==='ready'`,
  );
  assert.equal(
    await js(
      `document.querySelector('[data-import-status]').dataset.importStatus`,
    ),
    'ready-to-reimport',
  );
  const style = (await js(
    `(()=>{const d=document.querySelector('.model-import-dialog'),e=d.querySelector('select'),s=getComputedStyle(e),r=d.getBoundingClientRect();return {font:parseFloat(s.fontSize),appearance:s.appearance,height:e.getBoundingClientRect().height,overflow:d.scrollWidth>d.clientWidth,within:r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,identity:d.dataset.importId}})()`,
  )) as {
    font: number;
    appearance: string;
    height: number;
    overflow: boolean;
    within: boolean;
    identity: string;
  };
  assert.equal(style.font, 10);
  assert.equal(style.appearance, 'none');
  assert(style.height >= 28);
  assert.equal(style.overflow, false);
  assert.equal(style.within, true);
  assert.equal(style.identity, original.importId);
  assert.equal(
    await js(`!!document.querySelector('[aria-label="重导入资源引用"]')`),
    true,
  );
  assert.deepEqual(readFileSync(descriptorFile), before);
  writeFileSync(
    join(evidence, 'model-reimport-dialog.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await click('预览模型导入变更');
  await wait(
    `!!document.querySelector('[aria-label="确认导入模型"]:not(:disabled)')`,
  );
  assert.deepEqual(readFileSync(descriptorFile), before);
  await click('确认导入模型');
  await wait(
    `!!document.querySelector('[aria-label="撤销本次模型导入"]:not(:disabled)')`,
  );
  const after = JSON.parse(readFileSync(descriptorFile, 'utf8'));
  assert.equal(after.importId, original.importId);
  assert.equal(after.modelId, original.modelId);
  assert.equal(after.resourceId, original.resourceId);
  assert.notDeepEqual(readFileSync(descriptorFile), before);
  await click('撤销本次模型导入');
  await wait(
    `!!document.querySelector('[aria-label="预览模型导入变更"]:not(:disabled)')`,
  );
  assert.deepEqual(readFileSync(descriptorFile), before);
  await click('关闭模型导入');
  await wait(`!document.querySelector('.model-import-dialog')`);
  const externalFile = join(evidence, 'reimport-external.glb');
  writeFileSync(
    externalFile,
    readFileSync(join(root, 'incoming/reimport-ui.glb')),
  );
  const chooser = Object.getOwnPropertyDescriptor(dialog, 'showOpenDialog')!;
  let chooserCalls = 0;
  try {
    dialog.showOpenDialog = async () => {
      chooserCalls++;
      return { canceled: false, filePaths: [externalFile] };
    };
    await wait(
      `!!document.querySelector('[aria-label="重导入模型"]:not(:disabled)')`,
    );
    await click('重导入模型');
    await wait(`!!document.querySelector('.model-import-dialog[open]')`);
    await click('选择外部模型');
    await wait(
      `document.querySelector('.model-import-dialog .model-editor')?.dataset.modelStatus==='ready'`,
    );
    assert.equal(chooserCalls, 1);
    assert.equal(
      await js(
        `document.querySelector('[data-import-status]').dataset.importStatus`,
      ),
      'ready-to-reimport',
    );
    renameSync(externalFile, join(evidence, 'reimport-external-moved.glb'));
    assert.deepEqual(readFileSync(descriptorFile), before);
    await click('预览模型导入变更');
    await wait(
      `!!document.querySelector('[aria-label="确认导入模型"]:not(:disabled)')`,
    );
    assert.deepEqual(readFileSync(descriptorFile), before);
    await click('确认导入模型');
    await wait(
      `!!document.querySelector('[aria-label="撤销本次模型导入"]:not(:disabled)')`,
    );
    assert.notDeepEqual(readFileSync(descriptorFile), before);
    await click('撤销本次模型导入');
    await wait(
      `!!document.querySelector('[aria-label="预览模型导入变更"]:not(:disabled)')`,
    );
    assert.deepEqual(readFileSync(descriptorFile), before);
    await click('关闭模型导入');
    await wait(`!document.querySelector('.model-import-dialog')`);
  } finally {
    Object.defineProperty(dialog, 'showOpenDialog', chooser);
  }
  return {
    ...style,
    cancelNoWrites: true,
    previewNoWrites: true,
    sameIdentity: true,
    changeSetApply: true,
    exactUndo: true,
    conflictStyle,
    explicitConflictResolution: true,
    conflictNoWrites: true,
    externalReimport: {
      chooserStubbed: true,
      realWorkerAndIpc: true,
      sourceMovedBeforeProposal: true,
      applyAndExactUndo: true,
    },
  };
}
