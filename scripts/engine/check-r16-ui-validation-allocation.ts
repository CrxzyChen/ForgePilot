import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import {
  copyNativeUiPublicationV2,
  nativeUiArrayV2,
  nativeUiRecordV2,
  nativeUiStringBytesV2,
} from '../../studio/resource-validation/native-ui-publication-v2.ts';
import { runEngineGate } from './evidence.ts';

const baseline = process.argv.includes('--baseline');
const base = resolve('artifacts/engine-functional/r16-ui-validation-allocation');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const artifacts: string[] = [];
const publication = (tick: number) => ({
  version: 'native-ui-publication/2', token: 'session:allocation',
  documentSha256: 'a'.repeat(64), sequence: tick, baseSequence: tick - 1,
  reset: false,
  updates: [{ id: 'row-000', kind: 'label', bounds: { x: 0, y: 0, width: 608, height: 24 },
    clipped: { x: 0, y: 0, width: 608, height: 24 }, visible: true, enabled: true,
    text: '帧' + tick, text_style: { size: 16, align: 'left' }, image: null }],
  removed: [], order: null, focus: null, diagnostics: [], work: null,
});
const reject = (fn: () => unknown) => assert.throws(fn, { code: 'NATIVE_UI_PUBLICATION_INVALID' });

await runEngineGate('R16', 'r16-game-ui-audio/1', 'ui-validation-allocation',
  baseline ? 'BASELINE' : 'TARGETED_VALIDATION_ALLOCATION_NOT_RSS_QUALIFICATION', [
    { id: 'utf8-count-all-code-units-astral-mixed-and-capacity-boundaries', run() {
      let checked = 0;
      const check = (s: string) => { assert.equal(nativeUiStringBytesV2(s), Buffer.byteLength(s, 'utf8')); checked++; };
      check('');
      for (let n = 0; n <= 0xffff; n++) check(String.fromCharCode(n));
      for (let n = 0x10000; n <= 0x10ffff; n += 4093) check(String.fromCodePoint(n));
      for (const s of ['\ud800\udc00', '\udbff\udfff', '\ud800A', '\udc00\ud800', 'A\ud800', '中文😀𝄞é\0']) check(s);
      let seed = 1601;
      for (let n = 0; n < 128; n++) {
        let s = '';
        for (let i = 0; i < 257; i++) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; s += String.fromCharCode(seed & 0xffff); }
        check(s);
      }
      for (const size of [65535, 65536, 65537]) check('x'.repeat(size));
      return { checked, oracle: 'Node Buffer.byteLength utf8', qualification: 'NOT_RUN' };
    } },
    { id: 'exact-own-data-fields-dense-arrays-and-no-getter-execution', run() {
      let getters = 0, rejected = 0;
      const deny = (fn: () => unknown) => { reject(fn); rejected++; };
      const getter = { get x() { getters++; throw Error('getter executed'); } };
      const hidden = Object.defineProperty({}, 'x', { value: 1 });
      const symbol = { x: 1, [Symbol('extra')]: 2 };
      for (const value of [null, 1, [], Object.create({ x: 1 }), {}, { x: 1, y: 2 }, getter, hidden, symbol])
        deny(() => nativeUiRecordV2(value, ['x']));
      const valid = Object.assign(Object.create(null), { x: 1 });
      assert.equal(nativeUiRecordV2(valid, ['x']), valid);
      const dense = [1, 2]; assert.equal(nativeUiArrayV2(dense, 2), dense);
      const accessor = [1]; Object.defineProperty(accessor, '0', { get() { getters++; throw Error('getter executed'); }, enumerable: true });
      const hiddenIndex = [1]; Object.defineProperty(hiddenIndex, '0', { value: 1, enumerable: false });
      const custom = [1]; Object.setPrototypeOf(custom, null);
      // oxlint-disable-next-line unicorn/no-new-array -- Deliberately sparse malformed input.
      for (const value of [new Array(1), accessor, hiddenIndex, custom, Object.assign([1], { extra: 1 }), Object.assign([1], { [Symbol('extra')]: 1 }), [1, 2, 3]])
        deny(() => nativeUiArrayV2(value, 2));
      assert.equal(getters, 0);
      return { rejected, getters, retainedInputIdentity: true };
    } },
    { id: '600-one-leaf-publications-detached-frozen-and-capacity-preserved', run() {
      for (let tick = 1; tick <= 600; tick++) {
        const input = publication(tick), saved = structuredClone(input), copy = copyNativeUiPublicationV2(input);
        assert.deepEqual(copy, saved); assert.deepEqual(input, saved);
        input.updates[0]!.bounds.x = 9; input.updates[0]!.text = 'changed';
        assert.equal(copy.updates[0]!.bounds.x, 0); assert.equal(copy.updates[0]!.text, '帧' + tick);
        assert(Object.isFrozen(copy) && Object.isFrozen(copy.updates) && Object.isFrozen(copy.updates[0]!.bounds));
      }
      for (const text of ['x'.repeat(65537), '\ud800', '\udc00']) {
        const p = publication(1); p.updates[0]!.text = text; reject(() => copyNativeUiPublicationV2(p));
      }
      const boundary = publication(1); boundary.updates[0]!.text = 'x'.repeat(65536);
      assert.equal(copyNativeUiPublicationV2(boundary).updates[0]!.text.length, 65536);
      return { publications: 600, capacityNegatives: 3, boundaryBytes: 65536 };
    } },
    { id: '600-original-publication-validations-no-count-only-byte-buffers-or-bulk-descriptor-maps', run() {
      const values = Array.from({ length: 600 }, (_, i) => publication(i + 1));
      // oxlint-disable-next-line typescript/unbound-method -- Instrumented method retains its explicit receiver below.
      const encode = TextEncoder.prototype.encode, descriptors = Object.getOwnPropertyDescriptors;
      const work = { publications: 0, encodedBuffers: 0, encodedBytes: 0, bulkDescriptorMaps: 0 };
      TextEncoder.prototype.encode = function (text) { const result = encode.call(this, text); work.encodedBuffers++; work.encodedBytes += result.byteLength; return result; };
      Object.getOwnPropertyDescriptors = function (value) { work.bulkDescriptorMaps++; return descriptors(value); };
      try { for (const value of values) { copyNativeUiPublicationV2(value); work.publications++; } }
      finally { TextEncoder.prototype.encode = encode; Object.getOwnPropertyDescriptors = descriptors; }
      const path = join(out, 'validation-work.json'); writeFileSync(path, JSON.stringify(work, null, 2)); artifacts.push(path);
      assert.equal(work.publications, 600); assert.equal(work.encodedBuffers, 0, 'Count-only string checks allocate UTF8 buffers');
      assert.equal(work.bulkDescriptorMaps, 0, 'Exact field checks construct temporary bulk descriptor maps');
      return { path, work };
    } },
  ], [
    'scripts/engine/check-r16-ui-validation-allocation.ts',
    'docs/testing/R16-UI-VALIDATION-ALLOCATION.json',
    'studio/resource-validation/native-ui-publication-v2.ts',
    'studio/contracts/native-ui-publication-v2.ts', 'studio/contracts/project.ts',
    'scripts/engine/evidence.ts', 'package-lock.json',
  ], () => artifacts);
