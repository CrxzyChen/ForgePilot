// Keep the ordinary View/resources bundle and its CSS in this Electron harness.
import './r16-ui-capacity-probe.mjs';
import { NativeUiGlyphCacheV2 } from '../../studio/electron/renderer/native-ui-glyph-cache-v2.ts';
import { parseNativeUiFontCoverageV2 } from '../../studio/resource-validation/native-ui-font-v2.ts';

const check = (condition, message) => { if (!condition) throw Error(message); };
window.runCleanup = async kind => {
  const bytes = new Uint8Array(await (await fetch('./font.ttf')).arrayBuffer());
  const coverage = parseNativeUiFontCoverageV2(bytes);
  const face = await new FontFace('PairFailurePinned', bytes).load();
  document.fonts.add(face);
  const cache = new NativeUiGlyphCacheV2('PairFailurePinned', coverage);
  const prototype = OffscreenCanvasRenderingContext2D.prototype;
  const measure = prototype.measureText;
  const style = { size: 16, align: 'left' };
  const injected = Error('CONTROLLED_PAIR_MEASUREMENT_FAILURE');
  const checks = [];
  let held;
  try {
    if (kind === 'cached-pair-failure-with-held-run') held = cache.prepare('国', style, 1);
    const before = cache.work;
    const target = kind === 'late-pair-failure' ? '国人' : '中国';
    let hits = 0;
    prototype.measureText = function(text, ...args) {
      if (text === target) { hits++; throw injected; }
      return measure.call(this, text, ...args);
    };
    let caught;
    try { cache.prepare(kind === 'late-pair-failure' ? '中国人' : '中国', style, 1); }
    catch (error) { caught = error; }
    finally { prototype.measureText = measure; }
    check(caught === injected && hits === 1, 'Original measurement error identity');
    checks.push('original-error-identity');
    const failed = cache.work;
    check(failed.leases === before.leases,
      'FAILED_PREPARE_LEAKED_LEASE:' + JSON.stringify({ before, failed }));
    checks.push('failed-call-releases-all-acquired-leases');
    const recovered = cache.prepare('中国人', style, 1);
    recovered.release(); recovered.release();
    check(cache.work.leases === before.leases, 'Recovery release changed another run');
    checks.push('ordinary-prepare-and-idempotent-release');
    if (held) {
      check(held.glyphs[0].glyph.leases === 1, 'Independent run lost its lease');
      held.release(); held.release(); held = undefined;
      check(cache.work.leases === 0, 'Independent release retained a lease');
      checks.push('independent-held-run-preserved');
    }
    cache.dispose();
    check(cache.work.leases === 0 && cache.work.entries === 0 && cache.work.bytes === 0,
      'Closed cache still owns glyph storage');
    checks.push('dispose-retires-storage');
    return { kind, status: 'PASS', checks, before, failed, closed: cache.work };
  } finally {
    prototype.measureText = measure;
    held?.release(); cache.dispose(); document.fonts.delete(face);
  }
};
