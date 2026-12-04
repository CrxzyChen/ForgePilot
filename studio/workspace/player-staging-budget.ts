/** Preview may stage a larger admitted resource catalog. Diagnostic sessions
 * and supplemental files (font and animation closure) keep their prior bound. */
export function fitsPlayerStaging(bytes: number, supplementalBytes: number, catalogSourceBytes?: number) {
  const ordinaryLimit = 512 * 1024 * 1024;
  return supplementalBytes <= ordinaryLimit && bytes <= Math.max(ordinaryLimit, catalogSourceBytes ?? 0);
}

// The worker gets the catalog limit from the compiler's validated project-resource-budget/3.
export function validPreviewStaging(bytes: number, supplementalBytes: number, catalogSourceBytes?: number) {
  if (!Number.isSafeInteger(bytes) || bytes < 0 || !Number.isSafeInteger(supplementalBytes) ||
      supplementalBytes < 0 || supplementalBytes > bytes) return false;
  if (catalogSourceBytes !== undefined && (!Number.isSafeInteger(catalogSourceBytes) ||
      catalogSourceBytes < 256 * 1024 * 1024 || catalogSourceBytes > 1024 * 1024 * 1024)) return false;
  return fitsPlayerStaging(bytes, supplementalBytes, catalogSourceBytes);
}
