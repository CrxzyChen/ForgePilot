import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, openSync, closeSync, readSync, writeSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadNativeUiFontAsyncV2, loadNativeUiFontV2, readNativeUiFontV2 } from '../../studio/compiler/native-ui-font-v2.ts';
import { NATIVE_UI_FONT_V2 } from '../../studio/contracts/native-ui-resources-v2.ts';
import { runEngineGate } from '../engine/evidence.ts';

mkdirSync('artifacts/engine-product/N06', { recursive: true });
const out = mkdtempSync('artifacts/engine-product/N06/live-font-');
const installed = resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
const copy = join(out, 'font.ttf');
copyFileSync(installed, copy);
await runEngineGate('N06', 'engine-live-font-admission/1', 'live-font-admission',
  'CURRENT_PINNED_FONT_CANCELLATION_PARITY_AND_EVENT_LOOP_NOT_AUDIO_ACCEPTANCE', [
    { id: 'cold-and-warm-full-byte-admission-yields-and-preserves-all-scalars', async run() {
      let pulses = 0;
      const timer = setInterval(() => pulses++, 0);
      const cold = await loadNativeUiFontAsyncV2(copy).finally(() => clearInterval(timer));
      assert(pulses > 1, 'Live font read must yield to other event-loop work');
      const warm = await loadNativeUiFontAsyncV2(copy);
      assert.equal(warm.coverage, cold.coverage);
      assert.equal(readNativeUiFontV2(cold), cold);
      const sync = loadNativeUiFontV2(installed);
      assert.deepEqual(cold.metadata, sync.metadata);
      let scalars = 0;
      for (let cp = 0; cp <= 0x10ffff; cp++) {
        if (cp >= 0xd800 && cp <= 0xdfff) continue;
        assert.equal(cold.coverage.glyphId(cp), sync.coverage.glyphId(cp));
        assert.equal(cold.coverage.supports(cp), sync.coverage.supports(cp));
        scalars++;
      }
      return { scalars, pulses, retainedCmapBytes: cold.coverage.retainedBytes, fontBytes: NATIVE_UI_FONT_V2.bytes };
    } },
    { id: 'owner-cancellation-before-open-and-during-chunks-rejects', async run() {
      const retired = Error('TEST_OWNER_RETIRED');
      await assert.rejects(loadNativeUiFontAsyncV2(copy, () => { throw retired; }), e => e === retired);
      let boundaries = 0;
      await assert.rejects(loadNativeUiFontAsyncV2(copy, () => { if (++boundaries === 12) throw retired; }), e => e === retired);
      assert.equal(boundaries, 12);
      const recovered = await loadNativeUiFontAsyncV2(copy);
      assert.equal(recovered.metadata.sha256, NATIVE_UI_FONT_V2.sha256);
      return { boundaries, freshOwnerAccepted: true };
    } },
    { id: 'warm-same-size-corruption-cannot-reuse-cmap', async run() {
      await loadNativeUiFontAsyncV2(copy);
      const fd = openSync(copy, 'r+');
      try {
        const byte = Buffer.alloc(1);
        assert.equal(readSync(fd, byte, 0, 1, NATIVE_UI_FONT_V2.bytes - 1), 1);
        byte[0] = byte[0]! ^ 1;
        assert.equal(writeSync(fd, byte, 0, 1, NATIVE_UI_FONT_V2.bytes - 1), 1);
      } finally { closeSync(fd); }
      await assert.rejects(loadNativeUiFontAsyncV2(copy), /Pinned font bytes differ/);
      assert.throws(() => loadNativeUiFontV2(copy), /Pinned font bytes differ/);
      return { sameSize: NATIVE_UI_FONT_V2.bytes, asyncRejected: true, syncRejected: true };
    } },
  ], [import.meta.filename, installed, 'studio/compiler/native-ui-font-v2.ts',
    'studio/compiler/native-ui-session-source-v2.ts', 'studio/resource-validation/native-ui-font-v2.ts',
    'studio/contracts/native-ui-resources-v2.ts', 'docs/development/contracts/N06-LIVE-FONT-ADMISSION.md'], () => [copy]);
