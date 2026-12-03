import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import { verifyAnimationRetargetRoot } from './animation-retarget-root-verification.ts';
export async function verifyAnimationRetargetEditor(
  window: BrowserWindow,
  evidence: string,
) {
  if (process.env.AIGAME_STUDIO_RETARGET_ROOT === '1')
    return verifyAnimationRetargetRoot(window, evidence);
  const js = (code: string) => window.webContents.executeJavaScript(code);
  const wait = async (code: string) => {
    for (let i = 0; i < 400; i++) {
      if (await js(code)) return;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw Error(code + ': ' + (await js('document.body.innerText')));
  };
  const prefix = '.animation-retarget-editor';
  const button = (text: string) =>
    `Array.from(document.querySelectorAll('${prefix} button')).find(b=>b.textContent.trim()===${JSON.stringify(text)})`;
  const click = async (text: string) => {
    await wait(`${button(text)}&&!${button(text)}.disabled`);
    await js(`${button(text)}.click()`);
  };
  const field = async (label: string, value: string) => {
    await js(
      `(()=>{const e=document.querySelector('${prefix} [aria-label="${label}"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
  };
  const resource = 'animations/retarget/motion.retarget.json';
  const read = () =>
    js(
      `window.aiGameStudio.workspace.readText('${resource}').then(r=>r.ok?r.value.source:null)`,
    );
  const open = async () => {
    const path = process.env.AIGAME_STUDIO_RETARGET_TARGET!;
    const selector = `.tree-row[title^="${path}"]`;
    await wait(`!!document.querySelector(${JSON.stringify(selector)})`);
    await js(`document.querySelector(${JSON.stringify(selector)}).click()`);
    await wait(`!!document.querySelector('.animation-retarget-details')`);
    await js(`document.querySelector('.animation-retarget-details').open=true`);
    await field('重定向动作源路径', process.env.AIGAME_STUDIO_RETARGET_SOURCE!);
  };
  const idle = () =>
    wait(
      `document.querySelector('${prefix}').getAttribute('aria-busy')==='false'&&!${button('确认动作映射')}`,
    );
  window.setBounds({ x: 80, y: 80, width: 1440, height: 1000 });
  await open();
  assert.equal(await read(), null);
  await click('新建动作映射');
  await click('添加骨骼映射');
  await field('位移比例 1', '1.6');
  await click('预览动作映射');
  await wait(`!!${button('确认动作映射')}`);
  assert.equal(await read(), null);
  assert(
    await js(
      `document.querySelector('${prefix} [aria-label="位移比例 1"]').matches(':disabled')`,
    ),
  );
  await click('取消动作映射');
  await idle();
  assert.equal(await read(), null);
  await click('预览动作映射');
  await click('确认动作映射');
  await idle();
  const created = await read();
  assert.equal(JSON.parse(created).mapping[0].translationScale, 1.6);
  await field('位移比例 1', '0.8');
  await click('预览动作映射');
  assert.equal(await read(), created);
  await click('确认动作映射');
  await idle();
  const edited = await read();
  assert.equal(JSON.parse(edited).mapping[0].translationScale, 0.8);
  await js(
    `(async()=>{const a=window.aiGameStudio,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;};const p=u(await a.projects.current());u(await a.projects.close());u(await a.projects.open(p.root));})()`,
  );
  window.webContents.reload();
  await wait(`!!document.querySelector('.ide-workspace')`);
  await open();
  await click('读取动作映射');
  await wait(
    `document.querySelector('${prefix} [aria-label="位移比例 1"]')?.value==='0.8'`,
  );
  assert.equal(await read(), edited);
  await click('预览撤销');
  await click('确认历史变更');
  await wait(
    `document.querySelector('${prefix} [aria-label="位移比例 1"]')?.value==='1.6'`,
  );
  assert.equal(await read(), created);
  const geometry = [];
  for (const zoom of [1, 1.5]) {
    window.setBounds({ x: 80, y: 80, width: 960, height: 640 });
    window.webContents.setZoomFactor(zoom);
    await js(
      `document.querySelector('${prefix}').scrollIntoView({block:'start'});new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`,
    );
    const state = await js(
      `(()=>{const e=document.querySelector('${prefix}');return{scroll:e.scrollWidth,width:e.clientWidth,controls:[...e.querySelectorAll('input,select,button')].map(c=>({font:parseFloat(getComputedStyle(c).fontSize),width:c.getBoundingClientRect().width}))};})()`,
    );
    assert(state.scroll <= state.width + 2, JSON.stringify(state));
    assert(
      state.controls.every(
        (c: { font: number; width: number }) => c.font <= 12 && c.width > 0,
      ),
    );
    geometry.push({ zoom, ...state });
    writeFileSync(
      join(evidence, `retarget-${zoom}.png`),
      (await window.webContents.capturePage()).toPNG(),
    );
  }
  window.webContents.setZoomFactor(1);
  window.setBounds({ x: 80, y: 80, width: 1440, height: 1000 });
  const sceneInfo = await js(
    `(async()=>{const a=window.aiGameStudio.workspace,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;};const path=JSON.parse(u(await a.readText('project.aigame.json')).source).entry.scene;return{path,source:u(await a.readText(path)).source};})()`,
  );
  const sceneRead = () =>
    js(
      `window.aiGameStudio.workspace.readText(${JSON.stringify(sceneInfo.path)}).then(r=>r.value.source)`,
    );
  const sceneOpen = async () => {
    await wait(
      `!!document.querySelector('.tree-row[title^="${sceneInfo.path}"]')`,
    );
    await js(
      `document.querySelector('.tree-row[title^="${sceneInfo.path}"]').click()`,
    );
    await wait(
      `!!Array.from(document.querySelectorAll('.outline-object-select')).find(e=>e.textContent.includes('Workshop robot'))`,
    );
    await js(
      `Array.from(document.querySelectorAll('.outline-object-select')).find(e=>e.textContent.includes('Workshop robot')).click()`,
    );
    await wait(`!!document.querySelector('.scene-animation-retarget')`);
    await js(`document.querySelector('.scene-animation-retarget').open=true`);
  };
  const sceneClick = async (label: string) => {
    const b = `Array.from(document.querySelectorAll('.scene-animation-editor button')).find(b=>b.textContent.trim()===${JSON.stringify(label)}&&!b.disabled)`;
    await wait(`!!${b}`);
    await js(`${b}.click()`);
  };
  const select = async (label: string, value: string) =>
    js(
      `(()=>{const e=document.querySelector('.scene-animation-editor [aria-label="${label}"]');e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
  const ready = () =>
    wait(
      `document.querySelector('[data-engine-viewport="scene"]')?.getAttribute('data-animation-resources-ready')==='1'`,
    );
  const capture = async (name: string) => {
    await ready();
    await js(
      'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
    );
    const rect = await js(
      `(()=>{const r=document.querySelector('[data-engine-viewport="scene"] canvas').getBoundingClientRect();return{x:Math.round(r.x)+4,y:Math.round(r.y)+4,width:Math.floor(r.width)-8,height:Math.floor(r.height)-8};})()`,
    );
    const image = await window.webContents.capturePage(rect);
    writeFileSync(join(evidence, name + '.png'), image.toPNG());
    return image.toBitmap();
  };
  await sceneOpen();
  await select('目标动画源', process.env.AIGAME_STUDIO_RETARGET_TARGET!);
  await select('提供动作的源', process.env.AIGAME_STUDIO_RETARGET_SOURCE!);
  await select('场景动作映射', process.env.AIGAME_STUDIO_RETARGET_PROFILE!);
  await sceneClick('读取重定向片段');
  await wait(
    `document.querySelector('[aria-label="重定向动作片段"]')?.options.length>1`,
  );
  await select('重定向动作片段', process.env.AIGAME_STUDIO_RETARGET_CLIP!);
  await sceneClick('预览重定向绑定 / 刷新修订');
  assert.equal(await sceneRead(), sceneInfo.source);
  await sceneClick('取消动画绑定');
  assert.equal(await sceneRead(), sceneInfo.source);
  await sceneClick('预览重定向绑定 / 刷新修订');
  await sceneClick('确认动画绑定');
  await ready();
  const bound = await sceneRead();
  const animation = (text: string) =>
    JSON.parse(text)
      .objects.flatMap(
        (o: { components: { data: { animation?: unknown } }[] }) =>
          o.components,
      )
      .find((c: { data: { animation?: unknown } }) => c.data.animation).data
      .animation;
  assert.equal(animation(bound).schemaVersion, '1.4.0');
  await sceneClick('撤销动画绑定');
  await wait(`!document.querySelector('[aria-label="实例播放设置"]')`);
  assert.equal(await sceneRead(), sceneInfo.source);
  await sceneClick('预览重定向绑定 / 刷新修订');
  await sceneClick('确认动画绑定');
  await sceneClick('继续编辑动画绑定');
  const rest = await capture('retarget-scene-rest');
  await js(
    `(()=>{const e=document.querySelector('[aria-label="动画播放位置"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'15');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await sceneClick('预览动画定位');
  await sceneClick('确认播放设置');
  await sceneClick('继续编辑播放设置');
  const posed = await capture('retarget-scene-posed');
  assert(!rest.equals(posed), 'Donor pose must deform target scene mesh');
  const beforeRefresh = await sceneRead();
  const profilePath = process.env.AIGAME_STUDIO_RETARGET_PROFILE!;
  const removeIndex = await js(
    `(async()=>{const api=window.aiGameStudio.workspace,u=r=>{if(!r.ok)throw Error(r.error.message);return JSON.parse(r.value.source);};const source=u(await api.readText(${JSON.stringify(process.env.AIGAME_STUDIO_RETARGET_SOURCE)}));const profile=u(await api.readText(${JSON.stringify(profilePath)}));const clip=source.clips.find(c=>c.id===${JSON.stringify(process.env.AIGAME_STUDIO_RETARGET_CLIP)});const bone=clip.tracks.find(t=>t.target.kind==='bone'&&t.path==='rotation').target.id;return profile.mapping.findIndex(m=>m.sourceBoneId===bone);})()`,
  );
  assert(removeIndex >= 0);
  await open();
  await field('重定向映射文件路径', profilePath);
  await click('读取动作映射');
  await click(`移除映射 ${removeIndex + 1}`);
  await click('预览动作映射');
  await click('确认动作映射');
  await idle();
  assert.equal(
    await sceneRead(),
    beforeRefresh,
    'Mapping edit cannot silently rewrite scene',
  );
  await sceneOpen();
  const stale = await js(
    `(async()=>{const a=window.aiGameStudio.workspace;const source=await a.readText(${JSON.stringify(process.env.AIGAME_STUDIO_RETARGET_SOURCE)});const target=await a.readText(${JSON.stringify(process.env.AIGAME_STUDIO_RETARGET_TARGET)});return a.execute('animation.retarget.sample',{sourcePath:${JSON.stringify(process.env.AIGAME_STUDIO_RETARGET_SOURCE)},targetPath:${JSON.stringify(process.env.AIGAME_STUDIO_RETARGET_TARGET)},profilePath:${JSON.stringify(profilePath)},expectedSourceHash:source.value.hash,expectedTargetHash:target.value.hash,expectedProfileHash:${JSON.stringify(animation(beforeRefresh).retarget.profileHash)},clipId:${JSON.stringify(process.env.AIGAME_STUDIO_RETARGET_CLIP)},simulationTick:15,simulationTicksPerSecond:60,loop:true});})()`,
  );
  assert.equal(stale.ok, false, 'Old profile revision must reject');
  assert.match(JSON.stringify(stale.error), /ANIMATION_RETARGET_STALE/);
  assert.match(JSON.stringify(stale.error), /expectedProfileHash/);
  await sceneClick('预览重定向绑定 / 刷新修订');
  assert.equal(await sceneRead(), beforeRefresh);
  await sceneClick('确认动画绑定');
  assert.deepEqual(
    animation(await sceneRead()).state,
    animation(beforeRefresh).state,
  );
  const savedScene = await sceneRead();
  assert.notEqual(
    animation(savedScene).retarget.profileHash,
    animation(beforeRefresh).retarget.profileHash,
  );
  const refreshed = await capture('retarget-scene-refreshed');
  assert(
    !posed.equals(refreshed),
    'Removing the animated bone mapping must change target pixels',
  );
  await js(
    `(async()=>{const a=window.aiGameStudio,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;};const p=u(await a.projects.current());u(await a.projects.close());u(await a.projects.open(p.root));})()`,
  );
  window.webContents.reload();
  await wait(`!!document.querySelector('.ide-workspace')`);
  await sceneOpen();
  assert.equal(await sceneRead(), savedScene);
  const reopened = await capture('retarget-scene-reopened');
  assert(
    refreshed.equals(reopened),
    'Retarget scene pixels must survive project reopen',
  );
  const inspectorGeometry = [];
  for (const zoom of [1, 1.5]) {
    window.setBounds({ x: 80, y: 80, width: 960, height: 640 });
    window.webContents.setZoomFactor(zoom);
    await js(
      `document.querySelector('.scene-animation-retarget').scrollIntoView({block:'start'});new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`,
    );
    const state = await js(
      `(()=>{const e=document.querySelector('.scene-animation-retarget');return{scroll:e.scrollWidth,width:e.clientWidth,controls:[...e.querySelectorAll('select,button,summary,p')].map(c=>({font:parseFloat(getComputedStyle(c).fontSize),width:c.getBoundingClientRect().width}))};})()`,
    );
    assert(state.scroll <= state.width + 2, JSON.stringify(state));
    assert(
      state.controls.every(
        (c: { font: number; width: number }) => c.font <= 12 && c.width > 0,
      ),
    );
    inspectorGeometry.push({ zoom, ...state });
    writeFileSync(
      join(evidence, `retarget-inspector-${zoom}.png`),
      (await window.webContents.capturePage()).toPNG(),
    );
  }
  writeFileSync(
    join(evidence, 'retarget-scene.json'),
    JSON.stringify(
      {
        status: 'passed',
        previewNoWrite: true,
        cancelNoWrite: true,
        undoExact: true,
        posed: true,
        refreshPreservesState: true,
        mappingEditPreservesScene: true,
        staleRevisionRejected: true,
        staleDiagnostic: stale.error,
        refreshedRevisionAndPixels: true,
        inspectorGeometry,
        reopenedSceneExact: true,
        reopenedPixelsExact: true,
      },
      null,
      2,
    ),
  );
  writeFileSync(
    join(evidence, 'retarget-editor.json'),
    JSON.stringify({ status: 'passed', created, edited, geometry }, null, 2),
  );
  console.log('[p51-retarget-editor]', evidence);
}
