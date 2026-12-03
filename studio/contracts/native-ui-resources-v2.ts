/** R16 pinned resource identity. Resource bytes remain engine-owned. */
export const NATIVE_UI_FONT_V2 = Object.freeze({
  id: "font:noto-sans-sc",
  sha256: "b8d7a285f42eaba2878dc9555a25b8fea229635824a002afd834f5ffc2baecb1",
  bytes: 17834600,
  weight: 400,
} as const);
export type NativeUiFontRequestV2 = Readonly<{
  face: string;
  missingFace: "bundled-default" | "reject";
  missingGlyph: "replacement" | "reject";
}>;
export type NativeUiImageResourceV2 = Readonly<{
  id: string;
  sha256: string;
  width: number;
  height: number;
  encodedBytes: number;
  decodedBytes: number;
}>;
