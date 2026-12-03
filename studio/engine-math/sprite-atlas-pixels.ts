/** Explicit selected pixel bounds; absence never guesses pixel/normalized units. */
export function spriteAtlasPixels(
  region: readonly number[],
  width: number,
  height: number,
): readonly [number, number, number, number] {
  if (
    ![width, height].every(
      (v) => Number.isSafeInteger(v) && v >= 1 && v <= 4096,
    ) ||
    region.length !== 4 ||
    region.some((v) => !Number.isSafeInteger(v) || v < 0 || v > 4096) ||
    region[2]! < 1 ||
    region[3]! < 1 ||
    region[0]! + region[2]! > width ||
    region[1]! + region[3]! > height
  )
    throw new RangeError(
      'RUNTIME_SPRITE_ATLAS_INVALID: pixel rectangle exceeds decoded image.',
    );
  return [region[0]!, region[1]!, region[2]!, region[3]!];
}
