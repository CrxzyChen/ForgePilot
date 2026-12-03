import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addUiNode,
  type UiAuthoringDocument,
  type UiViewportRule,
} from './native-ui-authoring-edits.ts';
import {
  editUiContainer,
  editUiLayoutItem,
  editUiViewportRule,
  canMeasureUiHeight,
} from './native-ui-layout-edits.ts';
import { editUiTextFlow } from './native-ui-typography-edits.ts';
import {
  extractUiComponent,
  insertUiComponent,
} from './native-ui-component-edits.ts';
const bounds = new Map([
  ['root', { x: 0, y: 0, width: 300, height: 200 }],
  ['a', { x: 10, y: 10, width: 200, height: 40 }],
]);
const rule = (width = 800): UiViewportRule => ({
  min_width: width,
  direction: 'column',
  gap: 12,
  padding: [8, 8, 8, 8],
  align: 'stretch',
});
function fixture() {
  return editUiContainer(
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
    ),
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
void test('rule CRUD preserves baseline source, replaces only addressed variant and removes empty selection', () => {
  const a = fixture(),
    original = JSON.stringify(a),
    b = editUiViewportRule(a, 'root', 0, rule(), bounds),
    c = editUiViewportRule(b, 'root', 1, rule(1000), bounds);
  assert.equal(JSON.stringify(a), original);
  assert.equal(c.nodes[0]!.layout!.direction, 'row');
  const d = editUiViewportRule(c, 'root', 0, { ...rule(), gap: 20 }, bounds);
  assert.equal(d.nodes[0]!.layout!.responsive!.rules[0]!.gap, 20);
  assert.deepEqual(
    d.nodes[0]!.layout!.responsive!.rules[1],
    c.nodes[0]!.layout!.responsive!.rules[1],
  );
  const e = editUiViewportRule(
    editUiViewportRule(d, 'root', 0, undefined, bounds),
    'root',
    0,
    undefined,
    bounds,
  );
  assert.deepEqual(e, a);
});
void test('unordered duplicate exhausted and stale rule changes reject atomically', () => {
  let a = fixture();
  for (let i = 0; i < 8; i++)
    a = editUiViewportRule(a, 'root', i, rule(100 + i * 100), bounds);
  const before = JSON.stringify(a);
  for (const [index, value] of [
    [8, rule(1000)],
    [-1, rule()],
    [0, rule(200)],
    [2, rule(199)],
    [0, rule(0)],
    [0, rule(1000001)],
    [20, undefined],
  ] as const)
    assert.throws(() => editUiViewportRule(a, 'root', index, value, bounds));
  assert.equal(JSON.stringify(a), before);
});
void test('unselected branch participates in content-height ownership admission', () => {
  let a = fixture();
  a.nodes[1] = editUiTextFlow(a.nodes[1]!, 'word', 'ellipsis', '4');
  a = editUiLayoutItem(a, 'a', [200, 0], 0, true);
  const b = editUiViewportRule(a, 'root', 0, rule(), bounds);
  assert(canMeasureUiHeight(b, b.nodes[1]!));
  assert.throws(
    () =>
      editUiViewportRule(
        b,
        'root',
        1,
        { ...rule(1200), direction: 'row' },
        bounds,
      ),
    /先关闭/u,
  );
  const c = editUiLayoutItem(b, 'a', [200, 0], 0, false),
    d = editUiViewportRule(
      c,
      'root',
      1,
      { ...rule(1200), direction: 'row' },
      bounds,
    );
  assert.equal(canMeasureUiHeight(d, d.nodes[1]!), false);
  assert.throws(() => editUiLayoutItem(d, 'a', [200, 0], 0, true));
});
void test('components carry viewport rules while free-layout conversion retires source dependency', () => {
  const a = editUiViewportRule(fixture(), 'root', 0, rule(), bounds),
    component = extractUiComponent(a, 'root');
  const target = insertUiComponent(fixture(), component, 'copy', null).document;
  assert.deepEqual(
    target.nodes.find((n) => n.id === 'copy/root')?.layout?.responsive,
    a.nodes[0]!.layout!.responsive,
  );
  const free = editUiContainer(a, 'root', undefined, bounds);
  assert.equal(free.nodes[0]!.layout, undefined);
  assert.equal(free.nodes[1]!.layout_item, undefined);
  assert.deepEqual(free.nodes[1]!.offsets, [10, 10, 210, 50]);
  assert(a.nodes[0]!.layout!.responsive);
});
