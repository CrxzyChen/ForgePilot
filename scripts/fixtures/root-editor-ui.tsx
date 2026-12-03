import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { SceneAnimationEditor } from '../../studio/electron/renderer/SceneAnimationEditor.tsx';
import '../../studio/electron/renderer/styles.css';
type Config = {
  binding: unknown;
  scene: string;
  objectId: string;
  componentId: string;
  meshId: string;
  files: string[];
  sourcePath: string;
  machinePath: string;
};
let config: Config;
export function mount(input: Config) {
  config = input;
  const bridge = (
    window as unknown as {
      machineBridge: {
        call: (kind: string, args: unknown[]) => Promise<unknown>;
      };
    }
  ).machineBridge;
  const call =
    (kind: string) =>
    (...args: unknown[]) =>
      bridge.call(kind, args);
  Object.assign(window, {
    aiGameStudio: {
      workspace: {
        readText: call('readText'),
        execute: call('execute'),
        animationQuery: call('animationQuery'),
        onAnimationQueryProgress: () => () => {},
        cancelModelImportPreview: async () => ({ok:true,value:false}),
        changeSets: Object.fromEntries(
          ['propose', 'approve', 'apply', 'reject', 'rollback'].map((kind) => [
            kind,
            call(kind),
          ]),
        ),
      },
    },
  });
  function App() {
    const [value, setValue] = useState<unknown>(config.binding);
    const [rootMotion, setRootMotion] = useState<unknown>();
    return (
      <div className="generic-component">
        <SceneAnimationEditor
          {...config}
          value={value}
          rootMotion={rootMotion}
          disabled={false}
          onChanged={async () => {
            const result = await window.aiGameStudio.workspace.execute(
              'scene.inspect',
              { path: config.scene },
            );
            if (!result.ok) throw Error(result.error.message);
            const scene = result.value.data as {
              objects: {
                id: string;
                components: {
                  id: string;
                  data: { animation?: unknown; rootMotion?: unknown };
                }[];
              }[];
            };
            setRootMotion(
              scene.objects
                .find((o) => o.id === config.objectId)!
                .components.find((c) => c.id === config.componentId)!.data
                .rootMotion,
            );
            setValue(
              scene.objects
                .find((o) => o.id === config.objectId)!
                .components.find((c) => c.id === config.componentId)!.data
                .animation,
            );
          }}
        />
      </div>
    );
  }
  const host = document.createElement('main');
  host.id = 'machine-test';
  document.body.replaceChildren(host);
  flushSync(() => createRoot(host).render(<App />));
}
const button = (label: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent === label);
async function until(test: () => boolean) {
  for (let i = 0; i < 150; i++) {
    if (document.querySelector('[role="alert"]'))
      throw Error(document.querySelector('[role="alert"]')!.textContent!);
    if (test()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw Error('UI operation did not finish');
}
async function click(label: string, next: string) {
  const b = button(label);
  if (!b || b.disabled) throw Error('Unavailable ' + label);
  b.click();
  await until(() => !!button(next) && !button(next)!.disabled);
}

export async function exercise() {
  const read = async () => {
    const r = await window.aiGameStudio.workspace.readText(config.scene);
    if (!r.ok) throw Error(r.error.message);
    return r.value.source;
  };
  const before = await read();
  await click('预览启用根运动', '确认根运动设置');
  if ((await read()) !== before) throw Error('Preview wrote scene');
  await click('取消根运动设置', '预览启用根运动');
  if ((await read()) !== before) throw Error('Cancel wrote scene');
  await click('预览启用根运动', '确认根运动设置');
  await click('确认根运动设置', '撤销根运动设置');
  const attached = await read();
  if (attached === before || !attached.includes('rootMotion'))
    throw Error('Root motion not saved');
  await click('撤销根运动设置', '预览启用根运动');
  if ((await read()) !== before) throw Error('Rollback not exact');
  await click('预览启用根运动', '确认根运动设置');
  await click('确认根运动设置', '继续编辑根运动设置');
  await click('继续编辑根运动设置', '预览关闭根运动');
  await click('预览关闭根运动', '确认根运动设置');
  await click('确认根运动设置', '撤销根运动设置');
  if ((await read()).includes('rootMotion'))
    throw Error('Detach did not persist');
  await click('撤销根运动设置', '预览关闭根运动');
  if ((await read()) !== attached) throw Error('Detach rollback not exact');
  button('预览关闭根运动')!.focus();
  for (const element of document.querySelectorAll('button,input,select')) {
    const css = getComputedStyle(element);
    if (
      parseFloat(css.fontSize) > 12 ||
      css.borderTopStyle === 'outset' ||
      element.getBoundingClientRect().right >
        document.querySelector('#machine-test')!.getBoundingClientRect().right +
          1
    )
      throw Error('Compact control regression');
  }
  return { previewCancel: true, applyDetachRollback: true, geometry: true };
}

export async function visualCheck() {
  await new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve)),
  );
  const status = [
    ...document.querySelectorAll('.scene-animation-editor > p'),
  ].find((p) => p.textContent?.includes('根运动'));
  if (!status || parseFloat(getComputedStyle(status).fontSize) > 12)
    throw Error('Root status density regression');
  for (const e of document.querySelectorAll('button,input,select'))
    if (
      e.getBoundingClientRect().right >
      document.querySelector('#machine-test')!.getBoundingClientRect().right + 1
    )
      throw Error('Control overflow');
  return { visualOnly: true, statusFont: getComputedStyle(status).fontSize };
}
