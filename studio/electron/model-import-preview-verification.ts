import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
} from 'node:fs';
import { join } from 'node:path';
import { dialog, nativeImage, type BrowserWindow } from 'electron';
import { exportModelGlb } from '../model/model-glb.ts';
import { readGlbContainer } from '../model/model-glb-container.ts';
import { verifyModelReimportDialog } from './model-reimport-dialog-verification.ts';

/** Real Electron main/worker/preload IPC; not yet the imported-model viewport journey. */
export async function verifyImportedPreviewIpc(
  window: BrowserWindow,
  repository: string,
  evidence: string,
  reimportOnly = false,
) {
  const js = async (code: string) => {
    try {
      return await window.webContents.executeJavaScript(code);
    } catch (error) {
      throw new Error(
        `Imported-model UI script failed: ${code.slice(0, 1000)}`,
        { cause: error },
      );
    }
  };
  const root = await js(
    '(async()=>{const r=await window.aiGameStudio.workspace.snapshot();if(!r.ok)throw Error(r.error.message);return r.value.root})()',
  );
  const image = nativeImage
    .createFromBitmap(Buffer.from([0, 0, 255, 255, 0, 255, 0, 255]), {
      width: 2,
      height: 1,
    })
    .toPNG();
  const blueImage = nativeImage
    .createFromBitmap(Buffer.from([255, 0, 0, 255, 255, 0, 0, 255]), {
      width: 2,
      height: 1,
    })
    .toPNG();
  const blueHash = createHash('sha256').update(blueImage).digest('hex');
  writeFileSync(join(root, 'assets/import-blue.png'), blueImage);
  const importAssetManifestPath = join(root, 'assets/asset-manifest.json');
  const importAssetManifest = JSON.parse(
    readFileSync(importAssetManifestPath, 'utf8'),
  );
  importAssetManifest.assets.push({
    id: 'asset:import-blue',
    name: 'Import blue test texture',
    kind: 'image',
    status: 'ready',
    path: 'assets/import-blue.png',
    mime: 'image/png',
    sha256: blueHash,
    bytes: blueImage.length,
    license: 'test-generated',
  });
  writeFileSync(
    importAssetManifestPath,
    JSON.stringify(importAssetManifest, null, 2) + '\n',
  );
  const recipe = JSON.parse(
    readFileSync(join(root, 'models/texture-ui.model.json'), 'utf8'),
  );
  recipe.materials[0].baseColorTexture = { resourceId: 'image:import-ipc' };
  const glb = exportModelGlb(JSON.stringify(recipe), {
    images: new Map([
      ['image:import-ipc', { bytes: image, mimeType: 'image/png' }],
    ]),
    inspectorExecutable: join(repository, 'target/debug/ai-game-player.exe'),
  });
  mkdirSync(join(root, 'incoming'), { recursive: true });
  const parsed = readGlbContainer(glb.bytes);
  const document = parsed.document as {
    samplers: Record<string, number>[];
    materials: { doubleSided?: boolean }[];
  };
  document.samplers[0] = {
    wrapS: 33071,
    wrapT: 33648,
    minFilter: 9987,
    magFilter: 9728,
  };
  document.materials[0].doubleSided = true;
  const json = Buffer.from(JSON.stringify(document));
  const padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 0x20);
  json.copy(padded);
  const fixture = Buffer.alloc(28 + padded.length + parsed.binary!.length);
  fixture.writeUInt32LE(0x46546c67, 0);
  fixture.writeUInt32LE(2, 4);
  fixture.writeUInt32LE(fixture.length, 8);
  fixture.writeUInt32LE(padded.length, 12);
  fixture.writeUInt32LE(0x4e4f534a, 16);
  padded.copy(fixture, 20);
  fixture.writeUInt32LE(parsed.binary!.length, 20 + padded.length);
  fixture.writeUInt32LE(0x004e4942, 24 + padded.length);
  Buffer.from(parsed.binary!).copy(fixture, 28 + padded.length);
  writeFileSync(join(root, 'incoming/ipc.glb'), fixture);
  writeFileSync(join(root, 'incoming/reimport-ui.glb'), glb.bytes);
  const ambiguousRecipe = structuredClone(recipe);
  ambiguousRecipe.parts.push({
    ...structuredClone(recipe.parts[0]),
    id: 'part:ambiguous-copy',
  });
  writeFileSync(
    join(root, 'incoming/reimport-conflict.glb'),
    exportModelGlb(JSON.stringify(ambiguousRecipe), {
      images: new Map([
        ['image:import-ipc', { bytes: image, mimeType: 'image/png' }],
      ]),
      inspectorExecutable: join(repository, 'target/debug/ai-game-player.exe'),
    }).bytes,
  );
  console.log(
    '[p37-preview-ipc] fixture exported',
    createHash('sha256').update(fixture).digest('hex'),
  );
  const preimport = await js(`(async()=>{
    const api=window.aiGameStudio.workspace,phases=[];
    const source={importId:'import:ipc',modelId:'model:ipc',resourceId:'asset:ipc',sourcePath:'incoming/ipc.glb',files:['incoming/ipc.glb']};
    const stop=api.onModelImportInspectProgress(event=>{if(event.requestId==='inspect-ipc')phases.push(event.phase)});
    try {
      const pending=api.modelImportInspect({requestId:'cancel-inspect-ipc',source});
      const cancelled=await api.cancelModelImportPreview('cancel-inspect-ipc');
      const cancelledResult=await pending;
      const inspected=await api.modelImportInspect({requestId:'inspect-ipc',source});
      if(!inspected.ok)throw Error(inspected.error.code+': '+inspected.error.message);
      // Progress notifications and invoke replies use separate Electron channels.
      // Keep the subscription alive until the real notifications arrive.
      const deadline=Date.now()+2000;
      while(phases.length<2 && Date.now()<deadline)await new Promise(r=>setTimeout(r,10));
      const value=inspected.value;
      return {cancelled,cancelledResult,phases,status:value.status,snapshotHash:value.report.snapshotHash,
        modelId:value.modelId,triangles:value.preview.draw.geometry.triangleCount,
        images:value.preview.images.map(i=>({...i,bytes:Array.from(i.bytes)}))};
    } finally {stop()}
  })()`);
  assert.deepEqual(preimport.cancelled, { ok: true, value: true });
  assert.equal(preimport.cancelledResult.ok, false);
  assert.equal(
    preimport.cancelledResult.error.code,
    'MODEL_IMPORT_PREVIEW_CANCELLED',
  );
  assert.deepEqual(preimport.phases, ['reading', 'building']);
  assert.equal(preimport.status, 'preview');
  assert.equal(preimport.modelId, 'model:ipc');
  assert(preimport.triangles > 0);
  assert.equal(preimport.images.length, 1);
  assert.deepEqual(Buffer.from(preimport.images[0].bytes), image);
  assert.equal(
    preimport.images[0].sha256,
    createHash('sha256').update(image).digest('hex'),
  );
  const descriptor = await js(`(async()=>{
    const api=window.aiGameStudio.workspace;
    const unwrap=r=>{if(!r.ok)throw Error('import setup: '+r.error.code+': '+r.error.message);return r.value};
    const input={importId:'import:ipc',modelId:'model:ipc',resourceId:'asset:ipc',sourcePath:'incoming/ipc.glb',files:['incoming/ipc.glb'],license:'test-generated'};
    const inspected=unwrap(await api.execute('model.import.inspect',input)).data;
    const proposal=unwrap(await api.changeSets.propose({summary:'Test imported preview IPC',operations:[{command:'model.import.create',input:{...input,expectedSnapshotHash:inspected.report.snapshotHash}}]}));
    unwrap(await api.changeSets.approve(proposal.id));
    unwrap(await api.changeSets.apply(proposal.id));
    return unwrap(await api.execute('model.import.query',{importId:input.importId})).data;
  })()`);
  assert(!('imageSources' in descriptor));
  assert.equal(descriptor.report.snapshotHash, preimport.snapshotHash);
  console.log('[p37-preview-ipc] import committed', descriptor.descriptorHash);
  const reimportIpc = await js(`(async()=>{
    const api=window.aiGameStudio.workspace;
    const source={importId:${JSON.stringify(descriptor.importId)},expectedDescriptorHash:${JSON.stringify(descriptor.descriptorHash)},sourcePath:'incoming/ipc.glb',files:['incoming/ipc.glb']};
    const phases=[];
    const stop=api.onModelImportInspectProgress(e=>{if(e.requestId==='reimport-ipc')phases.push(e.phase)});
    try {
      const r=await api.modelImportReimport({requestId:'reimport-ipc',source});
      if(!r.ok)throw Error(r.error.message);
      const pending=api.modelImportReimport({requestId:'reimport-cancel-ipc',source});
      const cancelled=await api.cancelModelImportPreview('reimport-cancel-ipc');
      const ended=await pending;
      return {phases,status:r.value.status,importId:r.value.importId,triangles:r.value.preview?.draw.geometry.triangleCount,privateBytes:'imageSources' in r.value,cancelled,ended};
    }finally{stop()}
  })()`);
  assert.deepEqual(reimportIpc.phases, ['reading', 'building']);
  assert.equal(reimportIpc.status, 'ready-to-reimport');
  assert.equal(reimportIpc.importId, descriptor.importId);
  assert.equal(reimportIpc.triangles, preimport.triangles);
  assert.equal(reimportIpc.privateBytes, false);
  assert.deepEqual(reimportIpc.cancelled, { ok: true, value: true });
  assert.equal(reimportIpc.ended.ok, false);
  const input = {
    requestId: 'electron-import-ipc',
    importId: 'import:ipc',
    expectedDescriptorHash: descriptor.descriptorHash,
  };
  const result = await js(`(async()=>{
    const api=window.aiGameStudio.workspace,phases=[];
    const stop=api.onModelImportPreviewProgress(event=>{if(event.requestId==='electron-import-ipc')phases.push(event.phase)});
    try {
      const r=await api.modelImportPreview(${JSON.stringify(input)});
      if(!r.ok)throw Error(r.error.code+': '+r.error.message);
      const deadline=Date.now()+2000;
      while(phases.length<2 && Date.now()<deadline)await new Promise(r=>setTimeout(r,10));
      return {phases,modelId:r.value.modelId,triangles:r.value.draw.geometry.triangleCount,images:r.value.images.map(i=>({...i,bytes:Array.from(i.bytes)}))};
    } finally {stop()}
  })()`);
  assert.deepEqual(result.phases, ['reading', 'building']);
  assert.equal(result.modelId, 'model:ipc');
  assert(result.triangles > 0);
  assert.equal(result.images.length, 1);
  assert.deepEqual(Buffer.from(result.images[0].bytes), image);
  assert.equal(
    result.images[0].sha256,
    createHash('sha256').update(image).digest('hex'),
  );
  assert.equal(result.images[0].width, 2);
  assert.equal(result.images[0].height, 1);
  const stale = await js(
    `window.aiGameStudio.workspace.modelImportPreview(${JSON.stringify({ ...input, expectedDescriptorHash: '0'.repeat(64) })})`,
  );
  assert.equal(stale.ok, false);
  assert.equal(stale.error.code, 'MODEL_IMPORT_PREVIEW_STALE');
  assert.equal(stale.error.details.path, '/expectedDescriptorHash');
  assert.match(stale.error.message, /changed/i);
  const cancelled = await js(`(async()=>{
    const api=window.aiGameStudio.workspace;
    const pending=api.modelImportPreview(${JSON.stringify({ ...input, requestId: 'cancel-ipc' })});
    const cancelled=await api.cancelModelImportPreview('cancel-ipc');
    return {cancelled,result:await pending};
  })()`);
  assert.deepEqual(cancelled.cancelled, { ok: true, value: true });
  assert.equal(cancelled.result.ok, false);
  assert.equal(cancelled.result.error.code, 'MODEL_IMPORT_PREVIEW_CANCELLED');
  assert.match(cancelled.result.error.message, /cancel/i);
  const wait = async (expression: string) => {
    const deadline = Date.now() + 25000;
    while (!(await js(expression))) {
      if (Date.now() > deadline) {
        writeFileSync(
          join(evidence, 'import-viewport-failure.png'),
          (await window.webContents.capturePage()).toPNG(),
        );
        {
          const state = await js(
            `JSON.stringify({status:document.querySelector('.model-editor')?.dataset.modelStatus,notice:document.querySelector('.model-preview-notice')?.textContent,alerts:[...document.querySelectorAll('[role="alert"]')].map(e=>e.textContent),toolbar:document.querySelector('.model-editor-toolbar')?.textContent})`,
          );
          writeFileSync(
            join(evidence, 'import-timeout.png'),
            (await window.webContents.capturePage()).toPNG(),
          );
          throw new Error(
            `Imported viewport timed out: ${expression}; state=${state}`,
          );
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  };
  await wait(
    `!![...document.querySelectorAll('.tree-row')].find(row=>row.title.startsWith(${JSON.stringify(descriptor.descriptorPath)}))`,
  );
  await js(
    `[...document.querySelectorAll('.tree-row')].find(row=>row.title.startsWith(${JSON.stringify(descriptor.descriptorPath)})).click()`,
  );
  await wait(
    `document.querySelector('.model-editor')?.dataset.modelKind==='imported' && document.querySelector('.model-editor')?.dataset.modelStatus==='ready'`,
  );
  await wait(
    `!!document.querySelector('[aria-label="导入模型部件"] [data-model-part]')`,
  );
  if (reimportOnly)
    return {
      reimportDialogUi: await verifyModelReimportDialog({
        window,
        root,
        evidence,
        descriptorPath: descriptor.descriptorPath,
        js,
        wait,
      }),
    };
  await js(
    `document.querySelector('[aria-label="导入模型部件"] [data-model-part]').click();document.querySelector('[aria-label="沿 Y 轴观察"]').click()`,
  );
  await wait(`!!document.querySelector('[aria-label="导入部件名称"]')`);
  const ui = await js(
    `(()=>{const canvas=document.querySelector('.model-preview-stage canvas'),rect=canvas.getBoundingClientRect(),input=document.querySelector('[aria-label="导入部件名称"]'),style=getComputedStyle(input);return {width:rect.width,height:rect.height,font:parseFloat(style.fontSize),appearance:style.appearance,readonly:input.readOnly,selected:document.querySelector('[aria-label="导入模型部件"] [aria-selected="true"]')?.dataset.modelPart,overflow:document.documentElement.scrollWidth>innerWidth,publishDisabled:document.querySelector('[aria-label="模型资源发布"]').disabled}})()`,
  );
  assert(ui.width >= 250 && ui.height > 150);
  assert.equal(ui.font, 10);
  assert.equal(ui.appearance, 'none');
  assert.equal(ui.readonly, false);
  assert.equal(ui.publishDisabled, false);
  assert.equal(ui.overflow, false);
  assert.equal(ui.selected, descriptor.document.nodes[0].id);
  const gpuMaterial = await js(
    `(()=>{const gl=document.querySelector('.model-preview-stage canvas').getContext('webgl2');return {cull:gl.isEnabled(gl.CULL_FACE),min:gl.getTexParameter(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER),mag:gl.getTexParameter(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER),s:gl.getTexParameter(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S),t:gl.getTexParameter(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T)}})()`,
  );
  assert.deepEqual(gpuMaterial, {
    cull: false,
    min: 9987,
    mag: 9728,
    s: 33071,
    t: 33648,
  });
  await js(
    'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',
  );
  const frameRect = await js(
    `(()=>{const r=document.querySelector('.model-preview-stage canvas').getBoundingClientRect();return {x:Math.ceil(r.x+10),y:Math.ceil(r.y+10),width:Math.floor(r.width-20),height:Math.floor(r.height-20)}})()`,
  );
  const pixels = (await window.webContents.capturePage(frameRect)).toBitmap();
  let red = 0,
    green = 0;
  for (let offset = 0; offset < pixels.length; offset += 4) {
    if (
      pixels[offset + 2] > 80 &&
      pixels[offset + 2] > pixels[offset + 1] * 1.5
    )
      red++;
    if (
      pixels[offset + 1] > 80 &&
      pixels[offset + 1] > pixels[offset + 2] * 1.5
    )
      green++;
  }
  assert(red > 100 && green > 100, JSON.stringify({ red, green }));
  writeFileSync(
    join(evidence, 'import-viewport.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  const copyId = 'import:ui-independent-copy';
  const copyPath = `models/imports/${createHash('sha256').update(copyId).digest('hex')}/model.import.json`;
  const sourceBeforeCopy = readFileSync(join(root, descriptor.descriptorPath));
  await wait(
    `document.querySelector('[aria-label="创建独立模型副本"]')?.disabled===false`,
  );
  await js(`document.querySelector('[aria-label="创建独立模型副本"]').click()`);
  await wait(`!!document.querySelector('.studio-text-dialog input')`);
  const copyDialogUi = await js(
    `(()=>{const d=document.querySelector('.studio-text-dialog'),i=d.querySelector('input'),s=getComputedStyle(i),r=d.getBoundingClientRect();return {font:parseFloat(s.fontSize),appearance:s.appearance,overflow:d.scrollWidth>d.clientWidth,within:r.left>=0&&r.right<=innerWidth,focused:document.activeElement===i}})()`,
  );
  assert(copyDialogUi.font <= 12 && copyDialogUi.font >= 9);
  assert.equal(copyDialogUi.appearance, 'none');
  assert.equal(copyDialogUi.overflow, false);
  assert.equal(copyDialogUi.within, true);
  assert.equal(copyDialogUi.focused, true);
  writeFileSync(
    join(evidence, 'import-copy-dialog.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await js(
    `document.querySelector('.studio-text-dialog [aria-label="取消"]').click()`,
  );
  await wait(`!document.querySelector('.studio-text-dialog')`);
  assert.deepEqual(
    readFileSync(join(root, descriptor.descriptorPath)),
    sourceBeforeCopy,
  );
  await js(`document.querySelector('[aria-label="创建独立模型副本"]').click()`);
  await wait(`!!document.querySelector('.studio-text-dialog input')`);
  await js(
    `(()=>{const i=document.querySelector('.studio-text-dialog input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(copyId)});i.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await wait(
    `document.querySelector('.studio-text-dialog input')?.value===${JSON.stringify(copyId)}`,
  );
  await js(
    `document.querySelector('.studio-text-dialog button[type="submit"]').click()`,
  );
  await wait(
    `document.querySelector('.model-editor')?.dataset.modelStatus==='ready' && !![...document.querySelectorAll('.document-tab.active .document-tab-select')].find(e=>e.title===${JSON.stringify(copyPath)})`,
  );
  assert(existsSync(join(root, copyPath)));
  assert.deepEqual(
    readFileSync(join(root, descriptor.descriptorPath)),
    sourceBeforeCopy,
  );
  await js(
    `(async()=>{const r=await window.aiGameStudio.workspace.execute('history.undo',{});if(!r.ok)throw Error(r.error.message)})()`,
  );
  assert(!existsSync(join(root, copyPath)));
  await js(
    `[...document.querySelectorAll('.tree-row')].find(row=>row.title.startsWith(${JSON.stringify(descriptor.descriptorPath)})).click()`,
  );
  await wait(
    `document.querySelector('.model-editor')?.dataset.modelStatus==='ready'`,
  );
  await js(
    `[...document.querySelectorAll('.model-editor-toolbar button')].find(button=>button.textContent==='源文件').click()`,
  );
  await wait('window.__p36GpuFixture.textures.size===0');
  await js(
    `[...document.querySelectorAll('.model-editor-toolbar button')].find(button=>button.textContent==='模型').click()`,
  );
  await wait(
    `document.querySelector('.model-editor')?.dataset.modelStatus==='ready'`,
  );
  assert.equal(await js('window.__p36GpuFixture.textures.size'), 2);
  await js(`document.querySelector('[aria-label="模型资源发布"]').click()`);
  await wait(`!!document.querySelector('.model-resource-dialog')`);
  const publicationUi = await js(
    `(()=>{const e=document.querySelector('[aria-label="模型资源 ID"]'),s=getComputedStyle(e),d=document.querySelector('.model-resource-dialog');return {value:e.value,readonly:e.readOnly,font:parseFloat(s.fontSize),appearance:s.appearance,overflow:d.scrollWidth>d.clientWidth}})()`,
  );
  assert.equal(publicationUi.value, 'asset:ipc');
  assert.equal(publicationUi.readonly, true);
  assert.equal(publicationUi.font, 10);
  assert.equal(publicationUi.appearance, 'none');
  assert.equal(publicationUi.overflow, false);
  await js(`document.querySelector('[aria-label="检查模型资源"]').click()`);
  await wait(
    `!!document.querySelector('[data-model-resource-status="unpublished"]')`,
  );
  await js(`document.querySelector('[aria-label="预览模型发布"]').click()`);
  await wait(
    `!!document.querySelector('[aria-label="确认发布模型资源"]:not(:disabled)')`,
  );
  writeFileSync(
    join(evidence, 'import-resource-proposal.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await js(`document.querySelector('[aria-label="确认发布模型资源"]').click()`);
  await wait(
    `!!document.querySelector('[data-model-resource-status="ready"]') && !!document.querySelector('[aria-label="撤销本次模型发布"]:not(:disabled)')`,
  );
  await js(`document.querySelector('[aria-label="撤销本次模型发布"]').click()`);
  await wait(
    `!!document.querySelector('[data-model-resource-status="unpublished"]')`,
  );
  await js(`document.querySelector('[aria-label="关闭模型资源发布"]').click()`);
  await wait(`!document.querySelector('.model-resource-dialog')`);
  const beforeRename = readFileSync(join(root, descriptor.descriptorPath));
  await js(
    `(()=>{const e=document.querySelector('[aria-label="导入部件名称"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'Human renamed part');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await js(`document.querySelector('[aria-label="预览部件名称修改"]').click()`);
  await wait(
    `!!document.querySelector('[aria-label="确认部件名称修改"]:not(:disabled)')`,
  );
  assert.deepEqual(
    readFileSync(join(root, descriptor.descriptorPath)),
    beforeRename,
  );
  await js(`document.querySelector('[aria-label="确认部件名称修改"]').click()`);
  await wait(
    `!!document.querySelector('[aria-label="撤销部件名称修改"]:not(:disabled)')`,
  );
  assert.notDeepEqual(
    readFileSync(join(root, descriptor.descriptorPath)),
    beforeRename,
  );
  await wait(
    `document.querySelector('[aria-label="导入部件名称"]')?.value === 'Human renamed part'`,
  );
  const editUi = await js(
    `(()=>{const b=document.querySelector('[aria-label="继续编辑部件名称"]'),p=document.querySelector('.model-inspector'),s=getComputedStyle(b);return {disabled:b.disabled,font:parseFloat(s.fontSize),appearance:s.appearance,overflow:p.scrollWidth>p.clientWidth}})()`,
  );
  assert.equal(editUi.disabled, false);
  assert.equal(editUi.font, 10);
  assert.equal(editUi.appearance, 'none');
  assert.equal(editUi.overflow, false);
  writeFileSync(
    join(evidence, 'import-name-edit.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await js(`document.querySelector('[aria-label="撤销部件名称修改"]').click()`);
  await wait(`!!document.querySelector('[aria-label="预览部件名称修改"]')`);
  assert.deepEqual(
    readFileSync(join(root, descriptor.descriptorPath)),
    beforeRename,
  );
  const ownedPath = join(
    root,
    JSON.parse(readFileSync(join(root, descriptor.descriptorPath), 'utf8'))
      .sources[0].projectPath,
  );
  // Finish the previous authoring lifecycle before injecting a separate source failure.
  await wait(
    `document.querySelector('.model-editor')?.dataset.modelStatus==='ready' && !document.querySelector('[aria-label="导入部件名称"]')?.disabled`,
  );
  const original = readFileSync(ownedPath);
  await wait(
    `document.querySelector('.model-inspector')?.dataset.importDescriptorHash === '${createHash('sha256').update(beforeRename).digest('hex')}' && !!document.querySelector('[aria-label="导入位置 X（米）"]:not(:disabled)')`,
  );
  await js(
    `(()=>{const e=document.querySelector('[aria-label="导入位置 X（米）"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'2');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await js(`document.querySelector('[aria-label="预览部件变换修改"]').click()`);
  await wait(
    `!!document.querySelector('[aria-label="确认部件变换修改"]:not(:disabled)')`,
  );
  assert.deepEqual(
    readFileSync(join(root, descriptor.descriptorPath)),
    beforeRename,
  );
  await js(`document.querySelector('[aria-label="确认部件变换修改"]').click()`);
  await wait(
    `document.querySelector('[aria-label="导入位置 X（米）"]')?.value==='2' && !!document.querySelector('[aria-label="撤销部件变换修改"]:not(:disabled)')`,
  );
  assert.notDeepEqual(
    readFileSync(join(root, descriptor.descriptorPath)),
    beforeRename,
  );
  assert.deepEqual(readFileSync(ownedPath), original);
  const transformUi = await js(
    `(()=>{const p=document.querySelector('.model-inspector'),b=document.querySelector('[aria-label="继续编辑部件变换"]'),s=getComputedStyle(b);b.scrollIntoView({block:'nearest'});return {font:parseFloat(s.fontSize),appearance:s.appearance,overflow:p.scrollWidth>p.clientWidth}})()`,
  );
  assert.deepEqual(transformUi, {
    font: 10,
    appearance: 'none',
    overflow: false,
  });
  const vectors = await js(
    `Array.from(document.querySelectorAll('[aria-label="导入部件变换编辑"] .import-model-vector')).map(row=>{const inputs=Array.from(row.querySelectorAll('input')).map(input=>input.getBoundingClientRect());return inputs.length===3 && inputs.every(input=>Math.abs(input.top-inputs[0].top)<1) && inputs[2].right<=row.getBoundingClientRect().right+1})`,
  );
  assert.deepEqual(vectors, [true, true, true]);
  writeFileSync(
    join(evidence, 'import-transform-edit.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await js(`document.querySelector('[aria-label="撤销部件变换修改"]').click()`);
  await wait(
    `document.querySelector('.model-editor')?.dataset.modelStatus==='ready' && !!document.querySelector('[aria-label="导入位置 X（米）"]:not(:disabled)') && !document.querySelector('[aria-label="撤销部件变换修改"]')`,
  );
  assert.deepEqual(
    readFileSync(join(root, descriptor.descriptorPath)),
    beforeRename,
  );
  const treeRows = `document.querySelectorAll('[aria-label="导入模型部件"] [data-model-part]')`;
  const waitImportRevision = async (bytes: Buffer) =>
    wait(
      `document.querySelector('.model-inspector')?.dataset.importDescriptorHash==='${createHash('sha256').update(bytes).digest('hex')}' && document.querySelector('.model-editor')?.dataset.modelStatus==='ready'`,
    );
  const previewStructure = async () => {
    await js(
      `document.querySelector('[aria-label="预览部件结构修改"]').click()`,
    );
    await wait(
      `!!document.querySelector('[aria-label="确认部件结构修改"]:not(:disabled)')`,
    );
  };
  const applyStructure = async (count: number) => {
    await js(
      `document.querySelector('[aria-label="确认部件结构修改"]').click()`,
    );
    await wait(
      `${treeRows}.length===${count} && !!document.querySelector('[aria-label="撤销部件结构修改"]:not(:disabled)')`,
    );
    const bytes = readFileSync(join(root, descriptor.descriptorPath));
    await waitImportRevision(bytes);
    return bytes;
  };
  await waitImportRevision(beforeRename);
  await js(`document.querySelector('[aria-label="添加本地参数部件"]').click()`);
  await wait(
    `!!document.querySelector('[aria-label="预览本地部件修改"]:not(:disabled)')`,
  );
  await js(`document.querySelector('[aria-label="预览本地部件修改"]').click()`);
  await wait(
    `!!document.querySelector('[aria-label="确认本地部件修改"]:not(:disabled)')`,
  );
  assert.deepEqual(
    readFileSync(join(root, descriptor.descriptorPath)),
    beforeRename,
  );
  await js(`document.querySelector('[aria-label="取消本地部件修改"]').click()`);
  await wait(
    `!!document.querySelector('[aria-label="预览本地部件修改"]:not(:disabled)')`,
  );
  assert.deepEqual(
    readFileSync(join(root, descriptor.descriptorPath)),
    beforeRename,
  );
  await js(`document.querySelector('[aria-label="预览本地部件修改"]').click()`);
  await wait(
    `!!document.querySelector('[aria-label="确认本地部件修改"]:not(:disabled)')`,
  );
  await js(`document.querySelector('[aria-label="确认本地部件修改"]').click()`);
  await wait(
    `${treeRows}.length===2 && !!document.querySelector('[aria-label="撤销本地部件修改"]:not(:disabled)')`,
  );
  await waitImportRevision(readFileSync(join(root, descriptor.descriptorPath)));
  const localPartUi = await js(`(() => {
    const input = document.querySelector('[aria-label="本地部件名称"]');
    const panel = document.querySelector('.model-inspector');
    input.scrollIntoView({block:'center'}); input.focus();
    return {font:parseFloat(getComputedStyle(input).fontSize), appearance:getComputedStyle(input).appearance,
      overflow:panel.scrollWidth>panel.clientWidth+1};
  })()`);
  assert.equal(localPartUi.font, 10);
  assert.equal(localPartUi.appearance, 'none');
  assert.equal(localPartUi.overflow, false);
  writeFileSync(
    join(evidence, 'import-local-parametric.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  const addedLocalDescriptor = readFileSync(
    join(root, descriptor.descriptorPath),
  );
  await js(
    `Array.from(${treeRows}).find(e => e.dataset.modelPart.startsWith('part:local-')).click()`,
  );
  await wait(
    `!!document.querySelector('[aria-label="本地参数 parameter:width"]:not(:disabled)')`,
  );
  await js(
    `(() => {const e=document.querySelector('[aria-label="本地参数 parameter:width"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'2');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await js(`document.querySelector('[aria-label="预览本地参数修改"]').click()`);
  await wait(
    `!!document.querySelector('[aria-label="确认本地参数修改"]:not(:disabled)')`,
  );
  assert.deepEqual(
    readFileSync(join(root, descriptor.descriptorPath)),
    addedLocalDescriptor,
  );
  await js(`document.querySelector('[aria-label="确认本地参数修改"]').click()`);
  await wait(
    `!!document.querySelector('[aria-label="撤销本地参数修改"]:not(:disabled)')`,
  );
  await waitImportRevision(readFileSync(join(root, descriptor.descriptorPath)));
  await js(`document.querySelector('[aria-label="撤销本地参数修改"]').click()`);
  await waitImportRevision(addedLocalDescriptor);
  await js(`document.querySelector('[aria-label="撤销本地部件修改"]').click()`);
  await waitImportRevision(beforeRename);
  await js(`${treeRows}[0].click()`);
  await js(`document.querySelector('[aria-label="复制导入部件"]').click()`);
  await previewStructure();
  assert.deepEqual(
    readFileSync(join(root, descriptor.descriptorPath)),
    beforeRename,
  );
  await js(`document.querySelector('[aria-label="取消部件结构修改"]').click()`);
  await wait(
    `!!document.querySelector('[aria-label="预览部件结构修改"]:not(:disabled)')`,
  );
  assert.deepEqual(
    readFileSync(join(root, descriptor.descriptorPath)),
    beforeRename,
  );
  await previewStructure();
  await applyStructure(2);
  await js(`document.querySelector('[aria-label="撤销部件结构修改"]').click()`);
  await waitImportRevision(beforeRename);
  await wait(
    `!!document.querySelector('[aria-label="复制导入部件"]:not(:disabled)')`,
  );
  assert.equal(await js(`${treeRows}.length`), 1);
  // Make two parts for real multi-selection/group/delete journeys.
  await js(`document.querySelector('[aria-label="复制导入部件"]').click()`);
  await previewStructure();
  const copyBytes = await applyStructure(2);
  const copyChangeId = await js(
    `document.querySelector('[aria-label="导入部件结构编辑"]').dataset.importChangeId`,
  );
  await js(`document.querySelector('[aria-label="继续编辑部件结构"]').click()`);
  await js(
    `(()=>{const rows=${treeRows};rows[0].click();rows[1].dispatchEvent(new MouseEvent('click',{bubbles:true,ctrlKey:true}));})()`,
  );
  await wait(
    `!!document.querySelector('[aria-label="组合导入部件"]:not(:disabled)')`,
  );
  await js(`document.querySelector('[aria-label="组合导入部件"]').click()`);
  await previewStructure();
  assert.deepEqual(
    readFileSync(join(root, descriptor.descriptorPath)),
    copyBytes,
  );
  await applyStructure(3);
  const structureUi = await js(
    `(()=>{const p=document.querySelector('.model-inspector'),b=document.querySelector('[aria-label="撤销部件结构修改"]'),s=getComputedStyle(b);return {font:parseFloat(s.fontSize),appearance:s.appearance,overflow:p.scrollWidth>p.clientWidth}})()`,
  );
  assert.deepEqual(structureUi, {
    font: 10,
    appearance: 'none',
    overflow: false,
  });
  await js(
    `(()=>{const b=document.querySelector('[aria-label="撤销部件结构修改"]');b.focus();b.scrollIntoView({block:'center',behavior:'instant'});})()`,
  );
  await js(
    'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',
  );
  assert.equal(
    await js(
      `(()=>{const r=document.querySelector('[aria-label="撤销部件结构修改"]').getBoundingClientRect();return r.top>=0&&r.bottom<innerHeight-20})()`,
    ),
    true,
  );
  writeFileSync(
    join(evidence, 'import-structure-group.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await js(`document.querySelector('[aria-label="撤销部件结构修改"]').click()`);
  await waitImportRevision(copyBytes);
  await wait(`!!document.querySelector('[aria-label="删除导入部件"]')`);
  await js(
    `[...${treeRows}].find(row=>row.textContent.includes('副本')).click()`,
  );
  await wait(
    `!!document.querySelector('[aria-label="删除导入部件"]:not(:disabled)')`,
  );
  await js(`document.querySelector('[aria-label="删除导入部件"]').click()`);
  await previewStructure();
  assert.equal(
    await js(
      `getComputedStyle(document.querySelector('[aria-label="确认部件结构修改"]')).color`,
    ),
    'rgb(240, 115, 126)',
  );
  assert.deepEqual(
    readFileSync(join(root, descriptor.descriptorPath)),
    copyBytes,
  );
  await applyStructure(1);
  await js(`document.querySelector('[aria-label="撤销部件结构修改"]').click()`);
  await waitImportRevision(copyBytes);
  assert.deepEqual(
    readFileSync(join(root, descriptor.descriptorPath)),
    copyBytes,
  );
  assert.deepEqual(readFileSync(ownedPath), original);
  // Fixture cleanup only. Copy's actual UI undo was independently exercised above.
  assert.equal(
    await js(
      `(async()=>{const r=await window.aiGameStudio.workspace.changeSets.rollback(${JSON.stringify(copyChangeId)});return r.ok})()`,
    ),
    true,
  );
  await waitImportRevision(beforeRename);
  assert.equal(await js(`${treeRows}.length`), 1);
  const setRed = async (value: string) =>
    js(
      `(()=>{const e=document.querySelector('[aria-label="导入底色 R"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
  await wait(
    `!!document.querySelector('[aria-label="导入底色 R"]:not(:disabled)')`,
  );
  await setRed('2');
  await js(`document.querySelector('[aria-label="预览材质底色修改"]').click()`);
  await wait(
    `document.querySelector('[aria-label="导入材质底色编辑"] [role="alert"]')?.textContent.includes('0 到 1')`,
  );
  assert.deepEqual(
    readFileSync(join(root, descriptor.descriptorPath)),
    beforeRename,
  );
  await setRed('0');
  await js(`document.querySelector('[aria-label="预览材质底色修改"]').click()`);
  await wait(
    `!!document.querySelector('[aria-label="确认材质底色修改"]:not(:disabled)')`,
  );
  assert.deepEqual(
    readFileSync(join(root, descriptor.descriptorPath)),
    beforeRename,
  );
  await js(`document.querySelector('[aria-label="确认材质底色修改"]').click()`);
  await wait(
    `document.querySelector('[aria-label="导入底色 R"]')?.value==='0' && !!document.querySelector('[aria-label="撤销材质底色修改"]:not(:disabled)')`,
  );
  await waitImportRevision(readFileSync(join(root, descriptor.descriptorPath)));
  await js(
    'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',
  );
  const colored = (await window.webContents.capturePage(frameRect)).toBitmap();
  let remainingRed = 0,
    remainingGreen = 0;
  for (let offset = 0; offset < colored.length; offset += 4) {
    if (
      colored[offset + 2] > 80 &&
      colored[offset + 2] > colored[offset + 1] * 1.5
    )
      remainingRed++;
    if (
      colored[offset + 1] > 80 &&
      colored[offset + 1] > colored[offset + 2] * 1.5
    )
      remainingGreen++;
  }
  assert(
    remainingRed < 10 && remainingGreen > 100,
    JSON.stringify({ remainingRed, remainingGreen }),
  );
  const colorUi = await js(
    `(()=>{const e=document.querySelector('[aria-label="导入底色 R"]'),p=document.querySelector('.model-inspector'),s=getComputedStyle(e);e.scrollIntoView({behavior:'instant',block:'center'});return {font:parseFloat(s.fontSize),appearance:s.appearance,overflow:p.scrollWidth>p.clientWidth}})()`,
  );
  assert.deepEqual(colorUi, { font: 10, appearance: 'none', overflow: false });
  writeFileSync(
    join(evidence, 'import-material-color.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await js(`document.querySelector('[aria-label="撤销材质底色修改"]').click()`);
  await waitImportRevision(beforeRename);
  assert.deepEqual(
    readFileSync(join(root, descriptor.descriptorPath)),
    beforeRename,
  );
  assert.deepEqual(readFileSync(ownedPath), original);
  await wait(
    `!!document.querySelector('[aria-label="导入材质贴图"] option[value="asset:import-blue"]')`,
  );
  const chooseTexture = async (value: string) =>
    js(
      `(()=>{const e=document.querySelector('[aria-label="导入材质贴图"]');e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
  await chooseTexture('asset:import-blue');
  await js(`document.querySelector('[aria-label="预览材质贴图修改"]').click()`);
  await wait(
    `!!document.querySelector('[aria-label="确认材质贴图修改"]:not(:disabled)')`,
  );
  assert.deepEqual(
    readFileSync(join(root, descriptor.descriptorPath)),
    beforeRename,
  );
  await js(`document.querySelector('[aria-label="取消材质贴图修改"]').click()`);
  await wait(
    `!!document.querySelector('[aria-label="预览材质贴图修改"]:not(:disabled)')`,
  );
  assert.deepEqual(
    readFileSync(join(root, descriptor.descriptorPath)),
    beforeRename,
  );
  await js(`document.querySelector('[aria-label="预览材质贴图修改"]').click()`);
  await wait(
    `!!document.querySelector('[aria-label="确认材质贴图修改"]:not(:disabled)')`,
  );
  await js(`document.querySelector('[aria-label="确认材质贴图修改"]').click()`);
  await wait(
    `document.querySelector('[data-import-image-hash]')?.dataset.importImageHash===${JSON.stringify(blueHash)} && document.querySelector('.model-editor')?.dataset.modelStatus==='ready'`,
  );
  await js(
    'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',
  );
  const textureUi = await js(
    `(()=>{const e=document.querySelector('[aria-label="导入材质贴图"]'),p=document.querySelector('.model-inspector'),s=getComputedStyle(e);e.scrollIntoView({behavior:'instant',block:'center'});return {font:parseFloat(s.fontSize),appearance:s.appearance,overflow:p.scrollWidth>p.clientWidth}})()`,
  );
  assert.deepEqual(textureUi, {
    font: 10,
    appearance: 'none',
    overflow: false,
  });
  const blueBitmap = (
    await window.webContents.capturePage(frameRect)
  ).toBitmap();
  let bluePixels = 0;
  for (let offset = 0; offset < blueBitmap.length; offset += 4)
    if (
      blueBitmap[offset] > 80 &&
      blueBitmap[offset] > blueBitmap[offset + 1] * 1.5 &&
      blueBitmap[offset] > blueBitmap[offset + 2] * 1.5
    )
      bluePixels++;
  assert(
    bluePixels > 100,
    `Expected visible blue replacement texture: ${bluePixels}`,
  );
  writeFileSync(
    join(evidence, 'import-material-texture.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await js(`document.querySelector('[aria-label="撤销材质贴图修改"]').click()`);
  await waitImportRevision(beforeRename);
  await chooseTexture('remove');
  await js(`document.querySelector('[aria-label="预览材质贴图修改"]').click()`);
  await wait(
    `!!document.querySelector('[aria-label="确认材质贴图修改"]:not(:disabled)')`,
  );
  await js(`document.querySelector('[aria-label="确认材质贴图修改"]').click()`);
  await wait(
    `document.querySelector('[data-import-image-hash]')?.dataset.importImageHash==='none' && document.querySelector('.model-editor')?.dataset.modelStatus==='ready'`,
  );
  await js(`document.querySelector('[aria-label="撤销材质贴图修改"]').click()`);
  await waitImportRevision(beforeRename);
  assert.deepEqual(
    readFileSync(join(root, descriptor.descriptorPath)),
    beforeRename,
  );
  assert.deepEqual(readFileSync(ownedPath), original);
  try {
    writeFileSync(ownedPath, Buffer.from('corrupt imported source fixture'));
    await js(
      `[...document.querySelectorAll('.model-editor-toolbar button')].find(button=>button.textContent==='重试').click()`,
    );
    await wait(
      `document.querySelector('.model-editor')?.dataset.modelStatus==='failed'`,
    );
    assert(
      await js(
        `document.querySelector('.model-preview-notice').textContent.includes('旧预览')`,
      ),
    );
    assert.equal(await js('window.__p36GpuFixture.textures.size'), 2);
    writeFileSync(
      join(evidence, 'import-viewport-error.png'),
      (await window.webContents.capturePage()).toPNG(),
    );
  } finally {
    writeFileSync(ownedPath, original);
  }
  assert.deepEqual(readFileSync(ownedPath), original);
  // File watching can start a request while corruption is being restored.
  // Await the actual control state; .click() on a disabled button does nothing.
  await wait(
    `[...document.querySelectorAll('.model-editor-toolbar button')].find(button=>button.textContent==='重试')?.disabled === false`,
  );
  await js(
    `[...document.querySelectorAll('.model-editor-toolbar button')].find(button=>button.textContent==='重试').click()`,
  );
  await wait(
    `document.querySelector('.model-editor')?.dataset.modelStatus==='ready'`,
  );
  await js(`document.querySelector('[aria-label="导入模型"]').click()`);
  await wait(`!!document.querySelector('.model-import-dialog[open]')`);
  const settingsUi = await js(
    `(()=>{const names=['缺少法线时','OBJ 单位','OBJ 向上轴','材质兼容性'];return names.map(name=>{const e=document.querySelector('[aria-label="'+name+'"]');if(!e)return null;const s=getComputedStyle(e);return {font:parseFloat(s.fontSize),appearance:s.appearance,value:e.value}})})()`,
  );
  assert.equal(settingsUi.length, 4);
  for (const control of settingsUi) {
    assert(control);
    assert.equal(control.font, 10);
    assert.equal(control.appearance, 'none');
  }
  assert.equal(settingsUi[0].value, 'reject');
  assert.equal(settingsUi[1].value, '');
  assert.equal(settingsUi[2].value, '');
  assert.equal(settingsUi[3].value, 'strict');
  await js(`(()=>{
    const select=document.querySelector('[aria-label="导入模型文件"]');
    select.value='incoming/ipc.glb';select.dispatchEvent(new Event('change',{bubbles:true}));
    const license=document.querySelector('[aria-label="模型来源与许可"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(license,'test-generated');
    license.dispatchEvent(new Event('input',{bubbles:true}));
  })()`);
  await js(`document.querySelector('[aria-label="检查导入模型"]').click()`);
  await wait(
    `document.querySelector('.model-import-dialog .model-editor')?.dataset.modelStatus==='ready'`,
  );
  const importDialogUi = await js(
    `(()=>{const d=document.querySelector('.model-import-dialog'),c=d.querySelector('canvas'),r=c.getBoundingClientRect(),s=getComputedStyle(d.querySelector('select'));return {font:parseFloat(s.fontSize),appearance:s.appearance,width:r.width,height:r.height,overflow:d.scrollWidth>d.clientWidth,kind:d.querySelector('.model-editor').dataset.modelKind,importId:d.dataset.importId}})()`,
  );
  assert.equal(importDialogUi.font, 10);
  assert.equal(importDialogUi.appearance, 'none');
  assert.equal(importDialogUi.overflow, false);
  assert.equal(importDialogUi.kind, 'inspection');
  assert(importDialogUi.width >= 250 && importDialogUi.height >= 120);
  const importedPath = `models/imports/${createHash('sha256').update(importDialogUi.importId).digest('hex')}/model.import.json`;
  const hasImported = () =>
    js(
      `(async()=>{const r=await window.aiGameStudio.workspace.snapshot();return r.ok&&r.value.files.some(f=>f.path===${JSON.stringify(importedPath)})})()`,
    );
  assert.equal(await hasImported(), false);
  writeFileSync(
    join(evidence, 'import-dialog.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await js(`document.querySelector('[aria-label="预览模型导入变更"]').click()`);
  await wait(
    `!!document.querySelector('[aria-label="确认导入模型"]:not(:disabled)')`,
  );
  assert.equal(await hasImported(), false);
  await js(`document.querySelector('[aria-label="确认导入模型"]').click()`);
  await wait(
    `!!document.querySelector('[aria-label="撤销本次模型导入"]:not(:disabled)')`,
  );
  assert.equal(await hasImported(), true);
  await js(`document.querySelector('[aria-label="撤销本次模型导入"]').click()`);
  await wait(
    `!!document.querySelector('[aria-label="预览模型导入变更"]:not(:disabled)')`,
  );
  assert.equal(await hasImported(), false);
  await js(`document.querySelector('[aria-label="关闭模型导入"]').click()`);
  await wait(`!document.querySelector('.model-import-dialog')`);
  const externalFile = join(evidence, 'external-fixture.gltf');
  const externalDocument = JSON.parse(JSON.stringify(parsed.document));
  externalDocument.materials[0].pbrMetallicRoughness.metallicFactor = 0.8;
  externalDocument.buffers[0].uri = 'external-fixture.bin';
  writeFileSync(externalFile, JSON.stringify(externalDocument));
  const externalBinary = join(evidence, 'external-fixture.bin');
  writeFileSync(
    externalBinary,
    parsed.binary!.subarray(0, externalDocument.buffers[0].byteLength),
  );
  const originalChooser = Object.getOwnPropertyDescriptor(
    dialog,
    'showOpenDialog',
  )!;
  let chooserCancelled = true;
  let chooserCalls = 0;
  let externalDialogUi;
  try {
    dialog.showOpenDialog = async () => {
      chooserCalls++;
      return {
        canceled: chooserCancelled,
        filePaths: chooserCancelled ? [] : [externalFile],
      };
    };
    await js(`document.querySelector('[aria-label="导入模型"]').click()`);
    await wait(`!!document.querySelector('.model-import-dialog[open]')`);
    await js(`document.querySelector('[aria-label="选择外部模型"]').click()`);
    await wait(
      `!document.querySelector('[aria-label="选择外部模型"]').disabled`,
    );
    assert.equal(chooserCalls, 1);
    assert.equal(
      await js(
        `!!document.querySelector('.model-import-dialog .model-editor')`,
      ),
      false,
    );
    chooserCancelled = false;
    await js(`document.querySelector('[aria-label="选择外部模型"]').click()`);
    await wait(
      `document.querySelector('[data-import-status="blocked"]') && !document.querySelector('[aria-label="选择外部模型"]').disabled`,
    );
    assert.equal(
      await js(
        `!!document.querySelector('.model-import-dialog .model-editor')`,
      ),
      false,
    );
    assert.equal(
      await js(
        `document.querySelector('[aria-label="预览模型导入变更"]').disabled`,
      ),
      true,
    );
    await js(
      `(()=>{const e=document.querySelector('[aria-label="材质兼容性"]');e.value='base-color-only';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
    await wait(`!document.querySelector('[data-import-status]')`);
    await js(`document.querySelector('[aria-label="选择外部模型"]').click()`);
    await wait(
      `document.querySelector('.model-import-dialog .model-editor')?.dataset.modelStatus==='ready'`,
    );
    assert.equal(chooserCalls, 3);
    assert.equal(
      await js(
        `document.querySelector('.model-import-dialog').textContent.includes('已简化 · 请核对外观损失')`,
      ),
      true,
    );
    assert.equal(
      await js(
        `document.querySelector('.model-import-dialog').textContent.includes('已明确简化：METALLIC_ROUGHNESS')`,
      ),
      true,
    );
    externalDialogUi = await js(
      `(()=>{const d=document.querySelector('.model-import-dialog'),b=d.querySelector('[aria-label="选择外部模型"]'),s=getComputedStyle(b);return {font:parseFloat(s.fontSize),appearance:s.appearance,height:b.getBoundingClientRect().height,overflow:d.scrollWidth>d.clientWidth,importId:d.dataset.importId,staged:d.textContent.includes('外部模型已暂存')}})()`,
    );
    assert.equal(externalDialogUi.font, 10);
    assert.equal(externalDialogUi.appearance, 'none');
    assert(externalDialogUi.height >= 28);
    assert.equal(externalDialogUi.overflow, false);
    assert.equal(externalDialogUi.staged, true);
    unlinkSync(externalFile);
    unlinkSync(externalBinary);
    const externalDescriptor = `models/imports/${createHash('sha256').update(externalDialogUi.importId).digest('hex')}/model.import.json`;
    const hasExternal = () =>
      js(
        `(async()=>{const r=await window.aiGameStudio.workspace.snapshot();return r.ok&&r.value.files.some(f=>f.path===${JSON.stringify(externalDescriptor)})})()`,
      );
    assert.equal(await hasExternal(), false);
    await js(
      `(()=>{const e=document.querySelector('[aria-label="模型来源与许可"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'test-generated');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
    writeFileSync(
      join(evidence, 'external-import-dialog.png'),
      (await window.webContents.capturePage()).toPNG(),
    );
    await js(
      `document.querySelector('[aria-label="预览模型导入变更"]').click()`,
    );
    await wait(
      `!!document.querySelector('[aria-label="确认导入模型"]:not(:disabled)')`,
    );
    assert.equal(await hasExternal(), false);
    await js(`document.querySelector('[aria-label="确认导入模型"]').click()`);
    await wait(
      `!!document.querySelector('[aria-label="撤销本次模型导入"]:not(:disabled)')`,
    );
    assert.equal(await hasExternal(), true);
    const savedConversion = JSON.parse(
      readFileSync(join(root, externalDescriptor), 'utf8'),
    );
    assert.equal(savedConversion.settings.materialPolicy, 'base-color-only');
    assert.equal(
      savedConversion.compatibilityReport.compatibility,
      'converted_with_warnings',
    );
    await js(
      `document.querySelector('[aria-label="撤销本次模型导入"]').click()`,
    );
    await wait(
      `!!document.querySelector('[aria-label="预览模型导入变更"]:not(:disabled)')`,
    );
    assert.equal(await hasExternal(), false);
    await js(`document.querySelector('[aria-label="关闭模型导入"]').click()`);
    await wait(`!document.querySelector('.model-import-dialog')`);
  } finally {
    Object.defineProperty(dialog, 'showOpenDialog', originalChooser);
  }
  return {
    importedNameEdit: {
      ...editUi,
      previewNoWrites: true,
      applied: true,
      exactUndo: true,
    },
    importedTransformEdit: {
      ...transformUi,
      compactXYZ: true,
      previewNoWrites: true,
      appliedTranslation: 2,
      originalSourceUnchanged: true,
      exactUndo: true,
    },
    importedStructureEdit: {
      ...structureUi,
      previewNoWrites: true,
      cancelNoWrites: true,
      copyAndUiUndo: true,
      multiSelectionGroupAndUiUndo: true,
      deleteAndUiUndo: true,
      originalSourceUnchanged: true,
    },
    importedColorEdit: {
      ...colorUi,
      remainingRed,
      remainingGreen,
      invalidRangeRejected: true,
      previewNoWrites: true,
      exactUndo: true,
      originalSourceUnchanged: true,
    },
    importedResourcePublicationUi: {
      ...publicationUi,
      checked: true,
      proposed: true,
      applied: true,
      undone: true,
    },
    externalFileImportDialog: {
      ...externalDialogUi,
      chooserStubbed: true,
      actualWorkerAndIpc: true,
      originalRemovedBeforeProposal: true,
      applyAndUndo: true,
      strictBlocksThenExplicitConversion: true,
      conversionPolicyPersisted: true,
    },
    projectFileImportDialog: {
      ...importDialogUi,
      previewNoWrites: true,
      changeSetApply: true,
      undoRemovesDescriptor: true,
    },
    preimportInspectionIpc: true,
    electronHost: true,
    requestProgress: true,
    binaryImageParity: true,
    staleRejected: true,
    cancelled: true,
    viewportConnected: true,
    ui,
    gpuMaterial,
    texturePixels: { red, green },
    corruptSnapshotKeepsLastFrameAndRecovers: true,
  };
}
