import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  editUiTypography,
  uiTypographyFields,
  uiTextFlowFields,
  editUiTextFlow,
} from './native-ui-typography-edits.ts';
import type { UiAuthoringNode } from './native-ui-authoring-edits.ts';
const node: UiAuthoringNode = {
  id: 'label',
  parent: null,
  kind: 'label',
  text: '原文',
  visible: true,
  enabled: true,
  anchors_min: [0, 0],
  anchors_max: [0, 0],
  offsets: [1, 2, 300, 70],
  fixed_list: null,
  style: 'shared',
  text_style: { size: 20.125, align: 'left' },
  image: null,
  clip_children: false,
};
void test('multiline source typography preserves untouched node state and precision', () => {
  assert.deepEqual(uiTypographyFields(node), {
    textSize: '20.125',
    textAlign: 'left',
  });
  const result = editUiTypography(
    node,
    '第一行\r\nSecond line\n第三行',
    '24.25',
    'center',
  );
  assert.equal(result.text, '第一行\r\nSecond line\n第三行');
  assert.deepEqual(result.text_style, { size: 24.25, align: 'center' });
  assert.deepEqual(
    { ...result, text: node.text, text_style: node.text_style },
    node,
  );
  assert.equal(node.text, '原文');
  for (const size of ['8', '96'])
    assert.equal(
      (editUiTypography(node, '', size, 'right').text_style as { size: number })
        .size,
      Number(size),
    );
});

void test('flow authoring preserves source semantics, can opt out, and typography does not drop selection', () => {
  assert.deepEqual(uiTextFlowFields(node), { textWrap: 'legacy', textOverflow: 'clip', textMaxLines: '8' });
  const next = editUiTextFlow(node, 'word', 'ellipsis', '3');
  assert.equal(next.text, node.text);
  assert.deepEqual(uiTextFlowFields(next), { textWrap: 'word', textOverflow: 'ellipsis', textMaxLines: '3' });
  const fontChange = editUiTypography(next, node.text, '21.5', 'right');
  assert.deepEqual((fontChange.text_style as { flow: unknown }).flow, (next.text_style as { flow: unknown }).flow);
  assert.deepEqual(editUiTextFlow(next, 'legacy', 'clip', '8'), node);
  for (const [wrap, overflow, lines] of [['bad', 'clip', '2'], ['word', 'bad', '2'], ['word', 'clip', ''],
    ['word', 'clip', '0'], ['word', 'clip', '257'], ['word', 'clip', '1.5']])
    assert.throws(() => editUiTextFlow(node, wrap!, overflow!, lines!));
  assert.throws(() => editUiTypography({ ...node, text_style: { size: 20, align: 'left', flow: null } }, '', '20', 'left'));
});
void test('typography rejects unsupported kinds, invalid numbers, alignment and exact UTF8 capacity', () => {
  for (const size of ['', ' ', 'NaN', 'Infinity', '7.999', '96.001'])
    assert.throws(() => editUiTypography(node, '', size, 'left'));
  assert.throws(() => editUiTypography(node, '', '20', 'justify'));
  for (const kind of ['panel', 'image'])
    assert.throws(() => editUiTypography({ ...node, kind }, 'x', '20', 'left'));
  assert.throws(() => editUiTypography(node, '\ud800', '20', 'left'));
  const exact = '中'.repeat(21845) + 'a';
  assert.equal(new TextEncoder().encode(exact).length, 65536);
  assert.equal(editUiTypography(node, exact, '20', 'left').text, exact);
  assert.throws(() => editUiTypography(node, exact + 'b', '20', 'left'));
});
