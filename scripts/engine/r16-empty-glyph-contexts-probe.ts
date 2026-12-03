import { NativeUiGlyphCacheV2 as Candidate } from '../../studio/electron/renderer/native-ui-glyph-cache-v2.ts';
import type { NativeUiTextRunV2 } from '../../studio/electron/renderer/native-ui-glyph-cache-v2.ts';
import { parseNativeUiFontCoverageV2 } from '../../studio/resource-validation/native-ui-font-v2.ts';

const check = (ok: unknown, message: string) => { if (!ok) throw Error(message); };
const coverage = parseNativeUiFontCoverageV2(new Uint8Array(Reflect.get(window, 'metricProbe').font()));
const zero = (value: { width: number; height: number }) => value.width === 0 && value.height === 0;
const style = { size: 16, align: 'left' as const };
Object.assign(window, { emptyContextsProbe() {
  const get = Object.getOwnPropertyDescriptor(OffscreenCanvas.prototype, 'getContext')!;
  const measure = Object.getOwnPropertyDescriptor(OffscreenCanvasRenderingContext2D.prototype, 'measureText')!;
  const contexts = new Map<OffscreenCanvasRenderingContext2D, string>();
  const retired: { cache: Candidate; run: NativeUiTextRunV2 }[] = [];
  const results: { id: string; status: string; details?: unknown; error?: string }[] = [];
  const measurements: Record<string, unknown> = {};
  const test = (id: string, fn: () => unknown) => {
    try { results.push({ id, status: 'PASS', details: fn() }); }
    catch (error) { results.push({ id, status: 'FAIL', error: String(error) }); }
  };
  const create = () => new Candidate('R16MetricFace', coverage);
  Object.defineProperty(OffscreenCanvas.prototype, 'getContext', { ...get, value: function(this: OffscreenCanvas, ...args: unknown[]) {
    const result = Reflect.apply(get.value, this, args) as OffscreenCanvasRenderingContext2D | null;
    if (args[0] === '2d' && result && !contexts.has(result)) contexts.set(result, result.font);
    return result;
  } });
  try {
    test('thirty-reopens-stale-owner-and-run-isolation', () => {
      let staleChecks = 0;
      for (let i = 0; i < 30; i++) {
        const cache = create(), dpi = [1, 1.5, 2][i % 3]!;
        const run = cache.prepare('中文 AV 帧' + i, { size: 12 + i % 3 * 6, align: 'left' }, dpi, i);
        try {
          const before = JSON.stringify(cache.work);
          const dimensions = run.glyphs.map(g => [g.glyph.canvas.width, g.glyph.canvas.height]);
          for (const old of retired) {
            old.cache.dispose(); old.cache.dispose(); old.run.release(); old.run.release();
            check(old.cache.work.measurementPixels === 0 && old.cache.work.entries === 0 && old.cache.work.leases === 0, 'Retired work stays empty');
            let error = ''; try { old.cache.prepare('国', style, dpi); } catch (e) { error = String(e); }
            check(error.includes('NATIVE_UI_VIEW_CLOSED'), 'Stale prepare refused');
            check(old.run.glyphs.every(g => zero(g.glyph.canvas)), 'Old bitmap never revived'); staleChecks++;
          }
          check(JSON.stringify(cache.work) === before, 'Stale methods cannot change current work');
          check(JSON.stringify(run.glyphs.map(g => [g.glyph.canvas.width, g.glyph.canvas.height])) === JSON.stringify(dimensions), 'Current sources remain live');
          // Re-measuring an uncached string also exercises the borrowed context after stale calls.
          const live = cache.prepare('国To' + (100 + i), style, dpi); live.release();
        } finally { cache.dispose(); retired.push({ cache, run }); }
      }
      measurements.reopens = { count: 30, contexts: contexts.size, staleChecks };
      check(staleChecks === 435, 'Every previous owner exercised');
      return measurements.reopens;
    });
    test('thirty-reopens-at-most-two-native-contexts', () => {
      check(contexts.size <= 2, 'Native contexts ' + contexts.size + ' exceeds frozen bound2');
      return measurements.reopens;
    });
    test('concurrent-context-isolation-and-reset-state', () => {
      const a = create(), b = create();
      try {
        a.prepare('中国', style, 2).release();
        const run = b.prepare('AV中文', { size: 24, align: 'right' }, 1.5);
        const before = JSON.stringify(b.work);
        a.dispose(); a.dispose();
        check(run.glyphs.every(g => !zero(g.glyph.canvas)), 'Other owner sources stay live');
        check(JSON.stringify(b.work) === before, 'Other owner work unchanged');
        b.prepare('To国', style, 2).release(); run.release();
      } finally { a.dispose(); b.dispose(); }
      check([...contexts].every(([c, font]) => zero(c.canvas) && c.font === font), 'Retired contexts have zero pixels and reset font');
      return { retainedContextsObserved: contexts.size, reset: true };
    });
    test('constructor-fault-empties-contexts-and-recovers', () => {
      let error = '';
      Object.defineProperty(OffscreenCanvasRenderingContext2D.prototype, 'measureText', { ...measure, value() {
        return { fontBoundingBoxAscent: NaN, fontBoundingBoxDescent: NaN };
      } });
      try { create(); } catch (e) { error = String(e); }
      finally { Object.defineProperty(OffscreenCanvasRenderingContext2D.prototype, 'measureText', measure); }
      const reset = [...contexts].every(([c, font]) => zero(c.canvas) && c.font === font);
      measurements.fault = { error, reset };
      check(error.includes('NATIVE_UI_GLYPH_GEOMETRY'), 'Original geometry error');
      const recovered = create();
      try { recovered.prepare('恢复AV', style, 2).release(); }
      finally { recovered.dispose(); }
      check(reset, 'Constructor failure resets borrowed contexts');
      check([...contexts].every(([c, font]) => zero(c.canvas) && c.font === font), 'All final contexts empty and default font');
      return measurements.fault;
    });
  } finally {
    Object.defineProperty(OffscreenCanvas.prototype, 'getContext', get);
    Object.defineProperty(OffscreenCanvasRenderingContext2D.prototype, 'measureText', measure);
    for (const old of retired) { old.run.release(); old.cache.dispose(); }
    // Cleanup only after recording failure; never conceal a failed constructor assertion.
    for (const c of contexts.keys()) { c.canvas.width = 0; c.canvas.height = 0; }
  }
  return { results, measurements };
} });
