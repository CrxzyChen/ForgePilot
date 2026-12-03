import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
export async function verifyMorphRetargetWorkbench(
  window: BrowserWindow,
  evidence: string,
) {
  const js = async (code: string) => {
    try {
      return await window.webContents.executeJavaScript(code);
    } catch (error) {
      throw Error('Workbench script failed: ' + code + '; ' + String(error));
    }
  };
  const wait = async (code: string) => {
    for (let i = 0; i < 400; i++) {
      if (await js(code)) return;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw Error(code + ': ' + (await js('document.body.innerText')));
  };
  const button = (label: string) =>
    `Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()===${JSON.stringify(label)}&&!b.disabled)`;
  const click = async (label: string) => {
    await wait(`!!${button(label)}`);
    await js(`${button(label)}.click()`);
  };
  const field = async (label: string, value: string) => {
    await js(
      `(()=>{const e=document.querySelector('[aria-label="${label}"]');if(!e||e.disabled)throw Error('Missing ${label}');const s=e instanceof HTMLSelectElement;Object.getOwnPropertyDescriptor(s?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event(s?'change':'input',{bubbles:true}));})()`,
    );
  };
  const read = (path: string) =>
    js(
      `window.aiGameStudio.workspace.readText(${JSON.stringify(path)}).then(r=>{if(!r.ok)throw Error(r.error.message);return r.value})`,
    );
  const open = async (path: string) => {
    const selector = JSON.stringify(`.tree-row[title^="${path}"]`);
    await wait(`!!document.querySelector(${selector})`);
    await js(`document.querySelector(${selector}).click()`);
  };
  const scenePath = 'scenes/main.game.json',
    sourcePath = process.env.AIGAME_STUDIO_MORPH_SOURCE!;
  const initialScene = await read(scenePath),
    initialData = JSON.parse(initialScene.source).objects[0].components[1].data;
  const morph = initialData.morph,
    profilePath = morph.retarget.profilePath;
  const initialProfile = await read(profilePath);
  const editor = async () => {
    await open(sourcePath);
    await wait(`!!document.querySelector('[aria-label="表情重定向编辑"]')`);
    await js(
      `document.querySelector('[aria-label="表情重定向编辑"]').closest('details').open=true`,
    );
    await field('表情动作源', morph.retarget.sourcePath);
    await field('映射源表情', morph.retarget.morphPath);
    await field('映射目标表情', morph.morphPath);
    await field('表情映射文件路径', profilePath);
    await click('读取表情映射');
    await wait(`!!${button('预览表情映射')}`);
  };
  const scene = async () => {
    await open(scenePath);
    await wait(`!!document.querySelector('.outline-object-select')`);
    await js(`document.querySelector('.outline-object-select').click()`);
    await wait(`!!document.querySelector('[aria-label="场景变形绑定"]')`);
  };
  const ready = () =>
    wait(
      `document.querySelector('[data-engine-viewport="scene"]')?.getAttribute('data-animation-resources-ready')==='1'&&!document.querySelector('.engine-model-resource-status')`,
    );
  const capture = async (name: string) => {
    await ready();
    await js(
      `new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`,
    );
    const rect = await js(
      `(()=>{const r=document.querySelector('[data-engine-viewport="scene"]').getBoundingClientRect();return {x:Math.ceil(r.x),y:Math.ceil(r.y),width:Math.floor(r.width),height:Math.floor(r.height)}})()`,
    );
    const image = await window.webContents.capturePage(rect);
    writeFileSync(join(evidence, name + '.png'), image.toPNG());
    return image.toBitmap();
  };
  window.setBounds({ x: 80, y: 80, width: 1440, height: 1000 });
  await wait(`!!document.querySelector('.ide-workspace')`);
  await editor();
  await field('表情scale 1', '1.5');
  await field('表情bias 1', '0.1');
  await click('预览表情映射');
  await wait(`!!${button('确认表情映射')}`);
  assert.equal((await read(profilePath)).source, initialProfile.source);
  await click('取消表情映射');
  assert.equal((await read(profilePath)).source, initialProfile.source);
  await click('预览表情映射');
  await click('确认表情映射');
  await wait(`!!${button('预览表情映射')}`);
  const edited = await read(profilePath);
  assert.equal(JSON.parse(edited.source).mapping[0].scale, 1.5);
  console.log('[p51-morph-retarget-workbench] profile edit saved');
  await scene();
  await click('预览变形绑定 / 刷新版本');
  await wait(`!!${button('确认变形绑定')}`);
  assert.equal((await read(scenePath)).source, initialScene.source);
  await click('确认变形绑定');
  await wait(`!!${button('撤销变形绑定')}`);
  await ready();
  const refreshed = await read(scenePath),
    data = JSON.parse(refreshed.source).objects[0].components[1].data;
  assert.equal(data.morph.retarget.profileHash, edited.hash);
  assert.deepEqual(data.animation, initialData.animation);
  assert.deepEqual(data.morph.weights, initialData.morph.weights);
  const before = await capture('retarget-before-seek');
  await click('继续编辑变形绑定');
  await field('动画播放位置', '60');
  await click('预览动画定位');
  await click('确认播放设置');
  await click('继续编辑播放设置');
  await wait(`!!${button('预览动画定位')}`);
  await ready();
  const positioned = await read(scenePath);
  assert.equal(
    JSON.parse(positioned.source).objects[0].components[1].data.animation.state
      .positionTick,
    60,
  );
  const after = await capture('retarget-after-seek');
  assert.equal(before.length, after.length);
  let changed = 0;
  for (let i = 0; i < before.length; i++)
    if (Math.abs(before[i] - after[i]) > 2) changed++;
  assert(changed > 10, 'Retarget seek must change rendered pixels');
  // This technical fixture is unlit. Compare its black triangle silhouette,
  // excluding cyan selection bounds and viewport text/grid changes.
  const silhouette = (pixels: Buffer) =>
    Buffer.from(
      Array.from({ length: pixels.length / 4 }, (_, i) =>
        pixels[i * 4] < 3 && pixels[i * 4 + 1] < 3 && pixels[i * 4 + 2] < 3
          ? 1
          : 0,
      ),
    );
  const beforeShape = silhouette(before),
    afterShape = silhouette(after);
  let changedGeometry = 0;
  for (let i = 0; i < beforeShape.length; i++)
    if (beforeShape[i] !== afterShape[i]) changedGeometry++;
  assert(
    changedGeometry > 100,
    'Seek must change geometry, not only viewport overlays',
  );
  console.log(
    '[p51-morph-retarget-workbench] binding refresh and rendered seek passed',
  );
  await js(
    `(async()=>{const a=window.aiGameStudio,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;};const p=u(await a.projects.current());u(await a.projects.close());u(await a.projects.open(p.root));})()`,
  );
  window.webContents.reload();
  await wait(`!!document.querySelector('.ide-workspace')`);
  await editor();
  await wait(
    `document.querySelector('[aria-label="表情scale 1"]')?.value==='1.5'`,
  );
  assert.equal((await read(profilePath)).source, edited.source);
  await scene();
  await ready();
  assert.equal((await read(scenePath)).source, positioned.source);
  const reopened = await capture('retarget-reopened');
  assert.deepEqual(
    silhouette(reopened),
    afterShape,
    'Reopened geometry must be exact',
  );
  await editor();
  await click('预览撤销');
  await click('确认历史变更');
  await wait(`!!${button('预览重做')}`);
  assert.equal((await read(profilePath)).source, initialProfile.source);
  await scene();
  await click('预览变形绑定 / 刷新版本');
  await click('确认变形绑定');
  await wait(`!!${button('撤销变形绑定')}`);
  await ready();
  const restored = JSON.parse((await read(scenePath)).source).objects[0]
    .components[1].data;
  assert.equal(restored.morph.retarget.profileHash, initialProfile.hash);
  assert.equal(restored.animation.state.positionTick, 60);
  writeFileSync(
    join(evidence, 'morph-retarget-workbench.json'),
    JSON.stringify(
      {
        passed: true,
        profileEdited: true,
        previewCancelNoWrite: true,
        bindingRefreshed: true,
        playbackAndOverridesPreserved: true,
        seekChangedChannels: changed,
        seekChangedGeometryPixels: changedGeometry,
        reopenedGeometryExact: true,
        projectReopen: true,
        profileUndoExact: true,
        rebindAfterUndo: true,
      },
      null,
      2,
    ),
  );
}
