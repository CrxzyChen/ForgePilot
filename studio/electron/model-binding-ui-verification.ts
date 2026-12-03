import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';

/** Developer-assisted UI verification, not an independent Copilot or Player result. */
export async function verifyModelBindingUi(
  window: BrowserWindow,
  evidence: string,
) {
  const js = (code: string) => window.webContents.executeJavaScript(code);
  const wait = async (expression: string) => {
    const deadline = Date.now() + 20000;
    while (!(await js(expression))) {
      assert(Date.now() < deadline, expression);
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
  };
  const before = await js(`(async () => {
    const api=window.aiGameStudio.workspace;
    const unwrap=r=>{if(!r.ok)throw Error(r.error.message);return r.value};
    const execute=async(c,i)=>unwrap(await api.execute(c,i));
    const path='models/binding-ui.model.json',resourceId='asset:binding-ui',scene='scenes/binding-ui.scene.json';
    const recipe=JSON.parse(unwrap(await api.readText('models/preview.model.json')).source);
    recipe.modelId='model:binding-ui';recipe.name='Binding UI';
    await execute('model.create',{path,expectedSourceHash:null,recipe});
    const state=(await execute('model.resource.query',{path,resourceId})).data;
    await execute('model.resource.publish',{path,resourceId,expectedSourceHash:state.sourceHash,expectedManifestHash:state.manifestHash,expectedArtifactHash:state.artifactHash});
    await execute('scene.create',{path:scene,name:'Binding UI',space:'3d'});
    await execute('scene.object.create',{scene,id:'test:binding-ui',name:'Binding target'});
    await execute('scene.component.add',{scene,objectId:'test:binding-ui',type:'render:mesh3d',data:{}});
    await execute('scene.component.add',{scene,objectId:'test:binding-ui',type:'physics:collider3d',data:{size:{x:2,y:3,z:4},isTrigger:true}});
    return unwrap(await api.readText(scene));
  })()`);
  await wait(
    `!!document.querySelector('.tree-row[title^="scenes/binding-ui.scene.json"]')`,
  );
  await js(
    `document.querySelector('.tree-row[title^="scenes/binding-ui.scene.json"]').click()`,
  );
  await wait(
    `Array.from(document.querySelectorAll('.outline-object-select')).some(b=>b.textContent.includes('Binding target'))`,
  );
  await js(
    `Array.from(document.querySelectorAll('.outline-object-select')).find(b=>b.textContent.includes('Binding target')).click()`,
  );
  await wait(`!!document.querySelector('[aria-label="选择模型资源绑定"]')`);
  await js(`document.querySelector('[aria-label="选择模型资源绑定"]').click()`);
  await wait(`!!document.querySelector('[aria-label="选择已发布模型"]')`);
  await js(
    `(() => {const s=document.querySelector('[aria-label="选择已发布模型"]');s.value='asset:binding-ui';s.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  assert.equal(
    await js(`document.querySelector('[aria-label="预览模型绑定"]').disabled`),
    true,
  );
  await js(`document.querySelector('[aria-label="检查模型资源"]').click()`);
  await wait(
    `document.querySelector('[data-model-resource-status]')?.dataset.modelResourceStatus==='ready'`,
  );
  await wait(
    `document.querySelector('[data-model-reference-count]')?.dataset.modelReferenceCount === '0'`,
  );
  const snapshot = await js(`window.aiGameStudio.workspace.snapshot()`);
  const warningPath = join(
    snapshot.value.root,
    'scenes',
    'reference-warning.scene.json',
  );
  writeFileSync(warningPath, '{');
  await wait(
    `document.querySelector('[aria-label="检查模型资源"]')?.disabled === false`,
  );
  await js(`document.querySelector('[aria-label="检查模型资源"]').click()`);
  await wait(
    `document.querySelector('[data-model-references-complete]')?.dataset.modelReferencesComplete === 'false'`,
  );
  assert.equal(
    await js(`document.querySelector('[aria-label="预览模型绑定"]').disabled`),
    true,
  );
  assert(
    await js(
      `document.querySelector('[aria-label="模型资源引用"]')?.textContent.includes('reference-warning.scene.json')`,
    ),
  );
  writeFileSync(
    warningPath,
    JSON.stringify({
      schemaVersion: '2.0.0-alpha.1',
      id: 'scene:reference-warning',
      name: 'Repaired reference fixture',
      space: '3d',
      objects: [],
    }),
  );
  await wait(
    `document.querySelector('[aria-label="检查模型资源"]')?.disabled === false`,
  );
  await js(`document.querySelector('[aria-label="检查模型资源"]').click()`);
  await wait(
    `document.querySelector('[data-model-references-complete]')?.dataset.modelReferencesComplete === 'true'`,
  );
  await wait(
    `document.querySelector('[aria-label="预览模型绑定"]')?.disabled === false`,
  );
  await js(`document.querySelector('[aria-label="预览模型绑定"]').click()`);
  await wait(`!!document.querySelector('[aria-label="确认绑定模型资源"]')`);
  const unchanged = await js(
    `window.aiGameStudio.workspace.readText('scenes/binding-ui.scene.json')`,
  );
  assert.equal(
    unchanged.value.source,
    before.source,
    'Preview does not apply the binding.',
  );
  const geometry = await js(`(() => {
    const d=document.querySelector('.model-resource-dialog'), s=d.querySelector('select'), b=d.querySelector('[aria-label="确认绑定模型资源"]');
    b.focus();const r=d.getBoundingClientRect();
    return {font:parseFloat(getComputedStyle(s).fontSize),appearance:getComputedStyle(s).appearance,
      buttonHeight:b.getBoundingClientRect().height,focused:document.activeElement===b,
      overflow:d.scrollWidth>d.clientWidth+1,visible:r.top>=0&&r.bottom<=innerHeight,
      files:Array.from(d.querySelectorAll('[data-resource-file]')).map(e=>e.dataset.resourceFile)};
  })()`);
  assert.equal(geometry.font, 10);
  assert.equal(geometry.appearance, 'none');
  assert(geometry.buttonHeight >= 28);
  assert(
    geometry.focused && geometry.visible && !geometry.overflow,
    JSON.stringify(geometry),
  );
  assert.deepEqual(geometry.files, ['scenes/binding-ui.scene.json']);
  await js(
    `new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`,
  );
  writeFileSync(
    join(evidence, 'model-binding-preview.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await js(`document.querySelector('[aria-label="确认绑定模型资源"]').click()`);
  await wait(
    `document.querySelector('[aria-label="撤销本次模型绑定"]')?.disabled === false`,
  );
  const applied = await js(
    `window.aiGameStudio.workspace.readText('scenes/binding-ui.scene.json')`,
  );
  const expected = JSON.parse(before.source);
  expected.objects
    .find((o: { id: string }) => o.id === 'test:binding-ui')
    .components.find(
      (c: { type: string }) => c.type === 'render:mesh3d',
    ).data.mesh = 'asset:binding-ui';
  assert.deepEqual(JSON.parse(applied.value.source), expected);
  await wait(
    `document.querySelector('[data-model-reference-count]')?.dataset.modelReferenceCount === '1'`,
  );
  assert(
    await js(
      `document.querySelector('[data-model-reference-row]')?.textContent.includes('test:binding-ui')`,
    ),
  );
  await js(
    `document.querySelector('[data-model-reference-row]').scrollIntoView({block:'nearest'});new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`,
  );
  writeFileSync(
    join(evidence, 'model-binding-references.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await js(`document.querySelector('[aria-label="撤销本次模型绑定"]').click()`);
  await wait(`!!document.querySelector('[aria-label="预览模型绑定"]')`);
  const restored = await js(
    `window.aiGameStudio.workspace.readText('scenes/binding-ui.scene.json')`,
  );
  assert.equal(restored.value.source, before.source);
  await wait(
    `document.querySelector('[aria-label="关闭模型资源绑定"]')?.disabled === false`,
  );
  assert.equal(
    await js(
      `document.querySelector('[data-model-reference-count]')?.dataset.modelReferenceCount`,
    ),
    '0',
  );
  await js(`document.querySelector('[aria-label="关闭模型资源绑定"]').click()`);
  await wait(`!document.querySelector('.model-resource-dialog')`);
  return {
    geometry,
    previewBeforeApply: true,
    selectedMeshOnly: true,
    exactRollback: true,
    referenceCountsFollowBinding: true,
    incompleteScanBlocksPreviewAndRecovers: true,
    actualPlayerRendering: false,
  };
}
