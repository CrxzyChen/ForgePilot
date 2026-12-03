import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addUiNode,
  copyUiSubtree,
  type UiAuthoringDocument,
} from './native-ui-authoring-edits.ts';
import {
  editUiContainer,
  editUiLayoutItem,
  canMeasureUiHeight,
} from './native-ui-layout-edits.ts';
import {
  editUiTextFlow,
  editUiTypography,
} from './native-ui-typography-edits.ts';
import {
  extractUiComponent,
  insertUiComponent,
} from './native-ui-component-edits.ts';
const bounds = new Map([
  ['root', { x: 0, y: 0, width: 500, height: 180 }],
  ['a', { x: 10, y: 10, width: 200, height: 40 }],
]);
function fixture() {
  const doc = addUiNode(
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
  doc.nodes[1] = editUiTextFlow(doc.nodes[1]!, 'word', 'ellipsis', '4');
  return editUiContainer(
    doc,
    'root',
    {
      version: 'native-ui-container/1',
      direction: 'row',
      gap: 8,
      padding: [8, 8, 8, 8],
      align: 'start',
    },
    bounds,
  );
}
void test('content selection persists across dimension typography copy and source component operations', () => {
  const d = fixture(),
    a = editUiLayoutItem(d, 'a', [200, 0], 1, true);
  assert.equal(d.nodes[1]!.layout_item?.content_height, undefined);
  const b = editUiLayoutItem(a, 'a', [220, 10], 2);
  assert.equal(
    b.nodes[1]!.layout_item?.content_height?.version,
    'native-ui-content-height/1',
  );
  assert.equal(
    editUiTypography(b.nodes[1]!, 'New text', '24', 'left').layout_item
      ?.content_height?.version,
    'native-ui-content-height/1',
  );
  assert.deepEqual(
    copyUiSubtree(b, 'a').document.nodes.at(-1)!.layout_item,
    b.nodes[1]!.layout_item,
  );
  const component = extractUiComponent(b, 'root');
  assert.deepEqual(component.nodes[1]!.layout_item, b.nodes[1]!.layout_item);
  assert.throws(() => extractUiComponent(b, 'a'), /依赖父容器/u);
  assert.equal(
    editUiLayoutItem(b, 'a', [220, 10], 2, false).nodes[1]!.layout_item
      ?.content_height,
    undefined,
  );
});
void test('competing parent or text-flow edits reject atomically; content nodes stay leaves', () => {
  const a = editUiLayoutItem(fixture(), 'a', [200, 0], 1, true),
    before = JSON.stringify(a);
  assert.throws(
    () =>
      editUiContainer(
        a,
        'root',
        { ...a.nodes[0]!.layout!, align: 'stretch' },
        bounds,
      ),
    /先关闭/u,
  );
  const column = editUiContainer(
    a,
    'root',
    { ...a.nodes[0]!.layout!, direction: 'column', align: 'stretch' },
    bounds,
  );
  assert.equal(canMeasureUiHeight(column, column.nodes[1]!), true);
  assert.equal(
    column.nodes[1]!.layout_item?.content_height?.version,
    'native-ui-content-height/1',
  );
  assert.throws(
    () =>
      editUiContainer(
        column,
        'root',
        { ...column.nodes[0]!.layout!, direction: 'row' },
        bounds,
      ),
    /先关闭/u,
  );
  assert.throws(
    () => editUiTextFlow(a.nodes[1]!, 'legacy', 'clip', '4'),
    /先关闭/u,
  );
  assert.throws(() => addUiNode(a, 'child', 'label', 'a'), /叶节点/u);
  assert.throws(
    () => insertUiComponent(a, extractUiComponent(fixture(), 'a'), 'copy', 'a'),
    /叶节点/u,
  );
  assert.equal(JSON.stringify(a), before);
  const d = fixture();
  d.nodes[0]!.layout!.align = 'stretch';
  assert.equal(canMeasureUiHeight(d, d.nodes[1]!), false);
  assert.throws(() => editUiLayoutItem(d, 'a', [100, 0], 0, true));
});
