import type { NativeUiFontCoverageV2 } from '../../resource-validation/native-ui-font-v2.ts';
import type { NativeUiTextStyleV2 } from '../../contracts/native-ui-publication-v2.ts';
import { NATIVE_UI_FONT_V2 } from '../../contracts/native-ui-resources-v2.ts';

type Glyph = {
  canvas: ImageBitmap;
  x: number;
  y: number;
  advance: number;
  bytes: number;
  leases: number;
};
export type NativeUiTextRunV2 = {
  glyphs: readonly { glyph: Glyph; x: number; y: number }[];
  width: number;
  height: number;
  baseline: number;
  release(): void;
};

/** Canvas rasterization uses only the verified, explicitly registered face.
 * Keys include actual cmap glyph identity, logical size and physical scale.
 * Map insertion order is LRU; active text runs lease entries across updates. */
export class NativeUiGlyphCacheV2 {
  readonly #family: string;
  readonly #coverage: NativeUiFontCoverageV2;
  readonly #measure = new OffscreenCanvas(1, 1).getContext('2d')!;
  readonly #raster = new OffscreenCanvas(0, 0).getContext('2d', { willReadFrequently: true })!;
  #entries = new Map<string, Glyph>();
  #bytes = 0;
  #reserved = 0;
  #peaks = {
    residentBytes: 0,
    reservedBytes: 0,
    chargedBytes: 0,
    entries: 0,
    metricPairs: 0,
  };
  #rasterizations = 0;
  #evictions = 0;
  #closed = false;
  // One active font geometry; store scalars, never native TextMetrics objects.
  #layout?: {
    size: number; dpi: number; generation: number;
    baseline: number; lineHeight: number; pairs: Map<string, number>;
  };
  constructor(family: string, coverage: NativeUiFontCoverageV2) {
    this.#family = family;
    this.#coverage = coverage;
    try {
      this.#measure.font = `100px "${family}"`;
      const metrics = this.#measure.measureText('国Ag');
      const height = metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent;
      if (!Number.isFinite(height) || height <= 0)
        throw Error('NATIVE_UI_GLYPH_GEOMETRY');
    } catch (error) {
      // Failed construction has no owner that can call dispose().
      this.#measure.canvas.width = 0;
      this.#measure.canvas.height = 0;
      this.#raster.canvas.width = 0;
      this.#raster.canvas.height = 0;
      throw error;
    }
  }
  get work() {
    return {
      entries: this.#entries.size,
      bytes: this.#bytes,
      rasterizations: this.#rasterizations,
      evictions: this.#evictions,
      metricContexts: this.#layout ? 1 : 0,
      metricPairs: this.#layout?.pairs.size ?? 0,
      measurementPixels:
        this.#measure.canvas.width * this.#measure.canvas.height,
      leases: [...this.#entries.values()].reduce((sum, g) => sum + g.leases, 0),
    };
  }
  /** Logical bitmap/raster charges, not compositor or process-memory bytes. */
  get capacity() {
    return {
      version: 'native-ui-glyph-capacity/1' as const,
      limits: { bytes: 32 * 1024 * 1024, entries: 2048, metricPairs: 512 },
      current: {
        residentBytes: this.#bytes,
        reservedBytes: this.#reserved,
        entries: this.#entries.size,
      },
      peaks: { ...this.#peaks },
    };
  }
  #face(context: OffscreenCanvasRenderingContext2D, size: number) {
    // Authored size is the logical em size, matching Player physical_scale.
    context.font = `${size}px "${this.#family}"`;
    context.fontKerning = 'normal';
    context.textBaseline = 'alphabetic';
  }
  #get(character: string, size: number, dpi: number, generation: number) {
    const id = this.#coverage.glyphId(character.codePointAt(0)!);
    if (!id) throw Error('NATIVE_UI_GLYPH_UNAVAILABLE');
    const key = `${NATIVE_UI_FONT_V2.sha256}:${id}:${size}:${dpi}:${generation}`;
    let glyph = this.#entries.get(key);
    if (glyph) {
      this.#entries.delete(key);
      this.#entries.set(key, glyph);
      glyph.leases++;
      return glyph;
    }
    this.#face(this.#measure, size * dpi);
    const metrics = this.#measure.measureText(character);
    const left = Math.ceil(metrics.actualBoundingBoxLeft) + 1;
    const top = Math.ceil(metrics.actualBoundingBoxAscent) + 1;
    const width = Math.max(
      1,
      left + Math.ceil(metrics.actualBoundingBoxRight) + 1,
    );
    const height = Math.max(
      1,
      top + Math.ceil(metrics.actualBoundingBoxDescent) + 1,
    );
    const bytes = width * height * 4;
    if (!Number.isSafeInteger(bytes) || bytes > 32 * 1024 * 1024)
      throw Error('NATIVE_UI_GLYPH_CAPACITY');
    while (
      this.#entries.size >= 2048 ||
      this.#bytes + bytes > 32 * 1024 * 1024
    ) {
      let victim: [string, Glyph] | undefined;
      for (const entry of this.#entries)
        if (entry[1].leases === 0) {
          victim = entry;
          break;
        }
      if (!victim) throw Error('NATIVE_UI_GLYPH_CAPACITY');
      this.#entries.delete(victim[0]);
      this.#bytes -= victim[1].bytes;
      victim[1].canvas.close();
      this.#evictions++;
    }
    const context = this.#raster, scratch = context.canvas;
    let canvas: ImageBitmap;
    this.#reserved = bytes;
    this.#peaks.reservedBytes = Math.max(this.#peaks.reservedBytes, bytes);
    this.#peaks.chargedBytes = Math.max(
      this.#peaks.chargedBytes,
      this.#bytes + bytes,
    );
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
      this.#reserved = 0;
    }
    glyph = {
      canvas,
      x: -left / dpi,
      y: -top / dpi,
      advance: metrics.width / dpi,
      bytes,
      leases: 1,
    };
    this.#entries.set(key, glyph);
    this.#bytes += bytes;
    this.#peaks.residentBytes = Math.max(this.#peaks.residentBytes, this.#bytes);
    this.#peaks.entries = Math.max(this.#peaks.entries, this.#entries.size);
    this.#rasterizations++;
    return glyph;
  }
  prepare(
    text: string,
    style: NativeUiTextStyleV2,
    dpi: number,
    generation = 0,
    derived = false,
  ): NativeUiTextRunV2 {
    if (this.#closed) throw Error('NATIVE_UI_VIEW_CLOSED');
    if (
      !Number.isFinite(dpi) ||
      dpi <= 0 ||
      dpi > 8 ||
      !Number.isFinite(style.size) ||
      style.size < 8 ||
      style.size > 96
    )
      throw Error('NATIVE_UI_GLYPH_GEOMETRY');
    if (new TextEncoder().encode(text).length > (derived ? 196608 : 65536) || /\p{Cs}/u.test(text))
      throw Error('NATIVE_UI_TEXT_INVALID');
    const lines = text.replace(/\r\n?/gu, '\n').split('\n');
    for (const line of lines)
      for (const character of line)
        if (!this.#coverage.supports(character.codePointAt(0)!))
          throw Error('NATIVE_UI_GLYPH_UNAVAILABLE');
    let layout = this.#layout;
    if (!layout || layout.size !== style.size || layout.dpi !== dpi || layout.generation !== generation) {
      this.#face(this.#measure, style.size * dpi);
      const metrics = this.#measure.measureText('国Ag');
      const baseline = metrics.fontBoundingBoxAscent / dpi;
      const lineHeight =
        (metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent) / dpi;
      if (!Number.isFinite(baseline) || !Number.isFinite(lineHeight) || lineHeight <= 0)
        throw Error('NATIVE_UI_GLYPH_GEOMETRY');
      layout = { size: style.size, dpi, generation, baseline, lineHeight, pairs: new Map() };
      this.#layout = layout;
    }
    const { baseline, lineHeight } = layout;
    const positioned: { glyph: Glyph; x: number; y: number }[] = [];
    let released = false,
      width = 0;
    const release = () => {
      if (!released) {
        released = true;
        for (const row of positioned) row.glyph.leases--;
      }
    };
    try {
      for (const [index, line] of lines.entries()) {
        const start = positioned.length;
        let x = 0,
          previous = '',
          previousAdvance = 0;
        for (const character of line) {
          const glyph = this.#get(character, style.size, dpi, generation);
          // Own the lease before pair measurement, which can throw. The outer
          // failure cleanup must include this glyph as well as earlier ones.
          const row = {
            glyph,
            x: 0,
            y: index * lineHeight + baseline + glyph.y,
          };
          positioned.push(row);
          if (previous) {
            // Each operand is one admitted Unicode scalar; concatenation is
            // unambiguous and keeps distinct characters even if glyphs alias.
            const pair = previous + character;
            let advance = layout.pairs.get(pair);
            if (advance === undefined) {
              this.#face(this.#measure, style.size * dpi);
              advance = this.#measure.measureText(pair).width / dpi;
              if (Number.isFinite(advance)) {
                if (layout.pairs.size >= 512)
                  layout.pairs.delete(layout.pairs.keys().next().value!);
                layout.pairs.set(pair, advance);
                this.#peaks.metricPairs = Math.max(
                  this.#peaks.metricPairs,
                  layout.pairs.size,
                );
              }
            }
            x +=
              advance -
              previousAdvance -
              glyph.advance;
          }
          row.x = x + glyph.x;
          x += glyph.advance;
          previous = character;
          previousAdvance = glyph.advance;
        }
        const shift =
          style.align === 'center' ? x / 2 : style.align === 'right' ? x : 0;
        for (let i = start; i < positioned.length; i++)
          positioned[i]!.x -= shift;
        width = Math.max(width, x);
      }
      return {
        glyphs: positioned,
        width,
        height: lines.length * lineHeight,
        baseline,
        release,
      };
    } catch (error) {
      release();
      throw error;
    }
  }
  dispose() {
    this.#closed = true;
    this.#layout = undefined;
    // Reset the measurement context as well as raster canvases. Its current
    // font otherwise keeps a retired view's custom face alive until GC.
    this.#measure.canvas.width = 0;
    this.#measure.canvas.height = 0;
    this.#raster.canvas.width = 0;
    this.#raster.canvas.height = 0;
    for (const glyph of this.#entries.values()) {
      glyph.canvas.close();
    }
    this.#entries.clear();
    this.#bytes = 0;
  }
}
