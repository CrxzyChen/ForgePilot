import type {NativeUiProjectRaster} from './native-ui-project-raster.ts';
/** Frozen R16 presentation DTOs; declarations alone do not register a host. */
export type NativeUiRectV2 = Readonly<{
  x: number;
  y: number;
  width: number;
  height: number;
}>;
export type NativeUiKindV2 = "panel" | "button" | "label" | "image";
export type NativeUiTextFlow = Readonly<{
  version: "native-ui-text-flow/1";
  wrap: "none" | "word" | "grapheme";
  overflow: "clip" | "ellipsis";
  max_lines: number;
}>;
export type NativeUiTextLayout = Readonly<{
  version: "native-ui-text-layout/1" | "native-ui-text-layout/2";
  text: string;
  lines: number;
  truncated: boolean;
}>;
export type NativeUiTextStyleV2 = Readonly<{
  size: number;
  align: "left" | "center" | "right";
  flow?: NativeUiTextFlow;
}>;
export type NativeUiImageV2 = Readonly<{
  resource: string;
  fit: "contain" | "stretch";
}>;
export type NativeUiColors = Readonly<{background: readonly number[]; text: readonly number[]; border: readonly number[]}>;
export type NativeUiPaintSelection = "native-ui-paint-state/1" | "native-ui-project-paint/1";
export type NativeUiTheme = Readonly<{
  version: "native-ui-theme/1";
  panel: readonly number[]; button: readonly number[];
  focused: readonly number[]; text: readonly number[];
}>;
export type NativeUiPaintState = Readonly<{
  version: NativeUiPaintSelection;
  raster?: NativeUiProjectRaster;
  pressed: string | null;
  theme: NativeUiTheme;
}>;
export type NativeUiStyle = Readonly<{
  normal: NativeUiColors; focused: NativeUiColors | null; pressed: NativeUiColors | null;
  disabled: NativeUiColors | null; border_width: number; padding: readonly number[];
}>;
export type NativeUiNodeV2 = Readonly<{
  id: string;
  kind: NativeUiKindV2;
  bounds: NativeUiRectV2;
  clipped: NativeUiRectV2;
  visible: boolean;
  enabled: boolean;
  text: string;
  text_style: NativeUiTextStyleV2 | null;
  text_layout?: NativeUiTextLayout;
  image: NativeUiImageV2 | null;
  style?: NativeUiStyle;
}>;
export type NativeUiNodeDescriptorV2 = Pick<
  NativeUiNodeV2,
  "id" | "kind" | "text_style" | "image" | "style"
>;
export type NativeUiDiagnosticV2 = Readonly<{
  code: "UI_FONT_FALLBACK" | "UI_GLYPH_REPLACEMENT";
  node: string | null;
  codepoint: number | null;
}>;
export type NativeUiWorkV2 = Readonly<{
  layoutNodes: number;
  stateNodes: number;
  rangeSelections: number;
  maxVisibleNodes: number;
}>;
export type NativeUiPublicationV2 = Readonly<{
  /** Required only for an explicitly selected presentation capability. */
  paint?: NativeUiPaintState;
  version: "native-ui-publication/2";
  token: string;
  documentSha256: string;
  sequence: number;
  baseSequence: number | null;
  reset: boolean;
  updates: readonly NativeUiNodeV2[];
  removed: readonly string[];
  order: readonly string[] | null;
  focus: string | null;
  diagnostics: readonly NativeUiDiagnosticV2[];
  work: NativeUiWorkV2 | null;
}>;
