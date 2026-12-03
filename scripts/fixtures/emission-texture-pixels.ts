/** Fixture-specific RGB signature: red sRGB 128 + full green, never a general material quality metric. */
export function emissionTexturePixels(pixels: Uint8Array) {
  let red = 0,
    green = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (
      Math.abs(pixels[i] - 128) <= 2 &&
      pixels[i + 1] < 3 &&
      pixels[i + 2] < 3
    )
      red++;
    if (pixels[i] < 3 && pixels[i + 1] > 250 && pixels[i + 2] < 3) green++;
  }
  return { red, green };
}
