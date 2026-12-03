import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { AnimationMorphEditor } from '../../studio/electron/renderer/AnimationMorphEditor.tsx';
import { AnimationMorphRetargetEditor } from '../../studio/electron/renderer/AnimationMorphRetargetEditor.tsx';
import { SceneAnimationEditor } from '../../studio/electron/renderer/SceneAnimationEditor.tsx';
import { AnimationCompressionEditor } from '../../studio/electron/renderer/AnimationCompressionEditor.tsx';
import '../../studio/electron/renderer/styles.css';
type Reply = {
  ok: boolean;
  value: { source: string; hash: string };
  error: { message: string };
};
let root: Root | undefined,
  config: {
    sourcePath: string;
    morphPath: string;
    retarget?: boolean;
    profile?: boolean;
    compression?: boolean;
    lod?: boolean;
    donorSource?: string;
    donorMorph?: string;
    profilePath?: string;
    files?: string[];
  },
  call: (kind: string, args: unknown[]) => Promise<Reply>;
let delayApprovalReply = false;
let releaseApprovalReply: (() => void) | undefined;
export async function mount(input: typeof config) {
  config = input;
  const bridge = (
    window as unknown as {
      morphBridge: { call: (kind: string, args: unknown[]) => Promise<Reply> };
    }
  ).morphBridge;
  const listeners = new Set<() => void>();
  call = async (kind, args) => {
    const result = await bridge.call(kind, args);
    if (kind === 'approve' && delayApprovalReply && result.ok) {
      delayApprovalReply = false;
      await new Promise<void>(resolve => { releaseApprovalReply = resolve; });
    }
    if (kind !== 'list' && kind !== 'readText' && kind !== 'execute')
      for (const fn of listeners) fn();
    return result;
  };
  Object.assign(window, {
    aiGameStudio: {
      workspace: {
        readText: (...args: unknown[]) => call('readText', args),
        execute: (...args: unknown[]) => call('execute', args),
        animationQuery:(...args:unknown[])=>call('animationQuery',args),
        onAnimationQueryProgress:()=>()=>{},
        cancelModelImportPreview:async()=>({ok:true,value:false}),
        changeSets: {
          ...Object.fromEntries(
            [
              'propose',
              'approve',
              'apply',
              'reject',
              'list',
              'proposeRollback',
              'rollback',
            ].map((kind) => [kind, (...args: unknown[]) => call(kind, args)]),
          ),
          onChanged: (fn: () => void) => {
            listeners.add(fn);
            return () => listeners.delete(fn);
          },
        },
      },
    },
  });
  const file = await call('readText', [config.sourcePath]);
  if (!file.ok) throw Error(file.error.message);
  root?.unmount();
  let node = document.getElementById('morph-test');
  if (!node) {
    node = document.createElement('div');
    node.id = 'morph-test';
    document.body.appendChild(node as never);
  }
  root = createRoot(node as never);
  if (config.compression) {
    const refresh = async () => {
      const current = await call('readText', [config.sourcePath]);
      root!.render(
        <AnimationCompressionEditor
          path={config.sourcePath}
          sourceHash={current.value.hash}
          disabled={false}
          onChanged={refresh}
        />,
      );
    };
    await refresh();
    return;
  }
  if (config.profile) {
    root.render(
      <AnimationMorphRetargetEditor
        path={config.sourcePath}
        sourceHash={file.value.hash}
        files={[
          ...(config.files ?? []),
          config.sourcePath,
          config.donorSource!,
        ]}
        disabled={false}
      />,
    );
    return;
  }
  if (config.retarget || config.lod) {
    await mountScene();
    return;
  }
  root.render(
    <AnimationMorphEditor
      path={config.sourcePath}
      sourceText={file.value.source}
      sourceHash={file.value.hash}
      files={[config.morphPath]}
      disabled={false}
    />,
  );
}
const button = (label: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent === label);
const until = async (check: () => boolean) => {
  for (let i = 0; i < 1000; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw Error('Timed out: ' + document.body.innerText);
};
const click = async (label: string, next: string) => {
  await until(() => !!button(label) && !button(label)!.disabled);
  button(label)!.click();
  await until(() => !!button(next) && !button(next)!.disabled);
};
const set = (label: string, value: string) => {
  const el = document.querySelector('[aria-label="' + label + '"]') as
    HTMLInputElement | HTMLSelectElement;
  if (!el || el.disabled) throw Error('Unavailable ' + label);
  const select = el instanceof HTMLSelectElement;
  Object.getOwnPropertyDescriptor(
    select ? HTMLSelectElement.prototype : HTMLInputElement.prototype,
    'value',
  )!.set!.call(el, value);
  el.dispatchEvent(new Event(select ? 'change' : 'input', { bubbles: true }));
};
export async function exerciseBoneRecipe() {
  const scenePath = 'scenes/main.game.json',
    resourcePath = 'animations/lod/reduced.bone-lod.json';
  const read = async (p: string) => (await call('readText', [p])).value.source;
  const initial = await read(scenePath),
    original = await read(config.sourcePath);
  const open = async () => {
    await until(
      () => !!document.querySelector('[aria-label="骨骼 LOD 配置编辑"]'),
    );
    (
      document.querySelector(
        '[aria-label="场景动画 LOD"]',
      ) as HTMLDetailsElement
    ).open = true;
    (
      document.querySelector(
        '[aria-label="骨骼 LOD 配置编辑"]',
      ) as HTMLDetailsElement
    ).open = true;
  };
  const quality = () =>
    document.querySelector('[aria-label="骨骼裁减质量报告"]')?.textContent ??
    '';
  await open();
  await click('新建骨骼裁减配置', '检测骨骼裁减误差');
  const remove = document.querySelector(
    '[aria-label^="取消保留 "]',
  ) as HTMLButtonElement;
  const removedId = remove.getAttribute('aria-label')!.replace('取消保留 ', '');
  remove.click();
  await new Promise((r) => setTimeout(r, 30));
  button('检测骨骼裁减误差')!.click();
  await until(() => quality().includes('误差超限'));
  const rejectedReport = quality();
  if (!button('预览骨骼配置并绑定')!.disabled)
    throw Error('Over-error bone recipe save enabled');
  if (
    (await read(scenePath)) !== initial ||
    (await call('readText', [resourcePath])).ok
  )
    throw Error('Rejected recipe wrote data');
  set('添加保留骨骼', removedId);
  await click('保留所选骨骼', '检测骨骼裁减误差');
  if (!button('预览骨骼配置并绑定')!.disabled)
    throw Error('Changed recipe retained approval');
  button('检测骨骼裁减误差')!.click();
  await until(() => quality().includes('检查通过'));
  await click('预览骨骼配置并绑定', '确认 LOD 设置');
  if (
    (await read(scenePath)) !== initial ||
    (await call('readText', [resourcePath])).ok
  )
    throw Error('Bone recipe preview wrote data');
  await click('取消 LOD 设置', '预览骨骼配置并绑定');
  if ((await call('readText', [resourcePath])).ok)
    throw Error('Bone recipe cancel wrote data');
  await click('预览骨骼配置并绑定', '确认 LOD 设置');
  await click('确认 LOD 设置', '撤销 LOD 设置');
  const saved = await read(scenePath),
    recipe = await read(resourcePath);
  if (
    (await read(config.sourcePath)) !== original ||
    !JSON.parse(recipe).inspection.keepBoneIds.includes(removedId)
  )
    throw Error('Recipe changed authored source or lost keep list');
  await click('撤销 LOD 设置', '新建骨骼裁减配置');
  if (
    (await read(scenePath)) !== initial ||
    (await call('readText', [resourcePath])).ok
  )
    throw Error('Recipe creation inverse not exact');
  await open();
  await click('新建骨骼裁减配置', '检测骨骼裁减误差');
  button('检测骨骼裁减误差')!.click();
  await until(() => quality().includes('检查通过'));
  await click('预览骨骼配置并绑定', '确认 LOD 设置');
  await click('确认 LOD 设置', '继续编辑 LOD');
  await click('继续编辑 LOD', '读取骨骼裁减配置');
  const beforeEdit = await read(scenePath),
    recipeBeforeEdit = await read(resourcePath);
  await mount(config);
  await open();
  await click('读取骨骼裁减配置', '检测骨骼裁减误差');
  set('骨骼误差采样间隔', '0');
  await until(() => !!button('检测骨骼裁减误差')?.disabled);
  set('骨骼误差采样间隔', '0.25');
  (
    document.querySelector('[aria-label^="取消保留 "]') as HTMLButtonElement
  ).click();
  set('骨骼位置误差上限', '3');
  await until(() => !button('检测骨骼裁减误差')!.disabled);
  button('检测骨骼裁减误差')!.click();
  await until(() => quality().includes('检查通过'));
  const lossyReport = quality();
  if (!lossyReport.includes('移除 1 骨骼'))
    throw Error('Expected explicit reduction report');
  await click('预览骨骼配置并绑定', '确认 LOD 设置');
  await click('确认 LOD 设置', '撤销 LOD 设置');
  if (JSON.parse(await read(resourcePath)).inspection.maxPositionError !== 3)
    throw Error('Recipe edit not saved');
  await click('撤销 LOD 设置', '读取骨骼裁减配置');
  if (
    (await read(scenePath)) !== beforeEdit ||
    (await read(resourcePath)) !== recipeBeforeEdit
  )
    throw Error('Recipe edit inverse not exact');
  await open();
  await click('读取骨骼裁减配置', '检测骨骼裁减误差');
  document
    .querySelector('[aria-label="骨骼 LOD 配置编辑"]')!
    .scrollIntoView({ block: 'start' });
  for (const el of document.querySelectorAll(
    '[aria-label="骨骼 LOD 配置编辑"] input,[aria-label="骨骼 LOD 配置编辑"] select',
  )) {
    const r = el.getBoundingClientRect();
    if (
      r.width <= 0 ||
      r.right > innerWidth ||
      getComputedStyle(el).fontSize === '16px'
    )
      throw Error('Recipe geometry');
  }
  return {
    rejectedReport,
    lossyReport,
    qualityRejectNoWrite: true,
    previewCancelNoWrite: true,
    createUndoExact: true,
    editUndoExact: true,
    sourceUnchanged: true,
    reopen: true,
    invalidInterval: true,
    savedSceneBytes: saved.length,
  };
}
export async function exerciseLod() {
  const readScene = async () =>
    (await call('readText', ['scenes/main.game.json'])).value.source;
  const data = (s: string) =>
    JSON.parse(s).objects[0].components.find(
      (c: { type: string }) => c.type === 'render:mesh3d',
    ).data;
  const initial = await readScene();
  const open = async () => {
    await until(() => !!document.querySelector('[aria-label="场景动画 LOD"]'));
    (
      document.querySelector(
        '[aria-label="场景动画 LOD"]',
      ) as HTMLDetailsElement
    ).open = true;
  };
  await open();
  await click('新建时间 LOD', '预览配置并绑定');
  set('LOD 2 距离', '0');
  await until(() => !!button('预览配置并绑定')?.disabled);
  set('LOD 2 距离', '12');
  await click('预览配置并绑定', '确认 LOD 设置');
  if ((await readScene()) !== initial) throw Error('LOD preview wrote scene');
  if (
    !(document.querySelector('[aria-label="LOD 2 距离"]') as HTMLInputElement)
      .disabled
  )
    throw Error('LOD pending fields not locked');
  await click('取消 LOD 设置', '预览配置并绑定');
  if ((await readScene()) !== initial) throw Error('LOD cancel wrote scene');
  if ((await call('readText', ['animations/lod/distance.lod.json'])).ok)
    throw Error('LOD preview created policy');
  await click('预览配置并绑定', '确认 LOD 设置');
  await click('确认 LOD 设置', '撤销 LOD 设置');
  const saved = await readScene();
  if (
    JSON.stringify(data(saved).animation) !==
      JSON.stringify(data(initial).animation) ||
    !data(saved).animationLod
  )
    throw Error('LOD changed playback or missing binding');
  const policy = (await call('readText', ['animations/lod/distance.lod.json']))
    .value;
  if (
    JSON.parse(policy.source).levels[1].minimumDistance !== 12 ||
    data(saved).animationLod.lodHash !== policy.hash
  )
    throw Error('Policy and binding mismatch');
  await click('撤销 LOD 设置', '新建时间 LOD');
  if (
    (await readScene()) !== initial ||
    (await call('readText', ['animations/lod/distance.lod.json'])).ok
  )
    throw Error('Policy + scene inverse not exact');
  await open();
  await click('新建时间 LOD', '预览配置并绑定');
  await click('预览配置并绑定', '确认 LOD 设置');
  await click('确认 LOD 设置', '继续编辑 LOD');
  await click('继续编辑 LOD', '解除时间 LOD');
  const timeBound = await readScene();
  await mount(config);
  await open();
  if (
    (
      document.querySelector(
        '[aria-label="已有时间 LOD"]',
      ) as unknown as HTMLSelectElement
    ).value !== 'animations/lod/distance.lod.json' ||
    !button('新建时间 LOD')!.disabled
  )
    throw Error('Saved LOD missing while file list lags');
  await click('编辑时间 LOD', '预览配置并绑定');
  set('LOD 2 间隔', '6');
  await click('预览配置并绑定', '确认 LOD 设置');
  await click('确认 LOD 设置', '撤销 LOD 设置');
  if (
    JSON.parse(
      (await call('readText', ['animations/lod/distance.lod.json'])).value
        .source,
    ).levels[1].sampleEveryTicks !== 6
  )
    throw Error('Edit policy lost');
  await click('撤销 LOD 设置', '编辑时间 LOD');
  if ((await readScene()) !== timeBound)
    throw Error('Policy edit inverse not exact');
  await open();
  await click('解除时间 LOD', '确认 LOD 设置');
  await click('确认 LOD 设置', '撤销 LOD 设置');
  if (data(await readScene()).animationLod) throw Error('LOD detach failed');
  await click('撤销 LOD 设置', '解除时间 LOD');
  await open();
  set(
    '骨骼 LOD 文件',
    config.files!.find((p) => p.endsWith('.bone-lod.json'))!,
  );
  set('骨骼裁减起始距离', '0');
  await until(() => !!button('预览骨骼 LOD 绑定')?.disabled);
  set('骨骼裁减起始距离', '15');
  await click('预览骨骼 LOD 绑定', '确认 LOD 设置');
  if (
    !document
      .querySelector('[aria-label="LOD 校验报告"]')
      ?.textContent?.includes('采样位置误差')
  )
    throw Error('Bone quality report missing');
  await click('确认 LOD 设置', '继续编辑 LOD');
  if (data(await readScene()).boneLod.minimumDistance !== 15)
    throw Error('Bone LOD distance lost');
  await click('继续编辑 LOD', '解除骨骼 LOD');
  const boneBound = await readScene();
  await mount(config);
  await open();
  if (
    (
      document.querySelector(
        '[aria-label="骨骼裁减起始距离"]',
      ) as HTMLInputElement
    ).value !== '15'
  )
    throw Error('Bone binding lost after reopen');
  await click('解除骨骼 LOD', '确认 LOD 设置');
  await click('确认 LOD 设置', '撤销 LOD 设置');
  if (data(await readScene()).boneLod) throw Error('Bone detach failed');
  await click('撤销 LOD 设置', '解除骨骼 LOD');
  if ((await readScene()) !== boneBound) throw Error('Bone inverse not exact');
  await open();
  document
    .querySelector('[aria-label="场景动画 LOD"]')!
    .scrollIntoView({ block: 'start' });
  for (const el of document.querySelectorAll(
    '[aria-label="场景动画 LOD"] input,[aria-label="场景动画 LOD"] select',
  )) {
    const r = el.getBoundingClientRect();
    if (
      r.width <= 0 ||
      r.right > innerWidth ||
      getComputedStyle(el).fontSize === '16px'
    )
      throw Error('LOD layout');
  }
  return {
    previewCancelNoWrite: true,
    invalidLevelRejected: true,
    pendingLocked: true,
    policySceneAtomic: true,
    createUndoExact: true,
    editUndoExact: true,
    timeDetach: true,
    boneDetach: true,
    boneUndoExact: true,
    reopen: true,
    playbackUnchanged: true,
  };
}
export async function exerciseCompression() {
  const before = (await call('readText', [config.sourcePath])).value.source;
  await until(
    () => !!button('预览动画压缩') && !button('预览动画压缩')!.disabled,
  );
  set('误差采样间隔（tick）', '');
  await until(() => !!button('预览动画压缩')?.disabled);
  set('误差采样间隔（tick）', '0');
  await new Promise((r) => setTimeout(r, 30));
  if (!button('预览动画压缩')!.disabled)
    throw Error('Zero sampling step accepted');
  set('误差采样间隔（tick）', '0.25');
  await click('预览动画压缩', '确认动画压缩');
  if ((await call('readText', [config.sourcePath])).value.source !== before)
    throw Error('Compression preview wrote source');
  if (
    !(document.querySelector('[aria-label="位置误差上限"]') as HTMLInputElement)
      .disabled
  )
    throw Error('Pending fields unlocked');
  const report = document.querySelector(
    '[aria-label="动画压缩误差报告"]',
  )!.textContent;
  if (!report?.includes('关键帧') || !report.includes('采样误差'))
    throw Error('Missing error report');
  await click('取消动画压缩', '预览动画压缩');
  if ((await call('readText', [config.sourcePath])).value.source !== before)
    throw Error('Cancel wrote source');
  await click('预览动画压缩', '确认动画压缩');
  delayApprovalReply = true;
  button('确认动画压缩')!.click();
  await until(() => !!releaseApprovalReply);
  // The real service has approved; delay only delivery to the production React hook.
  const states = (await call('list', [])).value as unknown as {status:string}[];
  if (!states.some(p => p.status === 'approved')) throw Error('Race fixture did not approve');
  button('取消动画计算')!.click();
  releaseApprovalReply!();
  releaseApprovalReply = undefined;
  await until(() => !!button('确认动画压缩') && !button('确认动画压缩')!.disabled);
  if ((await call('readText', [config.sourcePath])).value.source !== before)
    throw Error('Late approved reply applied after cancellation');
  // This succeeds only if the editor retained approved, rather than re-approving it.
  await click('确认动画压缩', '预览动画压缩');
  const saved = (await call('readText', [config.sourcePath])).value.source;
  const keys = (s: string) =>
    JSON.parse(s)
      .clips.flatMap((c: { tracks: { keys: unknown[] }[] }) => c.tracks)
      .reduce((n: number, t: { keys: unknown[] }) => n + t.keys.length, 0);
  if (keys(saved) >= keys(before)) throw Error('No key reduction saved');
  await mount(config);
  await click('预览撤销', '确认历史变更');
  await click('确认历史变更', '预览重做');
  if ((await call('readText', [config.sourcePath])).value.source !== before)
    throw Error('Compression inverse not exact');
  await click('预览重做', '确认历史变更');
  await click('确认历史变更', '预览撤销');
  if ((await call('readText', [config.sourcePath])).value.source !== saved)
    throw Error('Compression redo not exact');
  await until(() => !button('预览动画压缩')!.disabled);
  button('预览动画压缩')!.click();
  await until(() => document.body.innerText.includes('无需保存'));
  if (button('确认动画压缩')) throw Error('No-op compression proposed write');
  for (const el of document.querySelectorAll('input,button')) {
    const rect = el.getBoundingClientRect();
    if (
      rect.width <= 0 ||
      rect.right > innerWidth ||
      getComputedStyle(el).fontSize === '16px'
    )
      throw Error('Compression control layout');
  }
  return {
    previewNoWrite: true,
    cancelNoWrite: true,
    lateApprovalCancellationNoApply: true,
    lateApprovalStatePreserved: true,
    pendingLocked: true,
    invalidRejected: true,
    reopenHistory: true,
    undoExact: true,
    redoExact: true,
    noOpNoProposal: true,
    inputKeys: keys(before),
    outputKeys: keys(saved),
    report,
  };
}
export async function exercise() {
  const before = (await call('readText', [config.morphPath])).value.source;
  await click('读取变形', '预览变形编辑');
  set('变形默认权重', '');
  await until(() => !!button('预览变形编辑')?.disabled);
  set('变形默认权重', '0.45');
  await until(() => !button('预览变形编辑')!.disabled);
  set('变形positionX', '1.25');
  const key = JSON.parse(before).tracks[0].keys.at(-1).id;
  set('变形关键帧', key);
  await until(
    () => !!document.querySelector('[aria-label="变形关键帧 value"]'),
  );
  set('变形关键帧 value', '0.75');
  set('变形插值', 'CUBICSPLINE');
  await until(
    () => !!document.querySelector('[aria-label="变形关键帧 inTangent"]'),
  );
  await click('预览变形编辑', '确认变形编辑');
  if ((await call('readText', [config.morphPath])).value.source !== before)
    throw Error('Preview wrote file');
  if (
    !(document.querySelector('[aria-label="变形默认权重"]') as HTMLInputElement)
      .disabled
  )
    throw Error('Pending editor not locked');
  await click('取消变形编辑', '预览变形编辑');
  if ((await call('readText', [config.morphPath])).value.source !== before)
    throw Error('Cancel wrote file');
  await click('预览变形编辑', '确认变形编辑');
  await click('确认变形编辑', '预览变形编辑');
  const saved = (await call('readText', [config.morphPath])).value.source,
    value = JSON.parse(saved);
  if (
    value.targets[0].defaultWeight !== 0.45 ||
    value.targets[0].deltas[0].position[0] !== 1.25 ||
    value.tracks[0].keys.at(-1).value !== 0.75 ||
    value.tracks[0].interpolation !== 'CUBICSPLINE'
  )
    throw Error('Edit not saved');
  await mount(config);
  await click('读取变形', '预览变形编辑');
  if (
    (document.querySelector('[aria-label="变形默认权重"]') as HTMLInputElement)
      .value !== '0.45'
  )
    throw Error('Reopen lost edit');
  const history = document.querySelector(
    '.animation-history',
  ) as HTMLDetailsElement;
  if (history) history.open = true;
  await click('预览撤销', '确认历史变更');
  await click('确认历史变更', '预览重做');
  if ((await call('readText', [config.morphPath])).value.source !== before)
    throw Error('Undo not exact');
  await click('预览重做', '确认历史变更');
  await click('确认历史变更', '预览撤销');
  if ((await call('readText', [config.morphPath])).value.source !== saved)
    throw Error('Redo not exact');
  const controls = [
    ...document.querySelectorAll('input,select'),
  ] as unknown as (HTMLInputElement | HTMLSelectElement)[];
  for (const el of controls) {
    const r = el.getBoundingClientRect();
    if (
      r.width > document.documentElement.clientWidth ||
      getComputedStyle(el as never).fontSize === '16px'
    )
      throw Error('Control geometry/font regression');
  }
  return {
    previewNoWrite: true,
    cancelNoWrite: true,
    editSaved: true,
    reopen: true,
    undoExact: true,
    redoExact: true,
    vertexDeltaSaved: true,
    controls: controls.length,
  };
}

async function mountScene() {
  root?.unmount();
  root = createRoot(document.getElementById('morph-test') as never);
  const render = async () => {
    const scene = JSON.parse(
      (await call('readText', ['scenes/main.game.json'])).value.source,
    );
    const object = scene.objects[0];
    const mesh = object.components.find(
      (c: { type: string }) => c.type === 'render:mesh3d',
    );
    root!.render(
      <SceneAnimationEditor
        scene="scenes/main.game.json"
        objectId={object.id}
        componentId={mesh.id}
        meshId={mesh.data.mesh}
        value={mesh.data.animation}
        morph={mesh.data.morph}
        animationLod={mesh.data.animationLod}
        boneLod={mesh.data.boneLod}
        files={[config.sourcePath, ...(config.files ?? [config.morphPath])]}
        disabled={false}
        onChanged={render}
      />,
    );
  };
  await render();
}
export async function exerciseTargetCreation() {
  const before = (await call('readText', [config.morphPath])).value.source;
  const original = JSON.parse(before);
  const vertexId = original.targets[0].deltas[0].vertexId;
  await mount(config);
  await click('读取变形', '新建变形目标');
  button('新建变形目标')!.click();
  await until(
    () =>
      (document.querySelector('[aria-label="变形名称"]') as HTMLInputElement)
        ?.value === '新变形目标',
  );
  set('变形名称', 'Authored smile');
  set('变形默认权重', '0.25');
  set('新增变形顶点', vertexId);
  await click('添加顶点偏移', '移除顶点偏移');
  set('变形positionX', '0.4');
  if (!button('添加顶点偏移')!.disabled)
    throw Error('Duplicate vertex should be disabled');
  await click('移除顶点偏移', '添加顶点偏移');
  await click('添加顶点偏移', '移除顶点偏移');
  set('变形positionX', '0.4');
  set('新增变形帧 tick', '0');
  await click('添加变形帧', '删除变形帧');
  set('变形关键帧 value', '0.8');
  await click('预览变形编辑', '确认变形编辑');
  if ((await call('readText', [config.morphPath])).value.source !== before)
    throw Error('Target preview wrote file');
  await click('取消变形编辑', '预览变形编辑');
  if ((await call('readText', [config.morphPath])).value.source !== before)
    throw Error('Target cancel wrote file');
  await click('预览变形编辑', '确认变形编辑');
  await click('确认变形编辑', '预览变形编辑');
  const saved = JSON.parse(
    (await call('readText', [config.morphPath])).value.source,
  );
  const target = saved.targets.find(
    (t: { name: string }) => t.name === 'Authored smile',
  );
  if (
    saved.targets.length !== original.targets.length + 1 ||
    target.defaultWeight !== 0.25 ||
    target.deltas.length !== 1 ||
    target.deltas[0].position[0] !== 0.4 ||
    saved.tracks.find((t: { targetId: string }) => t.targetId === target.id)
      .keys[0].value !== 0.8
  )
    throw Error('Target authoring not persisted');
  await mount(config);
  await click('读取变形', '预览变形编辑');
  set('变形目标', target.id);
  await until(
    () =>
      (document.querySelector('[aria-label="变形名称"]') as HTMLInputElement)
        ?.value === 'Authored smile',
  );
  await click('预览撤销', '确认历史变更');
  await click('确认历史变更', '预览重做');
  if ((await call('readText', [config.morphPath])).value.source !== before)
    throw Error('Target creation undo not exact');
  return {
    targetCreated: true,
    vertexAddRemove: true,
    duplicateVertexRejected: true,
    authoredTargetTrack: true,
    targetReopen: true,
    targetUndoExact: true,
  };
}
export async function exerciseResourceCreation() {
  const originalConfig = { ...config };
  const newPath = 'animations/morphs/authored-expression.morph.json';
  const existing = (await call('readText', [config.morphPath])).value.source;
  await mount(config);
  await until(() => !!document.querySelector('[aria-label="新变形资源路径"]'));
  (
    document
      .querySelector('[aria-label="新变形资源路径"]')!
      .closest('details') as HTMLDetailsElement
  ).open = true;
  set('新变形资源路径', config.morphPath);
  button('创建变形草稿')!.click();
  await until(() => !!document.querySelector('[role="alert"]'));
  if ((await call('readText', [config.morphPath])).value.source !== existing)
    throw Error('Create overwrote existing resource');
  set('新变形资源路径', newPath);
  await click('创建变形草稿', '预览变形编辑');
  if ((await call('readText', [newPath])).ok) throw Error('Draft created file');
  set('变形名称', 'Authored resource target');
  set('新增变形顶点', JSON.parse(existing).targets[0].deltas[0].vertexId);
  await click('添加顶点偏移', '移除顶点偏移');
  set('变形positionY', '0.6');
  await click('预览变形编辑', '确认变形编辑');
  if ((await call('readText', [newPath])).ok)
    throw Error('Create preview wrote file');
  await click('取消变形编辑', '预览变形编辑');
  if ((await call('readText', [newPath])).ok)
    throw Error('Create cancel wrote file');
  await click('预览变形编辑', '确认变形编辑');
  await click('确认变形编辑', '预览变形编辑');
  const saved = (await call('readText', [newPath])).value.source;
  if (JSON.parse(saved).targets[0].deltas[0].position[1] !== 0.6)
    throw Error('New resource not persisted');
  await mount({ ...originalConfig, morphPath: newPath });
  await click('读取变形', '预览变形编辑');
  if (
    (document.querySelector('[aria-label="变形名称"]') as HTMLInputElement)
      .value !== 'Authored resource target'
  )
    throw Error('New resource reopen failed');
  await click('预览撤销', '确认历史变更');
  await click('确认历史变更', '预览重做');
  if ((await call('readText', [newPath])).ok)
    throw Error('Creation undo did not remove resource');
  if (document.querySelector('[role="alert"]'))
    throw Error('Creation undo left error in editor');
  await click('预览重做', '确认历史变更');
  await click('确认历史变更', '预览撤销');
  if ((await call('readText', [newPath])).value.source !== saved)
    throw Error('Creation redo not exact');
  return {
    resourceCreated: true,
    createCollisionRejected: true,
    createPreviewCancelNoWrite: true,
    newResourceReopen: true,
    createUndoDeletes: true,
    createRedoExact: true,
  };
}
export async function exerciseTargetMigration() {
  // Restore the target creation that the preceding test undid.
  await click('预览重做', '确认历史变更');
  await click('确认历史变更', '预览变形编辑');
  await until(() => !button('确认历史变更'));
  const before = (await call('readText', [config.morphPath])).value;
  const morph = JSON.parse(before.source);
  const oldId = morph.targets[0].id;
  const destination = morph.targets.find(
    (t: { name: string }) => t.name === 'Authored smile',
  ).id;
  const scenePath = 'scenes/main.game.json';
  const scene = JSON.parse((await call('readText', [scenePath])).value.source);
  const component = scene.objects[0].components.find(
    (c: { type: string }) => c.type === 'render:mesh3d',
  );
  const setup = await call('propose', [
    {
      summary: 'Prepare instance override for migration UI',
      operations: [
        {
          command: 'scene.mesh.morph',
          input: {
            scene: scenePath,
            objectId: scene.objects[0].id,
            componentId: component.id,
            morph: {
              ...component.data.morph,
              morphHash: before.hash,
              weights: { [oldId]: -0.5 },
            },
          },
        },
      ],
    },
  ]);
  if (!setup.ok) throw Error(setup.error.message);
  const id = (setup.value as unknown as { id: string }).id;
  for (const kind of ['approve', 'apply']) {
    const result = await call(kind, [id]);
    if (!result.ok) throw Error(result.error.message);
  }
  const beforeScene = (await call('readText', [scenePath])).value.source;
  await mount(config);
  await click('读取变形', '预览变形编辑');
  const detail = [...document.querySelectorAll('details')].find(
    (d) => d.querySelector('summary')?.textContent === '移除变形目标',
  )!;
  detail.open = true;
  if (!button('预览目标移除与迁移')!.disabled)
    throw Error('Explicit migration choice required');
  set('移除目标的实例覆盖', destination);
  await click('预览目标移除与迁移', '确认变形编辑');
  if (
    (await call('readText', [config.morphPath])).value.source !==
      before.source ||
    (await call('readText', [scenePath])).value.source !== beforeScene
  )
    throw Error('Migration preview wrote files');
  await click('取消变形编辑', '预览目标移除与迁移');
  await click('预览目标移除与迁移', '确认变形编辑');
  await click('确认变形编辑', '预览变形编辑');
  const after = (await call('readText', [config.morphPath])).value;
  const migrated = JSON.parse(after.source);
  if (
    migrated.targets.some((t: { id: string }) => t.id === oldId) ||
    migrated.tracks.some((t: { targetId: string }) => t.targetId === oldId)
  )
    throw Error('Target or tracks not removed');
  const bound = JSON.parse(
    (await call('readText', [scenePath])).value.source,
  ).objects[0].components.find((c: { id: string }) => c.id === component.id)
    .data.morph;
  if (
    bound.morphHash !== after.hash ||
    bound.weights[destination] !== -0.5 ||
    Object.hasOwn(bound.weights, oldId)
  )
    throw Error('Instance override not migrated');
  await mount(config);
  await click('读取变形', '预览变形编辑');
  if (!button('预览目标移除与迁移')!.disabled)
    throw Error('Last target removal must be disabled');
  await click('预览撤销', '确认历史变更');
  await click('确认历史变更', '预览重做');
  if (
    (await call('readText', [config.morphPath])).value.source !==
      before.source ||
    (await call('readText', [scenePath])).value.source !== beforeScene
  )
    throw Error('Migration inverse not exact');
  return {
    migrationExplicitChoice: true,
    migrationPreviewCancel: true,
    migrationOverrideAndVersion: true,
    migrationRemovesTracks: true,
    migrationReopen: true,
    migrationLastTargetGuard: true,
    migrationUndoExact: true,
  };
}
export async function exerciseScene() {
  const scenePath = 'scenes/main.game.json';
  const original = (await call('readText', [scenePath])).value.source;
  const meshData = (source: string) =>
    JSON.parse(source).objects[0].components.find(
      (c: { type: string }) => c.type === 'render:mesh3d',
    ).data;
  const originalData = meshData(original);
  const morphHash = (await call('readText', [config.morphPath])).value.hash;
  if (originalData.morph.morphHash === morphHash)
    throw Error('Fixture must have edited morph with stale scene reference');
  await mountScene();
  await click('预览变形绑定 / 刷新版本', '确认变形绑定');
  if ((await call('readText', [scenePath])).value.source !== original)
    throw Error('Scene preview wrote file');
  await click('取消变形绑定', '预览变形绑定 / 刷新版本');
  if ((await call('readText', [scenePath])).value.source !== original)
    throw Error('Scene cancel wrote file');
  await click('预览变形绑定 / 刷新版本', '确认变形绑定');
  await click('确认变形绑定', '撤销变形绑定');
  const refreshed = (await call('readText', [scenePath])).value.source;
  const data = meshData(refreshed);
  if (
    data.morph.morphHash !== morphHash ||
    JSON.stringify(data.morph.weights) !==
      JSON.stringify(originalData.morph.weights) ||
    JSON.stringify(data.animation) !== JSON.stringify(originalData.animation)
  )
    throw Error('Refresh failed or changed playback/overrides');
  await click('撤销变形绑定', '预览变形绑定 / 刷新版本');
  if ((await call('readText', [scenePath])).value.source !== original)
    throw Error('Scene undo not exact');
  await click('预览变形绑定 / 刷新版本', '确认变形绑定');
  await click('确认变形绑定', '撤销变形绑定');
  await mountScene();
  await until(
    () => !!button('解除变形绑定') && !button('解除变形绑定')!.disabled,
  );
  await click('解除变形绑定', '确认变形绑定');
  await click('确认变形绑定', '撤销变形绑定');
  if (
    meshData((await call('readText', [scenePath])).value.source).morph != null
  )
    throw Error('Detach failed');
  await click('撤销变形绑定', '预览变形绑定 / 刷新版本');
  if ((await call('readText', [scenePath])).value.source !== refreshed)
    throw Error('Detach undo not exact');
  const node = originalData.animation.schemaVersion === '1.5.0';
  if (node) {
    await mountScene();
    await until(() => !!document.querySelector('[aria-label="绑定动画源"]'));
    set('绑定动画源', config.sourcePath);
    await click('读取可绑定片段', '预览动画绑定');
    const select = document.querySelector(
      '[aria-label="绑定动画蒙皮"]',
    ) as unknown as HTMLSelectElement;
    if (
      select.value !== originalData.animation.meshBindingId ||
      Array.from(
        (
          document.querySelector(
            '[aria-label="绑定动画状态机"]',
          ) as unknown as HTMLSelectElement
        ).options,
      ).some((o) => o.value.startsWith('animations/machines/')) ||
      document.querySelector('[aria-label="场景 IK 约束绑定"]') ||
      button('预览启用根运动')
    )
      throw Error('Node binding UI offered incompatible controls');
    await click('预览动画绑定', '确认动画绑定');
    if ((await call('readText', [scenePath])).value.source !== refreshed)
      throw Error('Node binding preview wrote scene');
    await click('取消动画绑定', '预览动画绑定');
    await click('预览动画绑定', '确认动画绑定');
    await click('确认动画绑定', '撤销动画绑定');
    const rebound = meshData(
      (await call('readText', [scenePath])).value.source,
    ).animation;
    if (
      rebound.schemaVersion !== '1.5.0' ||
      rebound.meshBindingId !== select.value ||
      rebound.state.positionTick !== 0
    )
      throw Error('Node binding not saved');
    await click('撤销动画绑定', '预览动画绑定');
    if ((await call('readText', [scenePath])).value.source !== refreshed)
      throw Error('Node binding inverse mismatch');
    set('动画播放位置', '30');
    await click('预览动画定位', '确认播放设置');
    await click('取消播放设置', '预览动画定位');
    if ((await call('readText', [scenePath])).value.source !== refreshed)
      throw Error('Node seek cancel wrote scene');
    await click('预览动画定位', '确认播放设置');
    await click('确认播放设置', '撤销播放设置');
    if (
      meshData((await call('readText', [scenePath])).value.source).animation
        .state.positionTick !== 30
    )
      throw Error('Node seek not saved');
    await click('撤销播放设置', '预览动画定位');
    if ((await call('readText', [scenePath])).value.source !== refreshed)
      throw Error('Node seek inverse mismatch');
  }
  const nodeLayer = originalData.animation.schemaVersion === '1.6.0';
  const nodeMachine = originalData.animation.schemaVersion === '1.7.0';
  if (nodeMachine) {
    await mountScene();
    await until(
      () => !!document.querySelector('[aria-label="状态机参数 next"]'),
    );
    set('状态机参数 next', 'true');
    await click('预览状态机参数', '确认动画绑定');
    if ((await call('readText', [scenePath])).value.source !== refreshed)
      throw Error('Machine parameter preview wrote scene');
    await click('取消动画绑定', '预览状态机参数');
    await click('预览状态机参数', '确认动画绑定');
    await click('确认动画绑定', '撤销动画绑定');
    const saved = meshData(
      (await call('readText', [scenePath])).value.source,
    ).animation;
    if (
      saved.schemaVersion !== '1.7.0' ||
      saved.machine.state.parameters.next !== true
    )
      throw Error('Node machine parameter not saved');
    await click('撤销动画绑定', '预览状态机参数');
    if ((await call('readText', [scenePath])).value.source !== refreshed)
      throw Error('Machine parameter inverse mismatch');
    set('绑定动画源', config.sourcePath);
    await click('读取可绑定片段', '预览动画绑定');
    set('绑定动画状态机', originalData.animation.machine.path);
    await click('预览动画绑定', '确认动画绑定');
    await click('确认动画绑定', '撤销动画绑定');
    const rebound = meshData(
      (await call('readText', [scenePath])).value.source,
    ).animation;
    if (
      rebound.schemaVersion !== '1.7.0' ||
      rebound.machine.path !== originalData.animation.machine.path ||
      rebound.machine.state.tick !== 0 ||
      rebound.machine.state.stateId !== 'state:a'
    )
      throw Error('Node machine binding not saved');
    await click('撤销动画绑定', '预览动画绑定');
    if ((await call('readText', [scenePath])).value.source !== refreshed)
      throw Error('Machine binding inverse mismatch');
  }
  if (nodeLayer) {
    await mountScene();
    await until(
      () => !!document.querySelector('[aria-label="层栈参数 amount"]'),
    );
    set('层栈参数 amount', '0.75');
    await click('预览层栈参数', '确认动画绑定');
    if ((await call('readText', [scenePath])).value.source !== refreshed)
      throw Error('Layer parameter preview wrote scene');
    await click('取消动画绑定', '预览层栈参数');
    await click('预览层栈参数', '确认动画绑定');
    await click('确认动画绑定', '撤销动画绑定');
    if (
      meshData((await call('readText', [scenePath])).value.source).animation
        .layerStack.state.parameters.amount !== 0.75
    )
      throw Error('Layer parameter not saved');
    await click('撤销动画绑定', '预览层栈参数');
    if ((await call('readText', [scenePath])).value.source !== refreshed)
      throw Error('Layer parameter inverse mismatch');
    await click('播放全部片段', '确认播放设置');
    await click('确认播放设置', '撤销播放设置');
    const playbacks = meshData(
      (await call('readText', [scenePath])).value.source,
    ).animation.layerStack.state.playbacks;
    if (
      !Object.values(playbacks).every(
        (p) => (p as { playing: boolean }).playing,
      )
    )
      throw Error('Layer playback not saved');
    await click('撤销播放设置', '播放全部片段');
    if ((await call('readText', [scenePath])).value.source !== refreshed)
      throw Error('Layer playback inverse mismatch');
    set('绑定动画源', config.sourcePath);
    await click('读取可绑定片段', '预览动画绑定');
    set('绑定动画状态机', originalData.animation.layerStack.path);
    await click('预览动画绑定', '确认动画绑定');
    await click('确认动画绑定', '撤销动画绑定');
    const rebound = meshData(
      (await call('readText', [scenePath])).value.source,
    ).animation;
    if (
      rebound.schemaVersion !== '1.6.0' ||
      rebound.layerStack.path !== originalData.animation.layerStack.path
    )
      throw Error('Node layer binding not saved');
    await click('撤销动画绑定', '预览动画绑定');
    if ((await call('readText', [scenePath])).value.source !== refreshed)
      throw Error('Node layer binding inverse mismatch');
  }
  return {
    ...(nodeMachine
      ? {
          nodeMachineBind: true,
          nodeMachineParameters: true,
          nodeMachineInverses: true,
        }
      : {}),
    ...(nodeLayer
      ? {
          nodeLayerBind: true,
          nodeLayerParameters: true,
          nodeLayerPlayback: true,
          nodeLayerInverses: true,
        }
      : {}),
    ...(node
      ? {
          nodeBindingSaved: true,
          nodeBindingInverse: true,
          nodeSeekSaved: true,
          nodeSeekCancelInverse: true,
        }
      : {}),
    refreshPreviewNoWrite: true,
    refreshCancelNoWrite: true,
    refreshSaved: true,
    preservesPlaybackAndOverrides: true,
    refreshUndoExact: true,
    sceneReopen: true,
    detach: true,
    detachUndoExact: true,
  };
}

export async function exerciseRetarget() {
  const scenePath = 'scenes/main.game.json';
  const readScene = async () =>
    (await call('readText', [scenePath])).value.source;
  const meshData = (text: string) =>
    JSON.parse(text).objects[0].components[1].data;
  const original = await readScene(),
    originalData = meshData(original);
  await until(() => !!document.querySelector('[aria-label="表情映射配置"]'));
  set('源表情文件', originalData.morph.morphPath);
  await until(() => !button('预览变形绑定 / 刷新版本')?.disabled);
  button('预览变形绑定 / 刷新版本')!.click();
  await until(() => !!document.querySelector('[role="alert"]'));
  if ((await readScene()) !== original || button('确认变形绑定'))
    throw Error('Invalid donor was admitted');
  set('源表情文件', originalData.morph.retarget.morphPath);
  set('表情映射配置', '');
  await until(() => !!button('预览变形绑定 / 刷新版本')?.disabled);
  set(
    '表情映射配置',
    'animations/morph-retarget/alternate.morph-retarget.json',
  );
  await click('预览变形绑定 / 刷新版本', '确认变形绑定');
  if ((await readScene()) !== original)
    throw Error('Retarget preview wrote scene');
  for (const label of ['场景变形文件', '源表情文件', '表情映射配置'])
    if (
      !(
        document.querySelector(
          `[aria-label="${label}"]`,
        ) as unknown as HTMLSelectElement
      ).disabled
    )
      throw Error('Pending field unlocked');
  await click('取消变形绑定', '预览变形绑定 / 刷新版本');
  if ((await readScene()) !== original) throw Error('Cancel wrote scene');
  await click('预览变形绑定 / 刷新版本', '确认变形绑定');
  await click('确认变形绑定', '撤销变形绑定');
  const saved = await readScene(),
    data = meshData(saved);
  if (
    data.morph.schemaVersion !== '1.1.0' ||
    data.morph.retarget.profilePath !==
      'animations/morph-retarget/alternate.morph-retarget.json'
  )
    throw Error('Retarget mapping not saved');
  if (
    JSON.stringify(data.animation) !== JSON.stringify(originalData.animation) ||
    JSON.stringify(data.morph.weights) !==
      JSON.stringify(originalData.morph.weights)
  )
    throw Error('Playback or overrides changed');
  await click('撤销变形绑定', '预览变形绑定 / 刷新版本');
  if ((await readScene()) !== original) throw Error('Retarget undo not exact');
  await mountScene();
  await until(
    () => !!button('解除变形绑定') && !button('解除变形绑定')!.disabled,
  );
  await click('解除变形绑定', '确认变形绑定');
  await click('确认变形绑定', '撤销变形绑定');
  const unbound = await readScene();
  if (meshData(unbound).morph) throw Error('Detach failed');
  await mountScene();
  await until(() => !!document.querySelector('[aria-label="源表情文件"]'));
  set('场景变形文件', originalData.morph.morphPath);
  set('源表情文件', originalData.morph.retarget.morphPath);
  set('表情映射配置', originalData.morph.retarget.profilePath);
  await click('预览变形绑定 / 刷新版本', '确认变形绑定');
  await click('确认变形绑定', '撤销变形绑定');
  if (meshData(await readScene()).morph.schemaVersion !== '1.1.0')
    throw Error('Create binding failed');
  await mountScene();
  await until(
    () =>
      (
        document.querySelector(
          '[aria-label="源表情文件"]',
        ) as unknown as HTMLSelectElement
      )?.value === originalData.morph.retarget.morphPath,
  );
  const panel = document.querySelector('[aria-label="场景变形绑定"]')!;
  panel.scrollIntoView({ block: 'start' });
  const controls = [...panel.querySelectorAll('select,button')];
  for (const control of controls) {
    const rect = control.getBoundingClientRect(),
      style = getComputedStyle(control);
    if (
      rect.width <= 0 ||
      rect.left < 0 ||
      rect.right > innerWidth ||
      parseFloat(style.fontSize) > 12
    )
      throw Error('Retarget binding geometry');
  }
  await new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve)),
  );
  return {
    retargetBind: true,
    previewCancelNoWrite: true,
    pendingLocked: true,
    mappingSaved: true,
    overridesAndPlaybackPreserved: true,
    inverseExact: true,
    detachAndRebind: true,
    reopen: true,
    controls: controls.length,
  };
}

