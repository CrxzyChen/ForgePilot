import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { DirectionalShadowEditor } from '../../studio/electron/renderer/DirectionalShadowEditor.tsx';
import '../../studio/electron/renderer/styles.css';
type Proposal = {
  id: string;
  status: string;
  operations: Array<{
    id: string;
    command: string;
    input: { shadow: unknown };
  }>;
  files: Array<{ path: string }>;
};
let value: unknown, proposal: Proposal;
const calls: string[] = [];
export function mount() {
  const ok = (value: unknown) => ({ ok: true, value });
  Object.assign(window, {
    aiGameStudio: {
      workspace: {
        changeSets: {
          propose: async (input: {
            operations: Array<{ command: string; input: { shadow: unknown } }>;
          }) => {
            calls.push('propose');
            proposal = {
              id: 'change:shadow-ui',
              status: 'awaitingApproval',
              operations: [{ id: 'operation:shadow', ...input.operations[0] }],
              files: [{ path: 'scene.json' }],
            };
            return ok(proposal);
          },
          approve: async () => {
            calls.push('approve');
            return ok({ ...proposal, status: 'approved' });
          },
          apply: async () => {
            calls.push('apply');
            value = proposal.operations[0].input.shadow ?? undefined;
            return ok({ ...proposal, status: 'applied' });
          },
          reject: async () => {
            calls.push('reject');
            return ok({});
          },
          rollback: async () => {
            calls.push('rollback');
            value = undefined;
            return ok({});
          },
        },
      },
    },
  });
  function App() {
    const [, refresh] = useState(0);
    return (
      <div className="generic-component">
        <DirectionalShadowEditor
          scene="scene.json"
          objectId="object:key"
          componentId="light:key"
          value={value}
          disabled={false}
          onChanged={async () => refresh((n) => n + 1)}
        />
      </div>
    );
  }
  const host = document.createElement('main');
  host.id = 'shadow-test';
  document.body.replaceChildren(host);
  flushSync(() => createRoot(host).render(<App />));
}
const wait = () => new Promise<void>((resolve) => setTimeout(resolve, 40));
const button = (label: string) => {
  const item = [...document.querySelectorAll('button')].find(
    (b) => b.textContent === label,
  );
  if (!item) throw Error(`Missing ${label}`);
  return item;
};
export async function exercise() {
  const toggle = document.querySelector<HTMLInputElement>(
    '[aria-label="投射阴影"]',
  )!;
  toggle.click();
  await wait();
  if (calls.length) throw Error('Draft triggered write');
  button('预览阴影修改').click();
  await wait();
  if (calls.join() !== 'propose') throw Error('Preview applied changes');
  if (!toggle.disabled) throw Error('Pending proposal editable');
  button('确认阴影修改').click();
  await wait();
  if (calls.join() !== 'propose,approve,apply') throw Error('Apply sequence');
  button('撤销阴影修改').click();
  await wait();
  if (value !== undefined || toggle.checked)
    throw Error('Rollback did not refresh');
  toggle.click();
  await wait();
  button('预览阴影修改').click();
  await wait();
  button('取消阴影修改').click();
  await wait();
  if (toggle.disabled) throw Error('Cancel did not unlock');
  const section = document.querySelector('.directional-shadow-editor')!;
  const bounds = section.getBoundingClientRect();
  for (const control of section.querySelectorAll('input,select,button')) {
    const box = control.getBoundingClientRect(),
      style = getComputedStyle(control);
    if (box.right > bounds.right + 1 || box.left < bounds.left - 1)
      throw Error('Control overflow');
    if (parseFloat(style.fontSize) > 12)
      throw Error(`Oversized control: ${style.fontSize}`);
    if (style.backgroundColor === 'rgb(255, 255, 255)')
      throw Error('White control');
  }
  const input = document.querySelector<HTMLInputElement>(
    '[aria-label="阴影半径"]',
  )!;
  input.focus();
  for (const item of section.querySelectorAll('output,label'))
    if (parseFloat(getComputedStyle(item).fontSize) > 12)
      throw Error('Oversized feedback typography');
  if (
    getComputedStyle(section.querySelector('[aria-label="阴影分辨率"]')!)
      .appearance !== 'none'
  )
    throw Error('Native select fallback');
  return {
    calls,
    controls: section.querySelectorAll('input,select,button').length,
    width: bounds.width,
    font: getComputedStyle(input).fontSize,
  };
}
