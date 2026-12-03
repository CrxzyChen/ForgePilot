import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { BrowserWindow } from 'electron';
import type { ModelImportService } from '../model/model-import-service.ts';
import { translatedImportSource } from '../../scripts/fixtures/p37-reimport-source.ts';

export async function verifyExternalReimportUi(input: {
  window: BrowserWindow;
  root: string;
  evidence: string;
  format: string;
  importId: string;
  descriptorPath: string;
  sourcePath: string;
  files: string[];
  js: (code: string) => Promise<unknown>;
  wait: (expression: string) => Promise<void>;
  click: (label: string) => Promise<void>;
}) {
  const {
    window,
    root,
    evidence,
    format,
    importId,
    descriptorPath,
    js,
    wait,
    click,
  } = input;
  const file = join(root, descriptorPath),
    beforeBytes = readFileSync(file);
  const query = async () =>
    (await js(
      `(async()=>{const r=await window.aiGameStudio.workspace.execute('model.import.query',{importId:${JSON.stringify(importId)}});if(!r.ok)throw Error(r.error.message);return r.value.data})()`,
    )) as ReturnType<ModelImportService['query']>;
  const before = await query();
  const prefix = 'incoming/external/';
  const files = new Map(
    input.files.map((path) => {
      assert(path.startsWith(prefix));
      return [
        path.slice(prefix.length),
        readFileSync(join(root, path)),
      ] as const;
    }),
  );
  const revised = translatedImportSource(
    input.sourcePath.slice(prefix.length),
    files,
    0.25,
  );
  const paths = [...revised].map(([name, bytes]) => {
    const path = `incoming/reimport/${name}`;
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), bytes);
    return path;
  });
  const sourcePath = `incoming/reimport/${input.sourcePath.slice(prefix.length)}`;
  await click('重导入模型');
  await wait(
    `!!document.querySelector('[aria-label="导入模型文件"] option[value=${JSON.stringify(sourcePath)}]')`,
  );
  await js(
    `(()=>{const s=document.querySelector('[aria-label="导入模型文件"]');s.value=${JSON.stringify(sourcePath)};s.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await js(
    `(()=>{const e=document.querySelector('[aria-label="模型导入依赖"]');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,${JSON.stringify(paths.join('\n'))});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await click('检查导入模型');
  await wait(
    `document.querySelector('[data-import-status]')?.dataset.importStatus==='ready-to-reimport'`,
  );
  assert.deepEqual(readFileSync(file), beforeBytes);
  await wait(
    `document.querySelector('.model-import-dialog .model-editor')?.dataset.modelStatus==='ready'`,
  );
  writeFileSync(
    join(evidence, `external-${format}-reimport-preview.png`),
    (await window.webContents.capturePage()).toPNG(),
  );
  await click('预览模型导入变更');
  await wait(
    `!!document.querySelector('[aria-label="确认导入模型"]:not(:disabled)')`,
  );
  assert.deepEqual(readFileSync(file), beforeBytes);
  await click('确认导入模型');
  await wait(
    `!!document.querySelector('[aria-label="撤销本次模型导入"]:not(:disabled)')`,
  );
  const after = await query();
  assert.notEqual(after.descriptorHash, before.descriptorHash);
  assert.equal(after.importId, before.importId);
  assert.equal(after.modelId, before.modelId);
  assert.equal(after.resourceId, before.resourceId);
  assert.equal(after.report.triangleCount, before.report.triangleCount);
  await click('撤销本次模型导入');
  await wait(
    `!!document.querySelector('[aria-label="预览模型导入变更"]:not(:disabled)')`,
  );
  assert.deepEqual(readFileSync(file), beforeBytes);
  assert.deepEqual(await query(), before);
  await click('关闭模型导入');
  await wait(
    `!document.querySelector('.model-import-dialog') && document.querySelector('.model-editor')?.dataset.modelStatus==='ready' && document.querySelector('.model-inspector')?.dataset.importDescriptorHash===${JSON.stringify(createHash('sha256').update(beforeBytes).digest('hex'))}`,
  );
  return {
    sourceRevision: after.report.sourceHash,
    identityPreserved: true,
    exactUndo: true,
  };
}
