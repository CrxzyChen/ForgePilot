// Color contrast weights include partial edge coverage instead of rounding each
// antialiased pixel to a whole occupied pixel. For flat-background fixtures only.
export function contrastCentroid(
  pixels: Uint8Array,
  width: number,
  side?: number,
) {
  let mass = 0,
    x = 0,
    y = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const px = (i / 4) % width;
    if (side !== undefined && (px < width / 2 ? 0 : 1) !== side) continue;
    const weight = Math.hypot(
      pixels[i] - pixels[0],
      pixels[i + 1] - pixels[1],
      pixels[i + 2] - pixels[2],
    );
    mass += weight;
    x += px * weight;
    y += Math.floor(i / 4 / width) * weight;
  }
  if (mass <= 0) throw new Error('No contrast against fixture background');
  return { x: x / mass, y: y / mass, mass };
}
