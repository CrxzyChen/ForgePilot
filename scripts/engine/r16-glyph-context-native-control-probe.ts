import { NativeUiGlyphCacheV2 } from '../../studio/electron/renderer/native-ui-glyph-cache-v2.ts';
import { parseNativeUiFontCoverageV2 } from '../../studio/resource-validation/native-ui-font-v2.ts';
import { NATIVE_UI_FONT_V2 } from '../../studio/contracts/native-ui-resources-v2.ts';

const bytes = new Uint8Array(Reflect.get(window, 'contextProbe').font());
const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(v => v.toString(16).padStart(2, '0')).join('');
if (digest !== NATIVE_UI_FONT_V2.sha256) throw Error('PINNED_FONT_HASH');
const coverage = parseNativeUiFontCoverageV2(bytes);
const face = await new FontFace('R16ContextControl', bytes).load(); document.fonts.add(face);
let nativeContexts = 0;
const get = Object.getOwnPropertyDescriptor(OffscreenCanvas.prototype, 'getContext')!;
Object.defineProperty(OffscreenCanvas.prototype, 'getContext', { ...get, value: function(this: OffscreenCanvas, ...args: unknown[]) {
  const value = Reflect.apply(get.value, this, args);
  if (args[0] === '2d' && value) nativeContexts++;
  return value;
} });
const frame = () => new Promise<void>((yes, no) => {
  const timer = setTimeout(() => no(Error('ANIMATION_FRAME_TIMEOUT')), 5000);
  requestAnimationFrame(() => { clearTimeout(timer); yes(); });
});
Object.assign(window, { async contextControlCycle(cycle: number) {
  const cache = new NativeUiGlyphCacheV2('R16ContextControl', coverage);
  const canvas = document.createElement('canvas'); canvas.style.width = canvas.style.height = '480px';
  document.body.appendChild(canvas); const context = canvas.getContext('2d')!;
  let frames = 0, generation = 0, currentDpi = 0, finalDpi = 0, logicalWidthSum = 0;
  const started = performance.now();
  try {
    for (let index = 0; index < 120; index++) {
      const dpi = [1, 1.5, 2][(cycle + Number(index >= 60)) % 3]!;
      if (dpi !== currentDpi) { currentDpi = dpi; generation++; canvas.width = canvas.height = 480 * dpi; }
      context.clearRect(0, 0, canvas.width, canvas.height);
      for (let row = 0; row < 24; row++) {
        const run = cache.prepare('菜单项目 中文 AV To 帧' + index + ' 行' + row, { size: 16, align: 'left' }, dpi, generation);
        try {
          logicalWidthSum += run.width;
          for (const item of run.glyphs) context.drawImage(item.glyph.canvas, (4 + item.x) * dpi, (row * 20 + item.y) * dpi);
        } finally { run.release(); }
      }
      await frame(); frames++; finalDpi = dpi;
    }
    const live = cache.work, png = canvas.toDataURL(), dimensions = [canvas.width, canvas.height];
    cache.dispose(); canvas.width = canvas.height = 0; canvas.remove(); await frame();
    return { cycle, frames, finalDpi, dimensions, logicalWidthSum, nativeContexts, live, closed: cache.work,
      remainingCanvases: document.querySelectorAll('canvas').length, elapsedMs: performance.now() - started, png };
  } finally { cache.dispose(); canvas.width = canvas.height = 0; canvas.remove(); }
} });
