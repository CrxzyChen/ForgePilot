import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addUiNode,
  copyUiSubtree,
  moveUiNode,
  type UiAuthoringDocument,
} from './native-ui-authoring-edits.ts';
import { editUiContainer, editUiLayoutItem } from './native-ui-layout-edits.ts';
import {
  extractUiComponent,
  insertUiComponent,
} from './native-ui-component-edits.ts';
const fixture = () =>
  addUiNode(
    addUiNode(
      {
        version: 'native-ui-document/2',
        font: { face: 'font:noto-sans-sc' },
        nodes: [],
      } as UiAuthoringDocument,
      'root',
      'panel',
      null,
    ),
    'a',
    'button',
    'root',
  );
const rule = {
  version: 'native-ui-container/1',
  direction: 'row',
  gap: 8,
  padding: [8, 8, 8, 8],
  align: 'stretch',
} as const;
const bounds = new Map([
  ['root', { x: 20, y: 20, width: 400, height: 100 }],
  ['a', { x: 40, y: 30, width: 120, height: 40 }],
]);
const managed = () =>
  editUiContainer(
    fixture(),
    'root',
    { ...rule, padding: [...rule.padding] },
    bounds,
  );
void test('container migration consumes native full bounds and retires old positioning, reversible without mutation', () => {
  const source = fixture(),
    before = JSON.stringify(source),
    a = editUiContainer(
      source,
      'root',
      { ...rule, padding: [...rule.padding] },
      bounds,
    );
  assert.equal(JSON.stringify(source), before);
  assert.deepEqual(a.nodes[1]!.layout_item?.size, [120, 40]);
  assert.deepEqual(a.nodes[1]!.offsets, [0, 0, 0, 0]);
  const b = editUiContainer(a, 'root', undefined, bounds);
  assert.equal(b.nodes[0]!.layout, undefined);
  assert.equal(b.nodes[1]!.layout_item, undefined);
  assert.deepEqual(b.nodes[1]!.offsets, [20, 10, 140, 50]);
  assert.throws(
    () =>
      editUiContainer(
        source,
        'root',
        { ...rule, padding: [...rule.padding] },
        new Map(),
      ),
    /原生矩形/u,
  );
});
void test('managed insertion copy movement and limits use one source owner', () => {
  const a = managed(),
    b = addUiNode(a, 'new', 'label', 'root'),
    c = copyUiSubtree(b, 'a');
  assert.deepEqual(b.nodes.at(-1)!.layout_item?.size, [160, 36]);
  assert.deepEqual(c.document.nodes.at(-1)!.offsets, [0, 0, 0, 0]);
  assert.throws(() => moveUiNode(a, 'a', 2, 3), /父容器/u);
  const changed = editUiLayoutItem(a, 'a', [125.5, 40], 2.5);
  assert.equal(changed.nodes[1]!.layout_item?.grow, 2.5);
  for (const size of [[-1, 20], [Infinity, 20], [1e6 + 1, 20], [20]])
    assert.throws(() => editUiLayoutItem(a, 'a', size, 0));
  assert.throws(() =>
    editUiContainer(a, 'root', { ...rule, padding: [0, 0, 0, 4097] }, bounds),
  );
  assert.throws(() => editUiLayoutItem(a, 'a', [20, 20], 101));
});
void test('components retain nested layout, export managed roots independently and reject ambiguous sized roots', () => {
  const a = managed(),
    component = extractUiComponent(a, 'a');
  assert.equal(component.nodes[0]!.layout_item, undefined);
  assert.deepEqual(component.nodes[0]!.offsets, [0, 0, 120, 40]);
  const added = insertUiComponent(a, component, 'copy', 'root');
  assert.deepEqual(added.document.nodes.at(-1)!.layout_item?.size, [120, 40]);
  const root = extractUiComponent(a, 'root');
  assert.deepEqual(root.nodes[0]!.layout, a.nodes[0]!.layout);
  assert.deepEqual(root.nodes[1]!.layout_item, a.nodes[1]!.layout_item);
  component.nodes[0]!.anchors_max = [1, 0];
  assert.throws(
    () => insertUiComponent(a, component, 'stretch', 'root'),
    /固定尺寸/u,
  );
});
