import assert from 'node:assert/strict';
import test from 'node:test';
import { uiSourceTheme, setUiTheme } from './native-ui-theme-edits.ts';
import type { NativeUiTheme } from '../../contracts/native-ui-publication-v2.ts';
const theme: NativeUiTheme = {
  version: 'native-ui-theme/1',
  panel: [0.123456789, 0.2, 0.3, 1],
  button: [0, 0, 1, 1],
  focused: [0, 1, 0, 1],
  text: [1, 1, 1, 0.987654321],
};
void test('theme editor uses admitted native defaults and keeps source precision and unrelated styles', () => {
  const document = {
    nodes: [],
    styles: { version: 'native-ui-styles/1', rules: {} },
  };
  assert.equal(uiSourceTheme(document, undefined), undefined);
  assert.equal(uiSourceTheme(document, theme), theme);
  const changed = setUiTheme(document, theme);
  assert.equal(changed.styles, document.styles);
  assert.deepEqual(changed.theme, theme);
  assert(!Object.hasOwn(document, 'theme'));
  assert.equal(uiSourceTheme(changed, undefined)?.panel[0], 0.123456789);
  assert.equal(uiSourceTheme(changed, undefined)?.text[3], 0.987654321);
  assert(!Object.hasOwn(setUiTheme(changed, undefined), 'theme'));
});
void test('invalid or unknown theme fields reject atomically', () => {
  const document = { nodes: [], theme };
  const before = JSON.stringify(document);
  for (const invalid of [
    { ...theme, version: 'unknown' },
    { ...theme, panel: [0, 0, 0, NaN] },
    { ...theme, extra: true },
  ])
    assert.throws(() => setUiTheme(document, invalid as NativeUiTheme));
  assert.equal(JSON.stringify(document), before);
});
