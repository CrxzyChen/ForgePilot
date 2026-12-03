import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
export async function verifyAnimationMachineEditor(
  window: BrowserWindow,
  evidence: string,
) {
  const path = 'animations/machines/editor.machine.json';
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
    await capture('machine-failure');
    throw Error(code + ': ' + (await js('document.body.innerText')));
  };
  const read = () =>
    js(
      `window.aiGameStudio.workspace.readText('${path}').then(r=>{if(!r.ok)throw Error(r.error.message);return r.value.source;})`,
    );
  const click = async (text: string) => {
    const target = `Array.from(document.querySelectorAll('.animation-machine-editor button')).find(b=>b.textContent.trim()===${JSON.stringify(text)}&&!b.disabled)`;
    await wait(`!!(${target})`);
    await js(`${target}.scrollIntoView({block:'center'});${target}.click()`);
  };
  const open = async () => {
    const row = `document.querySelector('.tree-row[title^="${path}"]')`;
    await wait(`!!(${row})`);
    await js(`${row}.click()`);
    await wait(`!!document.querySelector('.animation-machine-editor')`);
    await click('读取状态机');
    await wait(`!!document.querySelector('.animation-machine-fields')`);
  };
  window.setBounds({ x: 80, y: 80, width: 1440, height: 1000 });
  const before = await read();
  await open();
  await click('添加状态');
  const select = async (label: string, value: string) => {
    await js(
      `(()=>{const e=document.querySelector('[aria-label='+${JSON.stringify(JSON.stringify(label))}+']');e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
  };
  await select('参数类型 active', 'number');
  await wait(
    `!!document.querySelector('input[aria-label="条件值 transition:go 0"]')`,
  );
  await select('条件比较 transition:go 0', 'gt');
  await js(
    `(()=>{const e=document.querySelector('[aria-label="条件值 transition:go 0"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'0.5');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await js(
    `(()=>{const e=document.querySelector('[aria-label="durationTicks transition:go"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'9');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await click('预览状态机编辑');
  await wait(
    `document.querySelector('.animation-machine-editor').textContent.includes('状态机变更已预览')`,
  );
  assert.equal(await read(), before);
  await js(
    `Array.from(document.querySelectorAll('.animation-machine-editor button')).find(b=>b.textContent==='确认状态机编辑').scrollIntoView({block:'center'})`,
  );
  await capture('machine-preview');
  await click('确认状态机编辑');
  await wait(
    `!!Array.from(document.querySelectorAll('.animation-machine-editor button')).find(b=>b.textContent==='预览撤销'&&!b.disabled)`,
  );
  const edited = JSON.parse(await read());
  assert.equal(edited.states.length, 3);
  assert.equal(edited.transitions[0].durationTicks, 9);
  assert.deepEqual(edited.parameters, [{ id: 'active', default: 0 }]);
  assert.deepEqual(edited.transitions[0].conditions, [
    { parameterId: 'active', operator: 'gt', value: 0.5 },
  ]);
  const editedText = await read();
  const inverse = async (id?: string) =>
    js(`(async()=>{
    const api=window.aiGameStudio.workspace.changeSets,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;};
    const rows=u(await api.list());
    const target=${id ? `rows.find(r=>r.id===${JSON.stringify(id)})` : `rows.find(r=>r.status==='applied'&&r.files.some(f=>f.path===${JSON.stringify(path)}))`};
    const proposal=u(await api.proposeRollback({id:target.id,expectedProposalHash:target.proposalHash,summary:'Animation history acceptance'}));
    return proposal;
  })()`);
  const applyInverse = async (proposal: {
    id: string;
    operations: { id: string }[];
  }) =>
    js(`(async()=>{
    const api=window.aiGameStudio.workspace.changeSets,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;};
    u(await api.approve(${JSON.stringify(proposal.id)},${JSON.stringify(proposal.operations.map((o) => o.id))}));
    return u(await api.apply(${JSON.stringify(proposal.id)}));
  })()`);
  const undo = await inverse();
  assert.equal(await read(), editedText, 'Undo preview must not write');
  await applyInverse(undo);
  assert.equal(await read(), before);
  const redo = await inverse(undo.id);
  assert.equal(await read(), before, 'Redo preview must not write');
  await applyInverse(redo);
  assert.equal(
    await read(),
    editedText,
    'Redo must restore exact edited bytes',
  );
  await click('预览撤销');
  await click('确认历史变更');
  await wait(
    `document.querySelector('.animation-history')?.getAttribute('aria-busy')==='false'`,
  );
  await wait(
    `document.querySelector('.animation-machine-editor').getAttribute('aria-busy')==='false'`,
  );
  assert.equal(await read(), before);
  await js(
    `(async()=>{const a=window.aiGameStudio,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;};const p=u(await a.projects.current());u(await a.projects.close());u(await a.projects.open(p.root));})()`,
  );
  window.webContents.reload();
  await wait(`!!document.querySelector('.ide-workspace')`);
  await open();
  assert.equal(await read(), before);
  await click('预览重做');
  assert.equal(await read(), before);
  await capture('history-redo-preview');
  await click('确认历史变更');
  await wait(
    `document.querySelector('.animation-history')?.getAttribute('aria-busy')==='false'`,
  );
  assert.equal(
    await read(),
    editedText,
    'Reopened history must redo exact saved bytes',
  );
  await click('预览撤销');
  await click('确认历史变更');
  await wait(
    `document.querySelector('.animation-history')?.getAttribute('aria-busy')==='false'`,
  );
  assert.equal(await read(), before);
  const historyApply = async (direction: '撤销' | '重做', expected: string) => {
    await click('预览' + direction);
    await click('确认历史变更');
    await wait(
      `document.querySelector('.animation-history')?.getAttribute('aria-busy')==='false'`,
    );
    assert.equal(await read(), expected);
  };
  const editDuration = async (duration: number) => {
    await click('读取状态机');
    await wait(
      `!!document.querySelector('[aria-label="durationTicks transition:go"]')`,
    );
    await js(
      `(()=>{const e=document.querySelector('[aria-label="durationTicks transition:go"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(String(duration))});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
    await click('预览状态机编辑');
    await click('确认状态机编辑');
    await wait(
      `document.querySelector('.animation-machine-editor').getAttribute('aria-busy')==='false'`,
    );
    const text = await read();
    assert.equal(JSON.parse(text).transitions[0].durationTicks, duration);
    return text;
  };
  const firstEdit = await editDuration(7);
  const secondEdit = await editDuration(11);
  await historyApply('撤销', firstEdit);
  await historyApply('撤销', before);
  await click('预览重做');
  assert.equal(await read(), before);
  await click('取消历史变更');
  await wait(
    `document.querySelector('.animation-history')?.getAttribute('aria-busy')==='false'`,
  );
  assert.equal(await read(), before);
  await click('预览重做');
  await js(
    `(async()=>{const a=window.aiGameStudio,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;};const p=u(await a.projects.current());u(await a.projects.close());u(await a.projects.open(p.root));})()`,
  );
  window.webContents.reload();
  await wait(`!!document.querySelector('.ide-workspace')`);
  await open();
  assert.equal(await read(), before);
  await click('确认历史变更');
  await wait(
    `document.querySelector('.animation-history')?.getAttribute('aria-busy')==='false'`,
  );
  assert.equal(await read(), firstEdit);
  await historyApply('重做', secondEdit);
  await historyApply('撤销', firstEdit);
  await historyApply('撤销', before);
  window.setBounds({ x: 80, y: 80, width: 960, height: 640 });
  window.webContents.setZoomFactor(1.5);
  await js(
    `document.querySelector('.animation-machine-editor').scrollIntoView({block:'start'})`,
  );
  await capture('machine-reopened-150');
  const geometry = await js(
    `(()=>{const e=document.querySelector('.animation-machine-editor'),r=e.getBoundingClientRect();return {width:r.width,height:r.height,font:getComputedStyle(e.querySelector('button')).fontSize,scrollWidth:e.scrollWidth,clientWidth:e.clientWidth};})()`,
  );
  assert(geometry.width > 100 && geometry.height > 60);
  assert(parseFloat(geometry.font) <= 12);
  assert(
    geometry.scrollWidth <= geometry.clientWidth + 2,
    JSON.stringify(geometry),
  );
  writeFileSync(
    join(evidence, 'machine-workbench.json'),
    JSON.stringify(
      {
        status: 'PASS',
        edited,
        geometry,
        reopened: true,
        undoExact: true,
        multiStepHistory: true,
        pendingReopened: true,
        cancelUnchanged: true,
      },
      null,
      2,
    ),
  );
  console.log('[p50-machine-workbench] ' + evidence);
}
