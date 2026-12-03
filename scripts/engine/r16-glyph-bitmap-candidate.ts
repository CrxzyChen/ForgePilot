// Isolated experiment: never imported by product code.
export function glyphBitmapCandidate(source: string) {
  const replace = (from: string, to: string) => {
    if (source.split(from).length !== 2) throw Error('Candidate source drift: ' + from);
    source = source.replace(from, to);
  };
  replace('canvas: OffscreenCanvas;', 'canvas: ImageBitmap;');
  replace("readonly #measure = new OffscreenCanvas(1, 1).getContext('2d')!;",
    "readonly #measure = new OffscreenCanvas(1, 1).getContext('2d')!;\n  readonly #raster = new OffscreenCanvas(0, 0).getContext('2d')!;");
  replace('victim[1].canvas.width = 0;\n      victim[1].canvas.height = 0;', 'victim[1].canvas.close();');
  replace("const canvas = new OffscreenCanvas(width, height),\n      context = canvas.getContext('2d')!;\n    this.#face(context, size * dpi);\n    context.fillStyle = '#fff';\n    context.fillText(character, left, top);",
    `const context = this.#raster, scratch = context.canvas;
    let canvas: ImageBitmap;
    try {
      scratch.width = width;
      scratch.height = height;
      this.#face(context, size * dpi);
      context.fillStyle = '#fff';
      context.fillText(character, left, top);
      canvas = scratch.transferToImageBitmap();
    } finally {
      scratch.width = 0;
      scratch.height = 0;
    }`);
  replace('glyph.canvas.width = 0;\n      glyph.canvas.height = 0;', 'glyph.canvas.close();');
  replace('this.#measure.canvas.height = 0;', 'this.#measure.canvas.height = 0;\n    this.#raster.canvas.width = 0;\n    this.#raster.canvas.height = 0;');
  return source;
}
