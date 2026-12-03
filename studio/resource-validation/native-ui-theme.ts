import { ProjectError } from '../contracts/project.ts';
/** Source palette only; node geometry, semantic input and font ownership are unchanged. */
export function validateNativeUiTheme(value: unknown): void {
  if (value === undefined || value === null) return;
  const fail = (): never => {
    throw new ProjectError(
      'NATIVE_UI_THEME_INVALID',
      'Expected native-ui-theme/1 and four finite linear RGBA colors in [0,1].',
    );
  };
  if (typeof value !== 'object' || Array.isArray(value)) fail();
  const theme = value as Record<string, unknown>;
  if (
    Object.keys(theme).sort().join() !== 'button,focused,panel,text,version' ||
    theme.version !== 'native-ui-theme/1'
  )
    fail();
  for (const key of ['panel', 'button', 'focused', 'text']) {
    const color = theme[key];
    if (
      !Array.isArray(color) ||
      color.length !== 4 ||
      color.some(
        (v) => typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1,
      )
    )
      fail();
  }
}
