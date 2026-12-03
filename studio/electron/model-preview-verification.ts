import { verifyAnimationWeightEditor } from './animation-weight-editor-verification.ts';
import { verifyAnimationMorphWorkbench } from './animation-morph-workbench-verification.ts';
import { verifyAnimationLodWorkbench } from './animation-lod-workbench-verification.ts';
import { verifyAnimationElbow } from './animation-elbow-verification.ts';
import { verifyAnimationConstraints } from './animation-constraint-verification.ts';
import { verifyAnimationRetargetEditor } from './animation-retarget-editor-verification.ts';
import { verifyAnimationSkeletonEditor } from './animation-skeleton-editor-verification.ts';
import { verifyAnimationLayerEditor } from './animation-layer-editor-verification.ts';
import { verifyAnimationMachineEditor } from './animation-machine-editor-verification.ts';
import { verifyAnimationTimelineWorkbench } from './animation-timeline-workbench-verification.ts';
import { verifyAnimationDemoWorkbench } from './animation-demo-workbench-verification.ts';
import { verifyAnimationControlWorkbench } from './animation-control-workbench-verification.ts';
import { verifyAnimationSocketWorkbench } from './animation-socket-workbench-verification.ts';
import { verifyAnimationLayerWorkbench } from './animation-layer-workbench-verification.ts';
import { verifyAnimationImportWorkbench } from './animation-import-workbench-verification.ts';
import { verifyAnimationMachineWorkbench } from './animation-machine-workbench-verification.ts';
import assert from 'node:assert/strict';
import { verifyAnimationWorkbench } from './animation-workbench-verification.ts';
import { verifyShadowWorkbench } from './shadow-workbench-verification.ts';
import { writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import { dialog, type MessageBoxSyncOptions } from 'electron';
import type { CodexProcessManager } from './codex-process-manager.ts';
import { verifyModelContext } from './model-context-verification.ts';
import { verifyModelKnowledgeUi } from './model-knowledge-ui-verification.ts';
import { verifyModelPerformance } from './model-performance-verification.ts';
import { verifyModelTable } from './model-table-verification.ts';
import { verifyModelPreviewRecovery } from './model-preview-recovery-verification.ts';
import { verifyModelGizmoPerformance } from './model-gizmo-performance-verification.ts';
import { verifyModelBoxPerformance } from './model-box-performance-verification.ts';
import { verifyModelResourceUi } from './model-resource-ui-verification.ts';
import { verifyModelBindingUi } from './model-binding-ui-verification.ts';
import { verifyModelResourceViewport } from './model-resource-viewport-verification.ts';
import { verifyModelTextureUi } from './model-texture-ui-verification.ts';
import { verifyImportedPreviewIpc } from './model-import-preview-verification.ts';
import { verifyExternalImportUi } from './model-external-import-verification.ts';
import { verifyControlMeshUi } from './model-control-ui-verification.ts';

/** Real Electron document/viewport probe on a disposable project, not independent acceptance. */
export async function verifyModelPreview(
  window: BrowserWindow,
  repository: string,
  codexManager: CodexProcessManager,
) {
  const evidenceParent = join(repository, 'artifacts');
  mkdirSync(evidenceParent, { recursive: true });
  const evidence = mkdtempSync(join(evidenceParent, 'p36-model-document-ui-'));
  window.webContents.setBackgroundThrottling(false);
  window.setBounds({ x: 80, y: 80, width: 960, height: 640 });
  if (process.env.AIGAME_STUDIO_P52_LOD_ONLY === '1')
    return verifyAnimationLodWorkbench(window, evidence);
  if (process.env.AIGAME_STUDIO_P51_MORPH_ONLY === '1')
    return verifyAnimationMorphWorkbench(window, evidence);
  window.show();
  window.focus();
  assert.equal(
    window.isFocusable(),
    false,
    'Automated windows cannot take OS focus',
  );
  assert.equal(
    window.isFocused(),
    false,
    'Showing/focusing a test must not activate it',
  );
  const js = (code: string) => window.webContents.executeJavaScript(code);
  const wait = async (expression: string) => {
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      if (await js(expression)) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    writeFileSync(
      join(evidence, 'model-failure.png'),
      (await window.webContents.capturePage()).toPNG(),
    );
    console.log(
      '[p36-timeout-state]',
      JSON.stringify(
        await js(
          '({toolbar:document.querySelector(".model-editor-toolbar")?.textContent,status:document.querySelector(".model-editor")?.dataset.modelStatus,error:document.querySelector(".model-gizmo-error")?.textContent,conflict:document.querySelector(".model-preview-conflict")?.textContent,events:window.__p36GizmoEvents})',
        ),
      ),
    );
    throw new Error(`P36 renderer condition timed out: ${expression}`);
  };
  await wait("!!document.querySelector('.ide-workspace')");
  if (process.env.AIGAME_STUDIO_P51_RETARGET_ONLY === '1')
    return verifyAnimationRetargetEditor(window, evidence);
  if (process.env.AIGAME_STUDIO_P51_CONSTRAINT_ONLY === '1')
    return verifyAnimationConstraints(window, evidence);
  if (process.env.AIGAME_STUDIO_P51_ELBOW_ONLY === '1')
    return verifyAnimationElbow(window, evidence);
  if (process.env.AIGAME_STUDIO_P51_WEIGHT_ONLY === '1')
    return verifyAnimationWeightEditor(window, evidence);
  if (process.env.AIGAME_STUDIO_P51_SKELETON_ONLY === '1')
    return verifyAnimationSkeletonEditor(window, evidence);
  if (process.env.AIGAME_STUDIO_P50_LAYER_ONLY === '1') {
    await verifyAnimationLayerEditor(window, evidence);
    return;
  }
  if (process.env.AIGAME_STUDIO_P50_MACHINE_ONLY === '1') {
    await verifyAnimationMachineEditor(window, evidence);
    return;
  }
  if (process.env.AIGAME_STUDIO_P50_TIMELINE_ONLY === '1') {
    await verifyAnimationTimelineWorkbench(window, evidence);
    return;
  }
  if (process.env.AIGAME_STUDIO_P49_DEMO_ONLY === '1') {
    await verifyAnimationDemoWorkbench(window, evidence);
    return;
  }
  if (process.env.AIGAME_STUDIO_P49_CONTROL_ONLY === '1') {
    await verifyAnimationControlWorkbench(window, evidence);
    return;
  }
  if (process.env.AIGAME_STUDIO_P49_SOCKET_ONLY === '1') {
    await verifyAnimationSocketWorkbench(window, evidence);
    return;
  }
  if (process.env.AIGAME_STUDIO_P49_LAYER_ONLY === '1') {
    await verifyAnimationLayerWorkbench(window, evidence);
    return;
  }
  if (process.env.AIGAME_STUDIO_P49_MACHINE_ONLY === '1') {
    await verifyAnimationMachineWorkbench(window, evidence);
    return;
  }
  if (process.env.AIGAME_STUDIO_P48_IMPORT_ONLY === '1') {
    await verifyAnimationImportWorkbench(window, evidence);
    return;
  }
  if (process.env.AIGAME_STUDIO_P47_ANIMATION_ONLY === '1') {
    await verifyAnimationWorkbench(window, evidence);
    return;
  }
  if (process.env.AIGAME_STUDIO_P44_SHADOW_ONLY === '1') {
    const result = await verifyShadowWorkbench(window, evidence, js, wait);
    console.log(
      `[p44-shadow-workbench] ${JSON.stringify({ evidence, ...result, result: 'passed' })}`,
    );
    return;
  }
  if (process.env.AIGAME_STUDIO_P42_CONTROL_ONLY === '1') {
    const result = await verifyControlMeshUi(window, evidence, js, wait);
    console.log(
      `[p42-client] ${JSON.stringify({ evidence, ...result, result: 'passed' })}`,
    );
    return;
  }
  if (process.env.AIGAME_STUDIO_P38_KNOWLEDGE_ONLY === '1') {
    const result = await verifyModelKnowledgeUi(window, evidence);
    console.log(
      `[p38-knowledge-ui] ${JSON.stringify({ evidence, ...result, result: 'passed' })}`,
    );
    return;
  }
  const externalFormat = process.env.AIGAME_STUDIO_P37_EXTERNAL_FORMAT;
  if (externalFormat) {
    assert(
      externalFormat === 'glb' ||
        externalFormat === 'gltf' ||
        externalFormat === 'obj',
    );
    const result = await verifyExternalImportUi({
      window,
      repository,
      evidence,
      format: externalFormat,
      verifyContext: (path) =>
        verifyModelContext(window, codexManager, { path }),
      js,
      wait,
    });
    console.log(
      `[p37-external-ui] ${JSON.stringify({ evidence, ...result, result: 'passed' })}`,
    );
    return;
  }
  if (process.env.AIGAME_STUDIO_P37_VIEWPORT_ONLY === '1') {
    await verifyModelBindingUi(window, evidence);
    const viewport = await verifyModelResourceViewport(
      window,
      evidence,
      repository,
    );
    console.log(
      `[p37-resource-viewport-only] ${JSON.stringify({ evidence, viewport, fullP36: false, result: 'passed' })}`,
    );
    return;
  }
  await js(`(() => {
    const live = { buffers: new Set(), programs: new Set(), textures: new Set() };
    window.__p36GpuFixture = live;
    for (const [kind, create, remove] of [['buffers', 'createBuffer', 'deleteBuffer'], ['programs', 'createProgram', 'deleteProgram'], ['textures','createTexture','deleteTexture']]) {
      const originalCreate = WebGL2RenderingContext.prototype[create];
      const originalRemove = WebGL2RenderingContext.prototype[remove];
      WebGL2RenderingContext.prototype[create] = function(...args) { const value = originalCreate.apply(this, args); if (value) live[kind].add(value); return value; };
      WebGL2RenderingContext.prototype[remove] = function(value) { live[kind].delete(value); return originalRemove.call(this, value); };
    }
  })()`);
  const reimportOnly = process.env.AIGAME_STUDIO_P37_REIMPORT_ONLY === '1';
  const importOnly = process.env.AIGAME_STUDIO_P37_IMPORT_ONLY === '1';
  if (reimportOnly || importOnly) {
    await verifyModelTextureUi(window, evidence);
    const reimport = await verifyImportedPreviewIpc(
      window,
      repository,
      evidence,
      reimportOnly,
    );
    console.log(
      `[${importOnly ? 'p37-import-only' : 'p37-reimport-only'}] ${JSON.stringify({ evidence, reimport, fullP36: false, result: 'passed' })}`,
    );
    return;
  }
  await wait(
    '!!document.querySelector(\'.tree-row[title^="models/preview.model.json"]\')',
  );
  await js(
    'document.querySelector(\'.tree-row[title^="models/preview.model.json"]\').click()',
  );
  await wait(
    "document.querySelector('.model-editor')?.dataset.modelStatus === 'ready'",
  );
  assert.equal(
    await js("document.querySelector('.model-editor').dataset.modelTriangles"),
    '20',
  );
  const geometry = await js(`(() => {
    const canvas = document.querySelector('.model-preview-stage canvas');
    const bounds = canvas.getBoundingClientRect();
    const button = document.querySelector('.model-editor-toolbar button');
    const style = getComputedStyle(button);
    return { width: bounds.width, height: bounds.height, x: bounds.x, y: bounds.y,
      font: parseFloat(style.fontSize), appearance: style.appearance,
      overflow: document.documentElement.scrollWidth > innerWidth,
      background: getComputedStyle(document.querySelector('.model-editor')).backgroundColor };
  })()`);
  assert(geometry.width >= 250 && geometry.height > 150);
  assert(geometry.font <= 10);
  assert.equal(geometry.appearance, 'none');
  assert.equal(geometry.overflow, false);
  await wait(
    "document.querySelector('.model-dimensions')?.textContent.includes('2 × 0.5 × 1 米')",
  );
  for (const axis of ['X', 'Y', 'Z']) {
    await js(
      `document.querySelector('[aria-label="沿 ${axis} 轴观察"]').click()`,
    );
    await wait(
      `document.querySelector('[aria-label="沿 ${axis} 轴观察"]')?.getAttribute('aria-pressed') === 'true'`,
    );
    assert.equal(
      await js(
        "document.querySelector('.model-editor-toolbar').textContent.includes('源文件已保存')",
      ),
      true,
    );
  }
  const axisStyle = await js(
    "(() => {const button=document.querySelector('.model-axis-navigation button');const s=getComputedStyle(button);const b=button.getBoundingClientRect();const canvas=document.querySelector('.model-preview-stage canvas').getBoundingClientRect();return {font:parseFloat(s.fontSize),appearance:s.appearance,width:b.width,height:b.height,inside:b.x>=canvas.x&&b.right<=canvas.right&&b.y>=canvas.y&&b.bottom<=canvas.bottom};})()",
  );
  assert.equal(axisStyle.font, 10);
  assert.equal(axisStyle.appearance, 'none');
  assert.ok(
    axisStyle.width >= 28 && axisStyle.height >= 28 && axisStyle.inside,
  );
  writeFileSync(
    join(evidence, 'model-axis-dimensions.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await js(
    "[...document.querySelectorAll('.model-editor-toolbar button')].find(b=>b.textContent==='全部').click()",
  );
  await js(
    'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',
  );
  const before = await window.webContents.capturePage();
  const crop = {
    x: Math.round(geometry.x + 10),
    y: Math.round(geometry.y + 10),
    width: Math.floor(geometry.width - 20),
    height: Math.floor(geometry.height - 20),
  };
  const meshBefore = await window.webContents.capturePage(crop);
  writeFileSync(join(evidence, 'model-before.png'), before.toPNG());
  // Scan native clicks across the small projected L, then verify blank/Escape clear.
  // This exercises the actual canvas handler, never mutates renderer selection directly.
  const click = async (px: number, py: number) => {
    for (const type of ['mouseDown', 'mouseUp'] as const)
      window.webContents.sendInputEvent({
        type,
        x: Math.round(px),
        y: Math.round(py),
        button: 'left',
        clickCount: 1,
      });
    await js(
      'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
    );
  };
  let hit = false;
  for (let row = 3; row <= 7 && !hit; row++) {
    for (let column = 3; column <= 7 && !hit; column++) {
      await click(
        geometry.x + (geometry.width * column) / 10,
        geometry.y + (geometry.height * row) / 10,
      );
      hit = await js(
        '!!document.querySelector(\'[aria-label="模型部件树"] [aria-selected="true"]\')',
      );
    }
  }
  assert(hit, 'Native triangle click must select the actual L mesh.');
  window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
  window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
  await wait(
    '!document.querySelector(\'[aria-label="模型部件树"] [aria-selected="true"]\')',
  );
  await js('document.querySelector(\'[data-model-part="part:box"]\').click()');
  await click(geometry.x + 5, geometry.y + 5);
  await wait(
    '!document.querySelector(\'[aria-label="模型部件树"] [aria-selected="true"]\')',
  );
  assert(
    await js(
      "document.querySelector('.model-editor-toolbar').textContent.includes('源文件已保存')",
    ),
  );
  // Real native pointer events, not simulated command-side camera mutation.
  const x = Math.round(geometry.x + geometry.width / 2),
    y = Math.round(geometry.y + geometry.height / 2);
  window.webContents.sendInputEvent({
    type: 'mouseDown',
    x,
    y,
    button: 'left',
    clickCount: 1,
  });
  window.webContents.sendInputEvent({
    type: 'mouseMove',
    x: x + 70,
    y: y + 25,
    movementX: 70,
    movementY: 25,
  });
  window.webContents.sendInputEvent({
    type: 'mouseUp',
    x: x + 70,
    y: y + 25,
    button: 'left',
    clickCount: 1,
  });
  await js(
    'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
  );
  const after = await window.webContents.capturePage();
  writeFileSync(join(evidence, 'model-orbit.png'), after.toPNG());
  const meshAfter = await window.webContents.capturePage(crop);
  assert.notDeepEqual(
    meshBefore.toPNG(),
    meshAfter.toPNG(),
    'Orbit must change the rendered frame.',
  );
  assert.equal(
    await js(
      '!!document.querySelector(\'[aria-label="模型部件树"] [aria-selected="true"]\')',
    ),
    false,
    'Orbit must not select a part.',
  );
  assert.equal(await js('devicePixelRatio'), 1.5);
  const panBefore = await window.webContents.capturePage(crop);
  const navigationX = Math.round(geometry.x + geometry.width / 2);
  const navigationY = Math.round(geometry.y + geometry.height / 2);
  window.webContents.sendInputEvent({
    type: 'mouseDown',
    button: 'right',
    clickCount: 1,
    x: navigationX,
    y: navigationY,
  });
  window.webContents.sendInputEvent({
    type: 'mouseMove',
    button: 'right',
    modifiers: ['rightbuttondown'],
    x: navigationX + 24,
    y: navigationY + 12,
  });
  window.webContents.sendInputEvent({
    type: 'mouseUp',
    button: 'right',
    clickCount: 1,
    x: navigationX + 24,
    y: navigationY + 12,
  });
  await js(
    'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',
  );
  const panAfter = await window.webContents.capturePage(crop);
  assert.notDeepEqual(
    panAfter.toPNG(),
    panBefore.toPNG(),
    'Native right-drag must pan the mesh',
  );
  window.webContents.sendInputEvent({
    type: 'mouseWheel',
    x: navigationX,
    y: navigationY,
    deltaX: 0,
    deltaY: 120,
  });
  await js(
    'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',
  );
  const zoomAfter = await window.webContents.capturePage(crop);
  assert.notDeepEqual(
    zoomAfter.toPNG(),
    panAfter.toPNG(),
    'Native wheel must zoom the mesh',
  );
  assert.equal(
    await js(
      `document.querySelector('.model-editor-toolbar').textContent.includes('源文件已保存')`,
    ),
    true,
  );
  await js(
    `[...document.querySelectorAll('.model-editor-toolbar button')].find(b=>b.textContent==='全部').click()`,
  );
  await js(
    'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',
  );
  for (const width of [1280, 960]) {
    window.setBounds({ width, height: 640 });
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(
      await js('document.documentElement.scrollWidth > innerWidth'),
      false,
    );
    assert(
      await js(
        "document.querySelector('.model-preview-stage canvas').getBoundingClientRect().width >= 250",
      ),
    );
  }
  await js(
    "[...document.querySelectorAll('.model-editor-toolbar button')].find(b => b.textContent === '源文件').click()",
  );
  await wait(
    '!!document.querySelector(\'.monaco-source-editor[data-source-ready="true"]\')',
  );
  assert.deepEqual(
    await js(
      '({ buffers: window.__p36GpuFixture.buffers.size, programs: window.__p36GpuFixture.programs.size, textures: window.__p36GpuFixture.textures.size })',
    ),
    { buffers: 0, programs: 0, textures: 0 },
  );
  await js("document.querySelector('.monaco-source-editor textarea').focus()");
  window.webContents.sendInputEvent({
    type: 'keyDown',
    keyCode: 'End',
    modifiers: ['control'],
  });
  window.webContents.sendInputEvent({
    type: 'keyUp',
    keyCode: 'End',
    modifiers: ['control'],
  });
  await window.webContents.insertText('\n ');
  await wait(
    "document.querySelector('.model-editor-toolbar').textContent.includes('源文件未保存')",
  );
  await new Promise((resolve) => setTimeout(resolve, 50));
  const closeDialogs: MessageBoxSyncOptions[] = [];
  // Store the exact method for restoration; it is never invoked unbound.
  // oxlint-disable-next-line typescript/unbound-method
  const originalCloseDialog = dialog.showMessageBoxSync;
  try {
    dialog.showMessageBoxSync = ((
      _parent: BrowserWindow,
      options: MessageBoxSyncOptions,
    ) => {
      closeDialogs.push(options);
      return 0;
    }) as typeof dialog.showMessageBoxSync;
    window.close();
  } finally {
    dialog.showMessageBoxSync = originalCloseDialog;
  }
  assert.equal(
    window.isDestroyed(),
    false,
    'Returning from close confirmation must retain the model draft.',
  );
  assert.equal(closeDialogs.length, 1);
  assert.match(closeDialogs[0].detail ?? '', /未保存修改将丢失/u);
  assert.equal(closeDialogs[0].defaultId, 0);
  assert.equal(closeDialogs[0].buttons?.[1], '放弃修改并关闭');
  await js(
    'document.querySelector(\'.tree-row[title^="models/preview.model.json"]\').click()',
  );
  assert(
    await js(
      "document.querySelector('.model-editor-toolbar').textContent.includes('源文件未保存')",
    ),
  );
  await js(
    'window.__p36ConfirmCount = 0; window.confirm = () => { window.__p36ConfirmCount++; return false; }; void 0',
  );
  await js(
    "document.querySelector('.document-tab.active .document-tab-close').click()",
  );
  assert.equal(await js('window.__p36ConfirmCount'), 1);
  assert(await js("!!document.querySelector('.model-editor')"));
  await js(
    "[...document.querySelectorAll('.monaco-source-editor button')].find(b => b.textContent.includes('保存')).click()",
  );
  await wait(
    "document.querySelector('.model-editor-toolbar').textContent.includes('源文件已保存')",
  );
  const savedDraft = await js(
    "window.aiGameStudio.workspace.readText('models/preview.model.json')",
  );
  assert.equal(savedDraft.ok, true);
  assert(savedDraft.value.source.endsWith('\n '));
  await js(
    "[...document.querySelectorAll('.model-editor-toolbar button')].find(b => b.textContent === '模型').click()",
  );
  await wait(
    "document.querySelector('.model-editor')?.dataset.modelStatus === 'ready'",
  );
  for (let index = 0; index < 10; index++) {
    await js(
      "[...document.querySelectorAll('.model-editor-toolbar button')].find(b => b.textContent === '源文件').click()",
    );
    await wait(
      'window.__p36GpuFixture.buffers.size === 0 && window.__p36GpuFixture.programs.size === 0 && window.__p36GpuFixture.textures.size === 0',
    );
    await js(
      "[...document.querySelectorAll('.model-editor-toolbar button')].find(b => b.textContent === '模型').click()",
    );
    await wait(
      "document.querySelector('.model-editor')?.dataset.modelStatus === 'ready'",
    );
    assert.deepEqual(
      await js(
        '({ buffers: window.__p36GpuFixture.buffers.size, programs: window.__p36GpuFixture.programs.size, textures: window.__p36GpuFixture.textures.size })',
      ),
      { buffers: 1, programs: 1, textures: 1 },
    );
  }
  const duplicateSource = await js(
    "window.aiGameStudio.workspace.readText('models/preview.model.json')",
  );
  assert(duplicateSource.ok);
  await js(`document.querySelector('[aria-label="创建独立模型副本"]').click()`);
  await wait("!!document.querySelector('.studio-text-dialog input')");
  const duplicateUi = await js(
    `(()=>{const d=document.querySelector('.studio-text-dialog'),i=d.querySelector('input'),s=getComputedStyle(i);return {path:i.value,font:parseFloat(s.fontSize),appearance:s.appearance,overflow:d.scrollWidth>d.clientWidth}})()`,
  );
  assert.equal(duplicateUi.path, 'models/preview-copy.model.json');
  assert.equal(duplicateUi.font, 10);
  assert.equal(duplicateUi.appearance, 'none');
  assert.equal(duplicateUi.overflow, false);
  assert.equal(
    await js(
      `Array.from(document.querySelectorAll('.studio-text-dialog button')).every(b=>getComputedStyle(b).borderTopStyle==='solid' && getComputedStyle(b).appearance==='none')`,
    ),
    true,
  );
  await js(
    'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
  );
  writeFileSync(
    join(evidence, 'independent-model-dialog.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await js(
    "document.querySelector('.studio-text-dialog form').requestSubmit()",
  );
  await wait(
    `!document.querySelector('.studio-text-dialog') && document.querySelector('.model-editor')?.dataset.modelStatus==='ready' && !!document.querySelector('.document-tab.active [title^="models/preview-copy.model.json"]')`,
  );
  const duplicateFile = await js(
    "window.aiGameStudio.workspace.readText('models/preview-copy.model.json')",
  );
  assert(duplicateFile.ok);
  const originalRecipe = JSON.parse(duplicateSource.value.source),
    copiedRecipe = JSON.parse(duplicateFile.value.source);
  assert.notEqual(copiedRecipe.modelId, originalRecipe.modelId);
  assert.deepEqual(copiedRecipe.parts, originalRecipe.parts);
  assert.deepEqual(copiedRecipe.materials, originalRecipe.materials);
  assert.deepEqual(
    await js(
      "window.aiGameStudio.workspace.readText('models/preview.model.json')",
    ),
    duplicateSource,
  );
  await js('document.querySelector(\'button[title="新建模型"]\').click()');
  await wait("!!document.querySelector('.studio-text-dialog')");
  await js(
    "document.querySelector('.studio-text-dialog form').requestSubmit()",
  );
  await wait(
    "document.querySelector('.model-editor')?.dataset.modelTriangles === '0' && document.querySelector('.model-editor')?.dataset.modelStatus === 'ready'",
  );
  const created = await js(
    "window.aiGameStudio.workspace.readText('models/new-model.model.json')",
  );
  assert.equal(created.ok, true);
  assert.equal(JSON.parse(created.value.source).parts.length, 0);
  assert.match(JSON.parse(created.value.source).modelId, /^model:/u);
  await js('document.querySelector(\'[aria-label="添加模型部件"]\').click()');
  await wait(
    "document.querySelectorAll('[data-model-part]').length === 1 && document.querySelector('.model-editor')?.dataset.modelTriangles === '12'",
  );
  await wait(
    '!!document.querySelector(\'.model-inspector input[aria-label="部件名称"]\')',
  );
  const field = async (label: string, value: string) => {
    await wait(
      `(() => {const input=document.querySelector('.model-inspector input[aria-label=' + JSON.stringify(${JSON.stringify(label)}) + ']');return input && !input.disabled && !document.querySelector('[aria-label="添加模型部件"]').disabled;})()`,
    );
    await js(
      `(() => { const input = document.querySelector('.model-inspector input[aria-label=' + JSON.stringify(${JSON.stringify(label)}) + ']'); input.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)}); input.dispatchEvent(new Event('input', { bubbles: true })); })()`,
    );
    await new Promise((resolve) => setTimeout(resolve, 40));
    window.focus();
    await js(
      `document.querySelector('.model-inspector input[aria-label=' + JSON.stringify(${JSON.stringify(label)}) + ']').focus()`,
    );
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
    await js(
      'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
    );
    await wait(
      '!document.querySelector(\'[aria-label="添加模型部件"]\').disabled',
    );
  };
  await field('部件名称', '桌面');
  await wait(
    "document.querySelector('[data-model-part]').textContent.includes('桌面')",
  );
  await field('尺寸 X（米）', '3');
  await field('尺寸 Y（米）', '0.2');
  await js('document.querySelector(\'[aria-label="复制模型部件"]\').click()');
  await wait("document.querySelectorAll('[data-model-part]').length === 2");
  const treeKey = async (keyCode: string) => {
    window.focus();
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode });
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode });
    await js(
      'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
    );
  };
  await js("document.querySelector('[data-model-part]').focus()");
  await treeKey('End');
  assert.equal(
    await js(
      "document.activeElement === document.querySelectorAll('[data-model-part]')[1]",
    ),
    true,
  );
  await treeKey('Home');
  assert.equal(
    await js(
      "document.activeElement === document.querySelector('[data-model-part]')",
    ),
    true,
  );
  await treeKey('Down');
  assert.equal(
    await js(
      "document.activeElement === document.querySelectorAll('[data-model-part]')[1]",
    ),
    true,
  );
  assert.equal(
    await js(
      'document.querySelectorAll(\'[data-model-part][tabindex="0"]\').length',
    ),
    1,
  );
  // Reparent through the actual Inspector; collapse/expand only changes editor state.
  await js(
    `(() => {const select=document.querySelector('[aria-label="父部件"]');select.value=document.querySelector('[data-model-part]').dataset.modelPart;select.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await wait(
    "document.querySelectorAll('[data-model-part]')[1]?.getAttribute('aria-level') === '2' && !document.querySelector('[aria-label=\"添加模型部件\"]').disabled",
  );
  await js("document.querySelectorAll('[data-model-part]')[1].focus()");
  await treeKey('Left');
  await treeKey('Left');
  assert.equal(
    await js("document.querySelectorAll('[data-model-part]').length"),
    1,
  );
  assert.equal(
    await js("document.activeElement.getAttribute('aria-expanded')"),
    'false',
  );
  await treeKey('Right');
  await treeKey('Right');
  writeFileSync(
    join(evidence, 'model-tree-keyboard.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  assert.equal(
    await js(
      "document.activeElement === document.querySelectorAll('[data-model-part]')[1]",
    ),
    true,
  );
  await field('位置 X', '2');
  await js('document.querySelector(\'[aria-label="删除模型部件"]\').click()');
  await wait("document.querySelectorAll('[data-model-part]').length === 1");
  await js('document.querySelector(\'[aria-label="撤销模型修改"]\').click()');
  await wait("document.querySelectorAll('[data-model-part]').length === 2");
  await js('document.querySelector(\'[aria-label="重做模型修改"]\').click()');
  await wait("document.querySelectorAll('[data-model-part]').length === 1");
  await js(
    "[...document.querySelectorAll('.model-editor-toolbar button')].find(b => b.textContent === '源文件').click()",
  );
  await wait(
    '!!document.querySelector(\'.monaco-source-editor[data-source-ready="true"]\')',
  );
  await js(
    "[...document.querySelectorAll('.monaco-source-editor button')].find(b => b.textContent.includes('保存')).click()",
  );
  await wait(
    "document.querySelector('.model-editor-toolbar').textContent.includes('源文件已保存')",
  );
  const authored = await js(
    "window.aiGameStudio.workspace.readText('models/new-model.model.json')",
  );
  const authoredRecipe = JSON.parse(authored.value.source);
  assert.equal(authoredRecipe.parts.length, 1);
  assert.equal(authoredRecipe.parts[0].name, '桌面');
  assert.deepEqual(authoredRecipe.parts[0].geometry.size, [3, 0.2, 1]);
  await js("document.querySelector('[data-model-part]').click()");
  const panelStyle = await js(
    `(() => { const field = document.querySelector('.model-inspector input'); const style = getComputedStyle(field); return { font: parseFloat(style.fontSize), appearance: style.appearance, background: style.backgroundColor, rootOverflow: document.documentElement.scrollWidth > innerWidth }; })()`,
  );
  assert.equal(panelStyle.appearance, 'none');
  assert(panelStyle.font <= 10);
  assert.equal(panelStyle.rootOverflow, false);
  await field('缩放 X', '-1');
  await wait(
    "document.querySelector('.model-preview-conflict')?.textContent.includes('MODEL_')",
  );
  assert.equal(
    await js(
      'document.querySelector(\'.model-inspector input[aria-label="缩放 X"]\').value',
    ),
    '1',
  );
  const afterInvalid = await js(
    "window.aiGameStudio.workspace.readText('models/new-model.model.json')",
  );
  assert.equal(afterInvalid.value.source, authored.value.source);
  await js(
    "[...document.querySelectorAll('.model-inspector button')].find(b => b.textContent === '添加参数').click()",
  );
  await wait(
    '!!document.querySelector(\'.model-inspector input[aria-label^="parameter:"]\')',
  );
  const parameterId = await js(
    "document.querySelector('.model-inspector input[aria-label^=\"parameter:\"]').getAttribute('aria-label')",
  );
  await field(parameterId, '4');
  await js(
    `(() => {const select=document.querySelector('[aria-label="尺寸 X（米）值来源"]');select.value=${JSON.stringify(`parameter:${parameterId}`)};select.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await wait(
    "document.querySelector('[aria-label=\"尺寸 X（米）求值\"]')?.textContent === '4' && !document.querySelector('[aria-label=\"添加模型部件\"]').disabled",
  );
  await js(
    `(() => {const select=document.querySelector('[aria-label="尺寸 X（米）值来源"]');select.value='number';select.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await wait(
    "document.querySelector('[aria-label=\"尺寸 X（米）\"]')?.value === '4' && !document.querySelector('[aria-label=\"撤销模型修改\"]').disabled",
  );
  await js('document.querySelector(\'[aria-label="撤销模型修改"]\').click()');
  await wait(
    "document.querySelector('[aria-label=\"尺寸 X（米）求值\"]')?.textContent === '4' && !document.querySelector('[aria-label=\"添加模型部件\"]').disabled",
  );
  const scalarStyle = await js(
    `(() => {const select=document.querySelector('[aria-label="尺寸 X（米）值来源"]');const group=select.closest('.model-scalar-field');return {appearance:getComputedStyle(select).appearance,font:parseFloat(getComputedStyle(select).fontSize),overflow:group.scrollWidth>group.clientWidth};})()`,
  );
  assert.equal(scalarStyle.appearance, 'none');
  assert(scalarStyle.font <= 10 && !scalarStyle.overflow);
  await field('旋转 Y（度）', '45');
  await field('颜色 RGBA material:default', '[0.2,0.7,0.3,1]');
  await js(
    "[...document.querySelectorAll('.monaco-source-editor button')].find(b => b.textContent.includes('保存')).click()",
  );
  await wait(
    "document.querySelector('.model-editor-toolbar').textContent.includes('源文件已保存')",
  );
  const parameterized = await js(
    "window.aiGameStudio.workspace.readText('models/new-model.model.json')",
  );
  const parameterRecipe = JSON.parse(parameterized.value.source);
  await js(
    `document.querySelector('[aria-label='+JSON.stringify(${JSON.stringify(`删除参数 ${parameterId}`)})+']').click()`,
  );
  await wait(
    "!document.querySelector('[aria-label^=\"删除参数 \"]') && document.querySelector('[aria-label=\"尺寸 X（米）\"]')?.value === '4' && !document.querySelector('[aria-label=\"撤销模型修改\"]').disabled",
  );
  await js('document.querySelector(\'[aria-label="撤销模型修改"]\').click()');
  await wait(
    "document.querySelector('[aria-label=\"尺寸 X（米）求值\"]')?.textContent === '4' && !document.querySelector('[aria-label=\"添加模型部件\"]').disabled",
  );
  assert.equal(
    await js(
      'document.querySelector(\'[aria-label="删除材质 material:default"]\').disabled',
    ),
    true,
  );
  await js(
    "[...document.querySelectorAll('.model-inspector button')].find(button=>button.textContent==='添加材质槽').click()",
  );
  await wait(
    '!!document.querySelector(\'[aria-label="替代材质 material:default"]\') && !document.querySelector(\'[aria-label="添加模型部件"]\').disabled',
  );
  assert.equal(
    await js(
      'document.querySelector(\'[aria-label="删除材质 material:default"]\').disabled',
    ),
    true,
    'Referenced material cannot be removed without choosing a replacement.',
  );
  const replacementId = await js(
    `(() => {const select=document.querySelector('[aria-label="替代材质 material:default"]');select.value=select.options[1].value;select.dispatchEvent(new Event('change',{bubbles:true}));return select.value;})()`,
  );
  await wait(
    '!document.querySelector(\'[aria-label="删除材质 material:default"]\').disabled',
  );
  await js(
    'document.querySelector(\'[aria-label="删除材质 material:default"]\').click()',
  );
  await wait(
    `!document.querySelector('[aria-label="材质名称 material:default"]') && document.querySelector('[aria-label="材质槽"]').value===${JSON.stringify(replacementId)} && !document.querySelector('[aria-label="撤销模型修改"]').disabled`,
  );
  await js('document.querySelector(\'[aria-label="撤销模型修改"]\').click()');
  await wait(
    '!!document.querySelector(\'[aria-label="材质名称 material:default"]\') && !document.querySelector(\'[aria-label="撤销模型修改"]\').disabled',
  );
  await js('document.querySelector(\'[aria-label="撤销模型修改"]\').click()');
  await wait(
    "document.querySelector('.model-editor-toolbar').textContent.includes('源文件已保存') && !document.querySelector('[aria-label=\"添加模型部件\"]').disabled",
  );
  const rotation = parameterRecipe.parts[0].transform.rotation;
  assert(
    Math.abs(rotation[1] - Math.sin(Math.PI / 8)) < 1e-9,
    JSON.stringify(rotation),
  );
  assert(Math.abs(rotation[3] - Math.cos(Math.PI / 8)) < 1e-9);
  assert(Math.abs(Math.hypot(...rotation) - 1) < 1e-9);
  await js(
    `(() => { const select = document.querySelector('[aria-label="旋转输入"]'); select.value = 'quaternion'; select.dispatchEvent(new Event('change', {bubbles:true})); })()`,
  );
  await wait('!!document.querySelector(\'[aria-label="旋转（四元数）"]\')');
  assert.deepEqual(
    JSON.parse(
      await js(
        'document.querySelector(\'[aria-label="旋转（四元数）"]\').value',
      ),
    ),
    rotation,
  );
  await js(
    `(() => { const select = document.querySelector('[aria-label="旋转输入"]'); select.value = 'degrees'; select.dispatchEvent(new Event('change', {bubbles:true})); })()`,
  );
  await wait(
    "document.querySelector('[aria-label=\"旋转 Y（度）\"]')?.value === '45'",
  );
  assert(
    await js(
      "document.querySelector('.model-editor-toolbar').textContent.includes('源文件已保存')",
    ),
  );
  assert.equal(parameterRecipe.parameters[0].value, 4);
  assert.equal(
    parameterRecipe.parts[0].geometry.size[0].parameter,
    parameterId,
  );
  assert.deepEqual(parameterRecipe.materials[0].baseColor, [0.2, 0.7, 0.3, 1]);
  await js(
    "[...document.querySelectorAll('.model-editor-toolbar button')].find(b => b.textContent === '模型').click()",
  );
  await wait(
    "document.querySelector('.model-editor')?.dataset.modelStatus === 'ready'",
  );
  const nativeFrame = await window.webContents.capturePage();
  writeFileSync(join(evidence, 'model-native-edit.png'), nativeFrame.toPNG());
  const handle = await js(`(() => {
    const group = document.querySelector('[data-model-axis="x"]');
    window.__p36GizmoEvents = [];
    for(const name of ['pointerdown','pointermove','pointerup','lostpointercapture']) group.addEventListener(name,e=>window.__p36GizmoEvents.push({type:e.type,id:e.pointerId,x:e.clientX,y:e.clientY}),true);
    window.__p36GizmoMatrices = [];
    const original = WebGL2RenderingContext.prototype.uniformMatrix4fv;
    WebGL2RenderingContext.prototype.uniformMatrix4fv = function(location,transpose,value){ window.__p36GizmoMatrices.push(Array.from(value)); return original.call(this,location,transpose,value); };
    const bounds = group.querySelector('circle').getBoundingClientRect();
    const line = group.querySelector('line');
    const dx=line.x2.baseVal.value-line.x1.baseVal.value, dy=line.y2.baseVal.value-line.y1.baseVal.value;
    return {x:Math.round(bounds.x+bounds.width/2),y:Math.round(bounds.y+bounds.height/2),dx:dx/Math.hypot(dx,dy),dy:dy/Math.hypot(dx,dy)};
  })()`);
  const dragHandle = (distance: number) =>
    window.webContents.sendInputEvent({
      type: 'mouseMove',
      button: 'left',
      modifiers: ['leftbuttondown'],
      x: Math.round(handle.x + handle.dx * distance),
      y: Math.round(handle.y + handle.dy * distance),
      movementX: Math.round(handle.dx * distance),
      movementY: Math.round(handle.dy * distance),
    });
  window.webContents.sendInputEvent({
    type: 'mouseDown',
    x: handle.x,
    y: handle.y,
    button: 'left',
    clickCount: 1,
  });
  await js(
    'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
  );
  const beforeDrag = await window.webContents.capturePage();
  dragHandle(40);
  await js(
    'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
  );
  const dragFrame = await window.webContents.capturePage();
  console.log(
    '[p36-gizmo-probe]',
    JSON.stringify(
      await js(
        '({events:window.__p36GizmoEvents,matrices:window.__p36GizmoMatrices,error:document.querySelector(".model-gizmo-error")?.textContent,focus:document.activeElement?.getAttribute("aria-label")})',
      ),
    ),
  );
  assert.notDeepEqual(
    beforeDrag.toPNG(),
    dragFrame.toPNG(),
    'Native gizmo drag must change the presented frame.',
  );
  writeFileSync(join(evidence, 'model-gizmo-drag.png'), dragFrame.toPNG());
  assert(
    await js(
      "document.querySelector('.model-editor-toolbar').textContent.includes('源文件已保存')",
    ),
    'Pointer movement is preview only.',
  );
  const duringDrag = await js(
    "window.aiGameStudio.workspace.readText('models/new-model.model.json')",
  );
  assert.equal(duringDrag.value.source, parameterized.value.source);
  window.webContents.sendInputEvent({
    type: 'mouseUp',
    x: Math.round(handle.x + handle.dx * 40),
    y: Math.round(handle.y + handle.dy * 40),
    button: 'left',
    clickCount: 1,
  });
  await wait(
    "document.querySelector('.model-editor-toolbar').textContent.includes('源文件未保存') && !document.querySelector('[aria-label=\"撤销模型修改\"]').disabled",
  );
  await js('document.querySelector(\'[aria-label="撤销模型修改"]\').click()');
  await wait(
    "document.querySelector('.model-editor-toolbar').textContent.includes('源文件已保存') && document.querySelector('.model-editor')?.dataset.modelStatus === 'ready'",
  );
  window.webContents.sendInputEvent({
    type: 'mouseDown',
    x: handle.x,
    y: handle.y,
    button: 'left',
    clickCount: 1,
  });
  dragHandle(20);
  window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
  window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
  window.webContents.sendInputEvent({
    type: 'mouseUp',
    x: Math.round(handle.x + handle.dx * 20),
    y: Math.round(handle.y + handle.dy * 20),
    button: 'left',
    clickCount: 1,
  });
  await js(
    'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
  );
  assert(
    await js(
      "document.querySelector('.model-editor-toolbar').textContent.includes('源文件已保存')",
    ),
    'Cancelled drag must not commit.',
  );
  window.webContents.sendInputEvent({
    type: 'mouseDown',
    x: handle.x,
    y: handle.y,
    button: 'left',
    clickCount: 1,
  });
  dragHandle(15);
  await js(
    'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
  );
  window.setBounds({ width: 1024, height: 640 });
  await wait(
    "document.querySelector('.model-gizmo-error')?.textContent.includes('视口已变化')",
  );
  window.webContents.sendInputEvent({
    type: 'mouseUp',
    x: Math.round(handle.x + handle.dx * 15),
    y: Math.round(handle.y + handle.dy * 15),
    button: 'left',
    clickCount: 1,
  });
  assert(
    await js(
      "document.querySelector('.model-editor-toolbar').textContent.includes('源文件已保存')",
    ),
    'Resize cancels rather than committing an obsolete camera gesture.',
  );
  window.setBounds({ width: 960, height: 640 });
  await js(
    'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
  );
  // Hold one request at the transport boundary, then use the real cancel button.
  for (const [tool, mode, axis] of [
    ['旋转', 'rotate', 'y'],
    ['缩放', 'scale', 'x'],
  ]) {
    console.log('[p36-gizmo-mode]', mode);
    await js(
      `[...document.querySelectorAll('.model-editor-toolbar button')].find(b=>b.textContent===${JSON.stringify(tool)}).click()`,
    );
    await wait(
      `document.querySelector('[aria-label="${mode} ${axis.toUpperCase()} 轴"]')?.getAttribute('aria-disabled') === 'false'`,
    );
    // Undo finishes the worker before the restored toolbar/layout is presented.
    // Start the next native gesture after that layout, not during its resize
    // (which intentionally cancels an in-flight gesture).
    await js(
      'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
    );
    const target = await js(
      `(() => {const g=document.querySelector('[data-model-axis="${axis}"]');const r=g.querySelector('circle').getBoundingClientRect();const l=g.querySelector('line');const dx=l.x2.baseVal.value-l.x1.baseVal.value,dy=l.y2.baseVal.value-l.y1.baseVal.value;return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2),dx:dx/Math.hypot(dx,dy),dy:dy/Math.hypot(dx,dy)};})()`,
    );
    const endX = Math.round(
      target.x + (mode === 'rotate' ? 35 : target.dx * 30),
    );
    const endY = Math.round(
      target.y + (mode === 'rotate' ? 0 : target.dy * 30),
    );
    window.webContents.sendInputEvent({
      type: 'mouseDown',
      x: target.x,
      y: target.y,
      button: 'left',
      clickCount: 1,
    });
    window.webContents.sendInputEvent({
      type: 'mouseMove',
      x: endX,
      y: endY,
      button: 'left',
      modifiers: ['leftbuttondown'],
    });
    await js(
      'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
    );
    assert(
      await js(
        "document.querySelector('.model-editor-toolbar').textContent.includes('源文件已保存')",
      ),
    );
    window.webContents.sendInputEvent({
      type: 'mouseUp',
      x: endX,
      y: endY,
      button: 'left',
      clickCount: 1,
    });
    await wait(
      "document.querySelector('.model-editor-toolbar').textContent.includes('源文件未保存') && !document.querySelector('[aria-label=\"撤销模型修改\"]').disabled",
    );
    await js('document.querySelector(\'[aria-label="撤销模型修改"]\').click()');
    await wait(
      "document.querySelector('.model-editor-toolbar').textContent.includes('源文件已保存') && document.querySelector('.model-editor')?.dataset.modelStatus === 'ready'",
    );
  }
  // Existing history was produced by the actual worker, and recovery uses a new one.
  await js("document.querySelector('.model-preview-stage canvas').focus()");
  window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'W' });
  window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'W' });
  await wait('!!document.querySelector(\'[aria-label="move X 轴"]\')');
  await js('document.querySelector(\'[aria-label="move X 轴"]\').focus()');
  const gizmoStyle = await js(
    `(() => {const g=document.querySelector('[aria-label="move X 轴"]');return {diameter:g.querySelector('circle').getBoundingClientRect().width,font:parseFloat(getComputedStyle(g.querySelector('text')).fontSize),focused:g===document.activeElement};})()`,
  );
  assert(
    gizmoStyle.diameter >= 28 && gizmoStyle.font <= 10 && gizmoStyle.focused,
  );
  window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Right' });
  window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Right' });
  await wait(
    "document.querySelector('[aria-label=\"位置 X\"]')?.value === '0.1' && !document.querySelector('[aria-label=\"撤销模型修改\"]').disabled",
  );
  await js('document.querySelector(\'[aria-label="撤销模型修改"]\').click()');
  await wait(
    "document.querySelector('.model-editor-toolbar').textContent.includes('源文件已保存') && document.querySelector('.model-editor')?.dataset.modelStatus === 'ready'",
  );
  await js(`(() => {
    window.__p36OriginalWorkerPost = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function(message, ...rest) {
      if (message?.request?.command === 'edit') return;
      return window.__p36OriginalWorkerPost.call(this, message, ...rest);
    };
    document.querySelector('[aria-label="复制模型部件"]').click();
  })()`);
  await wait(
    "[...document.querySelectorAll('.model-editor-toolbar button')].some(b => b.textContent.includes('正在校验修改'))",
  );
  await js(
    "[...document.querySelectorAll('.model-editor-toolbar button')].find(b => b.textContent.includes('正在校验修改')).click(); Worker.prototype.postMessage = window.__p36OriginalWorkerPost; void 0;",
  );
  await wait(
    '!document.querySelector(\'[aria-label="撤销模型修改"]\').disabled',
  );
  await js('document.querySelector(\'[aria-label="撤销模型修改"]\').click()');
  await wait(
    "document.querySelector('.model-editor-toolbar').textContent.includes('源文件未保存')",
  );
  await wait(
    '!document.querySelector(\'[aria-label="重做模型修改"]\').disabled',
  );
  await js('document.querySelector(\'[aria-label="重做模型修改"]\').click()');
  await wait(
    "document.querySelector('.model-editor-toolbar').textContent.includes('源文件已保存')",
  );
  const afterCancel = await js(
    "window.aiGameStudio.workspace.readText('models/new-model.model.json')",
  );
  assert.equal(afterCancel.value.source, parameterized.value.source);
  await field('部件名称', '未保存的部件修改');
  const dirtyCopilotContext = await verifyModelContext(window, codexManager, {
    path: 'models/new-model.model.json',
    unsaved: true,
    baseHash: parameterized.value.hash,
  });
  const externalSource =
    JSON.stringify({ ...parameterRecipe, name: '外部模型修订' }, null, 2) +
    '\n';
  const externalWrite = await js(
    `window.aiGameStudio.workspace.execute('project.file.write', ${JSON.stringify({ path: 'models/new-model.model.json', content: externalSource, baseHash: parameterized.value.hash })})`,
  );
  assert.equal(externalWrite.ok, true);
  await wait(
    "[...document.querySelectorAll('.model-preview-conflict button')].some(b => b.textContent.includes('重新载入'))",
  );
  assert.equal(
    await js('document.querySelector(\'[aria-label="部件名称"]\').value'),
    '未保存的部件修改',
  );
  const conflictCopilotContext = await verifyModelContext(
    window,
    codexManager,
    {
      path: 'models/new-model.model.json',
      unsaved: true,
      externalConflict: true,
      baseHash: parameterized.value.hash,
    },
  );
  await js(
    "window.confirm = () => true; [...document.querySelectorAll('.model-preview-conflict button')].find(b => b.textContent.includes('重新载入')).click(); void 0;",
  );
  await wait(
    "document.querySelector('[aria-label=\"模型名称\"]')?.value === '外部模型修订' && document.querySelector('.model-editor-toolbar').textContent.includes('源文件已保存')",
  );
  assert.equal(
    await js(
      'document.querySelector(\'[aria-label="撤销模型修改"]\').disabled',
    ),
    true,
  );
  await field('模型名称', '将被放弃的草稿');
  await js(
    "document.querySelector('.document-tab.active .document-tab-close').click()",
  );
  await js(
    'document.querySelector(\'.tree-row[title^="models/new-model.model.json"]\').click()',
  );
  await wait(
    "document.querySelector('[aria-label=\"模型名称\"]')?.value === '外部模型修订' && document.querySelector('.model-editor')?.dataset.modelStatus === 'ready'",
  );
  assert.equal(
    await js(
      'document.querySelector(\'[aria-label="撤销模型修改"]\').disabled',
    ),
    true,
  );
  // Multiple authored parts, including overlapping geometry, share a semantic selection.
  const initialPartCount = await js(
    "document.querySelectorAll('.model-part-row').length",
  );
  await js("document.querySelector('.model-part-row').click()");
  await wait(
    '!document.querySelector(\'[aria-label="复制模型部件"]\').disabled',
  );
  await js('document.querySelector(\'[aria-label="复制模型部件"]\').click()');
  await wait(
    `document.querySelectorAll('.model-part-row').length === ${initialPartCount + 1} && document.querySelector('.model-editor')?.dataset.modelStatus === 'ready'`,
  );
  await js(
    "document.querySelector('.model-part-row').click(); document.querySelector('.model-part-row').focus()",
  );
  window.focus();
  window.webContents.sendInputEvent({
    type: 'keyDown',
    keyCode: 'Down',
    modifiers: ['shift'],
  });
  window.webContents.sendInputEvent({
    type: 'keyUp',
    keyCode: 'Down',
    modifiers: ['shift'],
  });
  await wait(
    'document.querySelectorAll(\'.model-part-row[aria-selected="true"]\').length === 2',
  );
  window.webContents.sendInputEvent({
    type: 'keyDown',
    keyCode: 'Space',
    modifiers: ['control'],
  });
  window.webContents.sendInputEvent({
    type: 'keyUp',
    keyCode: 'Space',
    modifiers: ['control'],
  });
  await wait(
    'document.querySelectorAll(\'.model-part-row[aria-selected="true"]\').length === 1',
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
  await wait(
    `document.querySelectorAll('.model-part-row[aria-selected="true"]').length === ${initialPartCount + 1}`,
  );
  await js(
    `(() => {const rows=[...document.querySelectorAll('.model-part-row')];rows[0].click();for(const row of rows.slice(1))row.dispatchEvent(new MouseEvent('click',{bubbles:true,ctrlKey:true}));})()`,
  );
  await wait(
    `document.querySelectorAll('.model-part-row[aria-selected="true"]').length === ${initialPartCount + 1}`,
  );
  await js("document.querySelector('.model-preview-stage canvas').focus()");
  window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
  window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
  await wait(
    'document.querySelectorAll(\'.model-part-row[aria-selected="true"]\').length === 0',
  );
  await js(
    "[...document.querySelectorAll('.model-editor-toolbar button')].find(b=>b.textContent==='全部').click()",
  );
  await js(
    'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',
  );
  const boxBounds = await js(
    "(() => {const b=document.querySelector('.model-preview-stage canvas').getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height};})()",
  );
  const boxStart = {
    x: Math.round(boxBounds.x + 2),
    y: Math.round(boxBounds.y + 2),
  };
  const boxEnd = {
    x: Math.round(boxBounds.x + boxBounds.width - 2),
    y: Math.round(boxBounds.y + boxBounds.height - 2),
  };
  await js(
    "window.__p36BoxEvents=[]; for(const type of ['pointerdown','pointermove','pointerup','pointercancel','lostpointercapture']) document.querySelector('.model-preview-stage canvas').addEventListener(type,e=>window.__p36BoxEvents.push({type,id:e.pointerId,x:e.clientX,y:e.clientY}));",
  );
  window.webContents.sendInputEvent({
    type: 'mouseDown',
    ...boxStart,
    button: 'left',
    clickCount: 1,
    modifiers: ['control'],
  });
  window.webContents.sendInputEvent({
    type: 'mouseMove',
    ...boxEnd,
    button: 'left',
    modifiers: ['control', 'leftbuttondown'],
  });
  await wait("!!document.querySelector('.model-selection-box')");
  const boxStyle = await js(
    "(() => {const s=getComputedStyle(document.querySelector('.model-selection-box'));return {border:s.borderTopWidth,pointerEvents:s.pointerEvents};})()",
  );
  assert.equal(boxStyle.pointerEvents, 'none');
  assert.ok(
    parseFloat(boxStyle.border) >= 0.6 && parseFloat(boxStyle.border) <= 1,
  );
  writeFileSync(
    join(evidence, 'model-box-selection.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  window.focus();
  window.webContents.sendInputEvent({
    type: 'mouseUp',
    ...boxEnd,
    button: 'left',
    clickCount: 1,
    modifiers: ['control'],
  });
  await js(
    'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',
  );
  console.log(
    '[p36-box-events]',
    JSON.stringify(await js('window.__p36BoxEvents')),
  );
  await wait(
    `document.querySelectorAll('.model-part-row[aria-selected="true"]').length === ${initialPartCount + 1}`,
  );
  assert.equal(
    await js("!!document.querySelector('.model-selection-box')"),
    false,
  );
  const selectionIds: string[] = await js(
    "[...document.querySelectorAll('.model-part-row')].map(row=>row.dataset.modelPart)",
  );
  const selectAllParts = async () => {
    await js(
      "(() => {const rows=[...document.querySelectorAll('.model-part-row')];rows[0].click();for(const row of rows.slice(1))row.dispatchEvent(new MouseEvent('click',{bubbles:true,ctrlKey:true}));})()",
    );
    await wait(
      `document.querySelectorAll('.model-part-row[aria-selected="true"]').length === ${selectionIds.length}`,
    );
  };
  const readPartField = async (id: string, label: string): Promise<string> => {
    await js(
      `[...document.querySelectorAll('.model-part-row')].find(row=>row.dataset.modelPart===${JSON.stringify(id)}).click()`,
    );
    await wait(
      `document.querySelector('.model-part-row[aria-selected="true"]')?.dataset.modelPart === ${JSON.stringify(id)} && document.querySelectorAll('.model-part-row[aria-selected="true"]').length === 1`,
    );
    await wait(
      `!!document.querySelector('input[aria-label=${JSON.stringify(label)}]')`,
    );
    return js(
      `document.querySelector('input[aria-label=${JSON.stringify(label)}]').value`,
    );
  };
  for (const [modeLabel, fieldLabel] of [
    ['移动', '位置 X'],
    ['旋转', '旋转 X（度）'],
    ['缩放', '缩放 X'],
  ]) {
    const baseline: [string, string][] = [];
    for (const id of selectionIds)
      baseline.push([id, await readPartField(id, fieldLabel)]);
    await selectAllParts();
    await js(
      `[...document.querySelectorAll('.model-editor-toolbar button')].find(b=>b.textContent===${JSON.stringify(modeLabel)}).click()`,
    );
    const modeName =
      modeLabel === '移动' ? 'move' : modeLabel === '旋转' ? 'rotate' : 'scale';
    await wait(
      `document.querySelector('[data-model-axis="x"]')?.getAttribute('aria-label') === ${JSON.stringify(modeName + ' X 轴')}`,
    );
    await js('document.querySelector(\'[data-model-axis="x"]\').focus()');
    window.focus();
    await js(
      "window.__p36GroupKeys=[]; document.querySelector('[data-model-axis=\"x\"]').addEventListener('keydown',e=>window.__p36GroupKeys.push({key:e.key,ctrl:e.ctrlKey}),true)",
    );
    window.webContents.sendInputEvent({
      type: 'keyDown',
      keyCode: 'Right',
    });
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Right' });
    await js('new Promise(resolve=>setTimeout(resolve,100))');
    console.log(
      '[p36-group-state]',
      JSON.stringify(
        await js(
          "({keys:window.__p36GroupKeys,active:document.activeElement?.getAttribute('aria-label'),error:document.querySelector('.model-gizmo-error')?.textContent,conflict:document.querySelector('.model-preview-conflict')?.textContent,selected:[...document.querySelectorAll('.model-part-row[aria-selected=\"true\"]')].map(row=>row.dataset.modelPart)})",
        ),
      ),
    );
    await wait(
      "!document.querySelector('[aria-label=\"撤销模型修改\"]').disabled && document.querySelector('.model-editor')?.dataset.modelStatus === 'ready'",
    );
    for (const [id, value] of baseline)
      assert.notEqual(
        await readPartField(id, fieldLabel),
        value,
        `${modeLabel} must affect every selected root`,
      );
    await js('document.querySelector(\'[aria-label="撤销模型修改"]\').click()');
    await js('new Promise(resolve=>setTimeout(resolve,100))');
    await wait(
      "document.querySelector('.model-editor')?.dataset.modelStatus === 'ready'",
    );
    for (const [id, value] of baseline)
      assert.equal(
        await readPartField(id, fieldLabel),
        value,
        'One undo restores every selected root',
      );
  }
  await js('document.querySelector(\'[aria-label="撤销模型修改"]\').click()');
  await wait(
    "document.querySelector('.model-editor-toolbar').textContent.includes('源文件已保存') && document.querySelector('.model-editor')?.dataset.modelStatus === 'ready'",
  );
  const copilotContext = await verifyModelContext(window, codexManager);
  const tableWorkflow = await verifyModelTable(window, evidence);
  const nativePerformance = await verifyModelPerformance(window, evidence);
  const groupPerformance = await verifyModelGizmoPerformance(window, evidence);
  const boxPerformance = await verifyModelBoxPerformance(window, evidence);
  const previewRecovery = await verifyModelPreviewRecovery(window, evidence);
  const resourcePublication = await verifyModelResourceUi(window, evidence);
  const texturePreview = await verifyModelTextureUi(window, evidence);
  const authoringOnly = process.env.AIGAME_STUDIO_P36_AUTHORING_ONLY === '1';
  const importedPreviewIpc = authoringOnly
    ? null
    : await verifyImportedPreviewIpc(window, repository, evidence);
  const modelBinding = authoringOnly
    ? null
    : await verifyModelBindingUi(window, evidence);
  const modelResourceViewport = authoringOnly
    ? null
    : await verifyModelResourceViewport(window, evidence, repository);
  const report = {
    scope: authoringOnly ? 'authoring' : 'combined',
    importedPreviewCoveredSeparately: authoringOnly,
    resourceViewportCoveredSeparately: authoringOnly,
    modelResourceViewport,
    modelBinding,
    independentModelCopy: {
      ...duplicateUi,
      sourceUnchanged: true,
      differentModelId: true,
      copiedGeometryAndMaterials: true,
      openedAutomatically: true,
    },
    texturePreview,
    importedPreviewIpc,
    boxPerformance,
    resourcePublication,
    groupPerformance,
    previewRecovery,
    tableWorkflow,
    nativePerformance,
    copilotContext,
    dirtyCopilotContext,
    conflictCopilotContext,
    nativeTreeMultiSelectionAndCrossingBox: true,
    nativeGroupTransformsAndSingleUndo: true,
    nativeKeyboardMultiSelection: true,
    gate: 'P36 model document/preview increment',
    geometry,
    axisNavigationAndDimensions: true,
    realMesh: true,
    orbitChangesFrame: true,
    nativePanAndZoom: true,
    sourceMode: true,
    createViaUi: true,
    zoom150: true,
    gpuResourcesReleasedTenTimes: true,
    reopeningPreservesDraft: true,
    dirtyCloseProtected: true,
    windowCloseProtectsModelDraft: true,
    saveViaUi: true,
    nativePartCreateDuplicateDelete: true,
    nativeTreeKeyboardHierarchy: true,
    nativeGeometryFieldsAndParameterBinding: true,
    nativeReferenceRemovalAndUndo: true,
    scalarBindingStyleAndDetachUndo: scalarStyle,
    inspectorEditsPersisted: true,
    nativeUndoRedo: true,
    nativeGizmoPreviewAndSingleUndo: true,
    nativeRotateScaleDragAndUndo: true,
    gizmoKeyboardAndStyles: gizmoStyle,
    cancelledGizmoDoesNotCommit: true,
    viewportResizeCancelsGizmo: true,
    degreeControlsPersistNormalizedQuaternion: true,
    cancelledWorkerHistoryRecovered: true,
    externalConflictPreservesDraft: true,
    reloadClearsOldHistory: true,
    discardedDraftDoesNotReappear: true,
    parameterReferenceAndMaterialPersisted: true,
    invalidNativeEditPreservesSource: true,
    nativePanelStyles: panelStyle,
    evidence,
    excludes: [
      'complete P37 resource lifecycle and runtime rendering',
      'hardware input-to-photon latency',
      'independent human/Copilot observations',
    ],
    result: 'passed',
  };
  writeFileSync(join(evidence, 'report.json'), JSON.stringify(report, null, 2));
  console.log(`[p36-model-ui] ${JSON.stringify(report)}`);
  return report;
}
