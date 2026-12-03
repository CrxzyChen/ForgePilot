import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
export async function verifyAnimationImportWorkbench(
  window: BrowserWindow,
  evidence: string,
) {
  const js = (code: string) => window.webContents.executeJavaScript(code);
  const wait = async (code: string) => {
    for (let i = 0; i < 600; i++) {
      if (await js(code)) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(
      `Animation import timed out: ${code}: ${await js('document.body.innerText')}`,
    );
  };
  const click = async (text: string, scope = 'dialog') => {
    const selector = `Array.from(document.querySelectorAll('${scope} button')).find(b=>b.textContent.trim()===${JSON.stringify(text)}&&!b.disabled)`;
    await wait(`!!(${selector})`);
    await js(`${selector}.click()`);
  };
  const select = async (label: string, value: string) => {
    await js(
      `(()=>{const e=document.querySelector('[aria-label="${label}"]');e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
  };
  await wait('!!document.querySelector(".ide-workspace")');
  await js('document.querySelector(\'[aria-label="导入动画 GLB"]\').click()');
  await wait('!!document.querySelector("dialog[open]")');
  await select('动画 GLB 文件', 'source.glb');
  await select('动画缺少法线时', 'generate-flat');
  await click('检查动画');
  await wait('document.querySelector("dialog").innerText.includes("检查通过")');
  await click('预览导入变更');
  await wait(
    'document.querySelector("dialog").innerText.includes("文件变更预览")',
  );
  await click('确认导入动画');
  await wait('document.querySelector("dialog").innerText.includes("已导入")');
  writeFileSync(
    join(evidence, 'animation-import-confirmed.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await click('打开动画');
  await wait('!document.querySelector("dialog[open]")');
  await wait('!!document.querySelector(".animation-source-inspector")');
  await click('读取动画', '.animation-source-inspector');
  await wait(
    'document.querySelector(".animation-source-inspector").innerText.includes("已读取 1 个片段")',
  );
  assert(
    await js(
      `document.querySelector(".animation-editor").innerText.includes("${process.env.AIGAME_STUDIO_P48_CHAIN === '1' ? 6 : 2} tracks")`,
    ),
    'Imported clip missing from document timeline',
  );
  await js("document.querySelectorAll('.animation-track button')[1].click()");
  await wait(
    "document.querySelector('.animation-scrubber input[type=range]').value==='1'",
  );
  await click('读取姿态', '.animation-source-inspector');
  await wait('!!document.querySelector(".animation-pose-list")');
  await click('校验依赖', '.animation-source-inspector');
  await wait(
    'document.querySelector(".animation-source-inspector").innerText.includes("依赖通过")',
  );
  assert(await js('document.documentElement.scrollWidth<=innerWidth+1'));
  for (const zoom of [1, 1.5]) {
    window.webContents.setZoomFactor(zoom);
    await js(
      'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
    );
    const style = await js(
      `(()=>{const aside=document.querySelector('.animation-editor > aside'),select=aside.querySelector('select');return {overflow:aside.scrollWidth>aside.clientWidth+1,font:parseFloat(getComputedStyle(select).fontSize),appearance:getComputedStyle(select).appearance};})()`,
    );
    assert(!style.overflow, JSON.stringify(style));
    assert(
      style.font <= 12 && style.appearance === 'none',
      JSON.stringify(style),
    );
  }
  writeFileSync(
    join(evidence, 'animation-import-opened.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  writeFileSync(
    join(evidence, 'animation-import-workbench.json'),
    JSON.stringify(
      {
        status: 'PASS',
        scope:
          'Full Workbench import, refresh, open, source timeline and inspector; no scene GPU playback acceptance',
      },
      null,
      2,
    ),
  );
  window.webContents.setZoomFactor(1);
  const bindingFixture = await js(`(async()=>{
    const api=window.aiGameStudio.workspace,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;},exec=async(c,i)=>u(await api.execute(c,i));
    const snapshot=u(await api.snapshot()),asset=snapshot.assets.find(a=>a.kind==='mesh');
    const sourcePath=snapshot.files.find(f=>/^animations\\/[a-f0-9]{64}\\.animation\\.json$/.test(f.path)).path;
    const scene='scenes/animation-binding.scene.json',objectId='test:animation-binding';
    await exec('scene.create',{path:scene,name:'Animation binding',space:'3d'});
    await exec('scene.object.create',{scene,id:objectId,name:'Animated target'});
    await exec('scene.component.add',{scene,objectId,type:'render:mesh3d',data:{mesh:asset.id}});
    await exec('scene.object.create',{scene,id:'test:animation-second',name:'Second animated instance'});
    await exec('scene.component.add',{scene,objectId:'test:animation-second',type:'render:mesh3d',data:{mesh:asset.id}});
    await exec('scene.transform.move',{scene,objectId,value:{x:-1,y:0,z:0}});
    await exec('scene.transform.move',{scene,objectId:'test:animation-second',value:{x:1.3,y:0,z:0}});
    return {scene,sourcePath,before:u(await api.readText(scene)).source};
  })()`);
  await wait(
    `!!document.querySelector('.tree-row[title^="${bindingFixture.scene}"]')`,
  );
  await js(
    `document.querySelector('.tree-row[title^="${bindingFixture.scene}"]').click()`,
  );
  await wait(
    `Array.from(document.querySelectorAll('.outline-object-select')).some(e=>e.textContent.includes('Animated target'))`,
  );
  await js(
    `Array.from(document.querySelectorAll('.outline-object-select')).find(e=>e.textContent.includes('Animated target')).click()`,
  );
  await wait(`!!document.querySelector('[aria-label="场景动画绑定"]')`);
  await select('绑定动画源', bindingFixture.sourcePath);
  const bindingScope = '[aria-label="场景动画绑定"]';
  await click('读取可绑定片段', bindingScope);
  await wait(`!!document.querySelector('[aria-label="绑定动画片段"]')`);
  await click('预览动画绑定', bindingScope);
  await wait(
    `document.querySelector('[aria-label="场景动画绑定"]').innerText.includes('确认动画绑定')`,
  );
  const readScene = () =>
    js(
      `window.aiGameStudio.workspace.readText(${JSON.stringify(bindingFixture.scene)})`,
    );
  assert.equal((await readScene()).value.source, bindingFixture.before);
  await click('确认动画绑定', bindingScope);
  await wait(
    `document.querySelector('[aria-label="场景动画绑定"]').innerText.includes('场景动画已保存')`,
  );
  const bound = (await readScene()).value.source;
  assert(
    JSON.parse(bound).objects.some(
      (o: { components: { data: Record<string, unknown> }[] }) =>
        o.components.some((c) => !!c.data.animation),
    ),
  );
  await wait(
    `document.querySelector('[data-engine-viewport="scene"]')?.getAttribute('data-animation-resources-ready')==='1'`,
  );
  const preparedResource = await js(`(async()=>{
    const api=window.aiGameStudio.workspace,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;};
    const scene=JSON.parse(u(await api.readText(${JSON.stringify(bindingFixture.scene)})).source);
    const mesh=scene.objects.flatMap(o=>o.components).find(c=>c.type==='render:mesh3d'&&c.data.animation).data;
    const manifest=JSON.parse(u(await api.readText('assets/asset-manifest.json')).source);
    const asset=manifest.assets.find(a=>a.id===mesh.mesh),source=u(await api.readText(mesh.animation.sourcePath));
    const request={requestId:'workbench_animation_resource',resourceId:asset.id,expectedArtifactHash:asset.sha256,expectedSourceHash:source.hash,binding:mesh.animation};
    const result=u(await api.animationResourcePreview(request));
    const stale=await api.animationResourcePreview({...request,expectedSourceHash:'0'.repeat(64)});
    if(stale.ok)throw Error('Stale animation source accepted');
    return {status:'PASS',revision:result.revision,parts:result.parts.length,sourceHash:result.sourceHash,
      vertexBytes:result.parts.reduce((sum,p)=>sum+p.vertexBytes.byteLength,0),staleRejected:!stale.ok};
  })()`);
  assert(preparedResource.parts > 0 && preparedResource.vertexBytes > 0);
  writeFileSync(
    join(evidence, 'animation-resource-ipc.json'),
    JSON.stringify(preparedResource, null, 2),
  );
  await click('继续编辑动画绑定', bindingScope);
  const setPlaybackInput = async (label: string, value: string) => {
    await js(
      `(()=>{const e=document.querySelector('[aria-label="${label}"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
  };
  const playbackState = async () =>
    JSON.parse((await readScene()).value.source)
      .objects.flatMap(
        (o: {
          components: {
            data: { animation?: { state: Record<string, unknown> } };
          }[];
        }) => o.components,
      )
      .find((c: { data: { animation?: unknown } }) => c.data.animation).data
      .animation.state;
  const playbackChecks: Record<string, unknown>[] = [];
  for (const kind of ['pause', 'seek', 'speed', 'loop']) {
    if (kind === 'seek') await setPlaybackInput('动画播放位置', '7.5');
    if (kind === 'speed') {
      await setPlaybackInput('动画速度分子', '1');
      await setPlaybackInput('动画速度分母', '2');
    }
    await click(
      kind === 'pause'
        ? '暂停动画'
        : kind === 'seek'
          ? '预览动画定位'
          : kind === 'speed'
            ? '预览动画速度'
            : '关闭循环',
      bindingScope,
    );
    await wait(
      `document.querySelector('[aria-label="场景动画绑定"]').innerText.includes('${kind === 'loop' ? '确认动画绑定' : '确认播放设置'}')`,
    );
    assert.equal(
      (await readScene()).value.source,
      bound,
      'Preview must not modify saved playback',
    );
    await click(
      kind === 'loop' ? '确认动画绑定' : '确认播放设置',
      bindingScope,
    );
    await wait(
      `document.querySelector('[aria-label="场景动画绑定"]').getAttribute('aria-busy')==='false'`,
    );
    const state = await playbackState();
    if (kind === 'pause') assert.equal(state.playing, false);
    if (kind === 'seek') assert.equal(state.positionTick, 7.5);
    if (kind === 'speed')
      assert.deepEqual(state.speed, { numerator: 1, denominator: 2 });
    if (kind === 'loop') assert.equal(state.loop, false);
    playbackChecks.push({ kind, state });
    await click(
      kind === 'loop' ? '撤销动画绑定' : '撤销播放设置',
      bindingScope,
    );
    await wait(
      `document.querySelector('[aria-label="场景动画绑定"]').getAttribute('aria-busy')==='false'`,
    );
    assert.equal(
      (await readScene()).value.source,
      bound,
      'Playback rollback must restore exact scene',
    );
  }
  writeFileSync(
    join(evidence, 'animation-playback-controls.json'),
    JSON.stringify(playbackChecks, null, 2),
  );
  await click('移除动画绑定', bindingScope);
  await click('确认动画绑定', bindingScope);
  await wait(
    `document.querySelector('[aria-label="场景动画绑定"]').innerText.includes('场景动画已保存')`,
  );
  assert.equal((await readScene()).value.source, bindingFixture.before);
  await wait(
    `document.querySelector('[data-engine-viewport="scene"]')?.getAttribute('data-animation-resources-ready')==='0'`,
  );
  await click('撤销动画绑定', bindingScope);
  await wait(
    `document.querySelector('[aria-label="场景动画绑定"]').getAttribute('aria-busy')==='false'`,
  );
  assert.equal((await readScene()).value.source, bound);
  await wait(
    `document.querySelector('[data-engine-viewport="scene"]')?.getAttribute('data-animation-resources-ready')==='1'`,
  );
  await js(
    `document.querySelector('[aria-label="场景动画绑定"]').scrollIntoView({block:'center'})`,
  );
  await js(
    'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
  );
  const bindingStyle = await js(
    `(()=>{const e=document.querySelector('[aria-label="场景动画绑定"]'),s=e.querySelector('select');return {overflow:e.scrollWidth>e.clientWidth+1,font:parseFloat(getComputedStyle(s).fontSize),appearance:getComputedStyle(s).appearance};})()`,
  );
  assert(
    await js(
      `Array.from(document.querySelectorAll('[aria-label="场景动画绑定"] button')).every(e=>parseFloat(getComputedStyle(e).fontSize)<=12&&getComputedStyle(e).borderTopStyle!=='outset')`,
    ),
  );
  assert(
    !bindingStyle.overflow &&
      bindingStyle.font <= 12 &&
      bindingStyle.appearance === 'none',
    JSON.stringify(bindingStyle),
  );
  writeFileSync(
    join(evidence, 'animation-scene-binding.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  writeFileSync(
    join(evidence, 'animation-scene-binding.json'),
    JSON.stringify(
      {
        status: 'PASS',
        scope:
          'Full Workbench binding, proposal no write, confirmation, removal and undo; no GPU scene acceptance',
      },
      null,
      2,
    ),
  );
  // Exercise a second instance through the same production inspector, then
  // dispose and recreate the host workspace to invalidate in-memory state.
  const selectTarget = async (name: string) => {
    await wait(
      `Array.from(document.querySelectorAll('.outline-object-select')).some(e=>e.textContent.includes(${JSON.stringify(name)}))`,
    );
    await js(
      `Array.from(document.querySelectorAll('.outline-object-select')).find(e=>e.textContent.includes(${JSON.stringify(name)})).click()`,
    );
    await wait(`!!document.querySelector('[aria-label="场景动画绑定"]')`);
  };
  await selectTarget('Second animated instance');
  await select('绑定动画源', bindingFixture.sourcePath);
  await click('读取可绑定片段', bindingScope);
  await click('预览动画绑定', bindingScope);
  await click('确认动画绑定', bindingScope);
  await wait(
    `document.querySelector('${bindingScope}').getAttribute('aria-busy')==='false'`,
  );
  await click('继续编辑动画绑定', bindingScope);
  const allStates = async () =>
    JSON.parse((await readScene()).value.source).objects.flatMap(
      (o: {
        id: string;
        components: {
          data: { animation?: { state: Record<string, unknown> } };
        }[];
      }) =>
        o.components
          .filter((c) => c.data.animation)
          .map((c) => ({ objectId: o.id, state: c.data.animation!.state })),
    );
  const initialInstances = await allStates();
  assert.equal(initialInstances.length, 2);
  assert.notEqual(
    initialInstances[0].state.instanceId,
    initialInstances[1].state.instanceId,
  );
  const sequence = [];
  for (const action of ['pause', 'seek', 'speed', 'play']) {
    if (action === 'seek') await setPlaybackInput('动画播放位置', '17.5');
    if (action === 'speed') {
      await setPlaybackInput('动画速度分子', '3');
      await setPlaybackInput('动画速度分母', '2');
    }
    const before = (await readScene()).value.source;
    await click(
      {
        pause: '暂停动画',
        seek: '预览动画定位',
        speed: '预览动画速度',
        play: '播放动画',
      }[action]!,
      bindingScope,
    );
    await wait(
      `document.querySelector('${bindingScope}').innerText.includes('确认播放设置')`,
    );
    assert.equal((await readScene()).value.source, before);
    await click('确认播放设置', bindingScope);
    await wait(
      `document.querySelector('${bindingScope}').getAttribute('aria-busy')==='false'`,
    );
    const states = await allStates();
    assert.deepEqual(
      states[0],
      initialInstances[0],
      'Editing second instance changed first',
    );
    const state = states[1].state;
    assert.equal(state.playing, action === 'play');
    if (action !== 'pause') assert.equal(state.positionTick, 17.5);
    if (action === 'speed' || action === 'play')
      assert.deepEqual(state.speed, { numerator: 3, denominator: 2 });
    sequence.push({ action, states });
    await click('继续编辑播放设置', bindingScope);
  }
  const saved = (await readScene()).value.source;
  const reopened = await js(`(async()=>{
    const api=window.aiGameStudio,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;};
    const project=u(await api.projects.current());
    u(await api.projects.close());
    u(await api.projects.open(project.root));
    return u(await api.workspace.readText(${JSON.stringify(bindingFixture.scene)})).source;
  })()`);
  assert.equal(
    reopened,
    saved,
    'Reopened project changed persisted instance state',
  );
  window.webContents.reload();
  await wait(`!!document.querySelector('.ide-workspace')`);
  await wait(
    `!!document.querySelector('.tree-row[title^="${bindingFixture.scene}"]')`,
  );
  await js(
    `document.querySelector('.tree-row[title^="${bindingFixture.scene}"]').click()`,
  );
  await selectTarget('Second animated instance');
  await wait(
    `document.querySelector('[aria-label="动画播放位置"]')?.value==='17.5'`,
  );
  assert.equal(
    await js(`document.querySelector('[aria-label="动画速度分子"]').value`),
    '3',
  );
  assert.equal(
    await js(`document.querySelector('[aria-label="动画速度分母"]').value`),
    '2',
  );
  await wait(
    `Array.from(document.querySelectorAll('${bindingScope} button')).some(b=>b.textContent==='暂停动画'&&!b.disabled)`,
  );
  await selectTarget('Animated target');
  await wait(
    `document.querySelector('[aria-label="动画播放位置"]')?.value==='0'`,
  );
  assert.deepEqual(await allStates(), sequence.at(-1)!.states);
  writeFileSync(
    join(evidence, 'animation-instances-reopened.json'),
    JSON.stringify(
      { status: 'PASS', sequence, reopened: await allStates() },
      null,
      2,
    ),
  );
  console.log(`[p48-import-workbench] ${evidence}`);
}
