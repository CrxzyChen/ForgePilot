import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BrowserWindow } from "electron";

/** Production IPC and Workbench interactions on the isolated analytic strip project. */
export async function verifyAnimationLodWorkbench(
  window: BrowserWindow,
  evidence: string,
) {
  const js = (s: string) => window.webContents.executeJavaScript(s);
  const wait = async (s: string) => {
    for (let i = 0; i < 400; i++) {
      if (await js(s)) return;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw Error(s + "\n" + (await js("document.body.innerText")));
  };
  const button = (s: string) =>
    `[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(s)}&&!b.disabled)`;
  const click = async (s: string) => {
    await wait(`!!${button(s)}`);
    await js(`${button(s)}.click()`);
  };
  const field = async (label: string, value: string) =>
    js(
      `(()=>{const e=document.querySelector(${JSON.stringify('[aria-label="' + label + '"]')});if(!e||e.disabled)throw Error('Unavailable field');const select=e instanceof HTMLSelectElement;Object.getOwnPropertyDescriptor(select?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event(select?'change':'input',{bubbles:true}));})()`,
    );
  const read = async (path: string) =>
    js(
      `window.aiGameStudio.workspace.readText(${JSON.stringify(path)}).then(r=>{if(!r.ok)throw Error(r.error.message);return r.value})`,
    );
  const open = async (path: string) => {
    const selector = JSON.stringify('.tree-row[title^="' + path + '"]');
    await wait(`!!document.querySelector(${selector})`);
    await js(`document.querySelector(${selector}).click()`);
  };
  const expand = async (label: string) => {
    await wait(`!!document.querySelector('[aria-label="${label}"]')`);
    await js(
      `document.querySelector('[aria-label="${label}"]').closest('details').open=true`,
    );
  };
  const ready = () =>
    wait(
      `document.querySelector('[data-engine-viewport="scene"]')?.getAttribute('data-animation-resources-ready')==='1' && !document.querySelector('.engine-model-resource-status')`,
    );
  const scenePath = "scenes/main.game.json",
    sourcePath = process.env.AIGAME_STUDIO_MORPH_SOURCE!;
  const data = (s: string) =>
    JSON.parse(s).objects[0].components.find(
      (c: { type: string }) => c.type === "render:mesh3d",
    ).data;
  const sceneOpen = async () => {
    await open(scenePath);
    await wait(`!!document.querySelector('.outline-object-select')`);
    await js(`document.querySelector('.outline-object-select').click()`);
    await expand("场景动画 LOD");
    await ready();
  };
  const capture = async (name: string) => {
    await ready();
    await js(
      `new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`,
    );
    const rect = await js(
      `(()=>{const r=document.querySelector('[data-engine-viewport="scene"]').getBoundingClientRect();return{x:Math.ceil(r.x)+2,y:Math.ceil(r.y)+2,width:Math.floor(r.width)-4,height:Math.floor(r.height)-4}})()`,
    );
    const image = await window.webContents.capturePage(rect);
    writeFileSync(join(evidence, name + ".png"), image.toPNG());
    return image.toBitmap();
  };
  // Electron BGRA: the analytic strip is muted blue; exclude the dark grid
  // and bright cyan selection bounds rather than counting overlay motion.
  const silhouette = (pixels: Buffer) =>
    Buffer.from(
      Array.from({ length: pixels.length / 4 }, (_, i) =>
        pixels[i * 4] > 70 &&
        pixels[i * 4] < 180 &&
        pixels[i * 4 + 1] > 60 &&
        pixels[i * 4 + 1] < 160 &&
        pixels[i * 4 + 2] < 100 &&
        pixels[i * 4] > pixels[i * 4 + 2] * 1.4 &&
        pixels[i * 4 + 1] > pixels[i * 4 + 2] * 1.2
          ? 1
          : 0,
      ),
    );
  await wait(`!!document.querySelector('.ide-workspace')`);
  window.setBounds({ x: 80, y: 80, width: 1440, height: 1000 });
  const original = await read(sourcePath),
    originalScene = await read(scenePath);
  await open(sourcePath);
  await wait(`!!document.querySelector('[aria-label="关键帧编辑"]')`);
  await field('数值 X', '0.1');
  await click('预览修改关键帧');
  await click('取消关键帧计算');
  await wait(`!!${button('预览修改关键帧')}`);
  assert.equal((await read(sourcePath)).source, original.source);
  await click('预览修改关键帧');
  await wait(`!!${button('确认动画编辑')}`);
  assert.equal((await read(sourcePath)).source, original.source);
  await click('取消动画编辑');
  await wait(`!!${button('预览修改关键帧')}`);
  await js(`document.querySelector('[aria-label="裁剪起点"]').closest('details').open=true`);
  await field('裁剪起点', '1');
  await click('预览片段裁剪');
  await click('取消关键帧计算');
  await wait(`!!${button('预览片段裁剪')}`);
  assert.equal((await read(sourcePath)).source, original.source);
  await click('预览片段裁剪');
  await wait(`!!${button('确认动画编辑')}`);
  await click('取消动画编辑');
  await wait(`!!${button('预览片段裁剪')}`);
  assert.equal((await read(sourcePath)).source, original.source);
  await js(`document.querySelector('[aria-label="裁剪起点"]').closest('details').open=false`);
  await expand('骨架编辑');
  await js(`document.querySelector('[aria-label="重绑 skin:chain"]').closest('details').open=true;document.querySelector('[aria-label="重绑 skin:chain"]').click()`);
  await click('预览骨架编辑');
  await click('取消骨架计算');
  await wait(`!!${button('预览骨架编辑')}`);
  assert.equal((await read(sourcePath)).source, original.source);
  assert.equal(await js(`!!${button('确认骨架编辑')}`), false);
  await click('预览骨架编辑');
  await wait(`!!${button('确认骨架编辑')}`);
  assert.equal((await read(sourcePath)).source, original.source);
  await click('取消骨架编辑');
  await wait(`!!${button('预览骨架编辑')}`);
  await js(`document.querySelector('[aria-label="骨架编辑"]').closest('details').open=false`);
  await expand('权重编辑');
  await js(`[...document.querySelectorAll('summary')].find(e=>e.textContent==='自动权重与归一化').parentElement.open=true`);
  await click('预览自动权重');
  await click('取消权重计算');
  await wait(`!!${button('预览自动权重')}`);
  assert.equal((await read(sourcePath)).source, original.source);
  assert.equal(await js(`!!${button('确认权重变更')}`), false);
  await click('预览自动权重');
  await wait(`!!${button('确认权重变更')}`);
  assert.equal((await read(sourcePath)).source, original.source);
  await click('取消权重变更');
  await wait(`!!${button('预览自动权重')}`);
  const weightCanvas = `document.querySelector('[aria-label="权重绘制视图"]')`;
  await js(`${weightCanvas}.scrollIntoView({block:'center'})`);
  await wait(`${weightCanvas}?.dataset.viewportVisible==='true' && ${weightCanvas}.width>1`);
  const weightCapture = async () => {
    await js(`new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`);
    const rect = await js(`(()=>{const r=${weightCanvas}.getBoundingClientRect();return{x:Math.ceil(r.x)+2,y:Math.ceil(r.y)+2,width:Math.floor(r.width)-4,height:Math.floor(r.height)-4}})()`);
    return (await window.webContents.capturePage(rect)).toBitmap();
  };
  const weightBefore = await weightCapture();
  await js(`${weightCanvas}.style.visibility='hidden'`);
  await wait(`${weightCanvas}.dataset.viewportVisible==='false' && ${weightCanvas}.width===1 && ${weightCanvas}.height===1`);
  await js(`${weightCanvas}.style.removeProperty('visibility')`);
  await wait(`${weightCanvas}.dataset.viewportVisible==='true' && ${weightCanvas}.width>1`);
  assert.deepEqual(await weightCapture(), weightBefore);
  assert.equal((await read(sourcePath)).source, original.source);
  await js(`document.querySelector('[aria-label="权重编辑"]').closest('details').open=false`);
  await expand("动画压缩");
  await click("预览动画压缩");
  await click("取消动画计算");
  await wait(`!!${button("预览动画压缩")}`);
  assert.equal((await read(sourcePath)).source, original.source);
  assert.equal(await js(`!!${button("确认动画压缩")}`), false);
  const proposalIdsBefore = await js(
    `window.aiGameStudio.workspace.changeSets.list().then(r=>{if(!r.ok)throw Error(r.error.message);return r.value.map(p=>p.id)})`,
  );
  await click("预览动画压缩");
  await wait(
    `document.querySelector('[aria-label="动画压缩"]').textContent.includes('正在校验动画提案')`,
  );
  await click("取消动画计算");
  await wait(`!!${button("预览动画压缩")}`);
  assert.equal((await read(sourcePath)).source, original.source);
  assert.equal(await js(`!!${button("确认动画压缩")}`), false);
  const lateProposals = await js(
    `window.aiGameStudio.workspace.changeSets.list().then(r=>{if(!r.ok)throw Error(r.error.message);return r.value.filter(p=>!${JSON.stringify(proposalIdsBefore)}.includes(p.id)&&p.status!=='rejected')})`,
  );
  assert.deepEqual(lateProposals, []);
  await click("预览动画压缩");
  await wait(`!!${button("确认动画压缩")}`);
  assert.equal((await read(sourcePath)).source, original.source);
  await click("取消动画压缩");
  await click("预览动画压缩");
  await click("确认动画压缩");
  await wait(
    `document.querySelector('[aria-label="动画压缩"]').textContent.includes('正在准备动画审批')`,
  );
  await click("取消动画计算");
  await wait(`!!${button("确认动画压缩")}`);
  assert.equal((await read(sourcePath)).source, original.source);
  const cancelledApprovals = await js(
    `window.aiGameStudio.workspace.changeSets.list().then(r=>{if(!r.ok)throw Error(r.error.message);return r.value.filter(p=>p.status==='approved'||p.status==='applied')})`,
  );
  assert.deepEqual(cancelledApprovals, []);
  await click("确认动画压缩");
  await wait(`!!${button("预览动画压缩")}`);
  const compressed = await read(sourcePath);
  const count = (s: string) =>
    JSON.parse(s)
      .clips.flatMap((c: { tracks: { keys: unknown[] }[] }) => c.tracks)
      .reduce((n: number, t: { keys: unknown[] }) => n + t.keys.length, 0);
  assert(count(compressed.source) < count(original.source));
  // Scope history controls to compression, because other animation editors have their own history.
  const historyClick = async (label: string) => {
    const b = `[...document.querySelector('[aria-label="动画压缩"]').querySelectorAll('button')].find(b=>b.textContent===${JSON.stringify(label)}&&!b.disabled)`;
    await wait(`!!${b}`);
    await js(`${b}.click()`);
  };
  await historyClick("预览撤销");
  await historyClick("确认历史变更");
  await wait(
    `document.querySelector('[aria-label="动画压缩"]')?.getAttribute('aria-busy')!=='true'`,
  );
  assert.equal((await read(sourcePath)).source, original.source);
  await historyClick("预览重做");
  await historyClick("确认历史变更");
  await wait(`!!${button("预览动画压缩")}`);
  assert.equal((await read(sourcePath)).source, compressed.source);
  console.log("[p52-workbench] compression save and exact undo/redo passed");
  await sceneOpen();
  const before = silhouette(await capture("lod-original"));
  await click("新建时间 LOD");
  await field("LOD 2 距离", "0.5");
  await click("预览配置并绑定");
  await wait(`!!${button("确认 LOD 设置")}`);
  assert.equal((await read(scenePath)).source, originalScene.source);
  await click("取消 LOD 设置");
  await click("预览配置并绑定");
  await click("确认 LOD 设置");
  await click("继续编辑 LOD");
  const timeScene = await read(scenePath),
    policy = await read("animations/lod/distance.lod.json");
  assert.equal(data(timeScene.source).animationLod.lodHash, policy.hash);
  await expand("场景动画 LOD");
  await field("骨骼裁减起始距离", "0.5");
  await expand("骨骼 LOD 配置编辑");
  await click("新建骨骼裁减配置");
  await wait(`!!document.querySelector('[aria-label="取消保留 bone:arm"]')`);
  await js(
    `document.querySelector('[aria-label="取消保留 bone:arm"]').click()`,
  );
  await click("检测骨骼裁减误差");
  await click("预览骨骼配置并绑定");
  await click("确认 LOD 设置");
  await click("继续编辑 LOD");
  const combined = await read(scenePath),
    recipe = await read("animations/lod/reduced.bone-lod.json");
  assert.deepEqual(JSON.parse(recipe.source).inspection.keepBoneIds, []);
  assert.equal(data(combined.source).boneLod.resourceHash, recipe.hash);
  assert.deepEqual(
    data(combined.source).animation,
    data(originalScene.source).animation,
  );
  assert.deepEqual(silhouette(await capture("lod-reduced-rest")), before);
  await field("动画播放位置", "30");
  await click("预览动画定位");
  await click("确认播放设置");
  await click("继续编辑播放设置");
  const positioned = await read(scenePath),
    after = silhouette(await capture("lod-reduced-moved"));
  let changed = 0;
  for (let i = 0; i < before.length; i++) if (before[i] !== after[i]) changed++;
  assert(changed > 100, "LOD playback must change actual geometry: " + changed);
  // Exercise actual layout visibility, resource eviction, and fresh GPU reconstruction.
  for (const [property, value] of [
    ["display", "none"],
    ["visibility", "hidden"],
  ]) {
    await js(
      `document.querySelector('[data-engine-viewport="scene"]').style.setProperty(${JSON.stringify(property)},${JSON.stringify(value)})`,
    );
    await wait(
      `(()=>{const e=document.querySelector('[data-engine-viewport="scene"]');return e?.dataset.viewportVisible==='false' && e.dataset.animationResourcesReady==='0' && e.dataset.modelResourcesReady==='0' && [...e.querySelectorAll('canvas')].every(c=>c.width===1&&c.height===1)})()`,
    );
    assert.equal((await read(scenePath)).source, positioned.source);
    await js(
      `document.querySelector('[data-engine-viewport="scene"]').style.removeProperty(${JSON.stringify(property)})`,
    );
    await ready();
    assert.deepEqual(
      silhouette(await capture("lod-visibility-restored")),
      after,
    );
    assert.equal((await read(scenePath)).source, positioned.source);
    assert.equal((await read(sourcePath)).source, compressed.source);
  }
  console.log(
    "[p52-workbench] LOD authored, actual geometry moved: " + changed,
  );
  await js(
    `(async()=>{const a=window.aiGameStudio,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;};const p=u(await a.projects.current());u(await a.projects.close());u(await a.projects.open(p.root));})()`,
  );
  await new Promise<void>((resolve) => {
    window.webContents.once("did-finish-load", () => resolve());
    window.webContents.reload();
  });
  await wait(`!!document.querySelector('.ide-workspace')`);
  await sceneOpen();
  assert.equal((await read(scenePath)).source, positioned.source);
  assert.equal((await read(sourcePath)).source, compressed.source);
  assert.equal(
    (await read("animations/lod/reduced.bone-lod.json")).source,
    recipe.source,
  );
  assert.deepEqual(silhouette(await capture("lod-reopened")), after);
  await field("骨骼裁减起始距离", "100");
  await click("预览骨骼 LOD 绑定");
  await click("确认 LOD 设置");
  assert.deepEqual(silhouette(await capture("lod-full-bones")), after);
  await click("撤销 LOD 设置");
  await ready();
  assert.equal((await read(scenePath)).source, positioned.source);
  const geometry = [];
  for (const zoom of [1, 1.5]) {
    window.setBounds({ x: 80, y: 80, width: 960, height: 640 });
    window.webContents.setZoomFactor(zoom);
    await expand("场景动画 LOD");
    await js(
      `document.querySelector('[aria-label="场景动画 LOD"]').scrollIntoView({block:'start'});new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`,
    );
    const state = await js(
      `(()=>{const e=document.querySelector('[aria-label="场景动画 LOD"]');return{width:e.clientWidth,scroll:e.scrollWidth,fonts:[...e.querySelectorAll('input,select,button')].map(c=>parseFloat(getComputedStyle(c).fontSize))}})()`,
    );
    assert(state.scroll <= state.width + 2, JSON.stringify(state));
    assert(
      state.fonts.every((n: number) => n <= 12),
      JSON.stringify(state),
    );
    geometry.push({ zoom, ...state });
    writeFileSync(
      join(evidence, "lod-workbench-" + zoom + ".png"),
      (await window.webContents.capturePage()).toPNG(),
    );
  }
  writeFileSync(
    join(evidence, "lod-workbench.json"),
    JSON.stringify(
      {
        passed: true,
        compressionKeys: [count(original.source), count(compressed.source)],
        compressionUndoRedoExact: true,
        backgroundCancelNoWrite: true,
        weightCancelRetryNoWrite: true,
        skeletonCancelRetryNoWrite: true,
        keyAndTrimCancelRetryNoWrite: true,
        weightVisibilityRestorePixelsExact: true,
        proposalCancellationNoOrphan: true,
        approvalPreparationCancelledBeforeGrant: true,
        hiddenResourcesReleased: true,
        visibilityRestoredGeometryExact: true,
        visibilityPreservesAuthoredClock: true,
        policySceneBound: true,
        boneSceneBound: true,
        changedGeometryPixels: changed,
        reopenedFilesExact: true,
        reopenedGeometryExact: true,
        fullReducedGeometryExact: true,
        sceneRollbackExact: true,
        geometry,
      },
      null,
      2,
    ),
  );
}
