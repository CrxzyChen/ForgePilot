import { NativeUiGlyphCacheV2 as Candidate } from '../../studio/electron/renderer/native-ui-glyph-cache-v2.ts';
// @ts-expect-error Test-only module supplied by the evidence builder.
import { NativeUiGlyphCacheV2 as Original } from 'r16-original-glyph-cache';
import { parseNativeUiFontCoverageV2 } from '../../studio/resource-validation/native-ui-font-v2.ts';
import { NATIVE_UI_FONT_V2 } from '../../studio/contracts/native-ui-resources-v2.ts';
import type { NativeUiTextRunV2 } from '../../studio/electron/renderer/native-ui-glyph-cache-v2.ts';

const check = (ok: unknown, message: string) => { if (!ok) throw Error(message); };
const bridge = Reflect.get(window, 'metricProbe');
const bytes = new Uint8Array(bridge.font());
const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(v => v.toString(16).padStart(2, '0')).join('');
check(digest === NATIVE_UI_FONT_V2.sha256, 'Pinned font hash');
const coverage = parseNativeUiFontCoverageV2(bytes);
const face = await new FontFace('R16MetricFace', bytes).load(); document.fonts.add(face);
const descriptor = Object.getOwnPropertyDescriptor(OffscreenCanvasRenderingContext2D.prototype, 'measureText')!;
let measures = 0;
Object.defineProperty(OffscreenCanvasRenderingContext2D.prototype, 'measureText', { ...descriptor,
  value: function(this: OffscreenCanvasRenderingContext2D, ...args: [string]) {
    measures++; return Reflect.apply(descriptor.value, this, args);
  },
});
const shape = (run: NativeUiTextRunV2) => ({ width: run.width, height: run.height, baseline: run.baseline,
  glyphs: run.glyphs.map(r => ({ x: r.x, y: r.y, advance: r.glyph.advance, width: r.glyph.canvas.width, height: r.glyph.canvas.height })) });
const style = { size: 16, align: 'left' as const };
function prepare(cache: Candidate, text: string) { const run = cache.prepare(text, style, 1); const value = shape(run); run.release(); return value; }
const errors = (cache: Candidate, text: string, size = 16, dpi = 1) => {
  try { cache.prepare(text, { size, align: 'left' }, dpi).release(); return null; }
  catch (e) { return String(e); }
};
Object.assign(window, { async probe() {
  const original: Candidate = new Original('R16MetricFace', coverage), candidate = new Candidate('R16MetricFace', coverage);
  let comparisons = 0;
  const pictures: { dpi: number; original: string; candidate: string }[] = [];
  for (const dpi of [1, 1.5, 2]) {
    const canvases = [document.createElement('canvas'), document.createElement('canvas')];
    for (const canvas of canvases) { canvas.width = 700 * dpi; canvas.height = 500 * dpi; }
    let row = 0;
    for (const align of ['left', 'center', 'right'] as const) {
      for (const size of [12, 24]) {
        const text = '中文 AV To 帧1000\r\n第二行 \uFFFD';
        const a = original.prepare(text, { size, align }, dpi, 3), b = candidate.prepare(text, { size, align }, dpi, 3);
        check(JSON.stringify(shape(a)) === JSON.stringify(shape(b)), 'Exact positions/kerning/line metrics'); comparisons++;
        for (const [i, run] of [a, b].entries()) {
          const context = canvases[i]!.getContext('2d')!;
          for (const item of run.glyphs) context.drawImage(item.glyph.canvas, (350 + item.x) * dpi, (row * 80 + item.y) * dpi);
        }
        a.release(); b.release(); row++;
      }
    }
    const a = canvases[0]!.getContext('2d')!.getImageData(0, 0, canvases[0]!.width, canvases[0]!.height).data;
    const b = canvases[1]!.getContext('2d')!.getImageData(0, 0, canvases[1]!.width, canvases[1]!.height).data;
    check(a.every((v, i) => v === b[i]), 'Exact full composed pixels at DPI ' + dpi);
    pictures.push({ dpi, original: canvases[0]!.toDataURL(), candidate: canvases[1]!.toDataURL() });
  }
  prepare(candidate, '帧1000'); let start = measures;
  for (let i = 0; i < 600; i++) prepare(candidate, '帧1000');
  const repeatedMeasures = measures - start;
  for (const a of '帧0123456789') for (const b of '0123456789') prepare(candidate, a + b);
  start = measures;
  for (let i = 0; i < 600; i++) prepare(candidate, '帧' + i);
  const changingMeasures = measures - start;
  for (const [size, dpi, generation] of [[24, 1, 3], [24, 2, 3], [24, 2, 4], [16, 1, 0]]) {
    start = measures; const b = candidate.prepare('AV国', { size: size!, align: 'left' }, dpi!, generation!);
    const used = measures - start;
    const a = original.prepare('AV国', { size: size!, align: 'left' }, dpi!, generation!);
    check(used > 0 && JSON.stringify(shape(a)) === JSON.stringify(shape(b)), 'Size/DPI/generation invalidation'); a.release(); b.release();
  }
  for (const text of ['\ud800', '\u{10ffff}', 'a'.repeat(65537)]) check(errors(original, text) === errors(candidate, text) && errors(candidate, text) !== null, 'Original text error');
  for (const [size, dpi] of [[7, 1], [97, 1], [16, 0], [16, 9], [NaN, 1]]) check(errors(original, 'AV', size, dpi) === errors(candidate, 'AV', size, dpi), 'Original geometry error');
  // More pairs than the new bound, while keeping existing raster count <2048.
  for (let i = 0; i < 700; i++) prepare(candidate, '中' + String.fromCodePoint(0x4e00 + i));
  const pressure = candidate.work;
  start = measures; prepare(candidate, '中' + String.fromCodePoint(0x4e00 + 699)); const recentMeasures = measures - start;
  start = measures; prepare(candidate, '中' + String.fromCodePoint(0x4e00)); const evictedMeasures = measures - start;
  candidate.dispose(); original.dispose();
  const closed = candidate.work;
  check(closed.entries === 0 && closed.bytes === 0 && closed.measurementPixels === 0, 'Original disposal');
  check(errors(candidate, 'AV') === errors(original, 'AV'), 'Closed owner error');
  Object.defineProperty(OffscreenCanvasRenderingContext2D.prototype, 'measureText', descriptor);
  document.fonts.delete(face);
  return { comparisons, pictures, repeatedMeasures, changingMeasures, pressure, recentMeasures, evictedMeasures, closed, hash: digest };
} });
