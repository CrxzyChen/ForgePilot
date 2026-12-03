import { NativeUiGlyphCacheV2 as Cache } from '../../studio/electron/renderer/native-ui-glyph-cache-v2.ts';
import { parseNativeUiFontCoverageV2 } from '../../studio/resource-validation/native-ui-font-v2.ts';

const coverage = parseNativeUiFontCoverageV2(new Uint8Array(Reflect.get(window, 'metricProbe').font()));
const check = (ok: unknown, message: string) => { if (!ok) throw Error(message); };
const style = { size: 16, align: 'left' as const };
Object.assign(window, { constructorCleanupProbe() {
  const proto = OffscreenCanvasRenderingContext2D.prototype;
  const get = Object.getOwnPropertyDescriptor(OffscreenCanvas.prototype, 'getContext')!;
  const measure = Object.getOwnPropertyDescriptor(proto, 'measureText')!;
  const font = Object.getOwnPropertyDescriptor(proto, 'font')!;
  const contexts: { context: OffscreenCanvasRenderingContext2D; defaultFont: string }[] = [];
  Object.defineProperty(OffscreenCanvas.prototype, 'getContext', { ...get, value: function(this: OffscreenCanvas, ...args: unknown[]) {
    const value = Reflect.apply(get.value, this, args) as OffscreenCanvasRenderingContext2D | null;
    if (args[0] === '2d' && value) contexts.push({ context: value, defaultFont: value.font });
    return value;
  } });
  const create = () => new Cache('R16MetricFace', coverage);
  const live = create(), run = live.prepare('AV中国', style, 2);
  const observations: { mode: string; error: string; sameError: boolean; reset: boolean; contextCount: number }[] = [];
  let independent = 0, recovered = 0;
  try {
    for (const mode of ['font-throw', 'measure-throw', 'nan', 'infinite', 'zero', 'negative']) {
      const sentinel = new Error('INJECTED_' + mode), start = contexts.length;
      const work = JSON.stringify(live.work), liveFont = contexts[0]!.context.font;
      if (mode === 'font-throw') Object.defineProperty(proto, 'font', { ...font, set() { throw sentinel; } });
      else Object.defineProperty(proto, 'measureText', { ...measure, value() {
        if (mode === 'measure-throw') throw sentinel;
        return { fontBoundingBoxAscent: { nan: NaN, infinite: Infinity, zero: 0, negative: -1 }[mode], fontBoundingBoxDescent: 0 };
      } });
      let error: unknown;
      try { create(); } catch (e) { error = e; }
      finally { Object.defineProperty(proto, 'measureText', measure); Object.defineProperty(proto, 'font', font); }
      const failed = contexts.slice(start);
      observations.push({ mode, error: String(error), sameError: mode.endsWith('throw') ? error === sentinel : String(error) === 'Error: NATIVE_UI_GLYPH_GEOMETRY',
        reset: failed.every(({ context: c, defaultFont }) => c.canvas.width === 0 && c.canvas.height === 0 && c.font === defaultFont), contextCount: failed.length });
      check(JSON.stringify(live.work) === work && contexts[0]!.context.font === liveFont && run.glyphs.every(g => g.glyph.canvas.width > 0), 'Failed new owner changed existing owner'); independent++;
      const next = create();
      try { const nextRun = next.prepare('AV中国', style, 2); check(nextRun.width === run.width && nextRun.height === run.height && nextRun.baseline === run.baseline, 'Recovered geometry'); nextRun.release(); recovered++; }
      finally { next.dispose(); }
      // Preserve the failed observation, then clean up the intentionally failing baseline.
      for (const { context: c } of failed) { c.canvas.width = 0; c.canvas.height = 0; }
    }
  } finally {
    run.release(); live.dispose();
    Object.defineProperty(proto, 'measureText', measure); Object.defineProperty(proto, 'font', font);
    Object.defineProperty(OffscreenCanvas.prototype, 'getContext', get);
  }
  return { observations, independent, recovered, finalContextsEmpty: contexts.every(({ context: c, defaultFont }) => c.canvas.width === 0 && c.canvas.height === 0 && c.font === defaultFont) };
} });
