import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BrowserWindow } from "electron";
import { verifyMorphRetargetWorkbench } from './animation-morph-retarget-workbench-verification.ts';
export async function verifyAnimationMorphWorkbench(
  window: BrowserWindow,
  evidence: string,
) {
  window.webContents.on("console-message", (event) => {
    if (event.level === "error")
      console.error("[morph-renderer]", event.message);
  });
  // Install diagnostics before a fresh isolated renderer load.
  await new Promise<void>((resolve) => {
    window.webContents.once("did-finish-load", () => resolve());
    window.webContents.reload();
  });
  if (process.env.AIGAME_STUDIO_MORPH_RETARGET === "1")
    return verifyMorphRetargetWorkbench(window, evidence);
  const js = (code: string) => window.webContents.executeJavaScript(code);
  const wait = async (code: string) => {
    for (let i = 0; i < 400; i++) {
      if (await js(code)) return;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw Error(code + ": " + (await js("document.body.innerText")));
  };
  const button = (label: string) =>
    `Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()===${JSON.stringify(label)}&&!b.disabled)`;
  const click = async (label: string) => {
    await wait(`!!${button(label)}`);
    await js(`${button(label)}.click()`);
  };
  const read = (path: string) =>
    js(
      `window.aiGameStudio.workspace.readText(${JSON.stringify(path)}).then(r=>{if(!r.ok)throw Error(r.error.message);return r.value})`,
    );
  const field = async (label: string, value: string) => {
    await js(
      `(()=>{const e=document.querySelector('[aria-label="${label}"]');if(!e||e.disabled)throw Error('Unavailable ${label}');const select=e instanceof HTMLSelectElement;Object.getOwnPropertyDescriptor(select?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event(select?'change':'input',{bubbles:true}));})()`,
    );
  };
  const reopenProject = async () => {
    await js(
      `(async()=>{const a=window.aiGameStudio,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;};const p=u(await a.projects.current());u(await a.projects.close());u(await a.projects.open(p.root));})()`,
    );
    window.webContents.reload();
    await wait(`!!document.querySelector('.ide-workspace')`);
  };
  const sourcePath = process.env.AIGAME_STUDIO_MORPH_SOURCE!;
  const morphPath = process.env.AIGAME_STUDIO_MORPH_RESOURCE!;
  const scenePath = "scenes/main.game.json";
  const original = await read(morphPath);
  const originalScene = await read(scenePath);
  const open = async (path: string) => {
    const selector = `.tree-row[title^="${path}"]`;
    await wait(`!!document.querySelector(${JSON.stringify(selector)})`);
    await js(`document.querySelector(${JSON.stringify(selector)}).click()`);
  };
  const openMorph = async (resource = morphPath) => {
    await open(sourcePath);
    await wait(`!!document.querySelector('[aria-label="变形目标编辑"]')`);
    await js(
      `document.querySelector('[aria-label="变形目标编辑"]').closest('details').open=true`,
    );
    await wait(
      `Array.from(document.querySelector('[aria-label="变形文件"]').options).some(o=>o.value===${JSON.stringify(resource)})`,
    );
    await field("变形文件", resource);
    await click("读取变形");
    await wait(`!!${button("预览变形编辑")}`);
  };
  const sceneOpen = async () => {
    await open(scenePath);
    await wait(`!!document.querySelector('.outline-object-select')`);
    await js(`document.querySelector('.outline-object-select').click()`);
    await wait(`!!document.querySelector('[aria-label="场景变形绑定"]')`);
  };
  const ready = () =>
    wait(
      `document.querySelector('[data-engine-viewport="scene"]')?.getAttribute('data-animation-resources-ready')==='1' && !document.querySelector('.engine-model-resource-status')`,
    );
  await wait(`!!document.querySelector('.ide-workspace')`);
  window.setBounds({ x: 80, y: 80, width: 1440, height: 1000 });
  await openMorph();
  await js(
    `(()=>{const e=document.querySelector('[aria-label="变形默认权重"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'0.65');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await click("预览变形编辑");
  await wait(`!!${button("确认变形编辑")}`);
  assert.equal((await read(morphPath)).source, original.source);
  await click("确认变形编辑");
  await wait(`!!${button("预览变形编辑")}`);
  const edited = await read(morphPath);
  assert.equal(JSON.parse(edited.source).targets[0].defaultWeight, 0.65);
  console.log("[p51-morph-workbench] resource edit saved");
  await sceneOpen();
  await click("预览变形绑定 / 刷新版本");
  await wait(`!!${button("确认变形绑定")}`);
  assert.equal((await read(scenePath)).source, originalScene.source);
  await click("取消变形绑定");
  await click("预览变形绑定 / 刷新版本");
  await click("确认变形绑定");
  await wait(`!!${button("撤销变形绑定")}`);
  await ready();
  const refreshed = await read(scenePath);
  const mesh = (text: string) =>
    JSON.parse(text).objects[0].components.find(
      (c: { type: string }) => c.type === "render:mesh3d",
    ).data;
  assert.equal(mesh(refreshed.source).morph.morphHash, edited.hash);
  assert.deepEqual(
    mesh(refreshed.source).animation,
    mesh(originalScene.source).animation,
  );
  assert.deepEqual(
    mesh(refreshed.source).morph.weights,
    mesh(originalScene.source).morph.weights,
  );
  await click("撤销变形绑定");
  await wait(`!!${button("预览变形绑定 / 刷新版本")}`);
  assert.equal((await read(scenePath)).source, originalScene.source);
  await click("预览变形绑定 / 刷新版本");
  await click("确认变形绑定");
  await wait(`!!${button("撤销变形绑定")}`);
  await ready();
  console.log("[p51-morph-workbench] scene refresh and exact rollback passed");
  await js(
    `(async()=>{const a=window.aiGameStudio,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;};const p=u(await a.projects.current());u(await a.projects.close());u(await a.projects.open(p.root));})()`,
  );
  window.webContents.reload();
  await wait(`!!document.querySelector('.ide-workspace')`);
  await openMorph();
  await wait(
    `document.querySelector('[aria-label="变形默认权重"]')?.value==='0.65'`,
  );
  assert.equal((await read(morphPath)).source, edited.source);
  await sceneOpen();
  await ready();
  assert.equal((await read(scenePath)).source, refreshed.source);
  await openMorph();
  const createdPath = "animations/morphs/workbench-expression.morph.json";
  await js(
    `document.querySelector('[aria-label="新变形资源路径"]').closest('details').open=true`,
  );
  await field("新变形资源路径", createdPath);
  await click("创建变形草稿");
  await wait(
    `document.querySelector('[aria-label="变形文件"]')?.value===${JSON.stringify(createdPath)} && !!${button("预览变形编辑")}`,
  );
  await field("变形名称", "Workbench expression");
  await field("变形默认权重", "1");
  await field(
    "新增变形顶点",
    process.env.AIGAME_STUDIO_MORPH_VERTEX ??
      JSON.parse(original.source).targets[0].deltas[0].vertexId,
  );
  await click("添加顶点偏移");
  await wait(`!!document.querySelector('[aria-label="变形positionX"]')`);
  await field("变形positionX", "2");
  await click("预览变形编辑");
  await wait(`!!${button("确认变形编辑")}`);
  assert.equal(
    await js(
      `window.aiGameStudio.workspace.readText(${JSON.stringify(createdPath)}).then(r=>r.ok)`,
    ),
    false,
  );
  await click("确认变形编辑");
  await wait(`!!${button("预览变形编辑")}`);
  const created = await read(createdPath);
  assert.equal(JSON.parse(created.source).targets[0].deltas[0].position[0], 2);
  await click("预览撤销");
  await click("确认历史变更");
  await wait(`!!${button("预览重做")}`);
  assert.equal(
    await js(
      `window.aiGameStudio.workspace.readText(${JSON.stringify(createdPath)}).then(r=>r.ok)`,
    ),
    false,
  );
  await click("预览重做");
  await click("确认历史变更");
  await wait(`!!${button("预览撤销")}`);
  assert.equal((await read(createdPath)).source, created.source);
  await sceneOpen();
  await wait(
    `Array.from(document.querySelector('[aria-label="场景变形文件"]').options).some(o=>o.value===${JSON.stringify(createdPath)})`,
  );
  await field("场景变形文件", createdPath);
  await click("预览变形绑定 / 刷新版本");
  await click("确认变形绑定");
  await wait(`!!${button("撤销变形绑定")}`);
  await ready();
  const createdScene = await read(scenePath);
  assert.equal(mesh(createdScene.source).morph.morphPath, createdPath);
  assert.equal(mesh(createdScene.source).morph.morphHash, created.hash);
  assert.deepEqual(mesh(createdScene.source).morph.weights, {});
  await reopenProject();
  await openMorph(createdPath);
  await wait(
    `document.querySelector('[aria-label="变形名称"]')?.value==='Workbench expression'`,
  );
  assert.equal((await read(createdPath)).source, created.source);
  await sceneOpen();
  await ready();
  assert.equal((await read(scenePath)).source, createdScene.source);
  console.log(
    "[p51-morph-workbench] creation, file discovery, delete/restore, binding and project reopen passed",
  );
  await openMorph(createdPath);
  await click("新建变形目标");
  await wait(
    `document.querySelector('[aria-label="变形名称"]')?.value==='新变形目标'`,
  );
  await field("变形名称", "Migration destination");
  await field("变形默认权重", "1");
  await field(
    "新增变形顶点",
    process.env.AIGAME_STUDIO_MORPH_VERTEX ??
      JSON.parse(original.source).targets[0].deltas[0].vertexId,
  );
  await click("添加顶点偏移");
  await wait(`!!document.querySelector('[aria-label="变形positionX"]')`);
  await field("变形positionX", "0.5");
  await click("预览变形编辑");
  await click("确认变形编辑");
  await wait(`!!${button("预览变形编辑")}`);
  const migrationBefore = await read(createdPath);
  const oldTarget = JSON.parse(created.source).targets[0].id;
  const destination = JSON.parse(migrationBefore.source).targets.find(
    (t: { name: string }) => t.name === "Migration destination",
  ).id;
  await sceneOpen();
  await click("预览变形绑定 / 刷新版本");
  await click("确认变形绑定");
  await wait(`!!${button("撤销变形绑定")}`);
  await ready();
  const migrationSceneBefore = await read(scenePath);
  await openMorph(createdPath);
  await field("变形目标", oldTarget);
  await js(
    `document.querySelector('[aria-label="移除目标的实例覆盖"]').closest('details').open=true`,
  );
  await field("移除目标的实例覆盖", destination);
  await click("预览目标移除与迁移");
  await wait(`!!${button("确认变形编辑")}`);
  assert.equal((await read(createdPath)).source, migrationBefore.source);
  assert.equal((await read(scenePath)).source, migrationSceneBefore.source);
  await click("取消变形编辑");
  await click("预览目标移除与迁移");
  await click("确认变形编辑");
  await wait(`!!${button("预览变形编辑")}`);
  const migrated = await read(createdPath);
  const migratedScene = await read(scenePath);
  assert.deepEqual(
    JSON.parse(migrated.source).targets.map((t: { id: string }) => t.id),
    [destination],
  );
  assert.equal(mesh(migratedScene.source).morph.morphHash, migrated.hash);
  assert.deepEqual(
    mesh(migratedScene.source).animation,
    mesh(migrationSceneBefore.source).animation,
  );
  await sceneOpen();
  await ready();
  await reopenProject();
  await openMorph(createdPath);
  await wait(
    `document.querySelector('[aria-label="变形名称"]')?.value==='Migration destination'`,
  );
  assert.equal((await read(createdPath)).source, migrated.source);
  assert.equal((await read(scenePath)).source, migratedScene.source);
  await click("预览撤销");
  await click("确认历史变更");
  await wait(`!!${button("预览重做")}`);
  assert.equal((await read(createdPath)).source, migrationBefore.source);
  assert.equal((await read(scenePath)).source, migrationSceneBefore.source);
  await click("预览重做");
  await click("确认历史变更");
  await wait(`!${button("确认历史变更")} && !!${button("预览撤销")}`);
  assert.equal((await read(createdPath)).source, migrated.source);
  assert.equal((await read(scenePath)).source, migratedScene.source);
  await sceneOpen();
  await ready();
  console.log(
    "[p51-morph-workbench] target migration, scene refresh, project reopen and exact multi-file undo/redo passed",
  );
  let nodePlayback: unknown;
  if (mesh(migratedScene.source).animation.schemaVersion === "1.7.0") {
    await field("状态机参数 next", "true");
    await click("预览状态机参数");
    assert.equal((await read(scenePath)).source, migratedScene.source);
    await click("确认动画绑定");
    await click("继续编辑动画绑定");
    const saved = await read(scenePath);
    assert.equal(
      mesh(saved.source).animation.machine.state.parameters.next,
      true,
    );
    await reopenProject();
    await sceneOpen();
    await ready();
    assert.equal((await read(scenePath)).source, saved.source);
    assert.equal(
      await js(
        `document.querySelector('[aria-label="状态机参数 next"]').value`,
      ),
      "true",
    );
    nodePlayback = {
      savedMachineParameter: true,
      reopenedSceneExact: true,
      reopenedParameterExact: true,
    };
    console.log(
      "[p51-morph-workbench] node machine parameter and project reopen passed",
    );
  }
  const nodeLayer =
    mesh(migratedScene.source).animation.schemaVersion === "1.6.0";
  if (
    mesh(migratedScene.source).animation.schemaVersion === "1.5.0" ||
    nodeLayer
  ) {
    // The newly authored resource has no track yet; author motion in the UI.
    await openMorph(createdPath);
    await field("新增变形帧 tick", "0");
    await click("添加变形帧");
    await wait(`!!document.querySelector('[aria-label="变形关键帧 value"]')`);
    await field("变形关键帧 value", "0");
    await field("新增变形帧 tick", "30");
    await click("添加变形帧");
    await field("变形关键帧 value", "4");
    await click("预览变形编辑");
    await click("确认变形编辑");
    await wait(`!!${button("预览变形编辑")}`);
    await sceneOpen();
    await click("预览变形绑定 / 刷新版本");
    await click("确认变形绑定");
    await click("继续编辑变形绑定");
    const capture = async (name: string) => {
      await ready();
      await js(
        `new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`,
      );
      const rect = await js(
        `(()=>{const r=document.querySelector('[data-engine-viewport="scene"]').getBoundingClientRect();return {x:Math.ceil(r.x),y:Math.ceil(r.y),width:Math.floor(r.width),height:Math.floor(r.height)}})()`,
      );
      const image = await window.webContents.capturePage(rect);
      writeFileSync(join(evidence, name + ".png"), image.toPNG());
      return image.toBitmap();
    };
    // Electron bitmap is BGRA. Include the original head's warm palette while
    // excluding the cool grid and cyan selection bounds; retain technical black.
    const expression = process.env.AIGAME_STUDIO_MORPH_EXPRESSION === "1";
    const silhouette = (pixels: Buffer) =>
      Buffer.from(
        Array.from({ length: pixels.length / 4 }, (_, i) =>
          (pixels[i * 4] < 3 &&
            pixels[i * 4 + 1] < 3 &&
            pixels[i * 4 + 2] < 3) ||
          (expression &&
            pixels[i * 4 + 2] > 45 &&
            pixels[i * 4 + 2] > pixels[i * 4 + 1] * 1.15 &&
            pixels[i * 4 + 1] > pixels[i * 4] * 1.1)
            ? 1
            : 0,
        ),
      );
    const before = silhouette(await capture("node-before-seek"));
    if (nodeLayer) {
      await field("层栈参数 amount", "0.75");
      await click("预览层栈参数");
      await click("确认动画绑定");
      await click("继续编辑动画绑定");
    } else {
      await field("动画播放位置", "30");
      await click("预览动画定位");
      await click("确认播放设置");
      await click("继续编辑播放设置");
    }
    const positioned = await read(scenePath);
    if (nodeLayer)
      assert.equal(
        mesh(positioned.source).animation.layerStack.state.parameters.amount,
        0.75,
      );
    else assert.equal(mesh(positioned.source).animation.state.positionTick, 30);
    const after = silhouette(await capture("node-after-seek"));
    assert.equal(before.length, after.length);
    let changedGeometry = 0;
    for (let i = 0; i < before.length; i++)
      if (before[i] !== after[i]) changedGeometry++;
    assert(
      changedGeometry > 100,
      "Node seek must change geometry, not only overlays",
    );
    await reopenProject();
    await sceneOpen();
    assert.equal((await read(scenePath)).source, positioned.source);
    assert.deepEqual(
      silhouette(await capture("node-reopened")),
      after,
      "Node geometry must survive project reopen",
    );
    nodePlayback = {
      ...(nodeLayer ? { savedLayerParameter: 0.75 } : { savedTick: 30 }),
      changedGeometryPixels: changedGeometry,
      reopenedGeometryExact: true,
    };
    console.log("[p51-morph-workbench] node seek and reopened geometry passed");
  }
  const geometry = [];
  for (const zoom of [1, 1.5]) {
    window.setBounds({ x: 80, y: 80, width: 960, height: 640 });
    window.webContents.setZoomFactor(zoom);
    await js(
      `document.querySelector('[aria-label="场景变形绑定"]').scrollIntoView({block:'start'});new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`,
    );
    const state = await js(
      `(()=>{const e=document.querySelector('[aria-label="场景变形绑定"]');return{width:e.clientWidth,scroll:e.scrollWidth,fonts:[...e.querySelectorAll('p,input,select,button')].map(c=>parseFloat(getComputedStyle(c).fontSize))}})()`,
    );
    assert(state.scroll <= state.width + 2, JSON.stringify(state));
    assert(
      state.fonts.every((f: number) => f <= 12),
      JSON.stringify(state),
    );
    geometry.push({ zoom, ...state });
    writeFileSync(
      join(evidence, `morph-workbench-${zoom}.png`),
      (await window.webContents.capturePage()).toPNG(),
    );
  }
  writeFileSync(
    join(evidence, "morph-workbench.json"),
    JSON.stringify(
      {
        passed: true,
        resourceEdit: true,
        sceneRefresh: true,
        previewCancelNoWrite: true,
        exactRollback: true,
        projectCloseOpen: true,
        renderResourceReady: true,
        resourceCreation: true,
        creationUndoRedo: true,
        newResourceDiscovered: true,
        newResourceSceneBind: true,
        createdProjectReopen: true,
        targetMigration: true,
        migrationSceneVersion: true,
        migrationProjectReopen: true,
        migrationMultiFileUndoRedo: true,
        nodePlayback,
        geometry,
      },
      null,
      2,
    ),
  );
  console.log("[p51-morph-workbench]", evidence);
}
