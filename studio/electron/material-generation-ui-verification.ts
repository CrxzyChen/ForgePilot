import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { nativeImage, type BrowserWindow } from 'electron';

export async function verifyMaterialGenerationUi(
  window: BrowserWindow,
  root: string,
  js: BrowserWindow['webContents']['executeJavaScript'],
  wait: (expression: string) => Promise<void>,
) {
  const path = join(root, 'assets/materials/shared.material.json');
  const before = readFileSync(path, 'utf8');
  await js(`document.querySelector('[aria-label="为材质生成贴图"]').click()`);
  await wait(`!!document.querySelector('[aria-label="资源提示词"]')`);
  const draft = await js(
    `({prompt:document.querySelector('[aria-label="资源提示词"]').value,outputName:document.querySelector('[aria-label="资源输出名"]').value})`,
  );
  assert(draft.prompt.includes('assets/materials/shared.material.json'));
  assert(draft.prompt.includes('不烘焙定向光'));
  assert.equal(draft.outputName, 'shared-basecolortexture.png');
  assert.equal(readFileSync(path, 'utf8'), before);
  // Exercise the real desktop broker, using an explicitly local test provider.
  // This is integration evidence, not paid generation or Copilot authorship.
  const job = await js(
    `(async()=>{const r=await window.aiGameStudio.workspace.assetJobs.submit({kind:'image',providerId:'local-placeholder',modelId:'deterministic-image',prompt:${JSON.stringify(draft.prompt)},outputName:${JSON.stringify(draft.outputName)},variants:1});if(!r.ok)throw Error(r.error.message);return r.value})()`,
  );
  await js(
    `(async()=>{const r=await window.aiGameStudio.workspace.assetJobs.run(${JSON.stringify(job.id)});if(!r.ok)throw Error(r.error.message)})()`,
  );
  await wait(
    `(async()=>{const r=await window.aiGameStudio.workspace.assetJobs.list();return r.ok&&r.value.some(j=>j.id===${JSON.stringify(job.id)}&&j.candidates.length>0)})()`,
  );
  const review = await js(
    `(async()=>{const w=window.aiGameStudio.workspace;const list=await w.assetJobs.list();const j=list.value.find(j=>j.id===${JSON.stringify(job.id)});const c=j.candidates[0];const r=await w.assetJobs.prepareImportReview({requestId:crypto.randomUUID(),jobId:j.id,candidateId:c.id,expectedSha256:c.sha256});if(!r.ok)throw Error(r.error.message);return r.value})()`,
  );
  assert(review.files.some((file: { path: string }) => file.path === 'assets/asset-manifest.json'));
  assert.equal(readFileSync(path, 'utf8'), before);
  const imported = await js(
    `(async()=>{const r=await window.aiGameStudio.workspace.assetJobs.confirmImportReview(${JSON.stringify({ reviewId: review.reviewId, jobId: review.jobId, candidateId: review.candidateId, expectedSha256: review.sha256, scopeHash: review.scopeHash })});if(!r.ok)throw Error(r.error.message);return r.value})()`,
  );
  assert.equal(imported.status, 'imported');
  assert(imported.importedAssetId);
  assert.equal(readFileSync(path, 'utf8'), before);
  // Local provider deliberately emits SVG; model textures must not accept it.
  assert(
    await js(
      `!document.querySelector('[aria-label="共享材质底色贴图"] option[value=${JSON.stringify(imported.importedAssetId)}]')`,
    ),
  );
  // Separate PNG fixture checks the supported image binding path, not provider fidelity.
  const png = nativeImage
    .createFromBitmap(Buffer.from([0, 255, 0, 255]), { width: 1, height: 1 })
    .toPNG();
  const candidatePath = join(
    root,
    '.aigame/local/asset-candidates/material-ui.png',
  );
  writeFileSync(candidatePath, png);
  const sha256 = createHash('sha256').update(png).digest('hex');
  const pngChange = await js(
    `(async()=>{const w=window.aiGameStudio.workspace;let r=await w.changeSets.propose({summary:'Test-only PNG texture import',operations:[{command:'asset.generated.import',input:{sourcePath:${JSON.stringify(candidatePath)},expectedSha256:${JSON.stringify(sha256)},outputName:'material-ui.png',provenance:{providerId:'test-fixture',modelId:'test-png',jobId:'test-job',candidateId:'test-candidate',reviewDecisionId:'test-review',promptSha256:${JSON.stringify(sha256)},parametersSha256:${JSON.stringify(sha256)},reviewedAt:new Date().toISOString(),license:'test-fixture-only'}}}]});if(!r.ok)throw Error(r.error.message);const c=r.value;r=await w.changeSets.approve(c.id,c.operations.map(o=>o.id));if(!r.ok)throw Error(r.error.message);r=await w.changeSets.apply(c.id);if(!r.ok)throw Error(r.error.message);const s=await w.snapshot();return {id:c.id,assetId:s.value.assets.find(a=>a.sha256===${JSON.stringify(sha256)}).id}})()`,
  );
  imported.importedAssetId = pngChange.assetId;
  await wait(
    `!!document.querySelector('[aria-label="共享材质底色贴图"] option[value=${JSON.stringify(imported.importedAssetId)}]')`,
  );
  await js(
    `(()=>{const e=document.querySelector('[aria-label="共享材质底色贴图"]');e.value=${JSON.stringify(imported.importedAssetId)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  const save = async () => {
    await wait(
      `document.querySelector('.material-document .model-editor-toolbar').textContent.includes('源文件未保存')`,
    );
    await js(
      `Array.from(document.querySelectorAll('.material-document button')).find(b=>b.textContent==='保存材质').click()`,
    );
    await wait(
      `document.querySelector('.material-document .model-editor-toolbar').textContent.includes('源文件已保存')`,
    );
  };
  await save();
  assert.equal(
    JSON.parse(readFileSync(path, 'utf8')).baseColorTexture.resourceId,
    imported.importedAssetId,
  );
  await wait(
    `document.querySelector('.material-document-preview output')?.textContent.includes('预览就绪')`,
  );
  await js(
    `(()=>{const e=document.querySelector('[aria-label="共享材质底色贴图"]');e.value='';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await save();
  assert.equal(readFileSync(path, 'utf8'), before);
  const manifestBeforeRollback = readFileSync(
    join(root, 'assets/asset-manifest.json'),
    'utf8',
  );
  const rollback = await js(
    `window.aiGameStudio.workspace.changeSets.rollback(${JSON.stringify(pngChange.id)})`,
  );
  assert.equal(rollback.ok, false);
  assert(rollback.error.message.includes('再次修改'));
  assert.equal(
    readFileSync(join(root, 'assets/asset-manifest.json'), 'utf8'),
    manifestBeforeRollback,
  );
  assert(
    JSON.parse(
      readFileSync(join(root, 'assets/asset-manifest.json'), 'utf8'),
    ).assets.some((a: { id: string }) => a.id === imported.importedAssetId),
  );
  await js(
    `document.querySelector('.activity-bar button[title^="资源管理器"]').click()`,
  );
  return {
    materialGenerationDraft: true,
    localBrokerReviewedImport: true,
    svgExcludedFromModelTextures: true,
    pngFixtureBindingAndGpuPreview: true,
    explicitUnbindAndRollbackConflictProtection: true,
    paidProvider: false,
    copilotAuthorship: false,
  };
}
