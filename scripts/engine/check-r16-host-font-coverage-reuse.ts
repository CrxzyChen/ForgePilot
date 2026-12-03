import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, statSync, utimesSync, writeFileSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadNativeUiFontV2, readNativeUiFontV2 } from '../../studio/compiler/native-ui-font-v2.ts';
import { parseNativeUiFontCoverageV2 } from '../../studio/resource-validation/native-ui-font-v2.ts';
import { NATIVE_UI_FONT_V2 } from '../../studio/contracts/native-ui-resources-v2.ts';
import { runEngineGate } from './evidence.ts';

const base = resolve('artifacts/engine-functional/r16-host-font-coverage-reuse');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const originalPath = 'third-party/ai-game-sans-sc/AIGameSansSC.ttf';
const path = join(out, 'font.ttf');
const original = readFileSync(originalPath);
writeFileSync(path, original);
const files = [path];
function record(name: string, value: unknown) {
  const file = join(out, name + '.json');
  writeFileSync(file, JSON.stringify(value, null, 2));
  files.push(file);
}
function observe<T>(run: () => T) {
  // oxlint-disable-next-line typescript/unbound-method -- static method restored in finally.
  const allocate = Buffer.alloc;
  const rows: Array<{ requested: number; buffer: ArrayBufferLike }> = [];
  Buffer.alloc = (...args: Parameters<typeof Buffer.alloc>) => {
    const value = allocate(...args);
    rows.push({ requested: args[0], buffer: value.buffer });
    return value;
  };
  try {
    const value = run();
    return { value, rows: rows.map(row => ({ requested: row.requested, after: row.buffer.byteLength })) };
  } finally { Buffer.alloc = allocate; }
}
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
await runEngineGate('R16', 'r16-game-ui-audio/1', 'host-font-coverage-reuse', process.argv.includes('--baseline') ? 'BASELINE' : 'HOST_ALLOCATION_WORK_NOT_RSS_QUALIFICATION', [
  { id: 'thirty-same-path-admissions-one-full-allocation-fresh-authenticated-wrappers', run() {
    const expected = parseNativeUiFontCoverageV2(original);
    const observed = observe(() => Array.from({ length: 30 }, () => loadNativeUiFontV2(path)));
    record('thirty-admissions', observed.rows);
    assert.equal(new Set(observed.value).size, 30);
    for (const font of observed.value) {
      assert(Object.isFrozen(font) && Object.isFrozen(font.coverage));
      assert.equal(readNativeUiFontV2(font), font);
      assert.equal(font.coverage.retainedBytes, expected.retainedBytes);
    }
    let scalars = 0;
    for (let cp = 0; cp <= 0x10ffff; cp++) {
      if (cp >= 0xd800 && cp <= 0xdfff) continue;
      assert.equal(observed.value[29]!.coverage.glyphId(cp), expected.glyphId(cp));
      scalars++;
    }
    assert.equal(scalars, 1112064);
    assert.equal(observed.rows.filter(r => r.requested === NATIVE_UI_FONT_V2.bytes + 1).length, 1);
    assert.equal(observed.rows.filter(r => r.requested === 65536).length, 29);
    assert(observed.rows.every(r => r.after === 0));
    return { admissions: 30, unicodeScalars: scalars, allocations: observed.rows, coverageBytes: expected.retainedBytes };
  } },
  { id: 'warm-content-size-and-file-errors-reject-without-stale-success', run() {
    const changed = Buffer.from(original); changed[0] = changed[0]! ^ 1;
    const initialStat = statSync(path);
    const variants = [changed, original.subarray(0, original.length - 1), Buffer.concat([original, Buffer.from([0])])];
    const observations = [];
    for (const bytes of variants) {
      writeFileSync(path, bytes); utimesSync(path, initialStat.atime, initialStat.mtime);
      const failure = observe(() => assert.throws(() => loadNativeUiFontV2(path), { code: 'NATIVE_UI_FONT_CHANGED' }));
      assert(failure.rows.every(r => r.after === 0));
      observations.push({ bytes: bytes.length, allocations: failure.rows });
      writeFileSync(path, original);
      const restored = observe(() => loadNativeUiFontV2(path));
      assert(restored.value.coverage.supports(0xfffd));
      assert(restored.rows.every(r => r.requested <= 65536 && r.after === 0));
    }
    unlinkSync(path);
    assert.throws(() => loadNativeUiFontV2(path), { code: 'ENOENT' });
    writeFileSync(path, original);
    assert(loadNativeUiFontV2(path).coverage.supports(0x4e00));
    assert.throws(() => loadNativeUiFontV2(out));
    assert.throws(() => readNativeUiFontV2({ metadata: NATIVE_UI_FONT_V2, coverage: loadNativeUiFontV2(path).coverage }), { code: 'NATIVE_UI_FONT_INVALID' });
    record('warm-negatives', observations);
    return { mutatedSameSizeWithRestoredMtime: true, shrink: true, growth: true, missing: true, directory: true, forged: true };
  } },
  { id: 'single-successful-path-capacity-and-failed-admission-isolation', run() {
    const alternate = join(out, 'alternate.ttf'); cpSync(path, alternate); files.push(alternate);
    const first = observe(() => loadNativeUiFontV2(alternate));
    const second = observe(() => loadNativeUiFontV2(path));
    const failed = join(out, 'bad.ttf'); writeFileSync(failed, Buffer.alloc(8)); files.push(failed);
    assert.throws(() => loadNativeUiFontV2(failed), { code: 'NATIVE_UI_FONT_CHANGED' });
    const warm = observe(() => loadNativeUiFontV2(path));
    assert.deepEqual(first.rows, [{ requested: NATIVE_UI_FONT_V2.bytes + 1, after: 0 }]);
    assert.deepEqual(second.rows, first.rows);
    assert.deepEqual(warm.rows, [{ requested: 65536, after: 0 }]);
    record('single-entry', { first: first.rows, second: second.rows, warm: warm.rows });
    return { successfulPathEntries: 1, failedDifferentPathPreservesResident: true };
  } },
], [...Object.keys(deps.metafile.inputs), originalPath, 'docs/testing/R16-HOST-FONT-COVERAGE-REUSE.json'], () => files);
