import { ProjectError } from '../contracts/project.ts';
import { copyNativeUiStyle } from './native-ui-publication-v2.ts';
import type { NativeUiStyle } from '../contracts/native-ui-publication-v2.ts';
/** Cold preflight. Exact source still passes independent Rust admission. */
export function nativeUiStyles(
  document: Record<string, unknown>,
): Map<string, NativeUiStyle> {
  const result = new Map<string, NativeUiStyle>();
  const fail = (): never => {
    throw new ProjectError(
      'NATIVE_UI_STYLES_INVALID',
      'Expected bounded native-ui-styles/1 with declared semantic style references.',
    );
  };
  const s = document.styles;
  if (s === undefined || s === null) return result;
  if (typeof s !== 'object' || Array.isArray(s)) fail();
  const sheet = s as Record<string, unknown>;
  if (
    Object.keys(sheet).sort().join() !== 'rules,version' ||
    sheet.version !== 'native-ui-styles/1' ||
    !sheet.rules ||
    typeof sheet.rules !== 'object' ||
    Array.isArray(sheet.rules)
  )
    fail();
  const entries = Object.entries(sheet.rules as Record<string, unknown>);
  if (entries.length > 128) fail();
  for (const [id, value] of entries) {
    if (
      id.length > 256 ||
      !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(id) ||
      !value ||
      typeof value !== 'object' ||
      Array.isArray(value)
    )
      fail();
    result.set(
      id,
      copyNativeUiStyle({
        focused: null,
        pressed: null,
        disabled: null,
        ...(value as object),
      }),
    );
  }
  return result;
}
