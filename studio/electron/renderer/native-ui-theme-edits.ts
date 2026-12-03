import type { NativeUiTheme } from '../../contracts/native-ui-publication-v2.ts';
import { validateNativeUiTheme } from '../../resource-validation/native-ui-theme.ts';
import type { UiAuthoringDocument } from './native-ui-authoring-edits.ts';

export function uiSourceTheme(
  document: UiAuthoringDocument,
  resolved: NativeUiTheme | undefined,
): NativeUiTheme | undefined {
  validateNativeUiTheme(document.theme);
  return document.theme == null ? resolved : (document.theme as NativeUiTheme);
}
export function setUiTheme(
  document: UiAuthoringDocument,
  value: NativeUiTheme | undefined,
): UiAuthoringDocument {
  validateNativeUiTheme(value);
  const next = { ...document };
  if (value === undefined) delete next.theme;
  else next.theme = structuredClone(value);
  return next;
}
