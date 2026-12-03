import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import type { ModelRecipe } from '../model/model-types.ts';

/** Implementation-agent UI scenario, not independent human or Copilot authorship. */
export async function verifyModelTable(
  window: BrowserWindow,
  evidence: string,
) {
  const js = (code: string) => window.webContents.executeJavaScript(code);
  const wait = async (expression: string) => {
    const deadline = Date.now() + 10_000;
    while (!(await js(expression))) {
      assert(Date.now() < deadline, `Table workflow timed out: ${expression}`);
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
  };
  const ready = () =>
    wait(
      `document.querySelector('.model-editor')?.dataset.modelStatus === 'ready' && !document.querySelector('[aria-label="添加模型部件"]').disabled`,
    );
  const frame = () =>
    js(
      'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
    );
  const input = async (selector: string, value: string) => {
    await js(
      `(() => {const input=document.querySelector(${JSON.stringify(selector)});input.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
    await frame();
  };
  const field = async (label: string, value: string | number) => {
    await ready();
    await input(`.model-inspector input[aria-label="${label}"]`, String(value));
    window.focus();
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
    await frame();
    await ready();
  };
  const toolbar = (text: string) =>
    js(
      `[...document.querySelectorAll('.model-editor-toolbar button')].find(b=>b.textContent===${JSON.stringify(text)}).click()`,
    );
  const save = async () => {
    await toolbar('源文件');
    await wait(
      `!!document.querySelector('.monaco-source-editor[data-source-ready="true"]')`,
    );
    await js(
      `[...document.querySelectorAll('.monaco-source-editor button')].find(b=>b.textContent.includes('保存')).click()`,
    );
    await wait(
      `document.querySelector('.model-editor-toolbar').textContent.includes('源文件已保存')`,
    );
    const disk = await js(
      `window.aiGameStudio.workspace.readText('models/table-ui.model.json')`,
    );
    assert.equal(disk.ok, true);
    await toolbar('模型');
    await ready();
    return {
      source: disk.value.source as string,
      recipe: JSON.parse(disk.value.source) as ModelRecipe,
    };
  };
  await js(
    `[...document.querySelectorAll('.right-switcher button')].find(b=>b.textContent.includes('Inspector')).click()`,
  );
  await js(`document.querySelector('button[title="新建模型"]').click()`);
  await wait(`!!document.querySelector('.studio-text-dialog input')`);
  await input('.studio-text-dialog input', 'models/table-ui.model.json');
  await js(
    `document.querySelector('.studio-text-dialog form').requestSubmit()`,
  );
  await wait(
    `document.querySelector('.model-editor')?.dataset.modelTriangles === '0' && !!document.querySelector('.tree-row[title^="models/table-ui.model.json"]')`,
  );
  await ready();
  const expected = [
    { name: '桌面', size: [3, 0.2, 1.2], position: [0, 1.2, 0] },
    ...[-1.25, 1.25].flatMap((x, i) =>
      [-0.45, 0.45].map((z, j) => ({
        name: `桌腿${i * 2 + j + 1}`,
        size: [0.15, 1.1, 0.15],
        position: [x, 0.55, z],
      })),
    ),
    ...[-0.9, 0, 0.9].flatMap((x, i) => [
      { name: `抽屉${i + 1}`, size: [0.8, 0.3, 0.8], position: [x, 0.95, 0] },
      {
        name: `把手${i + 1}`,
        size: [0.25, 0.06, 0.08],
        position: [x, 0.95, 0.45],
      },
    ]),
  ];
  for (const [index, part] of expected.entries()) {
    await js(`document.querySelector('[aria-label="添加模型部件"]').click()`);
    await wait(
      `document.querySelectorAll('.model-part-row').length===${index + 1}`,
    );
    await field('部件名称', part.name);
    for (let axis = 0; axis < 3; axis++) {
      await field(`尺寸 ${'XYZ'[axis]}（米）`, part.size[axis]);
      await field(`位置 ${'XYZ'[axis]}`, part.position[axis]);
    }
  }
  const original = await save();
  assert.equal(original.recipe.parts.length, 11);
  for (const part of expected) {
    const actual = original.recipe.parts.find(
      (candidate) => candidate.name === part.name,
    );
    assert(actual && actual.geometry.kind === 'box');
    assert.deepEqual(actual.geometry.size, part.size);
    assert.deepEqual(actual.transform.translation, part.position);
  }
  const select = async (name: string) => {
    const id = original.recipe.parts.find((part) => part.name === name)!.id;
    await js(
      `document.querySelector('.model-part-row[data-model-part='+JSON.stringify(${JSON.stringify(id)})+']').click()`,
    );
    await wait(
      `document.querySelector('.model-inspector input[aria-label="部件名称"]')?.value===${JSON.stringify(name)}`,
    );
  };
  await select('桌面');
  await field('尺寸 X（米）', 4);
  const wider = await save();
  for (const part of original.recipe.parts) {
    const actual = wider.recipe.parts.find(
      (candidate) => candidate.id === part.id,
    )!;
    if (part.name === '桌面') {
      assert(actual.geometry.kind === 'box');
      assert.deepEqual(actual.geometry.size, [4, 0.2, 1.2]);
    } else
      assert.deepEqual(
        actual,
        part,
        'Widening tabletop must not resize drawers or other parts',
      );
  }
  await select('把手2');
  await field('尺寸 X（米）', 0.4);
  const changed = await save();
  for (const part of wider.recipe.parts) {
    const actual = changed.recipe.parts.find(
      (candidate) => candidate.id === part.id,
    )!;
    if (part.name === '把手2') {
      assert(actual.geometry.kind === 'box');
      assert.deepEqual(actual.geometry.size, [0.4, 0.06, 0.08]);
    } else assert.deepEqual(actual, part, 'Only the second handle may change');
  }
  await js(`document.querySelector('[aria-label="撤销模型修改"]').click()`);
  await frame();
  await ready();
  const undone = await save();
  assert.equal(
    undone.source,
    wider.source,
    'One undo restores the exact wider-table source',
  );
  await toolbar('全部');
  await frame();
  writeFileSync(
    join(evidence, 'model-table-ui.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  const report = {
    executor:
      'implementation-agent automated UI, not independent observer or built-in Copilot',
    parts: 11,
    drawers: 3,
    handles: 3,
    sourceWrites: 'UI controls only; workspace API read-only verification',
    tabletopWidenedIndependently: true,
    secondHandleOnly: true,
    exactUndo: true,
    sourceSha256: createHash('sha256').update(undone.source).digest('hex'),
    excludes: [
      'resource publication',
      'import/export',
      'independent acceptance',
    ],
  };
  writeFileSync(
    join(evidence, 'model-table-ui.json'),
    JSON.stringify(report, null, 2),
  );
  return report;
}
