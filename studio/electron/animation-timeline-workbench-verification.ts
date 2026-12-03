import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { nativeImage, type BrowserWindow } from 'electron';

export async function verifyAnimationTimelineWorkbench(
  window: BrowserWindow,
  evidence: string,
) {
  window.setBounds({ x: 80, y: 80, width: 1440, height: 1000 });
  const js = (code: string) => window.webContents.executeJavaScript(code);
  const capture = async (name: string) => {
    await js(
      'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
    );
    writeFileSync(
      join(evidence, name + '.png'),
      (await window.webContents.capturePage()).toPNG(),
    );
  };
  const wait = async (code: string) => {
    for (let i = 0; i < 400; i++) {
      if (await js(code)) return;
      await new Promise((r) => setTimeout(r, 25));
    }
    await capture('timeline-failure');
    throw Error(
      'Timeline Workbench timeout: ' +
        code +
        ': ' +
        (await js('document.body.innerText')),
    );
  };
  const fixture = await js(
    `(async()=>{const a=window.aiGameStudio.workspace,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;},manifest=JSON.parse(u(await a.readText('project.aigame.json')).source),scene=JSON.parse(u(await a.readText(manifest.entry.scene)).source),path=scene.objects.flatMap(o=>o.components).find(c=>c.data.animation).data.animation.sourcePath,source=u(await a.readText(path)).source;return {path,source,clips:JSON.parse(source).clips.map(c=>c.id)};})()`,
  );
  const scope = '.animation-timeline-pose';
  const click = async (label: string) => {
    const selector = `Array.from(document.querySelectorAll('${scope} button')).find(b=>b.textContent.trim()===${JSON.stringify(label)}&&!b.disabled)`;
    await wait(`!!(${selector})`);
    await js(`${selector}.click()`);
  };
  const open = async () => {
    const row = `document.querySelector('.tree-row[title^="${fixture.path}"]')`;
    await wait(`!!(${row})`);
    await js(`${row}.click()`);
    await wait(
      `!!document.querySelector('.animation-editor')&&!!document.querySelector('${scope} [data-source-tick]')`,
    );
  };
  const sourceText = () =>
    js(
      `window.aiGameStudio.workspace.readText(${JSON.stringify(fixture.path)}).then(r=>r.value.source)`,
    );
  await open();
  await wait(
    `document.querySelector('.animation-timeline-mesh [data-engine-viewport]')?.getAttribute('data-animation-resources-ready')==='1'&&document.querySelector('.animation-timeline-mesh [data-engine-viewport]')?.getAttribute('data-model-resources-ready')==='1'`,
  );
  await js(
    'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
  );
  const meshCapture = async (name: string) => {
    const r = await js(
      `(()=>{const r=document.querySelector('.animation-timeline-mesh canvas').getBoundingClientRect();return {x:Math.round(r.x),y:Math.round(r.y),width:Math.round(r.width),height:Math.round(r.height)};})()`,
    );
    const png = (await window.webContents.capturePage(r)).toPNG();
    writeFileSync(join(evidence, name + '.png'), png);
    return png;
  };
  const initialMesh = await meshCapture('mesh-frame0');
  const viewportCapture = async () => {
    await js(
      'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
    );
    const rect = await js(
      `(()=>{const r=document.querySelector('.animation-timeline-mesh [data-engine-viewport]').getBoundingClientRect();return {x:Math.round(r.x),y:Math.round(r.y),width:Math.round(r.width),height:Math.round(r.height)};})()`,
    );
    return (await window.webContents.capturePage(rect)).toPNG();
  };
  const noBounds = await viewportCapture();
  await click('当前帧三维包围盒');
  const withBounds = await viewportCapture();
  assert.equal(
    await js(
      `document.querySelector('.animation-timeline-mesh canvas[data-bounds-edge-count]').dataset.boundsEdgeCount`,
    ),
    '12',
  );
  assert(
    !noBounds.equals(withBounds),
    'Animated projected bounds must be visible',
  );
  writeFileSync(join(evidence, 'animated-projected-bounds.png'), withBounds);
  await click('当前帧三维包围盒');
  assert(
    noBounds.equals(await viewportCapture()),
    'Bounds toggle must restore the original image',
  );
  const weightedBones = [
    ...new Set<string>(
      JSON.parse(fixture.source).skins[0].vertices.flatMap(
        (v: { influences: { boneId: string; weight: number }[] }) =>
          v.influences.filter((i) => i.weight > 0).map((i) => i.boneId),
      ),
    ),
  ];
  const setWeightBone = async (bone: string) => {
    await js(
      `(()=>{const e=document.querySelector('[aria-label="权重观察骨骼"]');e.value=${JSON.stringify(bone)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
    return viewportCapture();
  };
  const weightFirst = await setWeightBone(weightedBones[0]);
  const pixels = nativeImage.createFromBuffer(weightFirst).toBitmap();
  let red = 0,
    blue = 0,
    green = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 2] > 200 && pixels[i] < 70 && pixels[i + 1] < 70) red++;
    if (pixels[i] > 200 && pixels[i + 2] < 70 && pixels[i + 1] < 70) blue++;
    if (pixels[i + 1] > 200 && pixels[i] < 90 && pixels[i + 2] < 90) green++;
  }
  assert(
    (red > 20 || green > 20) && blue > 20,
    `Weight map needs influenced and uninfluenced pixels: ${red}/${blue}`,
  );
  if (
    JSON.parse(fixture.source).skins[0].vertices.some(
      (v: { influences: { weight: number }[] }) =>
        v.influences.some((i) => i.weight === 0.5),
    )
  )
    assert(green > 20, 'Half-weight vertices must produce green pixels');
  writeFileSync(join(evidence, 'weights-first.png'), weightFirst);
  const vertices = JSON.parse(fixture.source).skins[0].vertices as {
    influences: { boneId: string; weight: number }[];
  }[];
  const weightSignature = (bone: string) =>
    JSON.stringify(
      vertices.map(
        (v) => v.influences.find((i) => i.boneId === bone)?.weight ?? 0,
      ),
    );
  const otherBone = weightedBones.find(
    (b) => weightSignature(b) !== weightSignature(weightedBones[0]),
  );
  assert(otherBone, 'Fixture needs two distinct bone weight distributions');
  const weightSecond = await setWeightBone(otherBone);
  assert(
    !weightFirst.equals(weightSecond),
    'Bone selection must change the weight map',
  );
  writeFileSync(join(evidence, 'weights-second.png'), weightSecond);
  assert(
    noBounds.equals(await setWeightBone('')),
    'Weight view must restore the original material',
  );
  await click('根运动轨迹');
  await wait(`!!document.querySelector('.skeleton-trajectory')`);
  const trajectory = JSON.parse(
    await js(
      `document.querySelector('.skeleton-trajectory').getAttribute('data-samples')`,
    ),
  );
  assert.equal(trajectory.length, 65);
  assert.equal(trajectory[0].tick, 0);
  assert.equal(
    trajectory[64].tick,
    JSON.parse(fixture.source).clips[0].durationTicks,
  );
  if (
    JSON.parse(fixture.source).clips[0].tracks.some(
      (t: { id: string }) => t.id === 'track:root-observation',
    )
  ) {
    assert.equal(trajectory[64].position[0] - trajectory[0].position[0], 1);
    assert.equal(trajectory[64].position[2] - trajectory[0].position[2], 0.5);
    await js(
      `(()=>{const e=document.querySelector('[aria-label="骨架观察方向"]');e.value='xz';e.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('.animation-skeleton-preview').scrollIntoView({block:'center'});})()`,
    );
    const coordinates = await js(
      `document.querySelector('.skeleton-trajectory').getAttribute('points')`,
    );
    const projected = coordinates
      .split(' ')
      .map((p: string) => p.split(',').map(Number));
    assert(Math.abs(projected[64][0] - projected[0][0]) > 10);
    assert(Math.abs(projected[64][1] - projected[0][1]) > 5);
    await capture('root-trajectory-visible');
    await js(
      `document.querySelector('.animation-timeline-mesh').scrollIntoView({block:'center'})`,
    );
  }
  assert.equal(
    await js(
      `document.querySelectorAll('[aria-label="时间轴动画片段"] option').length`,
    ),
    2,
  );
  assert(
    (await js(`document.querySelectorAll('.animation-track').length`)) > 0,
  );
  await js(
    `Array.from(document.querySelectorAll('.animation-track button')).find(b=>b.getAttribute('aria-label')==='关键帧 T=0.25 秒').click()`,
  );
  await wait(
    `document.querySelector('${scope} [data-source-tick]')?.getAttribute('data-source-tick')==='15'`,
  );
  await click('下一帧');
  await wait(
    `document.querySelector('${scope} [data-source-tick]')?.getAttribute('data-source-tick')==='16'`,
  );
  await capture('timeline-frame16');
  const changedMesh = await meshCapture('mesh-frame16');
  assert(
    !changedMesh.equals(initialMesh),
    'Timeline did not change skinned mesh pixels',
  );
  await click('播放预览');
  await wait(
    `Number(document.querySelector('${scope} [data-source-tick]')?.getAttribute('data-source-tick'))>16`,
  );
  await click('暂停预览');
  await wait(
    `document.querySelector('${scope}')?.getAttribute('aria-busy')==='false'`,
  );
  const held = await js(
    `document.querySelector('${scope} [data-source-tick]').getAttribute('data-source-tick')`,
  );
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(
    await js(
      `document.querySelector('${scope} [data-source-tick]').getAttribute('data-source-tick')`,
    ),
    held,
  );
  await js(
    `(()=>{const e=document.querySelector('[aria-label="时间轴动画片段"]');e.value=${JSON.stringify(fixture.clips[1])};e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await wait(
    `document.querySelector('${scope} [data-source-tick]')?.getAttribute('data-source-tick')==='0'`,
  );
  assert.equal(await sourceText(), fixture.source);
  await capture('timeline-second-clip');
  await js(
    `(async()=>{const a=window.aiGameStudio,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;};const p=u(await a.projects.current());u(await a.projects.close());u(await a.projects.open(p.root));})()`,
  );
  window.webContents.reload();
  await wait(`!!document.querySelector('.ide-workspace')`);
  await open();
  assert.equal(await sourceText(), fixture.source);
  window.setBounds({ x: 80, y: 80, width: 960, height: 640 });
  window.webContents.setZoomFactor(1.5);
  await new Promise((r) => setTimeout(r, 120));
  await js(
    `document.querySelector('${scope} [data-source-tick]').scrollIntoView({block:'center',inline:'nearest'})`,
  );
  await capture('timeline-reopened-150');
  const geometry = await js(
    `(()=>{const e=document.querySelector('.animation-editor'),p=document.querySelector('${scope}'),s=p.querySelector('svg');return {editor:e.getBoundingClientRect().toJSON(),pose:p.getBoundingClientRect().toJSON(),svg:s.getBoundingClientRect().toJSON(),font:getComputedStyle(p.querySelector('button')).fontSize};})()`,
  );
  assert(
    geometry.svg.width > 50 && geometry.svg.height > 50,
    JSON.stringify(geometry),
  );
  assert(parseFloat(geometry.font) <= 12, JSON.stringify(geometry));
  assert(
    Math.min(geometry.svg.bottom, geometry.editor.bottom) -
      Math.max(geometry.svg.top, geometry.editor.top) >
      geometry.svg.height * 0.8,
    JSON.stringify(geometry),
  );
  window.webContents.setZoomFactor(1);
  window.setBounds({ x: 80, y: 80, width: 1440, height: 1000 });
  await js(`document.querySelector('.animation-key-details').open=true`);
  await wait(`!!document.querySelector('[aria-label="关键帧时间"]')`);
  await js(
    `document.querySelector('.animation-key-details').scrollIntoView({block:'start',inline:'nearest'})`,
  );
  const editedClipId = await js(
    `document.querySelector('[aria-label="时间轴动画片段"]').value`,
  );
  const editClick = async (text: string) => {
    const target = `Array.from(document.querySelectorAll('.animation-key-editor button')).find(b=>b.textContent.trim()===${JSON.stringify(text)}&&!b.disabled)`;
    await wait(`!!(${target})`);
    await js(`${target}.click()`);
  };
  await js(
    `(()=>{const e=document.querySelector('[aria-label="关键帧时间"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'1');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await editClick('预览修改关键帧');
  await wait(
    `document.querySelector('.animation-key-editor').textContent.includes('变更已预览')`,
  );
  assert.equal(await sourceText(), fixture.source, 'Preview wrote the source');
  await editClick('确认动画编辑');
  await wait(
    `!!Array.from(document.querySelectorAll('.animation-key-editor button')).find(b=>b.textContent==='预览撤销'&&!b.disabled)`,
  );
  const edited = JSON.parse(await sourceText());
  assert.equal(
    edited.clips.find((c: { id: string }) => c.id === editedClipId).tracks[0]
      .keys[0].tick,
    1,
  );
  await js(
    `document.querySelector('.animation-key-details').scrollIntoView({block:'start',inline:'nearest'})`,
  );
  await wait(
    `(()=>{const r=document.querySelector('.animation-key-editor').getBoundingClientRect();return r.top>=0 && r.bottom<window.innerHeight})()`,
  );
  await capture('timeline-key-edit-applied');
  await editClick('预览撤销');
  await editClick('确认历史变更');
  await wait(
    `document.querySelector('.animation-history')?.getAttribute('aria-busy')==='false'`,
  );
  await wait(
    `document.querySelector('.animation-key-editor').getAttribute('aria-busy')==='false'`,
  );
  assert.equal(
    await sourceText(),
    fixture.source,
    'Undo failed to restore exact source',
  );
  const numberField = async (label: string, value: string) =>
    js(
      `(()=>{const e=document.querySelector('[aria-label="${label}"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
  const applyEdit = async () => {
    await editClick('确认动画编辑');
    await wait(
      `!!Array.from(document.querySelectorAll('.animation-key-editor button')).find(b=>b.textContent==='预览撤销'&&!b.disabled)`,
    );
    return JSON.parse(await sourceText()).clips.find(
      (c: { id: string }) => c.id === editedClipId,
    );
  };
  const undoEdit = async () => {
    await editClick('预览撤销');
    await editClick('确认历史变更');
    await wait(
      `document.querySelector('.animation-history')?.getAttribute('aria-busy')==='false'`,
    );
    await wait(
      `document.querySelector('.animation-key-editor').getAttribute('aria-busy')==='false'`,
    );
    assert.equal(await sourceText(), fixture.source);
  };
  await js(
    `(()=>{const e=document.querySelector('.animation-scrubber input[type="range"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,String(1/60));e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await editClick('在播放头添加');
  const added = await applyEdit();
  assert.equal(added.tracks[0].keys.length, 6);
  assert.equal(added.tracks[0].keys[1].tick, 1);
  await undoEdit();
  await editClick('预览删除关键帧');
  assert.equal((await applyEdit()).tracks[0].keys.length, 4);
  await undoEdit();
  await js(
    `(()=>{const e=document.querySelector('[aria-label="轨道插值"]');e.value='STEP';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await editClick('预览插值变更');
  assert.equal((await applyEdit()).tracks[0].interpolation, 'STEP');
  await undoEdit();
  await js(`document.querySelector('.animation-clip-trim').open=true`);
  await numberField('裁剪起点', '5');
  await numberField('裁剪终点', '45');
  await editClick('预览片段裁剪');
  await wait(
    `!!document.querySelector('.animation-key-editor [data-trim-report]')`,
  );
  assert.equal(await sourceText(), fixture.source);
  await js(
    `document.querySelector('.animation-key-editor [data-trim-report]').scrollIntoView({block:'center',inline:'nearest'})`,
  );
  await capture('timeline-trim-preview');
  assert.equal((await applyEdit()).durationTicks, 40);
  await undoEdit();
  writeFileSync(
    join(evidence, 'timeline-workbench.json'),
    JSON.stringify(
      {
        status: 'PASS',
        fixture,
        held,
        geometry,
        reopened: true,
        keyEditApplyUndo: true,
        keyAddDeleteInterpolationTrim: true,
      },
      null,
      2,
    ),
  );
  console.log('[p50-timeline-workbench] ' + evidence);
}
