import type { NativeUiStyle } from '../../contracts/native-ui-publication-v2.ts';
import { nativeUiStyles } from '../../resource-validation/native-ui-styles.ts';
import { copyNativeUiStyle } from '../../resource-validation/native-ui-publication-v2.ts';
import type { UiAuthoringDocument } from './native-ui-authoring-edits.ts';

export { nativeUiStyles };
const emptyStyle: NativeUiStyle = {
  normal: {
    background: [0.12, 0.12, 0.12, 1],
    text: [1, 1, 1, 1],
    border: [0, 0, 0, 0],
  },
  focused: null,
  pressed: null,
  disabled: null,
  border_width: 0,
  padding: [0, 0, 0, 0],
};
function rules(document: UiAuthoringDocument): Record<string, unknown> {
  nativeUiStyles(document);
  return structuredClone(
    (document.styles as { rules?: Record<string, unknown> } | undefined)
      ?.rules ?? {},
  );
}
function withRules(
  document: UiAuthoringDocument,
  value: Record<string, unknown>,
): UiAuthoringDocument {
  const styles = { version: 'native-ui-styles/1', rules: value };
  nativeUiStyles({ styles });
  return { ...document, styles };
}
export function createUiStyle(
  document: UiAuthoringDocument,
  id: string,
  copy?: string,
): UiAuthoringDocument {
  nativeUiStyles({
    styles: { version: 'native-ui-styles/1', rules: { [id]: emptyStyle } },
  });
  const rows = rules(document);
  if (Object.hasOwn(rows, id)) throw Error('样式 ID 已存在。');
  if (copy && !Object.hasOwn(rows, copy)) throw Error('待复制样式不存在。');
  rows[id] = copy ? structuredClone(rows[copy]) : structuredClone(emptyStyle);
  return withRules(document, rows);
}
export function updateUiStyle(
  document: UiAuthoringDocument,
  id: string,
  value: unknown,
): UiAuthoringDocument {
  const rows = rules(document);
  if (!Object.hasOwn(rows, id)) throw Error('样式不存在。');
  rows[id] = copyNativeUiStyle(value);
  return withRules(document, rows);
}
export function deleteUiStyle(
  document: UiAuthoringDocument,
  id: string,
): UiAuthoringDocument {
  const rows = rules(document);
  if (!Object.hasOwn(rows, id)) throw Error('样式不存在。');
  if (document.nodes.some((n) => n.style === id))
    throw Error('样式仍被节点引用，请先更换节点样式。');
  delete rows[id];
  return withRules(document, rows);
}
export function bindUiStyle(
  document: UiAuthoringDocument,
  nodeId: string,
  styleId: string,
): UiAuthoringDocument {
  const rows = nativeUiStyles(document);
  if (styleId && !rows.has(styleId)) throw Error('样式不存在。');
  if (!document.nodes.some((n) => n.id === nodeId)) throw Error('节点不存在。');
  return {
    ...document,
    nodes: document.nodes.map((n) => {
      if (n.id !== nodeId) return n;
      const next = { ...n };
      if (styleId) next.style = styleId;
      else delete next.style;
      return next;
    }),
  };
}
/** Color controls round only their display. Unedited source channels never
 * pass through these conversions on apply. Alpha remains separate. */
export function uiColorHex(rgba: readonly number[]): string {
  return (
    '#' +
    rgba
      .slice(0, 3)
      .map((n) =>
        Math.round(
          255 * (n <= 0.0031308 ? 12.92 * n : 1.055 * n ** (1 / 2.4) - 0.055),
        )
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}
export function uiColorFromHex(hex: string, alpha: number): readonly number[] {
  if (
    !/^#[0-9a-f]{6}$/iu.test(hex) ||
    !Number.isFinite(alpha) ||
    alpha < 0 ||
    alpha > 1
  )
    throw Error('颜色或透明度无效。');
  return [
    ...[1, 3, 5].map((i) => {
      const n = parseInt(hex.slice(i, i + 2), 16) / 255;
      return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
    }),
    alpha,
  ];
}
