import type { NativeUiColors, NativeUiNodeV2, NativeUiPaintState } from "../contracts/native-ui-publication-v2.ts";

/** Same precedence as document_v2::Style::colors; input state is native-owned. */
export function nativeUiPaintColors(node: NativeUiNodeV2, paint: NativeUiPaintState, focus: string | null): NativeUiColors {
  const style = node.style;
  if (style) return (!node.enabled ? style.disabled : paint.pressed === node.id ? style.pressed :
    focus === node.id ? style.focused : style.normal) ?? style.normal;
  const theme = paint.theme;
  return {background: focus === node.id ? theme.focused : node.kind === "button" ? theme.button : theme.panel,
    text: node.enabled ? theme.text : [theme.text[0]!, theme.text[1]!, theme.text[2]!, theme.text[3]! * .5],
    border: [0, 0, 0, 0]};
}
/** Source colors are linear; CSS/canvas RGB literals are encoded sRGB. */
export function nativeUiCssColor(rgba: readonly number[]): string {
  const rgb = rgba.slice(0, 3).map(n => n === 1 ? 255 : 255 * (n <= .0031308 ? n * 12.92 : 1.055 * Math.pow(n, 1 / 2.4) - .055));
  return `rgba(${rgb.join(", ")}, ${rgba[3]})`;
}
