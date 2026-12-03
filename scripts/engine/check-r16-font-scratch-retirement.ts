import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { loadNativeUiFontV2 } from '../../studio/compiler/native-ui-font-v2.ts';
import { parseNativeUiFontCoverageV2 } from '../../studio/resource-validation/native-ui-font-v2.ts';
import { NATIVE_UI_FONT_V2 } from '../../studio/contracts/native-ui-resources-v2.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const fontPath = 'third-party/ai-game-sans-sc/AIGameSansSC.ttf';
const contract = 'docs/testing/R16-FONT-SCRATCH-RETIREMENT.json';
const parent = resolve('artifacts/engine-functional/r16-font-scratch-retirement');
mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, 'run-'));
const files: string[] = [];
function record(name: string, value: unknown) {
  const path = join(out, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
}
function observe<T>(run: () => T) {
  // oxlint-disable-next-line typescript/unbound-method -- Buffer.alloc is static; preserve its identity for restoration.
  const original = Buffer.alloc;
  const allocations: Array<{ buffer: ArrayBufferLike; before: number }> = [];
  Buffer.alloc = (...args: Parameters<typeof Buffer.alloc>) => {
    const bytes = original(...args);
    if (args[0] === NATIVE_UI_FONT_V2.bytes + 1)
      allocations.push({ buffer: bytes.buffer, before: bytes.buffer.byteLength });
    return bytes;
  };
  try {
    return { value: run(), allocations };
  } finally {
    Buffer.alloc = original;
  }
}
function retired(name: string, allocations: Array<{ buffer: ArrayBufferLike; before: number }>) {
  const rows = allocations.map(({ buffer, before }) => ({ before, after: buffer.byteLength }));
  record(name, rows);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.before, NATIVE_UI_FONT_V2.bytes + 1);
  assert.equal(rows[0]!.after, 0, 'Compiler scratch must retire before returning or throwing.');
}
const deps = await build({ entryPoints: ['scripts/engine/check-r16-font-scratch-retirement.ts'], bundle: true, platform: 'node', packages: 'external', format: 'esm', write: false, metafile: true, logLevel: 'silent' });
await runEngineGate('R16', 'r16-game-ui-audio/1', 'font-scratch-retirement', process.argv.includes('--baseline') ? 'BASELINE' : 'OWNERSHIP_REGRESSION_NOT_RSS_QUALIFICATION', [
  { id: 'successful-admission-retires-exclusive-scratch-and-preserves-coverage', run() {
    const caller = readFileSync(fontPath);
    const expected = parseNativeUiFontCoverageV2(caller);
    const observed = observe(() => loadNativeUiFontV2(fontPath));
    let checked = 0;
    for (let cp = 0; cp <= 0x10ffff; cp++) {
      if (cp >= 0xd800 && cp <= 0xdfff) continue;
      assert.equal(observed.value.coverage.glyphId(cp), expected.glyphId(cp));
      checked++;
    }
    assert.equal(checked, 1112064);
    assert.equal(caller.byteLength, NATIVE_UI_FONT_V2.bytes);
    assert.equal(hashFile(fontPath), NATIVE_UI_FONT_V2.sha256);
    assert.equal(observed.value.coverage.retainedBytes, expected.retainedBytes);
    retired('success', observed.allocations);
    return { unicodeScalars: checked, coverageBytes: expected.retainedBytes, callerBytes: caller.byteLength };
  } },
  { id: 'changed-font-failure-retires-exclusive-scratch', run() {
    const bytes = readFileSync(fontPath);
    bytes[0] = bytes[0]! ^ 1;
    const path = join(out, 'changed.ttf');
    writeFileSync(path, bytes);
    files.push(path);
    const observed = observe(() => assert.throws(() => loadNativeUiFontV2(path), { code: 'NATIVE_UI_FONT_CHANGED' }));
    retired('hash-failure', observed.allocations);
    return { error: 'NATIVE_UI_FONT_CHANGED', callerBytes: bytes.byteLength };
  } },
  { id: 'size-failure-allocates-no-font-scratch', run() {
    const path = join(out, 'short.ttf');
    writeFileSync(path, new Uint8Array(16));
    files.push(path);
    const observed = observe(() => assert.throws(() => loadNativeUiFontV2(path), { code: 'NATIVE_UI_FONT_CHANGED' }));
    assert.equal(observed.allocations.length, 0);
    return { error: 'NATIVE_UI_FONT_CHANGED', allocations: 0 };
  } },
], [...Object.keys(deps.metafile.inputs), contract, fontPath], () => files);
