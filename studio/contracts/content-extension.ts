/** Internal cold-import contract; no native ABI, Guest SDK or device handles. */
export const CONTENT_IMPORT_LIMITS = Object.freeze({
  registrations: 16, inputBytes: 24 * 1024 * 1024,
  dimension: 2048, decodedBytes: 16 * 1024 * 1024,
});
export type ContentExtensionSelection = Readonly<{
  id: string; revision: number; abi: 'content-image-import/1';
}>;
export type ContentExtensionManifest = ContentExtensionSelection & Readonly<{
  version: 'content-extension/1'; symbol: 'decode_rgba8';
  license: string; mime: string;
  permissions: readonly ['selected-bytes', 'image-output'];
}>;
export type ImportedImage = Readonly<{
  width: number; height: number; rgba: Uint8Array; colorspace: 'srgb';
}>;
export type ContentImportReceipt = Readonly<{
  version: 'content-import-receipt/1'; extension: ContentExtensionManifest;
  manifestSha256: string; generation: number; sourceSha256: string;
  sourceBytes: number; rgbaSha256: string; decodedBytes: number;
  width: number; height: number;
}>;
