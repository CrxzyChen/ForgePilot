import { NativeUiGlyphCacheV2 } from '../../studio/electron/renderer/native-ui-glyph-cache-v2.ts';
import { parseNativeUiFontCoverageV2 } from '../../studio/resource-validation/native-ui-font-v2.ts';
import spec from '../../docs/testing/R16-TEXT-EM-METRICS.json';

function ink(canvas: HTMLCanvasElement) {
  const pixels = canvas
    .getContext('2d')!
    .getImageData(0, 0, canvas.width, canvas.height).data;
  let left = canvas.width,
    top = canvas.height,
    right = -1,
    bottom = -1;
  for (let y = 0; y < canvas.height; y++)
    for (let x = 0; x < canvas.width; x++) {
      if (pixels[(y * canvas.width + x) * 4 + 3]! < spec.limits.inkMinimumAlpha)
        continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x + 1);
      bottom = Math.max(bottom, y + 1);
    }
  if (right < 0) throw Error('TEXT_EM_NO_INK');
  return [left, top, right, bottom];
}

Object.assign(window, {
  async textEmProbe() {
    const bytes = new Uint8Array(Reflect.get(window, 'metricProbe').font());
    const digest = [
      ...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    ]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('');
    if (digest !== spec.font.sha256) throw Error('TEXT_EM_FONT_CHANGED');
    const coverage = parseNativeUiFontCoverageV2(bytes);
    const face = await new FontFace('R16EmFace', bytes, {
      weight: '400',
    }).load();
    document.fonts.add(face);
    const rows = [],
      pictures = [];
    try {
      for (const dpi of spec.matrix.dpi) {
        const cache = new NativeUiGlyphCacheV2('R16EmFace', coverage);
        try {
          for (const size of spec.matrix.size)
            for (const align of spec.matrix.align)
              for (const text of spec.matrix.texts) {
                const candidate = document.createElement('canvas'),
                  expected = document.createElement('canvas');
                for (const canvas of [candidate, expected]) {
                  canvas.width = 800 * dpi;
                  canvas.height = 150 * dpi;
                }
                const context = expected.getContext('2d')!,
                  target = candidate.getContext('2d')!;
                context.font = `${size * dpi}px "R16EmFace"`;
                context.fontKerning = 'normal';
                context.textBaseline = 'alphabetic';
                context.fillStyle = '#fff';
                const metrics = context.measureText('国Ag');
                const baseline = metrics.fontBoundingBoxAscent / dpi;
                const lineHeight =
                  (metrics.fontBoundingBoxAscent +
                    metrics.fontBoundingBoxDescent) /
                  dpi;
                const lines = text.replace(/\r\n?/gu, '\n').split('\n');
                let width = 0;
                for (const [index, line] of lines.entries()) {
                  const w = context.measureText(line).width / dpi;
                  width = Math.max(width, w);
                  const shift =
                    align === 'center' ? w / 2 : align === 'right' ? w : 0;
                  context.fillText(
                    line,
                    (400 - shift) * dpi,
                    (20 + baseline + index * lineHeight) * dpi,
                  );
                }
                const run = cache.prepare(
                  text,
                  { size, align: align as 'left' | 'center' | 'right' },
                  dpi,
                  3,
                );
                try {
                  for (const item of run.glyphs)
                    target.drawImage(
                      item.glyph.canvas,
                      (400 + item.x) * dpi,
                      (20 + item.y) * dpi,
                    );
                  const actualInk = ink(candidate),
                    expectedInk = ink(expected);
                  const metricErrors = [
                    Math.abs(run.width - width),
                    Math.abs(run.baseline - baseline),
                    Math.abs(run.height - lines.length * lineHeight),
                  ];
                  const fontTableErrors = [
                    Math.abs(
                      baseline -
                        (size * spec.font.hheaAscent) / spec.font.unitsPerEm,
                    ),
                    Math.abs(
                      lineHeight -
                        (size *
                          (spec.font.hheaAscent - spec.font.hheaDescent)) /
                          spec.font.unitsPerEm,
                    ),
                  ];
                  if (text === '中文菜单')
                    fontTableErrors.push(
                      Math.abs(
                        run.width -
                          (4 * size * spec.font.cjkAdvance) /
                            spec.font.unitsPerEm,
                      ),
                    );
                  const inkErrors = actualInk.map(
                    (v, i) => Math.abs(v - expectedInk[i]!) / dpi,
                  );
                  const passed =
                    [...metricErrors, ...fontTableErrors].every(
                      (v) => v <= spec.limits.metricErrorLogicalPixels,
                    ) &&
                    inkErrors.every(
                      (v) => v <= spec.limits.inkExtentErrorLogicalPixels,
                    );
                  rows.push({
                    dpi,
                    size,
                    align,
                    text,
                    passed,
                    actual: {
                      width: run.width,
                      baseline: run.baseline,
                      height: run.height,
                      ink: actualInk,
                    },
                    expected: {
                      width,
                      baseline,
                      height: lines.length * lineHeight,
                      ink: expectedInk,
                    },
                    metricErrors,
                    fontTableErrors,
                    inkErrors,
                  });
                  if (size === 16 && align === 'left' && text === '中文菜单')
                    pictures.push({
                      dpi,
                      candidate: candidate.toDataURL(),
                      expected: expected.toDataURL(),
                    });
                } finally {
                  run.release();
                }
              }
        } finally {
          cache.dispose();
        }
        if (
          cache.work.entries ||
          cache.work.bytes ||
          cache.work.leases ||
          cache.work.measurementPixels
        )
          throw Error('TEXT_EM_OWNER_NOT_RETIRED');
      }
    } finally {
      document.fonts.delete(face);
    }
    return {
      rows,
      pictures,
      fontSha256: digest,
      failures: rows.filter((row) => !row.passed).length,
    };
  },
});
