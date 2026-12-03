import assert from 'node:assert/strict';
import test from 'node:test';
import { addUiNode, uiDraftText } from './native-ui-authoring-edits.ts';
import { createUiStyle, bindUiStyle } from './native-ui-style-edits.ts';
import {
  extractUiComponent,
  insertUiComponent,
} from './native-ui-component-edits.ts';
const fixture = () => {
  let d = addUiNode(
    {
      version: 'native-ui-document/2',
      font: {
        face: 'font:noto-sans-sc',
        missingFace: 'reject',
        missingGlyph: 'replacement',
      },
      nodes: [],
    },
    'outer',
    'panel',
    null,
  );
  d = addUiNode(d, 'panel', 'panel', 'outer');
  d = addUiNode(d, 'button', 'button', 'panel');
  d = createUiStyle(createUiStyle(d, 'ui:used'), 'ui:unused');
  return bindUiStyle(d, 'button', 'ui:used');
};
void test('extract selects one subtree and only its style closure without catalog bindings', () => {
  const d = fixture(),
    before = uiDraftText(d),
    c = extractUiComponent(d, 'panel');
  assert.deepEqual(
    c.nodes.map((n) => [n.id, n.parent]),
    [
      ['panel', null],
      ['button', 'panel'],
    ],
  );
  assert.deepEqual(Object.keys((c.styles as { rules: object }).rules), [
    'ui:used',
  ]);
  assert.equal(uiDraftText(d), before);
  assert(!Object.hasOwn(c, 'bindings'));
});
void test('insertion namespaces nodes/styles and leaves source, theme and unrelated values intact', () => {
  const d = fixture(),
    c = extractUiComponent(d, 'panel'),
    before = uiDraftText(d);
  const next = insertUiComponent(d, c, 'trade', 'outer').document;
  assert.deepEqual(
    next.nodes.slice(-2).map((n) => [n.id, n.parent]),
    [
      ['trade/panel', 'outer'],
      ['trade/button', 'trade/panel'],
    ],
  );
  assert.equal(next.nodes.at(-1)!.style, 'trade:style-1');
  assert.deepEqual(
    (next.styles as { rules: Record<string, unknown> }).rules['ui:used'],
    (d.styles as { rules: Record<string, unknown> }).rules['ui:used'],
  );
  assert.equal(uiDraftText(d), before);
  assert.deepEqual(next.font, d.font);
  c.nodes[0]!.text = 'changed upstream';
  assert.equal(next.nodes.at(-2)!.text, '');
});
void test('conflicting instance, invalid parent, font mismatch and virtual lists fail before mutation', () => {
  const d = fixture(),
    c = extractUiComponent(d, 'panel'),
    first = insertUiComponent(d, c, 'trade', null).document;
  assert.throws(() => insertUiComponent(first, c, 'trade', null), /已存在/u);
  assert.throws(() => insertUiComponent(d, c, '__proto__', null), /实例名/u);
  assert.throws(() => insertUiComponent(d, c, 'trade', 'missing'), /父节点/u);
  assert.throws(
    () => insertUiComponent(d, { ...c, font: {} }, 'trade', null),
    /字体/u,
  );
  d.nodes[1]!.fixed_list = { row_height: 32 };
  assert.throws(() => extractUiComponent(d, 'panel'), /列表/u);
  assert.throws(() => insertUiComponent(d, c, 'trade', 'button'), /列表/u);
});
void test('merged node, style and source budgets remain enforced', () => {
  let d = fixture();
  const c = extractUiComponent(d, 'panel');
  for (let i = 2; i < 128; i++) d = createUiStyle(d, 'ui:s' + i);
  assert.throws(() => insertUiComponent(d, c, 'trade', null));
  const full = {
    ...fixture(),
    nodes: Array.from({ length: 4096 }, (_, i) => ({
      ...fixture().nodes[0]!,
      id: 'n' + i,
      parent: null,
    })),
  };
  assert.throws(() => insertUiComponent(full, c, 'trade', null), /4096/u);
  assert.throws(
    () =>
      insertUiComponent(
        { ...fixture(), extra: 'x'.repeat(4194304) },
        c,
        'trade',
        null,
      ),
    /4 MiB/u,
  );
});
