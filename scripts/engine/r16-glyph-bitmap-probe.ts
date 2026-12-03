import { NativeUiGlyphCacheV2 as Candidate } from '../../studio/electron/renderer/native-ui-glyph-cache-v2.ts';
import { parseNativeUiFontCoverageV2 } from '../../studio/resource-validation/native-ui-font-v2.ts';

const check = (ok: unknown, message: string) => { if (!ok) throw Error(message); };
const coverage = parseNativeUiFontCoverageV2(new Uint8Array(Reflect.get(window, 'metricProbe').font()));
const style = { size: 16, align: 'left' as const };
const chars: string[] = [], ids = new Set<number>();
for (let point = 0x4e00; point < 0xa000 && chars.length < 3072; point++) {
  const id = coverage.glyphId(point);
  if (id && !ids.has(id)) { ids.add(id); chars.push(String.fromCodePoint(point)); }
}
check(chars.length === 3072, '3072 distinct pinned cmap glyph IDs');

Object.assign(window, { bitmapProbe() {
  let contexts = 0, transfers = 0, closed = 0;
  const canvases = new Set<OffscreenCanvas>(), images = new Set<ImageBitmap>();
  const proto = OffscreenCanvas.prototype;
  const get = Object.getOwnPropertyDescriptor(proto, 'getContext')!;
  const transfer = Object.getOwnPropertyDescriptor(proto, 'transferToImageBitmap')!;
  const close = Object.getOwnPropertyDescriptor(ImageBitmap.prototype, 'close')!;
  const fill = Object.getOwnPropertyDescriptor(OffscreenCanvasRenderingContext2D.prototype, 'fillText')!;
  let failFill = false, failTransfer = false;
  Object.defineProperty(proto, 'getContext', { ...get, value: function(this: OffscreenCanvas, ...args: unknown[]) {
    const value = Reflect.apply(get.value, this, args);
    if (args[0] === '2d') { contexts++; canvases.add(this); }
    return value;
  } });
  Object.defineProperty(proto, 'transferToImageBitmap', { ...transfer, value: function(this: OffscreenCanvas, ...args: unknown[]) {
    if (failTransfer) throw Error('INJECTED_TRANSFER');
    const value = Reflect.apply(transfer.value, this, args) as ImageBitmap; transfers++; images.add(value); return value;
  } });
  Object.defineProperty(ImageBitmap.prototype, 'close', { ...close, value: function(this: ImageBitmap, ...args: unknown[]) {
    const value = Reflect.apply(close.value, this, args); closed++; return value;
  } });
  Object.defineProperty(OffscreenCanvasRenderingContext2D.prototype, 'fillText', { ...fill, value: function(this: OffscreenCanvasRenderingContext2D, ...args: unknown[]) {
    if (failFill) throw Error('INJECTED_RASTER');
    return Reflect.apply(fill.value, this, args);
  } });
  const results: { id: string; status: string; details?: unknown; error?: string }[] = [];
  const test = (id: string, fn: () => unknown) => {
    try { results.push({ id, status: 'PASS', details: fn() }); }
    catch (error) { results.push({ id, status: 'FAIL', error: String(error) }); }
  };
  const create = () => new Candidate('R16MetricFace', coverage);
  const zero = (source: { width: number; height: number }) => source.width === 0 && source.height === 0;
  try {
    test('3072-glyph-context-work-bound-and-warm-hits', () => {
      const start = contexts, cache = create();
      try {
        for (const char of chars) cache.prepare(char, style, 2).release();
        const used = contexts - start, warmStart = { contexts, transfers };
        for (let i = 0; i < 600; i++) cache.prepare(chars.at(-1)!, style, 2).release();
        check(contexts === warmStart.contexts && transfers === warmStart.transfers, 'No warm context or image creations');
        check(cache.work.entries === 2048 && cache.work.evictions === 1024, 'Original exact LRU bound');
        const details = { contexts: used, rasterizations: cache.work.rasterizations, transfers, work: cache.work };
        // Keep the native measurement even for the intentional failure baseline.
        Reflect.set(window, 'bitmapWork', details);
        check(used <= 2, 'Native contexts ' + used + ' exceeds frozen bound2');
        return details;
      } finally { cache.dispose(); }
    });
    test('held-lease-eviction-and-never-revived-old-source', () => {
      const cache = create(), held = cache.prepare(chars[0]!, style, 2);
      const keep = held.glyphs[0]!.glyph.canvas;
      const old = cache.prepare(chars[1]!, style, 2); old.release();
      const retired = old.glyphs[0]!.glyph.canvas;
      try {
        for (const char of chars.slice(2)) cache.prepare(char, style, 2).release();
        check(!zero(keep) && zero(retired), 'Pinned source live, unleased source retired');
        cache.dispose(); cache.dispose(); held.release(); held.release();
        check(zero(keep) && cache.work.entries === 0 && cache.work.bytes === 0 && cache.work.leases === 0, 'Disposed sources and idempotent release');
        const next = create(), run = next.prepare(chars[0]!, style, 2);
        try { check(!zero(run.glyphs[0]!.glyph.canvas) && zero(keep) && zero(retired), 'Old sources cannot revive in another owner'); }
        finally { run.release(); next.dispose(); }
        let error = ''; try { cache.prepare('国', style, 2); } catch (e) { error = String(e); }
        check(error.includes('NATIVE_UI_VIEW_CLOSED'), 'Closed cache refuses prepare');
        return { evictions: cache.work.evictions, oldSourcesZero: true };
      } finally { held.release(); cache.dispose(); }
    });
    test('2048-pinned-capacity-and-independent-concurrent-owner', () => {
      const a = create(), b = create();
      const pinned = a.prepare(chars.slice(0, 2048).join(''), style, 1), other = b.prepare(chars[0]!, style, 1);
      try {
        let error = ''; try { a.prepare(chars[2048]!, style, 1); } catch (e) { error = String(e); }
        check(error.includes('NATIVE_UI_GLYPH_CAPACITY') && a.work.leases === 2048, 'All-pinned refusal preserves leases');
        a.dispose(); check(!zero(other.glyphs[0]!.glyph.canvas), 'Independent owner remains live');
        return { pinned: 2048, capacityRefused: true, independentOwner: true };
      } finally { pinned.release(); other.release(); a.dispose(); b.dispose(); }
    });
    test('native-raster-transfer-failures-release-and-recover', () => {
      const a = create();
      try {
        a.prepare('A', style, 1).release(); failFill = true;
        let error = ''; try { a.prepare('AB', style, 1); } catch (e) { error = String(e); } finally { failFill = false; }
        check(error.includes('INJECTED_RASTER') && a.work.leases === 0 && a.work.entries === 1, 'Raster failure rolls back prior leases');
        a.prepare('AB', style, 1).release();
        if (transfers > 0) {
          failTransfer = true; error = '';
          try { a.prepare('AC', style, 1); } catch (e) { error = String(e); } finally { failTransfer = false; }
          check(error.includes('INJECTED_TRANSFER') && a.work.leases === 0 && a.work.entries === 2, 'Transfer failure rolls back prior leases');
          a.prepare('AC', style, 1).release();
        }
        return { rasterFailure: true, transferFailure: transfers > 0 ? 'CHECKED' : 'BASELINE_HAS_NO_TRANSFER' };
      } finally { a.dispose(); }
    });
    test('all-retained-owner-surfaces-zero-after-disposal', () => {
      check([...canvases].every(zero), 'All retained native canvas references zero');
      check([...images].every(zero), 'All retained bitmaps closed');
      return { canvases: canvases.size, bitmaps: images.size, transfers, closed };
    });
  } finally {
    Object.defineProperty(proto, 'getContext', get); Object.defineProperty(proto, 'transferToImageBitmap', transfer);
    Object.defineProperty(ImageBitmap.prototype, 'close', close); Object.defineProperty(OffscreenCanvasRenderingContext2D.prototype, 'fillText', fill);
  }
  return { results, work: Reflect.get(window, 'bitmapWork') };
} });
