import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { SceneAnimationEditor } from '../../studio/electron/renderer/SceneAnimationEditor.tsx';
import '../../studio/electron/renderer/styles.css';
type Config = {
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
    const [value, setValue] = useState<unknown>();
    return (
      <div className="generic-component">
        <SceneAnimationEditor
          {...config}
          value={value}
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
                components: { id: string; data: { animation?: unknown } }[];
              }[];
            };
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
function select(label: string, value: string) {
  const element = document.querySelector(
    `[aria-label="${label}"]`,
  ) as unknown as HTMLSelectElement;
  if (!element || element.disabled) throw Error('Unavailable ' + label);
  Object.getOwnPropertyDescriptor(
    HTMLSelectElement.prototype,
    'value',
  )!.set!.call(element, value);
  element.dispatchEvent(new Event('change', { bubbles: true }));
}
export async function exercise() {
  select('绑定动画源', config.sourcePath);
  await until(
    () => !!button('读取可绑定片段') && !button('读取可绑定片段')!.disabled,
  );
  await click('读取可绑定片段', '预览动画绑定');
  select('绑定动画状态机', config.machinePath);
  await until(() => !document.querySelector('[aria-label="绑定动画片段"]'));
  await click('预览动画绑定', '确认动画绑定');
  await click('确认动画绑定', '继续编辑动画绑定');
  await click('继续编辑动画绑定', '预览状态机参数');
  if (button('暂停动画')) throw Error('Machine exposed single-clip controls');
  select('状态机参数 switch', 'true');
  const number = document.querySelector(
    '[aria-label="状态机参数 gain"]',
  ) as unknown as HTMLInputElement;
  const setNumber = (value: string) => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )!.set!.call(number, value);
    number.dispatchEvent(new Event('input', { bubbles: true }));
  };
  setNumber('');
  await until(() => !!button('预览状态机参数')?.disabled);
  setNumber('2.5');
  await until(() => !button('预览状态机参数')!.disabled);
  await click('预览状态机参数', '确认动画绑定');
  await click('确认动画绑定', '撤销动画绑定');
  await click('撤销动画绑定', '预览状态机参数');
  const parameter = document.querySelector(
    '[aria-label="状态机参数 switch"]',
  ) as unknown as HTMLSelectElement;
  if (parameter.value !== 'false')
    throw Error('Parameter rollback did not restore false');
  if (
    (
      document.querySelector(
        '[aria-label="状态机参数 gain"]',
      ) as unknown as HTMLInputElement
    ).value !== '1'
  )
    throw Error('Numeric parameter rollback did not restore default');
  parameter.focus();
  for (const element of document.querySelectorAll('button,input,select')) {
    const css = getComputedStyle(element);
    if (
      parseFloat(css.fontSize) > 12 ||
      css.borderTopStyle === 'outset' ||
      element.getBoundingClientRect().right >
        document.querySelector('#machine-test')!.getBoundingClientRect().right +
          1
    )
      throw Error('Compact UI overflow or font regression');
  }
  return {
    actualTransactions: true,
    machineBinding: true,
    parameterApplyRollback: true,
    fontAndWidth: true,
  };
}
