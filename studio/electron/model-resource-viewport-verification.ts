import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { nativeImage, type BrowserWindow } from 'electron';
import { verifyModelShapeParity } from './model-shape-parity-verification.ts';

/** Developer-assisted real IPC / WebGL probe. Not independent game production. */
export async function verifyModelResourceViewport(
  window: BrowserWindow,
  evidence: string,
  repository: string,
) {
  const js = (code: string) => window.webContents.executeJavaScript(code);
  const wait = async (expression: string) => {
    const deadline = Date.now() + 25000;
    while (!(await js(expression))) {
      if (Date.now() > deadline) {
        writeFileSync(
          join(evidence, 'resource-viewport-failure.png'),
          (await window.webContents.capturePage()).toPNG(),
        );
        throw new Error(expression);
      }
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
  };
  const root = await js(
    '(async()=>{const r=await window.aiGameStudio.workspace.snapshot();if(!r.ok)throw Error(r.error.message);return r.value.root})()',
  );
  const imagePath = 'assets/viewport-red.png';
  const png = nativeImage
    .createFromBitmap(Buffer.from([0, 0, 255, 255, 0, 0, 255, 255]), {
      width: 2,
      height: 1,
    })
    .toPNG();
  writeFileSync(join(root, imagePath), png);
  const manifestPath = join(root, 'assets/asset-manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.assets.push({
    id: 'image:viewport-red',
    path: imagePath,
    kind: 'image',
    status: 'ready',
    mime: 'image/png',
    bytes: png.length,
    sha256: createHash('sha256').update(png).digest('hex'),
  });
  writeFileSync(manifestPath, JSON.stringify(manifest));
  const setup = await js(`(async()=>{
    const api=window.aiGameStudio.workspace,unwrap=r=>{if(!r.ok)throw Error(r.error.message);return r.value},ex=async(c,i)=>unwrap(await api.execute(c,i));
    const path='models/viewport.model.json',resourceId='mesh:viewport',scene='scenes/binding-ui.scene.json';
    await ex('model.create',{path,expectedSourceHash:null,recipe:{schemaVersion:'1.0.0',generatorVersion:'forgepilot-static-1',modelId:'model:viewport',name:'Viewport',units:'meters',coordinateSystem:'right-handed-y-up',parameters:[],
      materials:[{id:'material:red',name:'Red',baseColor:[1,1,1,1],baseColorTexture:{resourceId:'image:viewport-red'}},{id:'material:green',name:'Green',baseColor:[0,1,0,1]}],
      parts:[-1,1].map(side=>({id:side<0?'part:left':'part:right',name:'Part',parentId:null,materialId:side<0?'material:red':'material:green',geometry:{kind:'box',size:[1,2,1]},transform:{translation:[side*0.7,0,0],rotation:[0,0,0,1],scale:[1,1,1]}}))}});
    let q=(await ex('model.resource.query',{path,resourceId})).data;
    await ex('model.resource.publish',{path,resourceId,expectedSourceHash:q.sourceHash,expectedManifestHash:q.manifestHash,expectedArtifactHash:q.artifactHash});
    q=(await ex('model.resource.query',{path,resourceId})).data;
    const sceneFile=unwrap(await api.readText(scene)),doc=JSON.parse(sceneFile.source),obj=doc.objects.find(o=>o.id==='test:binding-ui'),mesh=obj.components.find(c=>c.type==='render:mesh3d');
    await ex('model.resource.bind',{path,resourceId,scene,objectId:obj.id,componentId:mesh.id,expectedSceneHash:sceneFile.hash,expectedSourceHash:q.sourceHash,expectedManifestHash:q.manifestHash,expectedArtifactHash:q.artifactHash});
    await ex('scene.object.create',{scene,id:'test:viewport-camera',name:'Viewport camera'});
    const camera=JSON.parse(unwrap(await api.readText(scene)).source).objects.find(o=>o.id==='test:viewport-camera');
    await ex('scene.component.update',{scene,objectId:camera.id,componentId:camera.components.find(c=>c.type==='core:transform3d').id,data:{position:{x:0,y:2,z:8},rotation:{x:-12,y:0,z:0},scale:{x:1,y:1,z:1}}});
    await ex('scene.component.add',{scene,objectId:'test:viewport-camera',type:'render:camera3d',data:{primary:true,fieldOfView:58}});
    return {hash:q.artifactHash,path:q.artifactPath,componentId:mesh.id};
  })()`);
  console.log('[p37-resource-viewport] setup', JSON.stringify(setup));
  await js(
    `document.querySelector('.engine-viewport [title="刷新模型资源"]').click()`,
  );
  const ready = (hash: string) =>
    `document.querySelector('.engine-viewport[data-engine-viewport="scene"]')?.dataset.modelResourceKeys.includes(${JSON.stringify(`mesh:viewport@${hash}`)})`;
  await wait(ready(setup.hash));
  console.log('[p37-resource-viewport] first ready');
  const capture = async (name: string) => {
    await js(
      'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',
    );
    const rect = await js(
      `(()=>{const r=document.querySelector('.engine-viewport[data-engine-viewport="scene"]').getBoundingClientRect();return {x:Math.round(r.x),y:Math.round(r.y),width:Math.floor(r.width),height:Math.floor(r.height)}})()`,
    );
    const image = await window.webContents.capturePage(rect);
    writeFileSync(join(evidence, name), image.toPNG());
    const bytes = image.toBitmap();
    let red = 0,
      green = 0,
      blue = 0;
    for (let i = 0; i < bytes.length; i += 4) {
      const b = bytes[i],
        g = bytes[i + 1],
        r = bytes[i + 2];
      if (r > 70 && g < 20 && b < 20) red++;
      if (g > 70 && r < 20 && b < 20) green++;
      if (b > 70 && g < 20 && r < 20) blue++;
    }
    return { red, green, blue };
  };
  const first = await capture('resource-viewport-red-green.png');
  assert(first.red > 30 && first.green > 30, JSON.stringify(first));
  const contextFiles = [
    'models/viewport.model.json',
    'scenes/binding-ui.scene.json',
    'assets/asset-manifest.json',
    setup.path,
  ].map((path) => ({ path, bytes: readFileSync(join(root, path)) }));
  const contextRecovery = [];
  for (let cycle = 0; cycle < 2; cycle++) {
    await js(`(()=>{
      const canvas=document.querySelector('.engine-viewport[data-engine-viewport="scene"] .engine-viewport-webgl');
      const gl=canvas.getContext('webgl2'),extension=gl.getExtension('WEBGL_lose_context');
      if(!extension)throw Error('Actual context-loss extension unavailable');
      window.__p37RestoreContext=()=>extension.restoreContext();
      extension.loseContext();
    })()`);
    await wait(
      `document.querySelector('.engine-viewport[data-engine-viewport="scene"]')?.textContent.includes('图形上下文已丢失')`,
    );
    await js('window.__p37RestoreContext()');
    await wait(
      `!document.querySelector('.engine-viewport[data-engine-viewport="scene"]')?.textContent.includes('图形上下文已丢失')`,
    );
    const restored = await capture(`resource-context-restored-${cycle}.png`);
    assert.deepEqual(
      restored,
      first,
      'Restored GPU must rebuild mesh and embedded texture bindings.',
    );
    contextRecovery.push(restored);
  }
  await js('delete window.__p37RestoreContext');
  for (const file of contextFiles)
    assert.deepEqual(
      readFileSync(join(root, file.path)),
      file.bytes,
      file.path,
    );
  const setMesh = async (reference: string) => {
    await js(`(async()=>{
    const r=await window.aiGameStudio.workspace.execute('scene.component.update',{scene:'scenes/binding-ui.scene.json',objectId:'test:binding-ui',componentId:${JSON.stringify(setup.componentId)},data:{mesh:${JSON.stringify(reference)}}});
    if(!r.ok)throw Error(r.error.message);
  })()`);
    // This fixture calls IPC directly rather than Workbench.runAuthoring;
    // reload the scene through the same existing user-facing refresh action.
    await js(
      `document.querySelector('.engine-viewport [title="刷新模型资源"]').click()`,
    );
  };
  await setMesh('mesh:missing-probe');
  await wait(
    `document.querySelector('.engine-model-resource-status')?.textContent.includes('mesh:missing-probe (missing)')`,
  );
  writeFileSync(
    join(evidence, 'resource-viewport-missing-reference.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  const missingFrame = await js(
    `(()=>{const canvases=[...document.querySelectorAll('.engine-viewport[data-engine-viewport="scene"] canvas')];return canvases.some(c=>c.width===1&&c.height===1)})()`,
  );
  assert.equal(
    missingFrame,
    true,
    'Invalid reference must clear the stale GPU frame.',
  );
  const missingUi = await js(
    `(()=>{const s=document.querySelector('.engine-model-resource-status'),v=s.closest('.engine-viewport'),b=s.querySelector('button'),r=s.getBoundingClientRect(),vr=v.getBoundingClientRect();return {font:parseFloat(getComputedStyle(s).fontSize),appearance:getComputedStyle(b).appearance,inside:r.left>=vr.left&&r.right<=vr.right+1,overflow:s.scrollWidth>s.clientWidth+1}})()`,
  );
  assert(
    missingUi.font <= 12 &&
      missingUi.appearance === 'none' &&
      missingUi.inside &&
      !missingUi.overflow,
    JSON.stringify(missingUi),
  );
  await setMesh('mesh:viewport');
  await wait(ready(setup.hash));
  await wait(`!document.querySelector('.engine-model-resource-status')`);
  const repairedReference = await capture(
    'resource-viewport-reference-repaired.png',
  );
  assert.deepEqual(
    repairedReference,
    first,
    'Repairing the reference must restore the original model.',
  );
  const updated = await js(`(async()=>{
    const api=window.aiGameStudio.workspace,unwrap=r=>{if(!r.ok)throw Error(r.error.message);return r.value},ex=async(c,i)=>unwrap(await api.execute(c,i));
    const path='models/viewport.model.json',resourceId='mesh:viewport';let q=(await ex('model.resource.query',{path,resourceId})).data;
    await ex('model.edit',{path,expectedSourceHash:q.sourceHash,operations:[{kind:'material.set',material:{id:'material:green',name:'Blue',baseColor:[0,0,1,1]}}]});
    q=(await ex('model.resource.query',{path,resourceId})).data;
    await ex('model.resource.publish',{path,resourceId,expectedSourceHash:q.sourceHash,expectedManifestHash:q.manifestHash,expectedArtifactHash:q.artifactHash});
    return (await ex('model.resource.query',{path,resourceId})).data.artifactHash;
  })()`);
  assert.notEqual(updated, setup.hash);
  await js(
    `document.querySelector('.engine-viewport [title="刷新模型资源"]').click()`,
  );
  await wait(ready(updated));
  const second = await capture('resource-viewport-red-blue.png');
  assert(
    second.red > 30 && second.blue > 30 && second.green < 10,
    JSON.stringify(second),
  );
  const recovery = await js(`(async()=>{
    const api=window.aiGameStudio.workspace,unwrap=r=>{if(!r.ok)throw Error(r.error.message);return r.value},ex=async(c,i)=>unwrap(await api.execute(c,i));
    const path='models/viewport.model.json',resourceId='mesh:viewport';let q=(await ex('model.resource.query',{path,resourceId})).data;
    await ex('model.edit',{path,expectedSourceHash:q.sourceHash,operations:[{kind:'model.rename',name:'Recovery fixture'}]});
    q=(await ex('model.resource.query',{path,resourceId})).data;
    await ex('model.resource.publish',{path,resourceId,expectedSourceHash:q.sourceHash,expectedManifestHash:q.manifestHash,expectedArtifactHash:q.artifactHash});
    return (await ex('model.resource.query',{path,resourceId})).data;
  })()`);
  assert.notEqual(recovery.artifactHash, updated);
  const artifact = join(root, recovery.artifactPath);
  const validBytes = readFileSync(artifact);
  let errorUi;
  try {
    writeFileSync(artifact, Buffer.from('corrupt-resource-fixture'));
    await js(
      `document.querySelector('.engine-viewport [title="刷新模型资源"]').click()`,
    );
    await wait(
      `!!document.querySelector('.engine-model-resource-status button')`,
    );
    await js(
      `document.querySelector('.engine-model-resource-status button').focus()`,
    );
    errorUi = await js(`(()=>{
      const status=document.querySelector('.engine-model-resource-status'),button=status.querySelector('button'),viewport=status.closest('.engine-viewport');
      const s=getComputedStyle(button),r=status.getBoundingClientRect(),v=viewport.getBoundingClientRect();
      return {text:status.textContent,font:parseFloat(s.fontSize),appearance:s.appearance,height:button.getBoundingClientRect().height,
        focused:document.activeElement===button,inside:r.left>=v.left&&r.right<=v.right&&r.top>=v.top&&r.bottom<=v.bottom,
        horizontalOverflow:status.scrollWidth>status.clientWidth,viewportWidth:innerWidth,pixelRatio:devicePixelRatio};
    })()`);
    assert.match(errorUi.text, /mesh:viewport/u);
    assert.equal(errorUi.font, 10);
    assert.equal(errorUi.appearance, 'none');
    assert(errorUi.height >= 28 && errorUi.focused && errorUi.inside);
    assert.equal(errorUi.horizontalOverflow, false);
    await capture('resource-viewport-error.png');
    // A retry against the same broken bytes fails visibly, not an endless queue.
    await js(
      `document.querySelector('.engine-model-resource-status button').click()`,
    );
    await wait(
      `!!document.querySelector('.engine-model-resource-status') && !document.querySelector('.engine-model-resource-status button')`,
    );
    await wait(
      `!!document.querySelector('.engine-model-resource-status button')`,
    );
  } finally {
    writeFileSync(artifact, validBytes);
  }
  await js(
    `document.querySelector('.engine-model-resource-status button').click()`,
  );
  await wait(ready(recovery.artifactHash));
  await wait(`!document.querySelector('.engine-model-resource-status')`);
  const recovered = await capture('resource-viewport-recovered.png');
  assert(recovered.red > 30 && recovered.blue > 30 && recovered.green < 10);
  const missingBefore = [
    'models/viewport.model.json',
    'scenes/binding-ui.scene.json',
    'assets/asset-manifest.json',
  ].map((path) => ({ path, bytes: readFileSync(join(root, path)) }));
  const missingBackup = `${artifact}.missing-ui-test`;
  let physicalMissingUi;
  renameSync(artifact, missingBackup);
  try {
    await js(
      `document.querySelector('.engine-viewport [title="刷新模型资源"]').click()`,
    );
    await wait(
      `!!document.querySelector('.engine-model-resource-status button')`,
    );
    physicalMissingUi = await js(`(()=>{
      const n=document.querySelector('.engine-model-resource-status'),b=n.querySelector('button'),v=n.closest('.engine-viewport'),r=n.getBoundingClientRect(),vr=v.getBoundingClientRect();b.focus();
      return {text:n.textContent,inside:r.left>=vr.left&&r.right<=vr.right&&r.bottom<=vr.bottom,overflow:n.scrollWidth>n.clientWidth+1,focused:document.activeElement===b};
    })()`);
    assert.match(physicalMissingUi.text, /mesh:viewport/);
    assert.match(physicalMissingUi.text, /不存在|ENOENT|not found/i);
    assert(
      physicalMissingUi.inside &&
        !physicalMissingUi.overflow &&
        physicalMissingUi.focused,
    );
    assert.deepEqual(
      await capture('resource-physical-missing.png'),
      { red: 0, green: 0, blue: 0 },
      'Missing file must clear the cached model.',
    );
  } finally {
    renameSync(missingBackup, artifact);
  }
  await js(
    `document.querySelector('.engine-model-resource-status button').click()`,
  );
  await wait(ready(recovery.artifactHash));
  await wait(`!document.querySelector('.engine-model-resource-status')`);
  assert.deepEqual(await capture('resource-physical-restored.png'), recovered);
  for (const file of missingBefore)
    assert.deepEqual(
      readFileSync(join(root, file.path)),
      file.bytes,
      file.path,
    );
  assert.deepEqual(readFileSync(artifact), validBytes);
  const overridePath = 'assets/viewport-override.png';
  await js(`(()=>{
    const create=WebGL2RenderingContext.prototype.createTexture,remove=WebGL2RenderingContext.prototype.deleteTexture,upload=WebGL2RenderingContext.prototype.texImage2D,live=new Set();
    WebGL2RenderingContext.prototype.createTexture=function(...args){const value=create.apply(this,args);if(value)live.add(value);return value};
    WebGL2RenderingContext.prototype.deleteTexture=function(value){live.delete(value);return remove.call(this,value)};
    window.__resourceOverrideTextures=live;
    window.__resourceOverrideUploads=[];
    WebGL2RenderingContext.prototype.texImage2D=function(...args){if(args.at(-1) instanceof HTMLImageElement)window.__resourceOverrideUploads.push(args[2]);return upload.apply(this,args)};
    window.__resourceOverrideCleanup=()=>{WebGL2RenderingContext.prototype.createTexture=create;WebGL2RenderingContext.prototype.deleteTexture=remove;WebGL2RenderingContext.prototype.texImage2D=upload};
  })()`);
  const overridePng = nativeImage
    .createFromBitmap(Buffer.from([0, 255, 0, 255, 0, 255, 0, 255]), {
      width: 2,
      height: 1,
    })
    .toPNG();
  writeFileSync(join(root, overridePath), overridePng);
  const overrideManifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  overrideManifest.assets.push({
    id: 'image:viewport-override',
    path: overridePath,
    kind: 'image',
    status: 'ready',
    mime: 'image/png',
    bytes: overridePng.length,
    sha256: createHash('sha256').update(overridePng).digest('hex'),
  });
  writeFileSync(manifestPath, JSON.stringify(overrideManifest));
  // Delay one real image decoder failure until the model worker has completed.
  // Keep the requested URI stable, so only an explicit retry may replace it.
  await js(`(()=>{
    const NativeImage=window.Image,src=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src'),complete=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'complete');
    const target=${JSON.stringify(overridePng.toString('base64'))};let injected=false;
    window.__overrideImageAttempts=0;
    window.Image=new Proxy(NativeImage,{construct(type,args){const image=Reflect.construct(type,args);let requested='',pending=false;
      Object.defineProperty(image,'src',{get:()=>requested,set:value=>{
        requested=String(value);
        if(requested.includes(target)){
          window.__overrideImageAttempts++;
          if(!injected){injected=true;pending=true;window.__deliverOverrideFailure=()=>{pending=false;src.set.call(image,'data:image/png;base64,broken')};return;}
        }
        src.set.call(image,value);
      }});
      Object.defineProperty(image,'complete',{get:()=>pending?false:complete.get.call(image)});
      return image;
    }});
    window.__restoreOverrideImage=()=>{window.Image=NativeImage};
  })()`);
  const overrideComponent = await js(`(async()=>{
    const api=window.aiGameStudio.workspace,unwrap=r=>{if(!r.ok)throw Error(r.error.message);return r.value};
    const scene='scenes/binding-ui.scene.json',objectId='test:binding-ui';
    const obj=JSON.parse(unwrap(await api.readText(scene)).source).objects.find(o=>o.id===objectId),material=obj.components.find(c=>c.type==='render:material');
    if(material)throw Error('Fixture unexpectedly already has an object material');
    unwrap(await api.execute('scene.component.add',{scene,objectId,type:'render:material',data:{color:'#ffffff',texture:'image:viewport-override'}}));
    return JSON.parse(unwrap(await api.readText(scene)).source).objects.find(o=>o.id===objectId).components.find(c=>c.type==='render:material').id;
  })()`);
  await js(
    `document.querySelector('.engine-viewport [title="刷新模型资源"]').click()`,
  );
  await wait(ready(recovery.artifactHash));
  // Actual canvas evidence waits for the independent image loader; those Image
  // instances are not DOM children and cannot be observed via document.images.
  await wait(`typeof window.__deliverOverrideFailure==='function'`);
  await wait(
    `document.querySelector('.engine-model-resource-status')?.textContent.includes('加载覆盖贴图')`,
  );
  await js('window.__deliverOverrideFailure()');
  await wait(
    `document.querySelector('.engine-model-resource-status')?.textContent.includes('模型覆盖贴图载入失败：image:viewport-override')`,
  );
  await capture('resource-viewport-image-error.png');
  await js(
    `document.querySelector('.engine-model-resource-status button').click()`,
  );
  await wait('window.__overrideImageAttempts===2');
  await wait(`!document.querySelector('.engine-model-resource-status')`);
  await js('window.__restoreOverrideImage()');
  let overridden = await capture('resource-viewport-object-texture.png');
  const textureDeadline = Date.now() + 5000;
  while (
    !(overridden.green > 30 && overridden.red < 10 && overridden.blue < 10) &&
    Date.now() < textureDeadline
  )
    overridden = await capture('resource-viewport-object-texture.png');
  assert(
    overridden.green > 30 && overridden.red < 10 && overridden.blue < 10,
    JSON.stringify(overridden),
  );
  assert.equal(
    await js('window.__resourceOverrideTextures.size'),
    2,
    'Embedded and object textures are both resident',
  );
  const overrideSampling =
    await js(`(()=>{const gl=document.querySelector('.engine-viewport-webgl').getContext('webgl2');return {
    formats:window.__resourceOverrideUploads,min:gl.getTexParameter(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER),mag:gl.getTexParameter(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER),
    s:gl.getTexParameter(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S),t:gl.getTexParameter(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T),flip:gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL)};})()`);
  assert.deepEqual(overrideSampling, {
    formats: [35907],
    min: 9729,
    mag: 9729,
    s: 33071,
    t: 33071,
    flip: false,
  });
  // Controlled dimension metadata exercises the real budget/error/retry wiring
  // without deliberately allocating hundreds of MiB on the user's GPU.
  const budgetUploads = await js('window.__resourceOverrideUploads.length');
  const repaint = `Array.from(document.querySelectorAll('.engine-viewport button')).find(b=>b.textContent.trim()==='重置视图').click()`;
  await js(`(()=>{
    const width=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'naturalWidth'),height=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'naturalHeight');
    const target=${JSON.stringify(overridePng.toString('base64'))};
    Object.defineProperty(HTMLImageElement.prototype,'naturalWidth',{configurable:true,get(){return this.src.includes(target)?6144:width.get.call(this)}});
    Object.defineProperty(HTMLImageElement.prototype,'naturalHeight',{configurable:true,get(){return this.src.includes(target)?8192:height.get.call(this)}});
    window.__restoreBudgetDimensions=()=>{Object.defineProperty(HTMLImageElement.prototype,'naturalWidth',width);Object.defineProperty(HTMLImageElement.prototype,'naturalHeight',height)};
  })()`);
  let budgetUi;
  try {
    await js(repaint);
    await wait(
      `document.querySelector('.engine-model-resource-status')?.textContent.includes('VIEWPORT_RESOURCE_BUDGET_EXCEEDED')`,
    );
    budgetUi = await js(
      `(()=>{const n=document.querySelector('.engine-model-resource-status'),v=n.closest('.engine-viewport'),r=n.getBoundingClientRect(),b=v.getBoundingClientRect();return {text:n.textContent,inside:r.left>=b.left&&r.right<=b.right,overflow:n.scrollWidth>n.clientWidth+1}})()`,
    );
    assert(budgetUi.inside && !budgetUi.overflow);
    assert.match(budgetUi.text, /image:viewport-override/);
    assert.deepEqual(await capture('resource-combined-budget-error.png'), {
      red: 0,
      green: 0,
      blue: 0,
    });
    assert.equal(
      await js('window.__resourceOverrideUploads.length'),
      budgetUploads,
    );
  } finally {
    await js(
      'window.__restoreBudgetDimensions();delete window.__restoreBudgetDimensions',
    );
  }
  await js(repaint);
  await wait(`!document.querySelector('.engine-model-resource-status')`);
  assert.deepEqual(
    await capture('resource-combined-budget-recovered.png'),
    overridden,
  );
  await js(
    `(async()=>{const r=await window.aiGameStudio.workspace.execute('scene.component.remove',{scene:'scenes/binding-ui.scene.json',objectId:'test:binding-ui',componentId:${JSON.stringify(overrideComponent)}});if(!r.ok)throw Error(r.error.message)})()`,
  );
  await js(
    `document.querySelector('.engine-viewport [title="刷新模型资源"]').click()`,
  );
  await wait(ready(recovery.artifactHash));
  const restored = await capture(
    'resource-viewport-object-texture-removed.png',
  );
  assert(
    restored.red > 30 && restored.blue > 30 && restored.green < 10,
    JSON.stringify(restored),
  );
  assert.equal(
    await js('window.__resourceOverrideTextures.size'),
    1,
    'Removing the object texture releases its GPU allocation',
  );
  await js('window.__resourceOverrideCleanup()');
  // One shared resource used twice, plus an independent resource created through
  // the same authoring boundary. Colored columns are actual captured GPU pixels.
  const sharedSetup = await js(`(async()=>{
    const api=window.aiGameStudio.workspace,unwrap=r=>{if(!r.ok)throw Error(r.error.message);return r.value},ex=async(c,i)=>unwrap(await api.execute(c,i));
    const scene='scenes/binding-ui.scene.json',path='models/viewport.model.json',privatePath='models/private-viewport.model.json';
    let q=(await ex('model.resource.query',{path,resourceId:'mesh:viewport'})).data;
    await ex('model.duplicate',{sourcePath:path,path:privatePath,expectedSourceHash:q.sourceHash,modelId:'model:private-viewport',name:'Independent viewport'});
    let p=(await ex('model.resource.query',{path:privatePath,resourceId:'mesh:private-viewport'})).data;
    await ex('model.resource.publish',{path:privatePath,resourceId:'mesh:private-viewport',expectedSourceHash:p.sourceHash,expectedManifestHash:p.manifestHash,expectedArtifactHash:p.artifactHash});
    p=(await ex('model.resource.query',{path:privatePath,resourceId:'mesh:private-viewport'})).data;
    for(const [id,x,resourceId,sourcePath] of [['test:binding-ui',-3,'mesh:viewport',path],['test:shared-viewport',0,'mesh:viewport',path],['test:private-viewport',3,'mesh:private-viewport',privatePath]]){
      if(id!=='test:binding-ui'){
        await ex('scene.object.create',{scene,id,name:id});
        await ex('scene.component.add',{scene,objectId:id,type:'render:mesh3d',data:{}});
      }
      let file=unwrap(await api.readText(scene)),obj=JSON.parse(file.source).objects.find(o=>o.id===id);
      await ex('scene.component.update',{scene,objectId:id,componentId:obj.components.find(c=>c.type==='core:transform3d').id,data:{position:{x,y:0,z:0},rotation:{x:0,y:0,z:0},scale:{x:1,y:1,z:1}}});
      file=unwrap(await api.readText(scene));obj=JSON.parse(file.source).objects.find(o=>o.id===id);
      const r=(await ex('model.resource.query',{path:sourcePath,resourceId})).data;
      await ex('model.resource.bind',{path:sourcePath,resourceId,scene,objectId:id,componentId:obj.components.find(c=>c.type==='render:mesh3d').id,expectedSceneHash:file.hash,expectedSourceHash:r.sourceHash,expectedManifestHash:r.manifestHash,expectedArtifactHash:r.artifactHash});
    }
    const cam=JSON.parse(unwrap(await api.readText(scene)).source).objects.find(o=>o.id==='test:viewport-camera');
    await ex('scene.component.update',{scene,objectId:cam.id,componentId:cam.components.find(c=>c.type==='core:transform3d').id,data:{position:{x:0,y:4,z:18},rotation:{x:-12,y:0,z:0},scale:{x:1,y:1,z:1}}});
    return {privateHash:p.artifactHash,privateArtifact:p.artifactPath,origin:p.sourceOrigin};
  })()`);
  assert.equal(sharedSetup.origin.modelId, 'model:viewport');
  const sceneBytes = readFileSync(join(root, 'scenes/binding-ui.scene.json'));
  const privateBytes = readFileSync(join(root, sharedSetup.privateArtifact));
  const refresh = () =>
    js(
      `document.querySelector('.engine-viewport [title="刷新模型资源"]').click()`,
    );
  await refresh();
  await wait(ready(recovery.artifactHash));
  await wait(
    `document.querySelector('.engine-viewport[data-engine-viewport="scene"]')?.dataset.modelResourceKeys.includes(${JSON.stringify(`mesh:private-viewport@${sharedSetup.privateHash}`)})`,
  );
  const bands = async (name: string) => {
    await capture(name);
    const image = nativeImage.createFromPath(join(evidence, name));
    const { width, height } = image.getSize(),
      bytes = image.toBitmap();
    const runs: {
      color: string;
      start: number;
      end: number;
      pixels: number;
    }[] = [];
    for (let x = 0; x < width; x++) {
      const counts = { red: 0, green: 0, blue: 0 };
      for (let y = 0; y < height; y++) {
        const i = (y * width + x) * 4,
          b = bytes[i],
          g = bytes[i + 1],
          r = bytes[i + 2];
        if (r > 70 && g < 20 && b < 20) counts.red++;
        if (g > 70 && r < 20 && b < 20) counts.green++;
        if (b > 70 && g < 20 && r < 20) counts.blue++;
      }
      const [color, pixels] = Object.entries(counts).sort(
        (a, b) => b[1] - a[1],
      )[0];
      if (pixels < 4) continue;
      const previous = runs.at(-1);
      // One-pixel grid overlays may interrupt a face; do not bridge part gaps.
      if (previous && previous.color === color && previous.end >= x - 2) {
        previous.end = x;
        previous.pixels += pixels;
      } else runs.push({ color, start: x, end: x, pixels });
    }
    return runs.filter((run) => run.pixels > 20);
  };
  const sharedBefore = await bands('resource-viewport-shared-before.png');
  assert.deepEqual(
    sharedBefore.map((run) => run.color),
    ['red', 'blue', 'red', 'blue', 'red', 'blue'],
    JSON.stringify(sharedBefore),
  );
  const sharedHash = await js(`(async()=>{
    const api=window.aiGameStudio.workspace,unwrap=r=>{if(!r.ok)throw Error(r.error.message);return r.value},ex=async(c,i)=>unwrap(await api.execute(c,i));
    const path='models/viewport.model.json',resourceId='mesh:viewport';let q=(await ex('model.resource.query',{path,resourceId})).data;
    await ex('model.edit',{path,expectedSourceHash:q.sourceHash,operations:[{kind:'material.set',material:{id:'material:green',name:'Shared green',baseColor:[0,1,0,1]}}]});
    q=(await ex('model.resource.query',{path,resourceId})).data;
    const impact=(await ex('model.resource.references',{resourceId})).data;
    await ex('model.resource.publish',{path,resourceId,expectedSourceHash:q.sourceHash,expectedManifestHash:q.manifestHash,expectedArtifactHash:q.artifactHash,expectedReferenceRevision:impact.revision});
    return (await ex('model.resource.query',{path,resourceId})).data.artifactHash;
  })()`);
  assert.notEqual(sharedHash, recovery.artifactHash);
  await refresh();
  await wait(ready(sharedHash));
  const sharedAfter = await bands('resource-viewport-shared-after.png');
  assert.deepEqual(
    sharedAfter.map((run) => run.color),
    ['red', 'green', 'red', 'green', 'red', 'blue'],
    JSON.stringify(sharedAfter),
  );
  assert.deepEqual(
    sharedAfter.slice(4),
    sharedBefore.slice(4),
    'Independent instance retains the same colored pixel bands.',
  );
  assert.deepEqual(
    readFileSync(join(root, 'scenes/binding-ui.scene.json')),
    sceneBytes,
  );
  assert.deepEqual(
    readFileSync(join(root, sharedSetup.privateArtifact)),
    privateBytes,
  );
  return {
    shapeParity:
      process.env.AIGAME_STUDIO_P37_SHAPE_PARITY === '1'
        ? await verifyModelShapeParity(window, repository, root, evidence)
        : undefined,
    realRendererIpc: true,
    actualWebGlContextRecovery: contextRecovery,
    missingReferenceDiagnosticAndRepair: true,
    missingReferenceUi: missingUi,
    hashReload: true,
    first,
    second,
    errorUi,
    corruptArtifactRetryRecovery: true,
    physicalMissingUi,
    physicalMissingArtifactRetryRecovery: true,
    recovered,
    overridden,
    objectTextureRemovalRestoresEmbedded: true,
    objectTextureGpuReleased: true,
    combinedBudgetUi: budgetUi,
    combinedBudgetControlledMetadataRecovery: true,
    overrideSampling,
    asynchronousImageErrorAndExplicitRetry: true,
    sharedInstancesPixelUpdate: { before: sharedBefore, after: sharedAfter },
    independentInstancePixelPreserved: true,
    independentAcceptance: false,
  };
}
