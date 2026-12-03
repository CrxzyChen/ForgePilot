import assert from 'node:assert/strict';
import test from 'node:test';
import {
  nativeUiStyles,
  createUiStyle,
  updateUiStyle,
  deleteUiStyle,
  bindUiStyle,
  uiColorHex,
  uiColorFromHex,
} from './native-ui-style-edits.ts';
import {
  addUiNode,
  type UiAuthoringDocument,
} from './native-ui-authoring-edits.ts';
const fixture = () =>
  createUiStyle(addUiNode({ nodes: [] }, 'button', 'button', null), 'ui:test');
void test('shared style edits preserve exact unedited channels and source identities', () => {
  const d = fixture(),
    before = JSON.stringify(d),
    style = nativeUiStyles(d).get('ui:test')!;
  const precise = {
    ...style,
    normal: {
      ...style.normal,
      text: [0.123456789, 0.234567891, 0.345678912, 0.456789123],
    },
  };
  const initial = updateUiStyle(d, 'ui:test', precise),
    bound = bindUiStyle(initial, 'button', 'ui:test');
  const next = updateUiStyle(bound, 'ui:test', { ...precise, border_width: 4 });
  assert.deepEqual(
    nativeUiStyles(next).get('ui:test')!.normal.text,
    precise.normal.text,
  );
  assert.equal(JSON.stringify(d), before);
  assert.equal(next.nodes[0]!.id, 'button');
  assert.equal(next.nodes[0]!.style, 'ui:test');
});
void test('copy creates an independent rule; references block deletion until explicitly unbound', () => {
  const bound = bindUiStyle(fixture(), 'button', 'ui:test'),
    copy = createUiStyle(bound, 'ui:copy', 'ui:test');
  assert.deepEqual(
    nativeUiStyles(copy).get('ui:test'),
    nativeUiStyles(copy).get('ui:copy'),
  );
  assert.throws(() => deleteUiStyle(copy, 'ui:test'), /引用/u);
  const unbound = bindUiStyle(copy, 'button', '');
  assert(!Object.hasOwn(unbound.nodes[0]!, 'style'));
  assert(!nativeUiStyles(deleteUiStyle(unbound, 'ui:test')).has('ui:test'));
  assert(nativeUiStyles(copy).has('ui:test'));
  assert.throws(() => bindUiStyle(copy, 'missing', 'ui:test'));
  assert.throws(() => bindUiStyle(copy, 'button', 'ui:missing'));
});
void test('semantic IDs, exact schema and rule capacity reject without partial change', () => {
  const d = fixture(),
    before = JSON.stringify(d);
  for (const id of ['bad', '__proto__', 'ui:', 'ui:test'])
    assert.throws(() => createUiStyle(d, id));
  assert.equal(JSON.stringify(d), before);
  let full: UiAuthoringDocument = d;
  for (let i = 1; i < 128; i++) full = createUiStyle(full, 'ui:s' + i);
  assert.equal(nativeUiStyles(full).size, 128);
  assert.throws(() => createUiStyle(full, 'ui:overflow'));
  const style = nativeUiStyles(d).get('ui:test')!;
  for (const patch of [
    { border_width: 9 },
    { border_width: NaN },
    { padding: [0, -1, 0, 0] },
    { padding: [0, 0, 0, 65] },
    { normal: { ...style.normal, text: [1, 1, 1, 2] } },
    { pressed: false },
    { extra: true },
  ])
    assert.throws(() => updateUiStyle(d, 'ui:test', { ...style, ...patch }));
});
void test('color control conversion changes RGB only on edit, retaining alpha and native fallback', () => {
  assert.equal(uiColorHex([0, 1, 0, 0.123456789]), '#00ff00');
  assert.deepEqual(
    uiColorFromHex('#00ff00', 0.123456789),
    [0, 1, 0, 0.123456789],
  );
  assert.equal(uiColorHex(uiColorFromHex('#a75829', 0.7)), '#a75829');
  assert.throws(() => uiColorFromHex('#zzz', 1));
  assert.throws(() => uiColorFromHex('#a75829', NaN));
  const d = fixture(),
    s = nativeUiStyles(d).get('ui:test')!;
  assert.equal(s.pressed, null);
  assert.equal(
    nativeUiStyles(
      updateUiStyle(d, 'ui:test', { ...s, pressed: s.normal }),
    ).get('ui:test')!.pressed!.text[0],
    1,
  );
});
