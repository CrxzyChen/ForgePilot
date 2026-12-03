import assert from 'node:assert/strict';
import { NativeUiStateEncoder, NativeUiStateDecoder } from '../../studio/presentation/native-ui-state-bridge.ts';

export function checkUiStateBridge() {
  const encoder = new NativeUiStateEncoder(),
    decoder = new NativeUiStateDecoder();
  const identity = {
    session: 'session:first',
    revision: 'a'.repeat(64),
    tick: 0,
  };
  const documents = [
    {
      id: 'ui:main',
      staticTextBytes: 65530,
      bindings: [
        {
          node: 'label',
          key: { object: 'fixture:a', component: 'instance:ui' },
          maxTextBytes: 6,
        },
      ],
    },
  ];
  const row = (text: string) => ({
    document: 'ui:main',
    node: 'label',
    fields: { text, visible: true, enabled: true },
  });
  const initial = encoder.encode(identity, documents, {
    replace: true,
    changes: [row('中文')],
  })!;
  decoder.accept(initial, identity);
  decoder.drain();
  assert.equal(
    encoder.encode({ ...identity, tick: 1 }, documents, undefined),
    undefined,
  );
  decoder.accept(undefined, { ...identity, tick: 1 });
  assert.equal(decoder.drain(), undefined);
  const update = encoder.encode({ ...identity, tick: 2 }, documents, {
    replace: false,
    changes: [row('中')],
  })!;
  const before = decoder.snapshot('ui:main');
  for (const invalid of [
    { ...update, serial: 4 },
    { ...update, session: 'session:other' },
    { ...update, changes: [row('中文a')] },
    { ...update, changes: [row('中'), row('文')] },
    { ...update, changes: [{ ...row('中'), node: 'missing' }] },
    { ...update, documents },
  ]) {
    assert.throws(() => decoder.accept(invalid, { ...identity, tick: 2 }));
    assert.deepEqual(decoder.snapshot('ui:main'), before);
    assert.equal(decoder.drain(), undefined);
  }
  decoder.accept(update, { ...identity, tick: 2 });
  assert.equal(decoder.drain()!.changes[0]!.fields.text, '中');
  assert.throws(() => decoder.accept(update, { ...identity, tick: 2 }));
  assert.throws(() => decoder.accept(undefined, { ...identity, tick: 1 }));
  assert.throws(() =>
    decoder.accept(undefined, {
      ...identity,
      session: 'session:other',
      tick: 2,
    }),
  );
  const next = { ...identity, session: 'session:restored' };
  const reset = encoder.encode(next, documents, {
    replace: true,
    changes: [row('复位')],
  })!;
  decoder.accept(reset, next);
  assert.throws(() => decoder.accept(initial, identity));
  assert.equal(decoder.drain()!.replace, true);
  assert.equal(decoder.snapshot('ui:main')![0]!.fields.text, '复位');
  const invalidReset = { ...reset, session: 'session:bad', changes: [] };
  assert.throws(() =>
    decoder.accept(invalidReset, { ...identity, session: 'session:bad' }),
  );
  assert.equal(decoder.snapshot('ui:main')![0]!.fields.text, '复位');
  assert(Object.isFrozen(decoder.snapshot('ui:main')![0]!.fields));
  decoder.accept(
    encoder.encode(
      { ...next, session: 'session:without-ui' },
      undefined,
      undefined,
    ),
    { ...next, session: 'session:without-ui' },
  );
  assert.equal(decoder.snapshot('ui:main'), undefined);
  assert.equal(decoder.active, false);
  assert.throws(() => decoder.accept(reset, next));
  const afterClear = { ...next, session: 'session:after-clear' };
  decoder.accept(
    encoder.encode(afterClear, documents, {
      replace: true,
      changes: [row('新')],
    }),
    afterClear,
  );
  assert.equal(decoder.snapshot('ui:main')![0]!.fields.text, '新');
  return {
    invalidPatchesAtomic: 6,
    replayAndRegressionRejected: true,
    restoreReset: true,
    clear: true,
  };
}
