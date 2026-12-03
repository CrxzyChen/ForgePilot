import assert from "node:assert/strict";
import test from "node:test";
import { validateNativeUiTheme } from "../resource-validation/native-ui-theme.ts";
void test("UI2 palettes preserve the default and require exact versioned finite linear colors", () => {
  const good = {
    version: "native-ui-theme/1",
    panel: [0, 0, 0, 0.9],
    button: [0.1, 0.2, 0.3, 1],
    focused: [1, 1, 1, 1],
    text: [1, 1, 1, 1],
  };
  for (const value of [undefined, null, good]) validateNativeUiTheme(value);
  for (const value of [
    { ...good, version: "2" },
    { ...good, text: [1, 1, 1] },
    { ...good, text: [1, 1, 1, 2] },
    { ...good, button: [NaN, 0, 0, 1] },
    { ...good, focused: [-1, 0, 0, 1] },
    { ...good, extra: true },
  ])
    assert.throws(() => validateNativeUiTheme(value));
});
