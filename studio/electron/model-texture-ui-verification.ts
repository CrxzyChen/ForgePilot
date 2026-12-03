import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { nativeImage, type BrowserWindow } from 'electron';

export async function verifyModelTextureUi(
  window: BrowserWindow,
  evidence: string,
) {
  const js = (code: string) => window.webContents.executeJavaScript(code);
  const wait = async (expression: string) => {
    const deadline = Date.now() + 25000;
    while (!(await js(expression))) {
      if (Date.now() > deadline) {
        writeFileSync(
          join(evidence, 'model-texture-failure.png'),
          (await window.webContents.capturePage()).toPNG(),
        );
        throw new Error(`Texture UI timeout: ${expression}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  };
  const root = await js(
    '(async()=>{const r=await window.aiGameStudio.workspace.snapshot();if(!r.ok)throw Error(r.error.message);return r.value.root})()',
  );
  const imagePath = 'assets/texture-ui.png',
    modelPath = 'models/texture-ui.model.json';
  const png = (green: boolean) =>
    nativeImage
      .createFromBitmap(
        Buffer.from(
          Array.from({ length: 4 }, () =>
            green ? [0, 255, 0, 255] : [0, 0, 255, 255],
          ).flat(),
        ),
        { width: 2, height: 2 },
      )
      .toPNG();
  const setTexture = (green: boolean, corrupt = false, quadrants = false) => {
    const bytes = corrupt
      ? Buffer.from('invalid png fixture')
      : quadrants
        ? nativeImage
            .createFromBitmap(
              Buffer.from([
                0, 0, 255, 255, 0, 255, 0, 255, 255, 0, 0, 255, 255, 255, 255,
                255,
              ]),
              { width: 2, height: 2 },
            )
            .toPNG()
        : png(green);
    writeFileSync(join(root, imagePath), bytes);
    const manifestPath = join(root, 'assets/asset-manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    manifest.assets = [
      ...manifest.assets.filter(
        (row: { id: string }) => row.id !== 'image:texture-ui',
      ),
      {
        id: 'image:texture-ui',
        path: imagePath,
        kind: 'image',
        status: 'ready',
        mime: 'image/png',
        bytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      },
    ];
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  };
  setTexture(false);
  writeFileSync(
    join(root, modelPath),
    JSON.stringify(
      {
        schemaVersion: '1.0.0',
        generatorVersion: 'forgepilot-static-1',
        modelId: 'model:texture-ui',
        name: 'Texture UI',
        units: 'meters',
        coordinateSystem: 'right-handed-y-up',
        parameters: [],
        materials: [
          { id: 'material:paint', name: 'Paint', baseColor: [1, 1, 1, 1] },
        ],
        parts: [
          {
            id: 'part:plane',
            name: 'Plane',
            parentId: null,
            materialId: 'material:paint',
            geometry: { kind: 'plane', size: [2, 2] },
            transform: {
              translation: [0, 0, 0],
              rotation: [0, 0, 0, 1],
              scale: [1, 1, 1],
            },
          },
        ],
      },
      null,
      2,
    ) + '\n',
  );
  await wait(`!!document.querySelector('.tree-row[title^="${modelPath}"]')`);
  await js(
    `document.querySelector('.tree-row[title^="${modelPath}"]').click()`,
  );
  await wait(
    `!!document.querySelector('[aria-label="底色贴图 material:paint"]') && document.querySelector('.model-editor')?.dataset.modelStatus==='ready'`,
  );
  await js(
    `(()=>{const s=document.querySelector('[aria-label="底色贴图 material:paint"]');s.scrollIntoView({block:'center'});s.focus();s.value='image:texture-ui';s.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await wait(
    `document.querySelector('[aria-label="底色贴图 material:paint"]')?.value==='image:texture-ui' && document.querySelector('.model-editor')?.dataset.modelStatus==='ready'`,
  );
  const style = await js(
    `(()=>{const s=document.querySelector('[aria-label="底色贴图 material:paint"]'),c=getComputedStyle(s),p=document.querySelector('.model-inspector');return {font:parseFloat(c.fontSize),appearance:c.appearance,height:s.getBoundingClientRect().height,overflow:p.scrollWidth>p.clientWidth+1}})()`,
  );
  assert.equal(style.font, 10);
  assert.equal(style.appearance, 'none');
  assert(style.height >= 28);
  assert.equal(style.overflow, false);
  const frame = async () => {
    const rect = await js(
      `(()=>{const r=document.querySelector('.model-preview-stage canvas').getBoundingClientRect();return {x:Math.ceil(r.x+10),y:Math.ceil(r.y+10),width:Math.floor(r.width-20),height:Math.floor(r.height-20)}})()`,
    );
    return window.webContents.capturePage(rect);
  };
  const count = async () => {
    const bytes = (await frame()).toBitmap();
    let red = 0,
      green = 0;
    for (let i = 0; i < bytes.length; i += 4) {
      if (bytes[i + 2] > 80 && bytes[i + 2] > bytes[i + 1] * 1.5) red++;
      if (bytes[i + 1] > 80 && bytes[i + 1] > bytes[i + 2] * 1.5) green++;
    }
    return { red, green };
  };
  await js(
    'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',
  );
  const red = await count();
  assert(red.red > 100, JSON.stringify(red));
  writeFileSync(
    join(evidence, 'model-texture-red.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  setTexture(true);
  const deadline = Date.now() + 25000;
  let green = await count();
  while (green.green < 100 || green.red > red.red / 2) {
    assert(Date.now() < deadline, JSON.stringify(green));
    await new Promise((resolve) => setTimeout(resolve, 100));
    green = await count();
  }
  writeFileSync(
    join(evidence, 'model-texture-green.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  for (let iteration = 0; iteration < 3; iteration++) {
    await js(
      `[...document.querySelectorAll('.model-editor-toolbar button')].find(b=>b.textContent==='源文件').click()`,
    );
    await wait('window.__p36GpuFixture.textures.size===0');
    await js(
      `[...document.querySelectorAll('.model-editor-toolbar button')].find(b=>b.textContent==='模型').click()`,
    );
    await wait(
      `document.querySelector('.model-editor')?.dataset.modelStatus==='ready'`,
    );
    assert.equal(await js('window.__p36GpuFixture.textures.size'), 2);
  }
  setTexture(true, true);
  await wait(
    `document.querySelector('.model-editor')?.dataset.modelStatus==='failed'`,
  );
  assert(
    (await count()).green > 100,
    'Failed image replacement must retain the last valid GPU frame.',
  );
  assert(
    await js(
      `document.querySelector('.model-preview-notice')?.textContent.includes('旧预览')`,
    ),
  );
  writeFileSync(
    join(evidence, 'model-texture-error.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  setTexture(true);
  await wait(
    `document.querySelector('.model-editor')?.dataset.modelStatus==='ready'`,
  );
  setTexture(false, false, true);
  await js(`document.querySelector('[aria-label="沿 Y 轴观察"]').click()`);
  const scanQuadrants = async () => {
    const image = await frame(),
      bytes = image.toBitmap(),
      width = image.getSize().width;
    const groups = Array.from({ length: 4 }, () => ({ count: 0, x: 0, y: 0 }));
    for (let i = 0; i < bytes.length; i += 4) {
      const [b, g, r] = [bytes[i], bytes[i + 1], bytes[i + 2]];
      const at =
        r > 100 && r > g * 1.5 && r > b * 1.5
          ? 0
          : g > 100 && g > r * 1.5 && g > b * 1.5
            ? 1
            : b > 100 && b > r * 1.5 && b > g * 1.5
              ? 2
              : r > 180 && g > 180 && b > 180
                ? 3
                : -1;
      if (at < 0) continue;
      groups[at].count++;
      groups[at].x += (i / 4) % width;
      groups[at].y += Math.floor(i / 4 / width);
    }
    return groups.map((group) => ({
      ...group,
      x: group.x / Math.max(1, group.count),
      y: group.y / Math.max(1, group.count),
    }));
  };
  const quadrantDeadline = Date.now() + 25000;
  let quadrants = await scanQuadrants();
  while (quadrants.some((group) => group.count < 100)) {
    assert(Date.now() < quadrantDeadline, JSON.stringify(quadrants));
    await new Promise((resolve) => setTimeout(resolve, 100));
    quadrants = await scanQuadrants();
  }
  assert(
    quadrants[0].x < quadrants[1].x &&
      quadrants[0].y < quadrants[2].y &&
      quadrants[2].x < quadrants[3].x &&
      quadrants[1].y < quadrants[3].y,
    JSON.stringify(quadrants),
  );
  writeFileSync(
    join(evidence, 'model-texture-uv.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await js(
    `(()=>{const s=document.querySelector('[aria-label="底色贴图 material:paint"]');s.value='';s.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await wait(
    `document.querySelector('[aria-label="底色贴图 material:paint"]')?.value==='' && document.querySelector('.model-editor')?.dataset.modelStatus==='ready'`,
  );
  return {
    style,
    red,
    green,
    selectedViaInspector: true,
    updatedByResourceHash: true,
    removedViaSharedCommand: true,
    failureRetainsFrameAndRecovers: true,
    gpuTexturesReleasedOnModeSwitch: true,
    uvQuadrants: quadrants,
  };
}