export async function exerciseProfile() {
  const original = (await call('readText', [config.profilePath!])).value.source;
  const select = async () => {
    await until(() => !!document.querySelector('[aria-label="表情动作源"]'));
    set('表情动作源', config.donorSource!);
    set('映射源表情', config.donorMorph!);
    set('映射目标表情', config.morphPath);
    set('表情映射文件路径', config.profilePath!);
    await click('读取表情映射', '预览表情映射');
  };
  await select();
  set('表情scale 1', '');
  await until(() => !!button('预览表情映射')?.disabled);
  set('表情scale 1', '-0.75');
  set('表情bias 1', '0.2');
  await click('预览表情映射', '确认表情映射');
  if ((await call('readText', [config.profilePath!])).value.source !== original)
    throw Error('Profile preview wrote');
  if (
    !document.querySelector('[aria-label="表情scale 1"]')!.matches(':disabled')
  )
    throw Error('Pending profile unlocked');
  await click('取消表情映射', '预览表情映射');
  if ((await call('readText', [config.profilePath!])).value.source !== original)
    throw Error('Profile cancel wrote');
  await click('预览表情映射', '确认表情映射');
  await click('确认表情映射', '预览表情映射');
  const saved = (await call('readText', [config.profilePath!])).value.source;
  const result = JSON.parse(saved);
  if (result.mapping[0].scale !== -0.75 || result.mapping[0].bias !== 0.2)
    throw Error('Profile not saved');
  await mount(config);
  await select();
  const value = (label: string) =>
    (
      document.querySelector(
        `[aria-label="${label}"]`,
      ) as unknown as HTMLInputElement
    ).value;
  if (value('表情scale 1') !== '-0.75' || value('表情bias 1') !== '0.2')
    throw Error('Profile reopen');
  await click('预览撤销', '确认历史变更');
  await click('确认历史变更', '预览重做');
  await until(() => !button('确认历史变更'));
  if ((await call('readText', [config.profilePath!])).value.source !== original)
    throw Error('Profile undo not exact');
  const newPath =
    'animations/morph-retarget/authored-expression.morph-retarget.json';
  set('表情映射文件路径', newPath);
  await click('新建表情映射', '添加表情映射');
  if (!button('预览表情映射')?.disabled) throw Error('Empty mapping accepted');
  await click('添加表情映射', '预览表情映射');
  await click('移除表情映射 1', '添加表情映射');
  if (!button('预览表情映射')?.disabled)
    throw Error('Empty mapping accepted after removal');
  await click('添加表情映射', '预览表情映射');
  set('表情scale 1', '1.5');
  set('表情bias 1', '-0.2');
  await click('预览表情映射', '确认表情映射');
  if ((await call('readText', [newPath])).ok)
    throw Error('Creation preview wrote');
  await click('确认表情映射', '预览表情映射');
  const created = (await call('readText', [newPath])).value.source;
  if (JSON.parse(created).mapping[0].scale !== 1.5)
    throw Error('Create failed');
  await click('预览撤销', '确认历史变更');
  await click('确认历史变更', '预览重做');
  await until(() => !button('确认历史变更'));
  if ((await call('readText', [newPath])).ok)
    throw Error('Create undo did not remove');
  await click('预览重做', '确认历史变更');
  await click('确认历史变更', '预览撤销');
  await until(() => !button('确认历史变更'));
  if ((await call('readText', [newPath])).value.source !== created)
    throw Error('Create redo not exact');
  const panel = document.querySelector('[aria-label="表情重定向编辑"]')!;
  const controls = [...panel.querySelectorAll('select,input,button')].filter(
    (c) => c.getBoundingClientRect().width > 0,
  );
  for (const c of controls) {
    const rect = c.getBoundingClientRect();
    if (
      rect.right > innerWidth ||
      rect.left < 0 ||
      parseFloat(getComputedStyle(c).fontSize) > 12
    )
      throw Error('Mapping editor geometry');
  }
  document
    .querySelector('[aria-label="表情scale 1"]')!
    .scrollIntoView({ block: 'center' });
  await new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve)),
  );
  return {
    profileCreated: true,
    profileEdited: true,
    emptyAndInvalidScalarRejected: true,
    previewCancelNoWrite: true,
    pendingLocked: true,
    reopen: true,
    undoRedoExact: true,
    controls: controls.length,
  };
}
